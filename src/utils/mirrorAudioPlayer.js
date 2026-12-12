/**
 * Real-time low-latency WebCodecs AAC + AudioWorklet phone audio player.
 * Uses a ~65 ms circular jitter buffer on Chromium's dedicated audio thread so
 * UI renders or brief focus transitions never crackle audio playback.
 */

const WORKLET_CODE = `
class DriverHubMirrorPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    const cap = 96000;
    this.cap = cap;
    this.ringL = new Float32Array(cap);
    this.ringR = new Float32Array(cap);
    this.readIdx = 0;
    this.writeIdx = 0;
    this.count = 0;
    this.prebufferFrames = Math.round(sampleRate * 0.065);
    this.maxLatencyFrames = Math.round(sampleRate * 0.22);
    this.primed = false;
    this.fadeSamples = 0;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'reset') {
        this.readIdx = 0;
        this.writeIdx = 0;
        this.count = 0;
        this.primed = false;
        this.fadeSamples = 0;
        return;
      }
      if (msg.type === 'trim') {
        if (this.count > this.prebufferFrames) {
          const skip = this.count - this.prebufferFrames;
          this.readIdx = (this.readIdx + skip) % this.cap;
          this.count -= skip;
        }
        return;
      }
      if (msg.type === 'pcm' && msg.left) {
        const l = msg.left;
        const r = msg.right || msg.left;
        const len = l.length;
        if (len === 0) return;

        // Bound queue latency tightly
        if (this.count + len > this.maxLatencyFrames) {
          const targetKeep = this.prebufferFrames;
          const discard = Math.max(0, (this.count + len) - targetKeep);
          if (discard >= this.count) {
            this.readIdx = 0;
            this.writeIdx = 0;
            this.count = 0;
          } else {
            this.readIdx = (this.readIdx + discard) % this.cap;
            this.count -= discard;
          }
        }

        const cap = this.cap;
        const ringL = this.ringL;
        const ringR = this.ringR;
        let wi = this.writeIdx;
        for (let i = 0; i < len; i++) {
          ringL[wi] = l[i];
          ringR[wi] = r[i];
          wi++;
          if (wi === cap) wi = 0;
        }
        this.writeIdx = wi;
        this.count = Math.min(cap, this.count + len);
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : null;
    const n = outL.length;

    if (!this.primed) {
      if (this.count >= this.prebufferFrames) {
        this.primed = true;
        this.fadeSamples = 64;
      } else {
        outL.fill(0);
        if (outR) outR.fill(0);
        return true;
      }
    }

    if (this.count < n) {
      outL.fill(0);
      if (outR) outR.fill(0);
      this.primed = false;
      this.fadeSamples = 0;
      return true;
    }

    const cap = this.cap;
    const ringL = this.ringL;
    const ringR = this.ringR;
    let ri = this.readIdx;
    for (let i = 0; i < n; i++) {
      let gain = 1.0;
      if (this.fadeSamples > 0) {
        gain = (65 - this.fadeSamples) / 64;
        this.fadeSamples--;
      }
      outL[i] = ringL[ri] * gain;
      if (outR) outR[i] = ringR[ri] * gain;
      ri++;
      if (ri === cap) ri = 0;
    }
    this.readIdx = ri;
    this.count -= n;
    return true;
  }
}

registerProcessor('driverhub-mirror-pcm', DriverHubMirrorPcmProcessor);
`;

export class MirrorAudioPlayer {
  constructor() {
    this.ctx = null;
    this.gainNode = null;
    this.workletNode = null;
    this.decoder = null;
    this.muted = false;
    this.sampleRate = 48000;
    this.channels = 2;
    this.initPromise = null;
    this.destroyed = false;
    this.lastConfig = null;
  }

  async _ensureAudioGraph(sampleRate = 48000) {
    if (this.destroyed || typeof window === 'undefined') return false;
    const targetRate = Number(sampleRate) > 0 ? Number(sampleRate) : 48000;

    if (this.ctx && this.ctx.sampleRate !== targetRate) {
      await this._teardownAudioGraph();
    }

    if (this.workletNode && this.ctx && this.ctx.state !== 'closed') {
      if (this.ctx.state === 'suspended') {
        try { await this.ctx.resume(); } catch {}
      }
      return true;
    }

    if (this.initPromise) {
      return await this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx || !AudioCtx.prototype?.constructor) return false;
        const ctx = new AudioCtx({ sampleRate: targetRate, latencyHint: 'playback' });
        const gain = ctx.createGain();
        gain.gain.value = this.muted ? 0 : 1;
        gain.connect(ctx.destination);

        if (!ctx.audioWorklet) {
          await ctx.close().catch(() => {});
          return false;
        }

        const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        try {
          await ctx.audioWorklet.addModule(blobUrl);
        } finally {
          URL.revokeObjectURL(blobUrl);
        }

        if (this.destroyed) {
          await ctx.close().catch(() => {});
          return false;
        }

        const node = new AudioWorkletNode(ctx, 'driverhub-mirror-pcm', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2]
        });
        node.connect(gain);

        if (ctx.state === 'suspended') {
          try { await ctx.resume(); } catch {}
        }

        this.ctx = ctx;
        this.gainNode = gain;
        this.workletNode = node;
        return true;
      } catch (err) {
        console.warn('MirrorAudioPlayer init warning:', err?.message || err);
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return await this.initPromise;
  }

  _configureDecoder(config) {
    if (this.destroyed || typeof window.AudioDecoder === 'undefined' || !config?.description) {
      return;
    }
    try {
      if (this.decoder && this.decoder.state !== 'closed') {
        this.decoder.close();
      }
    } catch {}
    this.decoder = null;

    const sampleRate = Number(config.sampleRate) || 48000;
    const numberOfChannels = Number(config.numberOfChannels) || 2;
    const desc = config.description instanceof Uint8Array
      ? config.description
      : new Uint8Array(config.description);

    const dec = new window.AudioDecoder({
      output: (audioData) => {
        try {
          if (this.destroyed || !this.workletNode || this.muted) return;
          const frames = audioData.numberOfFrames;
          const chCount = audioData.numberOfChannels;
          if (!frames || !chCount) return;

          const left = new Float32Array(frames);
          audioData.copyTo(left, { planeIndex: 0, format: 'f32-planar' });

          let right = left;
          if (chCount > 1) {
            right = new Float32Array(frames);
            audioData.copyTo(right, { planeIndex: 1, format: 'f32-planar' });
          }

          const transfer = right === left ? [left.buffer] : [left.buffer, right.buffer];
          this.workletNode.port.postMessage({ type: 'pcm', left, right }, transfer);
        } catch {
          // Ignore single audio frame errors silently so video stream stays untouched
        } finally {
          audioData.close();
        }
      },
      error: (err) => {
        console.warn('AudioDecoder warning:', err?.message || err);
      }
    });

    dec.configure({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      description: desc
    });
    this.decoder = dec;
  }

  async configure(meta) {
    if (this.destroyed || !meta?.description) return;
    this.sampleRate = Number(meta.sampleRate) || 48000;
    this.channels = Number(meta.numberOfChannels) || 2;
    this.lastConfig = meta;
    const ok = await this._ensureAudioGraph(this.sampleRate);
    if (ok) {
      this._configureDecoder(meta);
    }
  }

  decodeChunk(packet) {
    if (this.destroyed || this.muted || !packet?.data) return;
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.decoder || this.decoder.state !== 'configured') {
      if (this.lastConfig) {
        this._configureDecoder(this.lastConfig);
      }
      if (!this.decoder || this.decoder.state !== 'configured') return;
    }
    if (this.decoder.decodeQueueSize > 20) {
      return;
    }
    const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);
    if (bytes.length === 0) return;

    try {
      const chunk = new window.EncodedAudioChunk({
        type: 'key',
        timestamp: Number(packet.ptsUs) || 0,
        data: bytes
      });
      this.decoder.decode(chunk);
    } catch {
      if (this.lastConfig) {
        this._configureDecoder(this.lastConfig);
      }
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.gainNode && this.ctx && this.ctx.state !== 'closed') {
      try {
        this.gainNode.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.015);
      } catch {}
    }
    if (this.muted && this.workletNode) {
      try { this.workletNode.port.postMessage({ type: 'reset' }); } catch {}
    }
  }

  trimLatency() {
    if (this.workletNode) {
      try { this.workletNode.port.postMessage({ type: 'trim' }); } catch {}
    }
  }

  reset() {
    if (this.workletNode) {
      try { this.workletNode.port.postMessage({ type: 'reset' }); } catch {}
    }
    try {
      if (this.decoder && this.decoder.state !== 'closed') {
        this.decoder.close();
      }
    } catch {}
    this.decoder = null;
    this.lastConfig = null;
  }

  async _teardownAudioGraph() {
    try { this.workletNode?.disconnect(); } catch {}
    try { this.gainNode?.disconnect(); } catch {}
    this.workletNode = null;
    this.gainNode = null;
    if (this.ctx && this.ctx.state !== 'closed') {
      try { await this.ctx.close(); } catch {}
    }
    this.ctx = null;
  }

  destroy() {
    this.destroyed = true;
    this.reset();
    void this._teardownAudioGraph();
  }
}
