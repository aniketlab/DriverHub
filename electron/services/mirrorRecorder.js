import fs from 'fs';
import path from 'path';
import { Muxer, StreamTarget } from 'mp4-muxer';

const AAC_SAMPLE_RATES = [
  96000, 88200, 64000, 48000,
  44100, 32000, 24000, 22050,
  16000, 12000, 11025, 8000, 7350
];

function makeTimestampStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('-') + '_' + [
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join('-');
}

/**
 * Split an H.264 Annex-B byte buffer (3-byte or 4-byte start codes) into raw NAL units.
 */
export function parseAnnexBNalus(bytes) {
  if (!bytes || bytes.length < 4) return [];
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const startPositions = [];

  for (let i = 0; i < data.length - 3; ) {
    if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1) {
      startPositions.push(i + 3);
      i += 3;
      continue;
    }
    if (i < data.length - 4 && data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1) {
      startPositions.push(i + 4);
      i += 4;
      continue;
    }
    i += 1;
  }

  if (startPositions.length === 0) return [];

  const nalus = [];
  for (let idx = 0; idx < startPositions.length; idx++) {
    const start = startPositions[idx];
    let end = idx + 1 < startPositions.length ? startPositions[idx + 1] : data.length;
    if (idx + 1 < startPositions.length) {
      // Trim trailing 3-byte or 4-byte start code belonging to the next NALU
      if (end >= 4 && data[end - 1] === 1 && data[end - 2] === 0 && data[end - 3] === 0 && data[end - 4] === 0) {
        end -= 4;
      } else if (end >= 3 && data[end - 1] === 1 && data[end - 2] === 0 && data[end - 3] === 0) {
        end -= 3;
      }
    }
    if (end > start) {
      nalus.push(data.subarray(start, end));
    }
  }
  return nalus;
}

/**
 * Construct an ISO/IEC 14496-15 AVCDecoderConfigurationRecord (avcC box payload) from Annex-B SPS/PPS NALUs.
 */
export function buildAvccDescriptionFromNalus(nalus) {
  if (!Array.isArray(nalus) || nalus.length === 0) return null;
  const spsList = [];
  const ppsList = [];

  for (const nalu of nalus) {
    if (!nalu || nalu.length === 0) continue;
    const nalType = nalu[0] & 0x1f;
    if (nalType === 7 && nalu.length >= 4) spsList.push(nalu);
    else if (nalType === 8) ppsList.push(nalu);
  }

  if (spsList.length === 0 || ppsList.length === 0) return null;

  const sps0 = spsList[0];
  const numSps = Math.min(31, spsList.length);
  const numPps = Math.min(255, ppsList.length);

  let totalLen = 7;
  for (let i = 0; i < numSps; i++) totalLen += 2 + spsList[i].length;
  for (let i = 0; i < numPps; i++) totalLen += 2 + ppsList[i].length;

  const avcc = new Uint8Array(totalLen);
  avcc[0] = 1; // configurationVersion
  avcc[1] = sps0[1]; // AVCProfileIndication
  avcc[2] = sps0[2]; // profile_compatibility
  avcc[3] = sps0[3]; // AVCLevelIndication
  avcc[4] = 0xff; // 6 bits reserved (1s) + lengthSizeMinusOne (3 => 4-byte NALU length prefix)
  avcc[5] = 0xe0 | numSps;

  let offset = 6;
  for (let i = 0; i < numSps; i++) {
    const s = spsList[i];
    avcc[offset++] = (s.length >> 8) & 0xff;
    avcc[offset++] = s.length & 0xff;
    avcc.set(s, offset);
    offset += s.length;
  }

  avcc[offset++] = numPps;
  for (let i = 0; i < numPps; i++) {
    const p = ppsList[i];
    avcc[offset++] = (p.length >> 8) & 0xff;
    avcc[offset++] = p.length & 0xff;
    avcc.set(p, offset);
    offset += p.length;
  }

  return avcc;
}

export function buildAvccDescriptionFromAnnexB(annexBBytes) {
  return buildAvccDescriptionFromNalus(parseAnnexBNalus(annexBBytes));
}

/**
 * Convert an H.264 Annex-B video frame into length-prefixed AVCC sample bytes for MP4 `mdat`.
 * Returns inline `avcC` if SPS/PPS accompanied the keyframe and strips non-VCL parameter NALUs.
 */
export function convertAnnexBToAvccPacket(annexBBytes) {
  const nalus = parseAnnexBNalus(annexBBytes);
  if (nalus.length === 0) {
    return { data: null, hasKeyFrame: false, hasSlice: false, inlineAvcConfig: null };
  }

  const inlineAvcConfig = buildAvccDescriptionFromNalus(nalus);
  const sampleNalus = [];
  let hasKeyFrame = false;
  let hasSlice = false;
  let totalBytes = 0;

  for (const nalu of nalus) {
    const nalType = nalu[0] & 0x1f;
    // Strip parameter sets & delimiters from mdat sample payload
    if (nalType === 7 || nalType === 8 || nalType === 9 || nalType === 10 || nalType === 11 || nalType === 12) {
      continue;
    }
    if (nalType === 5) {
      hasKeyFrame = true;
      hasSlice = true;
    } else if (nalType >= 1 && nalType <= 4) {
      hasSlice = true;
    }
    sampleNalus.push(nalu);
    totalBytes += 4 + nalu.length;
  }

  if (!hasSlice || sampleNalus.length === 0) {
    return { data: null, hasKeyFrame: false, hasSlice: false, inlineAvcConfig };
  }

  const avccSample = new Uint8Array(totalBytes);
  let offset = 0;
  for (const nalu of sampleNalus) {
    const len = nalu.length;
    avccSample[offset] = (len >>> 24) & 0xff;
    avccSample[offset + 1] = (len >>> 16) & 0xff;
    avccSample[offset + 2] = (len >>> 8) & 0xff;
    avccSample[offset + 3] = len & 0xff;
    avccSample.set(nalu, offset + 4);
    offset += 4 + len;
  }

  return {
    data: avccSample,
    hasKeyFrame,
    hasSlice,
    inlineAvcConfig
  };
}

/**
 * Parse ISO/IEC 14496-3 AudioSpecificConfig header (2+ bytes) into sampleRate + numberOfChannels.
 */
export function parseAudioSpecificConfig(ascBytes) {
  if (!ascBytes || ascBytes.length < 2) {
    return { sampleRate: 48000, numberOfChannels: 2, objectType: 2 };
  }
  const bytes = ascBytes instanceof Uint8Array ? ascBytes : new Uint8Array(ascBytes);
  const objectType = (bytes[0] >> 3) & 0x1f;
  const freqIndex = ((bytes[0] & 0x07) << 1) | ((bytes[1] >> 7) & 0x01);
  let sampleRate = 48000;
  let channelConfig = (bytes[1] >> 3) & 0x0f;

  if (freqIndex === 15 && bytes.length >= 5) {
    sampleRate = ((bytes[1] & 0x7f) << 17) | (bytes[2] << 9) | (bytes[3] << 1) | ((bytes[4] >> 7) & 0x01);
    channelConfig = (bytes[4] >> 3) & 0x0f;
  } else if (freqIndex >= 0 && freqIndex < AAC_SAMPLE_RATES.length) {
    sampleRate = AAC_SAMPLE_RATES[freqIndex];
  }

  const numberOfChannels = channelConfig === 7
    ? 8
    : (channelConfig >= 1 && channelConfig <= 6 ? channelConfig : 2);

  return {
    objectType: objectType || 2,
    sampleRate: sampleRate > 0 ? sampleRate : 48000,
    numberOfChannels
  };
}

/**
 * Streaming zero-reencode MP4 recorder writing H.264 + optional AAC straight to disk via `StreamTarget`.
 */
export class MirrorMp4Recorder {
  constructor(options = {}) {
    this.outputDir = options.outputDir;
    this.includeAudio = options.includeAudio !== false;
    this.composedMode = Boolean(options.composedMode);
    this.onStateChanged = typeof options.onStateChanged === 'function' ? options.onStateChanged : null;
    this.onSplitSegment = typeof options.onSplitSegment === 'function' ? options.onSplitSegment : null;

    this.state = 'idle'; // 'idle' | 'waiting_keyframe' | 'recording' | 'paused' | 'finalizing'
    this.baseStamp = makeTimestampStamp();
    this.segmentIndex = 1;
    this.savedFiles = [];

    this.muxer = null;
    this.fd = null;
    this.currentFilePath = null;
    this.bytesWritten = 0;

    this.width = Number(options.width) || 0;
    this.height = Number(options.height) || 0;
    this.avcConfig = options.avcConfig ? new Uint8Array(options.avcConfig) : null;
    this.cachedGop = Array.isArray(options.cachedGop) ? options.cachedGop : [];

    this.audioAvailable = Boolean(options.audioAvailable && options.audioConfig);
    this.audioConfig = options.audioConfig ? new Uint8Array(options.audioConfig) : null;
    this.audioMeta = options.audioMeta || (this.audioConfig ? parseAudioSpecificConfig(this.audioConfig) : { sampleRate: 48000, numberOfChannels: 2 });
    this.trackHasAudio = false;
    this.sentVideoMeta = false;
    this.sentAudioMeta = false;

    this.segmentVideoFrames = 0;
    this.segmentAudioFrames = 0;
    this.totalVideoFrames = 0;
    this.totalAudioFrames = 0;

    this.activeSegmentStartWallMs = 0;
    this.accumulatedActiveMs = 0;
    this.sessionStartedAtMs = 0;

    this.timelineOriginPtsUs = null;
    this.timelineBaseOffsetUs = 0;
    this.segmentClockAnchorWallMs = 0;
    this.ptsDriftCalibrationUs = null;

    this.lastVideoNormTsUs = -1000;
    this.lastAudioNormTsUs = -1000;
    this.pendingVideo = null;
    this.pendingAudio = null;
    this.preAudioQueue = [];

    this.warmStartTimer = null;
    this.lastEmitTsMs = 0;
  }

  _buildSegmentPath(index) {
    const suffix = index > 1 ? `-part${index}` : '';
    return path.join(this.outputDir, `driverhub-rec-${this.baseStamp}${suffix}.mp4`);
  }

  getElapsedMs() {
    if (this.state === 'idle') return 0;
    const runningSlice = (this.state === 'recording' && this.activeSegmentStartWallMs > 0)
      ? Math.max(0, Date.now() - this.activeSegmentStartWallMs)
      : 0;
    return this.accumulatedActiveMs + runningSlice;
  }

  getPublicState() {
    const elapsedMs = this.getElapsedMs();
    const secs = elapsedMs / 1000;
    const approxFps = secs >= 0.5 && this.totalVideoFrames > 0
      ? Math.min(120, Math.max(1, Math.round(this.totalVideoFrames / secs)))
      : 0;
    return {
      active: this.state !== 'idle',
      state: this.state,
      paused: this.state === 'paused',
      includeAudio: this.includeAudio,
      hasAudio: Boolean(this.trackHasAudio || (this.includeAudio && this.audioAvailable)),
      filePath: this.currentFilePath,
      savedFiles: [...this.savedFiles],
      segmentIndex: this.segmentIndex,
      width: this.width,
      height: this.height,
      bytesWritten: this.bytesWritten,
      elapsedMs,
      videoFrames: this.totalVideoFrames,
      audioFrames: this.totalAudioFrames,
      approxFps
    };
  }

  _emitState(force = false) {
    if (!this.onStateChanged) return;
    const now = Date.now();
    if (!force && now - this.lastEmitTsMs < 350) return;
    this.lastEmitTsMs = now;
    this.onStateChanged(this.getPublicState());
  }

  _clearWarmStartTimer() {
    if (this.warmStartTimer) {
      clearTimeout(this.warmStartTimer);
      this.warmStartTimer = null;
    }
  }

  start() {
    if (this.state !== 'idle') return this.getPublicState();
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
    this.sessionStartedAtMs = Date.now();
    this.state = 'waiting_keyframe';
    this.segmentClockAnchorWallMs = Date.now();
    this.preAudioQueue = [];
    if (!this.composedMode) {
      this._armWarmStart();
    }
    this._emitState(true);
    return this.getPublicState();
  }

  _armWarmStart() {
    this._clearWarmStartTimer();
    this.warmStartTimer = setTimeout(() => {
      this.warmStartTimer = null;
      if (this.state !== 'waiting_keyframe') return;
      this._triggerWarmStartFromCache();
    }, 280);
    if (typeof this.warmStartTimer.unref === 'function') {
      this.warmStartTimer.unref();
    }
  }

  _openSegmentMuxer() {
    if (!this.avcConfig || !this.width || !this.height) {
      return false;
    }
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }

    const filePath = this._buildSegmentPath(this.segmentIndex);
    const fd = fs.openSync(filePath, 'w+');
    this.fd = fd;
    this.currentFilePath = filePath;
    this.bytesWritten = 0;
    this.sentVideoMeta = false;
    this.sentAudioMeta = false;
    this.segmentVideoFrames = 0;
    this.segmentAudioFrames = 0;
    this.pendingVideo = null;
    this.pendingAudio = null;
    this.lastVideoNormTsUs = -1000;
    this.lastAudioNormTsUs = -1000;
    this.ptsDriftCalibrationUs = null;

    this.trackHasAudio = Boolean(this.includeAudio && this.audioAvailable && this.audioConfig);

    const target = new StreamTarget({
      chunked: false,
      onData: (chunk, position) => {
        if (this.fd === null) return;
        const pos = typeof position === 'number' ? position : 0;
        fs.writeSync(this.fd, chunk, 0, chunk.length, pos);
        this.bytesWritten = Math.max(this.bytesWritten, pos + chunk.length);
      }
    });

    const muxOpts = {
      target,
      fastStart: false,
      firstTimestampBehavior: 'strict',
      video: {
        codec: 'avc',
        width: this.width,
        height: this.height
      }
    };
    if (this.trackHasAudio) {
      muxOpts.audio = {
        codec: 'aac',
        numberOfChannels: this.audioMeta.numberOfChannels || 2,
        sampleRate: this.audioMeta.sampleRate || 48000
      };
    }

    this.muxer = new Muxer(muxOpts);
    return true;
  }

  _commitPendingVideo(nextNormTsUs = null) {
    if (!this.pendingVideo || !this.muxer) return;
    const item = this.pendingVideo;
    this.pendingVideo = null;
    let dur = 16667;
    if (typeof nextNormTsUs === 'number') {
      dur = Math.max(1000, Math.min(60_000_000, nextNormTsUs - item.tsUs));
    } else if (this.lastAudioNormTsUs > item.tsUs + 25_000) {
      // Hold final static video frame right through the end of audio when recording ends on a still screen
      dur = Math.min(60_000_000, Math.max(16667, this.lastAudioNormTsUs - item.tsUs + 21333));
    }
    const meta = !this.sentVideoMeta && this.avcConfig
      ? { decoderConfig: { codec: 'avc1.42E01F', description: this.avcConfig } }
      : undefined;
    if (meta) this.sentVideoMeta = true;
    this.muxer.addVideoChunkRaw(item.data, item.isKey ? 'key' : 'delta', item.tsUs, dur, meta);
    this.segmentVideoFrames += 1;
    this.totalVideoFrames += 1;
  }

  _commitPendingAudio(nextNormTsUs = null) {
    if (!this.pendingAudio || !this.muxer || !this.trackHasAudio) return;
    const item = this.pendingAudio;
    this.pendingAudio = null;
    const fallbackDur = Math.round((1024 * 1_000_000) / (this.audioMeta.sampleRate || 48000));
    let dur = fallbackDur;
    if (typeof nextNormTsUs === 'number') {
      dur = Math.max(1000, Math.min(250_000, nextNormTsUs - item.tsUs));
    }
    const meta = !this.sentAudioMeta && this.audioConfig
      ? {
          decoderConfig: {
            codec: 'mp4a.40.2',
            sampleRate: this.audioMeta.sampleRate || 48000,
            numberOfChannels: this.audioMeta.numberOfChannels || 2,
            description: this.audioConfig
          }
        }
      : undefined;
    if (meta) this.sentAudioMeta = true;
    this.muxer.addAudioChunkRaw(item.data, 'key', item.tsUs, dur, meta);
    this.segmentAudioFrames += 1;
    this.totalAudioFrames += 1;
  }

  _enqueueVideoSample(avccBytes, isKey, normTsUs) {
    if (!this.muxer || !avccBytes || avccBytes.length === 0) return;
    let clampedTs = Math.max(0, Math.round(normTsUs));
    if (this.lastVideoNormTsUs >= 0) {
      clampedTs = Math.max(this.lastVideoNormTsUs + 1000, clampedTs);
    } else {
      clampedTs = 0;
    }
    if (this.pendingVideo) {
      this._commitPendingVideo(clampedTs);
    }
    this.lastVideoNormTsUs = clampedTs;
    this.pendingVideo = {
      data: avccBytes,
      isKey: Boolean(isKey),
      tsUs: clampedTs
    };
  }

  _enqueueAudioSample(aacBytes, normTsUs) {
    if (!this.muxer || !this.trackHasAudio || !aacBytes || aacBytes.length === 0) return;
    let clampedTs = Math.max(0, Math.round(normTsUs));
    if (this.lastAudioNormTsUs >= 0) {
      clampedTs = Math.max(this.lastAudioNormTsUs + 1000, clampedTs);
    } else {
      clampedTs = 0;
    }
    if (this.pendingAudio) {
      this._commitPendingAudio(clampedTs);
    }
    this.lastAudioNormTsUs = clampedTs;
    this.pendingAudio = {
      data: aacBytes,
      tsUs: clampedTs
    };
  }

  _triggerWarmStartFromCache() {
    if (this.state !== 'waiting_keyframe') return;
    if (!this.avcConfig || !this.width || !this.height || this.cachedGop.length === 0) {
      return;
    }

    const convertedGop = [];
    for (let i = 0; i < this.cachedGop.length; i++) {
      const f = this.cachedGop[i];
      if (!f || !f.data) continue;
      const conv = convertAnnexBToAvccPacket(f.data);
      if (conv.inlineAvcConfig) {
        this.avcConfig = conv.inlineAvcConfig;
      }
      if (!conv.data || !conv.hasSlice) continue;
      if (i === 0 && !conv.hasKeyFrame) break;
      convertedGop.push({ data: conv.data, isKey: conv.hasKeyFrame });
    }
    if (convertedGop.length === 0 || !convertedGop[0].isKey) {
      return;
    }

    if (!this._openSegmentMuxer()) return;

    const audioStartPtsUs = this.preAudioQueue.length > 0 ? this.preAudioQueue[0].ptsUs : null;
    this.timelineOriginPtsUs = audioStartPtsUs; // If null, first live video frame calibrates by wall clock
    this.state = 'recording';
    this.activeSegmentStartWallMs = Date.now();

    for (let i = 0; i < convertedGop.length; i++) {
      const tsUs = this.timelineBaseOffsetUs + i * 1000;
      this._enqueueVideoSample(convertedGop[i].data, convertedGop[i].isKey, tsUs);
    }

    if (audioStartPtsUs !== null) {
      for (const a of this.preAudioQueue) {
        this._enqueueAudioSample(a.data, this.timelineBaseOffsetUs + Math.max(0, a.ptsUs - audioStartPtsUs));
      }
    }
    this.preAudioQueue = [];
    this._emitState(true);
  }

  onStreamDimensions(width, height) {
    if (this.composedMode) return;
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    if (!w || !h) return;

    if ((this.state === 'recording' || this.state === 'paused') && this.muxer && (w !== this.width || h !== this.height) && this.width > 0 && this.height > 0) {
      const prevInfo = this._finalizeCurrentMuxer();
      if (prevInfo && prevInfo.filePath) {
        this.savedFiles.push(prevInfo);
      }
      this.width = w;
      this.height = h;
      this.segmentIndex += 1;
      this.timelineOriginPtsUs = null;
      this.timelineBaseOffsetUs = 0;
      this.preAudioQueue = [];
      this.cachedGop = [];
      if (this.state !== 'paused') {
        this.state = 'waiting_keyframe';
        this.segmentClockAnchorWallMs = Date.now();
        this._armWarmStart();
      }
      if (this.onSplitSegment && prevInfo) {
        this.onSplitSegment({
          finishedFile: prevInfo,
          nextSegmentIndex: this.segmentIndex,
          width: w,
          height: h
        });
      }
      this._emitState(true);
      return;
    }

    this.width = w;
    this.height = h;
  }

  updateLatestCaches({ avcConfig = null, cachedGop = null, audioConfig = null, audioAvailable = null } = {}) {
    if (avcConfig) this.avcConfig = new Uint8Array(avcConfig);
    if (Array.isArray(cachedGop)) this.cachedGop = cachedGop;
    if (audioAvailable !== null) this.audioAvailable = Boolean(audioAvailable);
    if (audioConfig) {
      this.audioConfig = new Uint8Array(audioConfig);
      this.audioMeta = parseAudioSpecificConfig(this.audioConfig);
    }
  }

  _ingestReadyAvccFrame({ avccBytes, isKey, ptsUs, inlineAvcConfig = null }) {
    if (inlineAvcConfig) {
      this.avcConfig = inlineAvcConfig;
    }
    if (!avccBytes || avccBytes.length === 0) return;
    if (this.state === 'idle' || this.state === 'paused' || this.state === 'finalizing') {
      return;
    }

    const rawPtsUs = Number(ptsUs) || 0;

    if (this.state === 'waiting_keyframe') {
      if (!isKey || !this.avcConfig || !this.width || !this.height) {
        return;
      }
      this._clearWarmStartTimer();
      if (!this.muxer && !this._openSegmentMuxer()) return;

      let origin = rawPtsUs;
      const keptAudio = [];
      if (this.trackHasAudio && this.preAudioQueue.length > 0) {
        for (const a of this.preAudioQueue) {
          if (a.ptsUs >= rawPtsUs - 24_000) {
            keptAudio.push(a);
            if (a.ptsUs < origin) origin = a.ptsUs;
          }
        }
      }
      this.preAudioQueue = [];
      this.timelineOriginPtsUs = origin;
      this.state = 'recording';
      this.activeSegmentStartWallMs = Date.now();

      this._enqueueVideoSample(avccBytes, true, this.timelineBaseOffsetUs + Math.max(0, rawPtsUs - origin));
      for (const a of keptAudio) {
        this._enqueueAudioSample(a.data, this.timelineBaseOffsetUs + Math.max(0, a.ptsUs - origin));
      }
      this._emitState(true);
      return;
    }

    if (this.state === 'recording') {
      if (this.timelineOriginPtsUs === null) {
        const wallElapsedUs = Math.max(20_000, (Date.now() - this.segmentClockAnchorWallMs) * 1000);
        this.timelineOriginPtsUs = Math.max(0, rawPtsUs - wallElapsedUs);
      }
      const normTsUs = this.timelineBaseOffsetUs + Math.max(0, rawPtsUs - this.timelineOriginPtsUs);
      this._enqueueVideoSample(avccBytes, isKey, normTsUs);
      this._emitState(false);
    }
  }

  onVideoFrame(frame) {
    if (this.composedMode || !frame || !frame.data) return;

    if (frame.isConfig) {
      const parsedAvcc = buildAvccDescriptionFromAnnexB(frame.data);
      if (parsedAvcc) {
        this.avcConfig = parsedAvcc;
      }
      return;
    }

    if (this.state === 'idle' || this.state === 'paused' || this.state === 'finalizing') {
      return;
    }

    const conv = convertAnnexBToAvccPacket(frame.data);
    if (!conv.data || !conv.hasSlice) {
      if (conv.inlineAvcConfig) this.avcConfig = conv.inlineAvcConfig;
      return;
    }

    this._ingestReadyAvccFrame({
      avccBytes: conv.data,
      isKey: Boolean(frame.isKey) || conv.hasKeyFrame,
      ptsUs: frame.ptsUs,
      inlineAvcConfig: conv.inlineAvcConfig
    });
  }

  onComposedAvccChunk({ data, isKey = false, ptsUs = 0, avcConfig = null, width = 0, height = 0 }) {
    if (!this.composedMode || !data) return;
    if (width > 0 && height > 0 && !this.muxer) {
      this.width = Number(width);
      this.height = Number(height);
    }
    const avccBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const nextConfig = avcConfig
      ? (avcConfig instanceof Uint8Array ? avcConfig : new Uint8Array(avcConfig))
      : null;
    this._ingestReadyAvccFrame({
      avccBytes,
      isKey: Boolean(isKey),
      ptsUs,
      inlineAvcConfig: nextConfig
    });
  }

  onAudioPacket(packet) {
    if (!packet || !packet.data) return;
    if (packet.isConfig) {
      this.audioAvailable = true;
      this.audioConfig = new Uint8Array(packet.data);
      this.audioMeta = parseAudioSpecificConfig(this.audioConfig);
      return;
    }

    if (!this.includeAudio || this.state === 'idle' || this.state === 'paused' || this.state === 'finalizing') {
      return;
    }

    const ptsUs = Number(packet.ptsUs) || 0;
    const raw = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

    if (this.state === 'waiting_keyframe') {
      this.preAudioQueue.push({ ptsUs, data: raw });
      if (this.preAudioQueue.length > 36) {
        this.preAudioQueue.shift();
      }
      return;
    }

    if (this.state === 'recording' && this.trackHasAudio) {
      if (this.timelineOriginPtsUs === null) {
        this.timelineOriginPtsUs = ptsUs;
      }
      const normTsUs = this.timelineBaseOffsetUs + Math.max(0, ptsUs - this.timelineOriginPtsUs);
      this._enqueueAudioSample(raw, normTsUs);
    }
  }

  pause() {
    if (this.state !== 'recording' && this.state !== 'waiting_keyframe') {
      return this.getPublicState();
    }
    this._clearWarmStartTimer();
    if (this.state === 'recording') {
      const gapStepVideo = this.lastVideoNormTsUs >= 0 ? this.lastVideoNormTsUs + 16667 : 0;
      const gapStepAudio = this.lastAudioNormTsUs >= 0 ? this.lastAudioNormTsUs + 21333 : 0;
      if (this.pendingVideo) this._commitPendingVideo(gapStepVideo);
      if (this.pendingAudio) this._commitPendingAudio(gapStepAudio);
      this.timelineBaseOffsetUs = Math.max(this.timelineBaseOffsetUs, gapStepVideo, gapStepAudio);
      if (this.activeSegmentStartWallMs > 0) {
        this.accumulatedActiveMs += Math.max(0, Date.now() - this.activeSegmentStartWallMs);
        this.activeSegmentStartWallMs = 0;
      }
    }
    this.timelineOriginPtsUs = null;
    this.preAudioQueue = [];
    this.state = 'paused';
    this._emitState(true);
    return this.getPublicState();
  }

  resume() {
    if (this.state !== 'paused') {
      return this.getPublicState();
    }
    this.preAudioQueue = [];
    this.timelineOriginPtsUs = null;
    this.segmentClockAnchorWallMs = Date.now();
    this.state = 'waiting_keyframe';
    if (!this.composedMode) {
      if (this.muxer) {
        // Muxer already open -> keep writing seamlessly into same MP4 file starting from next keyframe!
        this.warmStartTimer = setTimeout(() => {
          this.warmStartTimer = null;
          if (this.state !== 'waiting_keyframe') return;
          this._resumeWarmStartIntoOpenMuxer();
        }, 280);
        if (typeof this.warmStartTimer.unref === 'function') {
          this.warmStartTimer.unref();
        }
      } else {
        this._armWarmStart();
      }
    }
    this._emitState(true);
    return this.getPublicState();
  }

  _resumeWarmStartIntoOpenMuxer() {
    if (this.state !== 'waiting_keyframe' || !this.muxer || this.cachedGop.length === 0) return;
    const convertedGop = [];
    for (let i = 0; i < this.cachedGop.length; i++) {
      const f = this.cachedGop[i];
      if (!f || !f.data) continue;
      const conv = convertAnnexBToAvccPacket(f.data);
      if (conv.inlineAvcConfig) this.avcConfig = conv.inlineAvcConfig;
      if (!conv.data || !conv.hasSlice) continue;
      if (i === 0 && !conv.hasKeyFrame) break;
      convertedGop.push({ data: conv.data, isKey: conv.hasKeyFrame });
    }
    if (convertedGop.length === 0 || !convertedGop[0].isKey) return;

    const audioOrigin = this.preAudioQueue.length > 0 ? this.preAudioQueue[0].ptsUs : null;
    this.timelineOriginPtsUs = audioOrigin;
    this.state = 'recording';
    this.activeSegmentStartWallMs = Date.now();

    for (let i = 0; i < convertedGop.length; i++) {
      this._enqueueVideoSample(convertedGop[i].data, convertedGop[i].isKey, this.timelineBaseOffsetUs + i * 1000);
    }
    if (audioOrigin !== null) {
      for (const a of this.preAudioQueue) {
        this._enqueueAudioSample(a.data, this.timelineBaseOffsetUs + Math.max(0, a.ptsUs - audioOrigin));
      }
    }
    this.preAudioQueue = [];
    this._emitState(true);
  }

  _finalizeCurrentMuxer() {
    this._clearWarmStartTimer();
    const filePath = this.currentFilePath;
    const muxer = this.muxer;
    const fd = this.fd;
    const vCount = this.segmentVideoFrames + (this.pendingVideo ? 1 : 0);
    const aCount = this.segmentAudioFrames + (this.pendingAudio ? 1 : 0);
    const hadAudio = this.trackHasAudio;

    try {
      if (muxer) {
        if (this.pendingVideo) this._commitPendingVideo(null);
        if (this.pendingAudio) this._commitPendingAudio(null);
        if (vCount > 0) {
          muxer.finalize();
        }
      }
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
      }
      this.muxer = null;
      this.fd = null;
      this.pendingVideo = null;
      this.pendingAudio = null;
      this.currentFilePath = null;
    }

    if (!filePath) return null;

    if (vCount === 0) {
      try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}
      return null;
    }

    let sizeBytes = this.bytesWritten;
    try {
      sizeBytes = fs.statSync(filePath).size;
    } catch {}

    return {
      filePath,
      fileName: path.basename(filePath),
      sizeBytes,
      videoFrames: vCount,
      audioFrames: aCount,
      hasAudio: Boolean(hadAudio && aCount > 0)
    };
  }

  stop() {
    if (this.state === 'idle') {
      return { success: false, error: 'No active screen recording.' };
    }
    this._clearWarmStartTimer();

    // Last chance warm-start if stopped immediately while static
    if (!this.composedMode && this.state === 'waiting_keyframe' && !this.muxer && this.cachedGop.length > 0) {
      this._triggerWarmStartFromCache();
    }

    if (this.activeSegmentStartWallMs > 0) {
      this.accumulatedActiveMs += Math.max(0, Date.now() - this.activeSegmentStartWallMs);
      this.activeSegmentStartWallMs = 0;
    }

    this.state = 'finalizing';
    const lastSeg = this._finalizeCurrentMuxer();
    if (lastSeg) {
      this.savedFiles.push(lastSeg);
    }

    const totalMs = this.accumulatedActiveMs;
    const files = [...this.savedFiles];
    const totalBytes = files.reduce((acc, f) => acc + (f.sizeBytes || 0), 0);
    const totalVideo = this.totalVideoFrames;
    const totalAudio = this.totalAudioFrames;
    const secs = Math.max(0.1, totalMs / 1000);
    const approxFps = totalVideo > 0 ? Math.min(120, Math.max(1, Math.round(totalVideo / secs))) : 0;

    this.state = 'idle';
    this.preAudioQueue = [];
    this._emitState(true);

    if (files.length === 0) {
      return { success: false, error: 'No video frames were captured yet. Keep the phone screen unlocked and try again.' };
    }

    const primaryFile = files[files.length - 1];
    return {
      success: true,
      filePath: primaryFile.filePath,
      fileName: primaryFile.fileName,
      files,
      sizeBytes: totalBytes,
      durationMs: totalMs,
      videoFrames: totalVideo,
      audioFrames: totalAudio,
      hasAudio: files.some((f) => f.hasAudio),
      approxFps
    };
  }
}
