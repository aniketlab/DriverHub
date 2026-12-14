/**
 * WebCodecs OffscreenCanvas H.264 video compositor for continuous single-MP4
 * recordings across phone rotations (Portrait <-> Landscape without splitting).
 */

function toEvenDim(n, min = 2, max = 2560) {
  const clamped = Math.max(min, Math.min(max, Math.round(Number(n) || min)));
  return Math.max(2, clamped - (clamped % 2));
}

export function computeComposedCanvasConfig(srcW, srcH, framingMode = 'match', preset = 'hd') {
  const bitrate = preset === 'fast'
    ? 4_500_000
    : preset === 'original'
      ? 14_000_000
      : 8_500_000;

  if (framingMode === '16:9') {
    return preset === 'fast'
      ? { width: 1280, height: 720, bitrate }
      : { width: 1920, height: 1080, bitrate };
  }

  const w = Number(srcW) || 720;
  const h = Number(srcH) || 1600;
  const cap = preset === 'fast' ? 1024 : preset === 'original' ? 2160 : 1440;
  const maxSide = Math.max(w, h);
  if (maxSide > cap) {
    const scale = cap / maxSide;
    return {
      width: toEvenDim(w * scale),
      height: toEvenDim(h * scale),
      bitrate
    };
  }
  return {
    width: toEvenDim(w),
    height: toEvenDim(h),
    bitrate
  };
}

export class MirrorComposedRecorder {
  constructor(options = {}) {
    this.onChunk = typeof options.onChunk === 'function' ? options.onChunk : null;
    this.onError = typeof options.onError === 'function' ? options.onError : null;

    this.width = 0;
    this.height = 0;
    this.bitrate = 8_500_000;
    this.canvas = null;
    this.ctx = null;
    this.encoder = null;

    this.active = false;
    this.paused = false;
    this.stopping = false;
    this.frameCount = 0;
    this.lastTsUs = -1;
    this.lastSrcOrientation = null;
    this.forceNextKey = true;
    this.hasEncodedAnyFrame = false;
    this.lastKnownPtsUs = 0;
    this.lastSrcCanvas = null;
    this.mirrorFlip = false;

    this.warmTimer = null;
    this.pendingSends = new Set();
  }

  async _createEncoderConfig(width, height, bitrate) {
    if (typeof window === 'undefined' || typeof window.VideoEncoder === 'undefined') {
      throw new Error('Hardware VideoEncoder is unavailable on this runtime.');
    }
    const codecs = ['avc1.64002A', 'avc1.4D4028', 'avc1.42E01F'];
    const hwModes = ['prefer-hardware', 'no-preference'];

    for (const hw of hwModes) {
      for (const codec of codecs) {
        const cfg = {
          codec,
          width,
          height,
          bitrate,
          framerate: 60,
          hardwareAcceleration: hw,
          latencyMode: 'realtime',
          avc: { format: 'avc' }
        };
        try {
          const sup = await window.VideoEncoder.isConfigSupported(cfg);
          if (sup?.supported) return cfg;
        } catch {}
      }
    }
    throw new Error('No H.264 encoder configuration is supported at this resolution.');
  }

  async start({ width, height, bitrate, previewCanvas = null, initialPtsUs = 0, mirrorFlip = false }) {
    if (this.active) return;

    this.width = toEvenDim(width);
    this.height = toEvenDim(height);
    this.bitrate = Number(bitrate) || 8_500_000;
    this.lastSrcCanvas = previewCanvas || null;
    this.mirrorFlip = Boolean(mirrorFlip);
    this.lastKnownPtsUs = Math.max(0, Number(initialPtsUs) || 0);
    this.frameCount = 0;
    this.lastTsUs = -1;
    this.lastSrcOrientation = null;
    this.forceNextKey = true;
    this.hasEncodedAnyFrame = false;
    this.paused = false;
    this.stopping = false;

    const cfg = await this._createEncoderConfig(this.width, this.height, this.bitrate);
    const canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(this.width, this.height)
      : Object.assign(document.createElement('canvas'), { width: this.width, height: this.height });
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }
    this.canvas = canvas;
    this.ctx = ctx;

    const enc = new window.VideoEncoder({
      output: (chunk, meta) => {
        if (!this.onChunk) return;
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const avcConfig = meta?.decoderConfig?.description
          ? new Uint8Array(meta.decoderConfig.description)
          : null;
        const promise = Promise.resolve(this.onChunk({
          data,
          isKey: chunk.type === 'key',
          ptsUs: chunk.timestamp,
          avcConfig,
          width: this.width,
          height: this.height
        })).catch((err) => {
          this.onError?.(err);
        });
        this.pendingSends.add(promise);
        promise.finally(() => this.pendingSends.delete(promise));
      },
      error: (err) => {
        this.onError?.(err);
      }
    });
    enc.configure(cfg);
    this.encoder = enc;
    this.active = true;

    this._armWarmStart();
  }

  _clearWarmStart() {
    if (this.warmTimer) {
      clearTimeout(this.warmTimer);
      this.warmTimer = null;
    }
  }

  _armWarmStart() {
    this._clearWarmStart();
    this.warmTimer = setTimeout(() => {
      this.warmTimer = null;
      if (!this.active || this.paused || this.stopping || this.hasEncodedAnyFrame) return;
      if (this.lastSrcCanvas && this.lastSrcCanvas.width > 0 && this.lastSrcCanvas.height > 0) {
        this._encodeSource(this.lastSrcCanvas, this.lastSrcCanvas.width, this.lastSrcCanvas.height, this.lastKnownPtsUs, true);
      }
    }, 220);
  }

  _encodeSource(source, srcW, srcH, rawPtsUs, forceKey = false) {
    if (!this.active || !this.encoder || this.encoder.state !== 'configured' || !this.ctx || !this.canvas) {
      return;
    }
    if (!srcW || !srcH) return;

    const orient = srcW > srcH ? 'L' : 'P';
    const rotated = Boolean(this.lastSrcOrientation && this.lastSrcOrientation !== orient);
    this.lastSrcOrientation = orient;

    const key = Boolean(forceKey || this.forceNextKey || rotated || (this.frameCount % 90 === 0));
    if (!key && this.encoder.encodeQueueSize > 8) {
      // Backpressure guard for low-end CPUs: skip non-key frame cleanly before encoding
      return;
    }

    const W = this.width;
    const H = this.height;
    const scale = Math.min(W / srcW, H / srcH);
    const dw = Math.max(1, Math.round(srcW * scale));
    const dh = Math.max(1, Math.round(srcH * scale));
    const dx = Math.round((W - dw) / 2);
    const dy = Math.round((H - dh) / 2);

    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, W, H);
    if (this.mirrorFlip) {
      this.ctx.save();
      this.ctx.translate(W, 0);
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(source, dx, dy, dw, dh);
      this.ctx.restore();
    } else {
      this.ctx.drawImage(source, dx, dy, dw, dh);
    }

    let ts = Math.max(0, Math.round(Number(rawPtsUs) || 0));
    if (this.lastTsUs >= 0) {
      ts = Math.max(this.lastTsUs + 1000, ts);
    }
    this.lastTsUs = ts;
    this.lastKnownPtsUs = ts;

    let vf = null;
    try {
      vf = new window.VideoFrame(this.canvas, { timestamp: ts });
      this.encoder.encode(vf, { keyFrame: key });
      this.forceNextKey = false;
      this.hasEncodedAnyFrame = true;
      this.frameCount += 1;
    } catch (err) {
      this.onError?.(err);
    } finally {
      if (vf) {
        try { vf.close(); } catch {}
      }
    }
  }

  onDecodedFrame(videoFrame, previewCanvas = null) {
    if (previewCanvas) this.lastSrcCanvas = previewCanvas;
    if (!videoFrame) return;
    const rawPts = Number(videoFrame.timestamp) || 0;
    if (rawPts > 0) this.lastKnownPtsUs = rawPts;

    if (!this.active || this.paused || this.stopping) return;
    this._clearWarmStart();
    const fw = videoFrame.displayWidth || videoFrame.codedWidth || 0;
    const fh = videoFrame.displayHeight || videoFrame.codedHeight || 0;
    this._encodeSource(videoFrame, fw, fh, rawPts, false);
  }

  pause() {
    this._clearWarmStart();
    this.paused = true;
  }

  resume() {
    if (!this.active) return;
    this.paused = false;
    this.forceNextKey = true;
    if (!this.hasEncodedAnyFrame && this.lastSrcCanvas) {
      this._armWarmStart();
    }
  }

  async stop() {
    this._clearWarmStart();
    if (!this.active && !this.encoder) return;

    this.stopping = true;
    this.paused = false;

    // Guarantee at least one frame if stopped instantaneously on a static screen
    if (!this.hasEncodedAnyFrame && this.lastSrcCanvas && this.lastSrcCanvas.width > 0) {
      this._encodeSource(this.lastSrcCanvas, this.lastSrcCanvas.width, this.lastSrcCanvas.height, this.lastKnownPtsUs, true);
    }

    this.active = false;
    const enc = this.encoder;
    this.encoder = null;

    if (enc && enc.state === 'configured') {
      try {
        await enc.flush();
      } catch {}
    }
    if (enc && enc.state !== 'closed') {
      try {
        enc.close();
      } catch {}
    }

    if (this.pendingSends.size > 0) {
      await Promise.allSettled(Array.from(this.pendingSends));
      this.pendingSends.clear();
    }

    this.canvas = null;
    this.ctx = null;
    this.stopping = false;
  }
}
