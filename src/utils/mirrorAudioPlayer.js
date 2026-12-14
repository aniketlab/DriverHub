/**
 * Real-time low-latency WebCodecs AAC + AudioWorklet phone audio player.
 * Uses a tight, transport-aware adaptive jitter buffer on Chromium's dedicated
 * audio thread with continuous drift trimming and zero-click micro-fades.
 */

const WORKLET_CODE = `
class DriverHubMirrorPcmProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const cap = 48000;
    this.cap = cap;
    this.ringL = new Float32Array(cap);
    this.ringR = new Float32Array(cap);
    this.readIdx = 0;
    this.writeIdx = 0;
    this.count = 0;
    this.primed = false;
    this.fadeSamples = 0;
    this.overTargetStreak = 0;
    this.cleanBlocks = 0;
    this.underruns = 0;
    this.stepFrames = Math.round(sampleRate * 0.008);
    this.decayStepFrames = Math.round(sampleRate * 0.004);
    this._applyProfile(options?.processorOptions?.transport || 'usb');

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (msg.type === 'reset') {
        this.readIdx = 0;
        this.writeIdx = 0;
        this.count = 0;
        this.primed = false;
        this.fadeSamples = 0;
        this.overTargetStreak = 0;
        this.cleanBlocks = 0;
        this.underruns = 0;
        this.prebufferFrames = this.basePrebufferFrames;
        this._syncTargets();
        return;
      }
      if (msg.type === 'profile') {
        this._applyProfile(msg.transport || 'usb');
        return;
      }
      if (msg.type === 'trim') {
        if (this.count > this.trimTargetFrames) {
          this._trimTo(this.trimTargetFrames);
        }
        return;
      }
      if (msg.type === 'query-stats') {
        this.port.postMessage({
          type: 'stats',
          sampleRate,
          queuedFrames: this.count,
          queuedMs: Math.round((this.count / sampleRate) * 10000) / 10,
          prebufferMs: Math.round((this.prebufferFrames / sampleRate) * 10000) / 10,
          maxMs: Math.round((this.maxLatencyFrames / sampleRate) * 10000) / 10,
          underruns: this.underruns,
          primed: this.primed
        });
        return;
      }
      if (msg.type === 'pcm' && msg.left) {
        const l = msg.left;
        const r = msg.right || msg.left;
        const len = l.length;
        if (len === 0) return;

        // Enforce strict upper latency ceiling immediately
        if (this.count + len > this.maxLatencyFrames) {
          const keepTarget = Math.max(0, this.trimTargetFrames - len);
          this._trimTo(keepTarget);
          this.overTargetStreak = 0;
        } else if (this.primed && this.count > this.softCapFrames) {
          // Gently correct persistent clock drift (~48000.8 Hz vs 48000 Hz)
          this.overTargetStreak++;
          if (this.overTargetStreak >= this.softHoldChunks) {
            this._trimTo(this.trimTargetFrames);
            this.overTargetStreak = 0;
          }
        } else {
          this.overTargetStreak = 0;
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

  _applyProfile(transport) {
    const isWifi = transport === 'wifi';
    this.basePrebufferFrames = Math.round(sampleRate * (isWifi ? 0.048 : 0.026));
    this.maxPrebufferFrames = Math.round(sampleRate * (isWifi ? 0.088 : 0.056));
    this.maxLatencyFrames = Math.round(sampleRate * (isWifi ? 0.130 : 0.068));
    this.trimLeadFrames = Math.round(sampleRate * (isWifi ? 0.010 : 0.006));
    this.softMarginFrames = Math.round(sampleRate * (isWifi ? 0.024 : 0.014));
    this.softHoldChunks = isWifi ? 22 : 18;
    this.prebufferFrames = Math.max(this.basePrebufferFrames, Math.min(this.maxPrebufferFrames, this.prebufferFrames || this.basePrebufferFrames));
    this._syncTargets();
    if (this.count > this.maxLatencyFrames) {
      this._trimTo(this.trimTargetFrames);
    }
  }

  _syncTargets() {
    this.trimTargetFrames = Math.min(this.maxLatencyFrames - this.stepFrames, this.prebufferFrames + this.trimLeadFrames);
    this.softCapFrames = Math.min(this.maxLatencyFrames, this.trimTargetFrames + this.softMarginFrames);
  }

  _trimTo(targetKeep) {
    const keep = Math.max(0, targetKeep);
    const discard = this.count - keep;
    if (discard <= 0) return;
    if (discard >= this.count) {
      this.readIdx = 0;
      this.writeIdx = 0;
      this.count = 0;
    } else {
      this.readIdx = (this.readIdx + discard) % this.cap;
      this.count -= discard;
    }
    this.fadeSamples = 48;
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
        this.fadeSamples = 48;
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
      this.cleanBlocks = 0;
      this.overTargetStreak = 0;
      this.underruns++;
      if (this.prebufferFrames < this.maxPrebufferFrames) {
        this.prebufferFrames = Math.min(this.maxPrebufferFrames, this.prebufferFrames + this.stepFrames);
        this._syncTargets();
      }
      return true;
    }

    this.cleanBlocks++;
    if (this.cleanBlocks >= 2250 && this.prebufferFrames > this.basePrebufferFrames) {
      this.cleanBlocks = 0;
      this.prebufferFrames = Math.max(this.basePrebufferFrames, this.prebufferFrames - this.decayStepFrames);
      this._syncTargets();
    }

    const cap = this.cap;
    const ringL = this.ringL;
    const ringR = this.ringR;
    let ri = this.readIdx;
    for (let i = 0; i < n; i++) {
      let gain = 1.0;
      if (this.fadeSamples > 0) {
        gain = (49 - this.fadeSamples) / 48;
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
    this.transport = 'usb';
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
        const ctx = new AudioCtx({ sampleRate: targetRate, latencyHint: 'interactive' });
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
          outputChannelCount: [2],
          processorOptions: { transport: this.transport }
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

  setTransport(transport) {
    const next = transport === 'wifi' ? 'wifi' : 'usb';
    if (this.transport === next) return;
    this.transport = next;
    if (this.workletNode) {
      try { this.workletNode.port.postMessage({ type: 'profile', transport: next }); } catch {}
    }
  }

  getStats() {
    if (!this.workletNode) {
      return Promise.resolve({
        baseLatencyMs: this.ctx ? +(this.ctx.baseLatency * 1000).toFixed(1) : null,
        outputLatencyMs: this.ctx ? +((this.ctx.outputLatency || 0) * 1000).toFixed(1) : null,
        queuedMs: 0,
        underruns: 0
      });
    }
    return new Promise((resolve) => {
      let settled = false;
      const onMsg = (e) => {
        if (e.data?.type !== 'stats' || settled) return;
        settled = true;
        clearTimeout(timer);
        this.workletNode?.port?.removeEventListener?.('message', onMsg);
        resolve({
          ...e.data,
          baseLatencyMs: this.ctx ? +(this.ctx.baseLatency * 1000).toFixed(1) : null,
          outputLatencyMs: this.ctx ? +((this.ctx.outputLatency || 0) * 1000).toFixed(1) : null
        });
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.workletNode?.port?.removeEventListener?.('message', onMsg);
        resolve({ timedOut: true });
      }, 400);
      this.workletNode.port.addEventListener('message', onMsg);
      this.workletNode.port.start?.();
      this.workletNode.port.postMessage({ type: 'query-stats' });
    });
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
    if (this.decoder.decodeQueueSize > 6) {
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
        this.gainNode.gain.setTargetAtTime(this.muted ? 0 : 1, this.ctx.currentTime, 0.008);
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
