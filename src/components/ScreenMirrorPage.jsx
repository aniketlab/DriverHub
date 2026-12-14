import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  TvMinimalPlay,
  Play,
  Square,
  Camera,
  FolderOpen,
  RefreshCw,
  Home,
  ArrowLeft,
  Layers,
  Volume1,
  Volume2,
  Power,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
  ExternalLink,
  DeviceRotate,
  Maximize2,
  Minimize2,
  PackageImport,
  Video,
  Pause,
  Film,
  Wifi,
  WifiOff,
  Copy,
  Check,
  X,
  Activity,
  Thermometer,
  Zap,
  Cpu,
  RotateCcw,
  Search,
  Globe,
  Link,
  LayoutGrid,
  ArrowUpRight
} from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import {
  AdaptiveButton,
  AdaptiveButtonGroup,
  AdaptiveButtonGroupItem,
  AdaptiveButtonGroupSeparator,
  AdaptiveSwitch,
  AdaptiveTabs,
  useAdaptiveGlass
} from './clear-glass';
import { haptic } from '../utils/soundEffects';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { isEcoPowerMode, setPowerIdleLock } from '../utils/powerIdleManager';
import { MirrorAudioPlayer } from '../utils/mirrorAudioPlayer';
import { MirrorComposedRecorder, computeComposedCanvasConfig } from '../utils/mirrorComposedRecorder';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const QUALITY_PRESETS = [
  { id: 'hd', label: '1080p HD', detail: '1440px · 8 Mbps' },
  { id: 'fast', label: '720p Fast', detail: '1024px · 4 Mbps' },
  { id: 'original', label: 'Original', detail: 'Native · 20 Mbps' }
];

const QUICK_URL_SHORTCUTS = [
  { label: 'YouTube', url: 'https://youtube.com' },
  { label: 'Google', url: 'https://google.com' },
  { label: 'Play Store', url: 'https://play.google.com/store' }
];

const QUICK_PINNED_PACKAGES = [
  'com.krafton.bgmilite',
  'com.pubg.imobile',
  'com.google.android.youtube',
  'com.whatsapp',
  'com.android.chrome',
  'com.android.vending',
  'com.instagram.android',
  'com.android.settings'
];

function extractAvcCodecFromAnnexB(data) {
  for (let i = 0; i < data.length - 6; i++) {
    const isStart4 = data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0 && data[i + 3] === 1;
    const isStart3 = !isStart4 && data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 1;
    if (!isStart4 && !isStart3) continue;
    const nalStart = i + (isStart4 ? 4 : 3);
    if (nalStart + 3 >= data.length) break;
    if ((data[nalStart] & 0x1f) === 7) {
      const hex = (b) => b.toString(16).padStart(2, '0');
      return `avc1.${hex(data[nalStart + 1])}${hex(data[nalStart + 2])}${hex(data[nalStart + 3])}`;
    }
  }
  return 'avc1.42E01F';
}

function isAnnexBKeyframe(bytes) {
  if (!bytes || bytes.length < 5) return false;
  for (let i = 0; i < bytes.length - 4; i++) {
    let scLen = 0;
    if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) scLen = 3;
    else if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 0 && bytes[i + 3] === 1) scLen = 4;
    if (scLen === 0) continue;
    const nalIdx = i + scLen;
    if (nalIdx < bytes.length && (bytes[nalIdx] & 0x1f) === 5) {
      return true;
    }
    i = nalIdx;
  }
  return false;
}

function concatUint8(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function formatTransferBytes(bytes) {
  const val = Number(bytes) || 0;
  if (val < 1024) return `${val} B`;
  if (val < 1024 * 1024) return `${(val / 1024).toFixed(0)} KB`;
  if (val < 1024 * 1024 * 1024) return `${(val / (1024 * 1024)).toFixed(1)} MB`;
  return `${(val / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTransferEta(secs) {
  if (!Number.isFinite(secs) || secs <= 0) return '';
  if (secs < 60) return `${secs}s left`;
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${String(s).padStart(2, '0')}s left`;
}

export const ScreenMirrorPage = React.memo(function ScreenMirrorPage({
  deviceStatus,
  isAdmin = false,
  onNavigateToMonitor,
  onNotifyToast,
  addLog,
  isActive = false
}) {
  const { t } = useLanguage();
  const { isClearWebGL } = useAdaptiveGlass();
  const [mirrorStatus, setMirrorStatus] = useState({
    ready: true,
    version: '5.0.1',
    source: 'offline-bundle',
    running: false,
    mode: 'embedded',
    resolution: null,
    width: 0,
    height: 0,
    refreshRateHz: null,
    capturesDir: '',
    logs: []
  });
  const [preset, setPreset] = useState('hd');
  const [turnScreenOff, setTurnScreenOff] = useState(false);
  const [stayAwake, setStayAwake] = useState(true);
  const [audioForward, setAudioForward] = useState(true);
  const [recordAudio, setRecordAudio] = useState(true);
  const [copyShotsToClipboard, setCopyShotsToClipboard] = useState(true);
  const [copiedShotFeedback, setCopiedShotFeedback] = useState(false);
  const [recordFraming, setRecordFraming] = useState('match');
  const [isBusy, setIsBusy] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isRecordingBusy, setIsRecordingBusy] = useState(false);
  const [recStatus, setRecStatus] = useState(null);
  const [recDisplaySecs, setRecDisplaySecs] = useState(0);
  const [lastRecordedClip, setLastRecordedClip] = useState(null);
  const [isSyncingEngine, setIsSyncingEngine] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const [capturedPreview, setCapturedPreview] = useState(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [streamSize, setStreamSize] = useState({ width: 0, height: 0 });
  const [hasRenderedFrame, setHasRenderedFrame] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [isExpandedStage, setIsExpandedStage] = useState(false);
  const [rotateToggled, setRotateToggled] = useState(false);
  const [liveFps, setLiveFps] = useState(0);
  const [isPowerHolding, setIsPowerHolding] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [dropStatus, setDropStatus] = useState(null);
  const [isPickingFiles, setIsPickingFiles] = useState(false);
  const [isWirelessBusy, setIsWirelessBusy] = useState(false);
  const [showManualIp, setShowManualIp] = useState(false);
  const [manualIpInput, setManualIpInput] = useState('');
  const [rightTab, setRightTab] = useState('controls');
  const [showTelemetryHud, setShowTelemetryHud] = useState(false);
  const [telemetry, setTelemetry] = useState(null);
  const [isTelemetryLoading, setIsTelemetryLoading] = useState(false);
  const [peakTempC, setPeakTempC] = useState(null);
  const [appsList, setAppsList] = useState([]);
  const [isAppsLoading, setIsAppsLoading] = useState(false);
  const [appsFilter, setAppsFilter] = useState('all');
  const [appsSearch, setAppsSearch] = useState('');
  const [launchingPkg, setLaunchingPkg] = useState(null);
  const [urlInput, setUrlInput] = useState('');
  const [isOpeningUrl, setIsOpeningUrl] = useState(false);
  const [recentUrls, setRecentUrls] = useState([]);

  const stageRef = useRef(null);
  const rightPanelScrollRef = useRef(null);
  const appsBusyRef = useRef(false);
  const appsLoadedSerialRef = useRef(null);
  const mirrorRunningRef = useRef(Boolean(mirrorStatus.running));
  mirrorRunningRef.current = Boolean(mirrorStatus.running);
  const dragDepthRef = useRef(0);
  const canvasRef = useRef(null);
  const canvasCtxRef = useRef(null);
  const hasRenderedRef = useRef(false);
  const decoderRef = useRef(null);
  const configuredCodecRef = useRef(null);
  const configChunkRef = useRef(null);
  const sentInitialKeyRef = useRef(false);
  const isPointerDownRef = useRef(false);
  const streamSizeRef = useRef({ width: 0, height: 0 });
  const fpsTimestampsRef = useRef([]);
  const lastFpsUpdateRef = useRef(0);
  const lastFrameAtRef = useRef(0);
  const isStartingRef = useRef(false);
  const prevLandscapeRef = useRef(false);
  const lastToastedErrRef = useRef(null);
  const onNotifyToastRef = useRef(onNotifyToast);
  useEffect(() => {
    onNotifyToastRef.current = onNotifyToast;
  }, [onNotifyToast]);
  const addLogRef = useRef(addLog);
  useEffect(() => {
    addLogRef.current = addLog;
  }, [addLog]);
  const audioPlayerRef = useRef(null);
  const audioForwardRef = useRef(audioForward);
  useEffect(() => {
    audioForwardRef.current = audioForward;
  }, [audioForward]);
  const recordAudioRef = useRef(recordAudio);
  useEffect(() => {
    recordAudioRef.current = recordAudio;
  }, [recordAudio]);
  const recordFramingRef = useRef(recordFraming);
  useEffect(() => {
    recordFramingRef.current = recordFraming;
  }, [recordFraming]);
  const copyShotsRef = useRef(copyShotsToClipboard);
  useEffect(() => {
    copyShotsRef.current = copyShotsToClipboard;
  }, [copyShotsToClipboard]);
  const captureShotActionRef = useRef(null);
  const copyFeedbackTimerRef = useRef(null);
  const composedRecorderRef = useRef(null);
  const lastDecodedPtsUsRef = useRef(0);
  const recSyncedAtRef = useRef({ elapsedMs: 0, at: 0 });
  const powerHoldTimerRef = useRef(null);
  const powerHoldTriggeredRef = useRef(false);
  const telemetryBusyRef = useRef(false);
  const telemetryFailCountRef = useRef(0);
  const hasTelemetryRef = useRef(false);
  useEffect(() => {
    hasTelemetryRef.current = Boolean(telemetry?.connected);
  }, [telemetry?.connected]);

  const isAdbReady = Boolean(deviceStatus?.connected && deviceStatus?.adb);

  const resetDecoder = useCallback(() => {
    try {
      if (decoderRef.current && decoderRef.current.state !== 'closed') {
        decoderRef.current.close();
      }
    } catch {}
    decoderRef.current = null;
    configuredCodecRef.current = null;
    canvasCtxRef.current = null;
    hasRenderedRef.current = false;
    configChunkRef.current = null;
    sentInitialKeyRef.current = false;
    fpsTimestampsRef.current = [];
    lastFpsUpdateRef.current = 0;
    lastFrameAtRef.current = 0;
    prevLandscapeRef.current = false;
    setLiveFps(0);
    setRotateToggled(false);
    setHasRenderedFrame(false);
    setStreamSize({ width: 0, height: 0 });
    streamSizeRef.current = { width: 0, height: 0 };
    audioPlayerRef.current?.reset();
  }, []);

  const ensureConfiguredDecoder = useCallback((codecString, forceReconfigure = false) => {
    if (typeof window.VideoDecoder === 'undefined') return null;

    const existing = decoderRef.current;
    if (!forceReconfigure && existing && existing.state === 'configured' && (!codecString || configuredCodecRef.current === codecString)) {
      return existing;
    }

    if (existing && existing.state !== 'closed') {
      try {
        existing.reset();
        const tryCodecs = [codecString, 'avc1.64002A', 'avc1.4D401F', 'avc1.42E01F'];
        for (const c of tryCodecs) {
          if (!c) continue;
          for (const accel of ['prefer-hardware', 'no-preference']) {
            try {
              existing.configure({
                codec: c,
                optimizeForLatency: true,
                hardwareAcceleration: accel
              });
              configuredCodecRef.current = c;
              return existing;
            } catch {}
          }
        }
      } catch {}
    }

    try {
      if (existing && existing.state !== 'closed') {
        existing.close();
      }
    } catch {}
    decoderRef.current = null;
    configuredCodecRef.current = null;

    const dec = new window.VideoDecoder({
      output: (frame) => {
        try {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const fw = frame.displayWidth || frame.codedWidth || 720;
          const fh = frame.displayHeight || frame.codedHeight || 1600;
          if (canvas.width !== fw || canvas.height !== fh) {
            canvas.width = fw;
            canvas.height = fh;
            canvasCtxRef.current = canvas.getContext('2d', { alpha: false, desynchronized: true });
            if (canvasCtxRef.current) {
              canvasCtxRef.current.imageSmoothingEnabled = true;
              canvasCtxRef.current.imageSmoothingQuality = 'high';
            }
          }
          if (streamSizeRef.current.width !== fw || streamSizeRef.current.height !== fh) {
            streamSizeRef.current = { width: fw, height: fh };
            setStreamSize({ width: fw, height: fh });
            const nextLandscape = fw > fh;
            if (prevLandscapeRef.current !== nextLandscape) {
              prevLandscapeRef.current = nextLandscape;
              setRotateToggled(nextLandscape);
            }
          }
          const ctx = canvasCtxRef.current || canvas.getContext('2d', { alpha: false, desynchronized: true });
          if (ctx) {
            if (!canvasCtxRef.current) {
              canvasCtxRef.current = ctx;
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
            }
            ctx.drawImage(frame, 0, 0, fw, fh);
            if (!hasRenderedRef.current) {
              hasRenderedRef.current = true;
              setHasRenderedFrame(true);
              window.electronAPI?.logMirrorClient?.('First decoded video frame rendered', { width: fw, height: fh, codec: configuredCodecRef.current });
            }
          }
          const frameTs = Number(frame.timestamp) || 0;
          if (frameTs > 0) {
            lastDecodedPtsUsRef.current = frameTs;
          }
          if (composedRecorderRef.current?.active) {
            composedRecorderRef.current.onDecodedFrame(frame, canvas);
          }
          const now = performance.now();
          lastFrameAtRef.current = now;
          const list = fpsTimestampsRef.current;
          list.push(now);
          while (list.length > 0 && list[0] < now - 1000) {
            list.shift();
          }
          if (now - lastFpsUpdateRef.current >= 500) {
            lastFpsUpdateRef.current = now;
            setLiveFps(list.length);
          }
        } finally {
          frame.close();
        }
      },
      error: (err) => {
        console.warn('WebCodecs decoder warning:', err?.message || err);
        window.electronAPI?.logMirrorClient?.('WebCodecs decoder error callback', { error: err?.message || String(err) });
        sentInitialKeyRef.current = false;
        configuredCodecRef.current = null;
        try {
          if (decoderRef.current && decoderRef.current.state !== 'closed') {
            decoderRef.current.close();
          }
        } catch {}
        decoderRef.current = null;
      }
    });

    const codecsToTry = [codecString, 'avc1.64002A', 'avc1.4D401F', 'avc1.42E01F'];
    for (const c of codecsToTry) {
      if (!c) continue;
      for (const accel of ['prefer-hardware', 'no-preference']) {
        try {
          dec.configure({
            codec: c,
            optimizeForLatency: true,
            hardwareAcceleration: accel
          });
          decoderRef.current = dec;
          configuredCodecRef.current = c;
          window.electronAPI?.logMirrorClient?.('VideoDecoder configured', { codec: c, accel });
          return dec;
        } catch {}
      }
    }
    return null;
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      if (window.electronAPI?.getMirrorStatus) {
        const res = await window.electronAPI.getMirrorStatus();
        if (res) setMirrorStatus(res);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!audioPlayerRef.current) {
      audioPlayerRef.current = new MirrorAudioPlayer();
    }
    audioPlayerRef.current.setMuted(!audioForwardRef.current);

    refreshStatus();
    const api = window.electronAPI;
    if (api?.onMirrorStateChanged) {
      api.onMirrorStateChanged((next) => {
        if (!next) return;
        setMirrorStatus((prev) => ({ ...prev, ...next }));
        if (next.recording !== undefined) {
          if (next.recording?.active) {
            recSyncedAtRef.current = { elapsedMs: next.recording.elapsedMs || 0, at: Date.now() };
            setRecStatus(next.recording);
          } else {
            setRecStatus(null);
          }
        }
        if (next.running && !next.lastError) {
          lastToastedErrRef.current = null;
        }
        if (!next.running) {
          if (composedRecorderRef.current?.active) {
            void composedRecorderRef.current.stop();
          }
          setRecStatus(null);
          if (!isStartingRef.current) {
            resetDecoder();
          }
          if (next.lastError && lastToastedErrRef.current !== next.lastError) {
            lastToastedErrRef.current = next.lastError;
            onNotifyToastRef.current?.({
              uniqueID: 'mirror-error',
              type: 'warning',
              body: next.lastError
            });
          }
        }
      });
    }
    if (api?.onMirrorAudioMeta) {
      api.onMirrorAudioMeta((meta) => {
        audioPlayerRef.current?.setMuted(!audioForwardRef.current);
        void audioPlayerRef.current?.configure(meta);
      });
    }
    if (api?.onMirrorAudioChunk) {
      api.onMirrorAudioChunk((packet) => {
        if (!audioForwardRef.current) return;
        audioPlayerRef.current?.decodeChunk(packet);
      });
    }
    if (api?.onMirrorRecordingState) {
      api.onMirrorRecordingState((state) => {
        if (state?.active) {
          recSyncedAtRef.current = { elapsedMs: state.elapsedMs || 0, at: Date.now() };
          setRecStatus(state);
          setRecDisplaySecs(Math.floor((state.elapsedMs || 0) / 1000));
        } else {
          setRecStatus(null);
          setRecDisplaySecs(0);
        }
      });
    }
    if (api?.onMirrorRecordingFinished) {
      api.onMirrorRecordingFinished((clip) => {
        setRecStatus(null);
        setRecDisplaySecs(0);
        if (clip?.success) {
          setLastRecordedClip(clip);
          const mb = formatTransferBytes(clip.sizeBytes || 0);
          const fpsTag = clip.approxFps >= 5 ? `${clip.approxFps} FPS` : 'MP4';
          addLogRef.current?.('success', `Saved MP4 recording (${fpsTag}, ${mb}): ${clip.filePath}`);
          onNotifyToastRef.current?.({
            uniqueID: 'mirror-rec-saved',
            type: 'success',
            body: `Saved ${fpsTag} clip (${mb})${clip.hasAudio ? ' with phone audio' : ''}`
          });
        }
      });
    }
    if (api?.onMirrorRecordingSplit) {
      api.onMirrorRecordingSplit((split) => {
        if (split?.finishedFile?.fileName) {
          addLogRef.current?.('info', `Rotation split saved ${split.finishedFile.fileName}; recording part ${split.nextSegmentIndex}.`);
          onNotifyToastRef.current?.({
            uniqueID: 'mirror-rec-split',
            type: 'info',
            body: `Orientation changed · Saved Part ${split.nextSegmentIndex - 1}, recording Part ${split.nextSegmentIndex}`
          });
        }
      });
    }
    if (api?.onMirrorStreamMeta) {
      api.onMirrorStreamMeta((meta) => {
        if (meta?.width && meta?.height) {
          streamSizeRef.current = { width: meta.width, height: meta.height };
          setStreamSize({ width: meta.width, height: meta.height });
          const nextLandscape = meta.width > meta.height;
          if (prevLandscapeRef.current !== nextLandscape) {
            prevLandscapeRef.current = nextLandscape;
            setRotateToggled(nextLandscape);
          }
        }
      });
    }
    if (api?.onMirrorVideoChunk) {
      api.onMirrorVideoChunk((packet) => {
        if (!packet || !packet.data) return;
        const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

        if (packet.isConfig) {
          configChunkRef.current = bytes;
          sentInitialKeyRef.current = false;
          const codecStr = extractAvcCodecFromAnnexB(bytes);
          // Force VideoDecoder reset + configure so mid-stream orientation changes re-arm D3D11VA cleanly
          ensureConfiguredDecoder(codecStr, true);
          return;
        }

        let dec = decoderRef.current;
        if (!dec || dec.state !== 'configured') {
          const codecStr = configChunkRef.current ? extractAvcCodecFromAnnexB(configChunkRef.current) : 'avc1.42E01F';
          dec = ensureConfiguredDecoder(codecStr);
          if (!dec) return;
        }

        const rawIsKey = Boolean(packet.isKey) || isAnnexBKeyframe(bytes);
        if (!sentInitialKeyRef.current && !rawIsKey) {
          // Ignore trailing delta P-frames until a real IDR keyframe arrives after start or rotation
          return;
        }
        const isKey = rawIsKey;
        if (isKey && !configChunkRef.current) {
          return;
        }

        // Only discard frames on catastrophic backlog to avoid breaking H.264 P-frame prediction
        if (!isKey && dec.decodeQueueSize > 30) {
          return;
        }

        try {
          let chunkData = bytes;
          if (isKey && configChunkRef.current) {
            chunkData = concatUint8(configChunkRef.current, bytes);
            sentInitialKeyRef.current = true;
          }
          const encChunk = new window.EncodedVideoChunk({
            type: isKey ? 'key' : 'delta',
            timestamp: Number(packet.ptsUs) || 0,
            data: chunkData
          });
          dec.decode(encChunk);
        } catch (err) {
          console.warn('VideoDecoder decode error, resetting to next IDR:', err?.message || err);
          window.electronAPI?.logMirrorClient?.('VideoDecoder decode() threw, resetting', { error: err?.message || String(err) });
          sentInitialKeyRef.current = false;
          configuredCodecRef.current = null;
          try {
            if (decoderRef.current && decoderRef.current.state !== 'closed') {
              decoderRef.current.close();
            }
          } catch {}
          decoderRef.current = null;
        }
      });
    }
    if (api?.onMirrorDownloadProgress) {
      api.onMirrorDownloadProgress((prog) => {
        setSyncProgress(prog);
      });
    }
    if (api?.onMirrorDropProgress) {
      api.onMirrorDropProgress((prog) => {
        setDropStatus(prog?.active ? prog : null);
      });
    }
    const preventWindowDropNav = (e) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const handleVisibilityRecovery = () => {
      if (!document.hidden && decoderRef.current?.state === 'configured' && decoderRef.current.decodeQueueSize > 15) {
        try {
          decoderRef.current.flush().catch(() => {});
        } catch {}
      }
      if (!document.hidden) {
        audioPlayerRef.current?.trimLatency();
      }
    };
    window.addEventListener('dragover', preventWindowDropNav);
    window.addEventListener('drop', preventWindowDropNav);
    document.addEventListener('visibilitychange', handleVisibilityRecovery);
    return () => {
      window.removeEventListener('dragover', preventWindowDropNav);
      window.removeEventListener('drop', preventWindowDropNav);
      document.removeEventListener('visibilitychange', handleVisibilityRecovery);
      api?.removeMirrorListeners?.();
      void composedRecorderRef.current?.stop();
      composedRecorderRef.current = null;
      audioPlayerRef.current?.destroy();
      audioPlayerRef.current = null;
      resetDecoder();
    };
  }, [refreshStatus, resetDecoder, ensureConfiguredDecoder]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      setStageSize({ width: el.clientWidth, height: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setPowerIdleLock('mirror', Boolean(mirrorStatus.running));
    return () => setPowerIdleLock('mirror', false);
  }, [mirrorStatus.running]);

  useEffect(() => {
    audioPlayerRef.current?.setTransport?.(mirrorStatus.transport === 'wifi' ? 'wifi' : 'usb');
  }, [mirrorStatus.transport]);

  useEffect(() => {
    resetScrollContainerImmediate(rightPanelScrollRef.current);
    if (!isActive) {
      setRightTab('controls');
      setAppsSearch('');
      setAppsFilter('all');
      setUrlInput('');
      setIsExpandedStage(false);
      setIsDragOver(false);
      setShowManualIp(false);
      setManualIpInput('');
      dragDepthRef.current = 0;
      if (powerHoldTimerRef.current) {
        clearTimeout(powerHoldTimerRef.current);
        powerHoldTimerRef.current = null;
      }
      setIsPowerHolding(false);
      setCopiedShotFeedback(false);
      if (copyFeedbackTimerRef.current) {
        clearTimeout(copyFeedbackTimerRef.current);
        copyFeedbackTimerRef.current = null;
      }
      if (!mirrorRunningRef.current) {
        setCapturedPreview(null);
        setLastRecordedClip(null);
      }
    }
  }, [isActive]);

  useEffect(() => {
    resetScrollContainerImmediate(rightPanelScrollRef.current);
  }, [rightTab]);

  const fetchTelemetry = useCallback(async (showSpinner = false) => {
    if (telemetryBusyRef.current || !window.electronAPI?.getMirrorTelemetry) return;
    telemetryBusyRef.current = true;
    if (showSpinner) setIsTelemetryLoading(true);
    try {
      const res = await window.electronAPI.getMirrorTelemetry();
      if (res?.connected) {
        telemetryFailCountRef.current = 0;
        setTelemetry(res);
        const primaryTemp = res.thermal?.skinTempC ?? res.battery?.tempC ?? null;
        if (primaryTemp !== null) {
          setPeakTempC((prev) => (prev === null ? primaryTemp : Math.max(prev, primaryTemp)));
        }
      } else {
        telemetryFailCountRef.current += 1;
      }
    } catch {
      telemetryFailCountRef.current += 1;
    } finally {
      telemetryBusyRef.current = false;
      if (showSpinner) setIsTelemetryLoading(false);
    }
  }, []);

  const shouldPollTelemetry = Boolean(isActive && isAdbReady && (rightTab === 'telemetry' || showTelemetryHud));
  useEffect(() => {
    if (!isAdbReady) {
      telemetryFailCountRef.current = 0;
      const clearTimer = setTimeout(() => {
        setTelemetry(null);
        setPeakTempC(null);
      }, 0);
      return () => clearTimeout(clearTimer);
    }
    if (!shouldPollTelemetry) return undefined;

    let stopped = false;
    const kickTimer = setTimeout(() => {
      if (!stopped) void fetchTelemetry(!hasTelemetryRef.current);
    }, 0);

    const pollTimer = setInterval(() => {
      if (stopped) return;
      if (telemetryFailCountRef.current >= 2 && Math.random() < 0.45) return;
      void fetchTelemetry(false);
    }, 2500);

    return () => {
      stopped = true;
      clearTimeout(kickTimer);
      clearInterval(pollTimer);
    };
  }, [isAdbReady, shouldPollTelemetry, fetchTelemetry]);

  const fetchMirrorApps = useCallback(async (force = false) => {
    if (appsBusyRef.current || !window.electronAPI?.listMirrorApps) return;
    if (!force && appsLoadedSerialRef.current && appsLoadedSerialRef.current === (deviceStatus?.serial || '__connected__')) {
      return;
    }
    appsBusyRef.current = true;
    setIsAppsLoading(true);
    try {
      const res = await window.electronAPI.listMirrorApps();
      if (res?.success && Array.isArray(res.apps)) {
        appsLoadedSerialRef.current = res.serial || deviceStatus?.serial || '__connected__';
        setAppsList(res.apps);
      } else if (res?.error && force) {
        onNotifyToastRef.current?.({ uniqueID: 'mirror-apps-err', type: 'warning', body: res.error });
      }
    } catch {
      // Ignored on transient disconnects; Retry button stays available
    } finally {
      appsBusyRef.current = false;
      setIsAppsLoading(false);
    }
  }, [deviceStatus?.serial]);

  useEffect(() => {
    if (!isAdbReady) {
      appsLoadedSerialRef.current = null;
      const clearAppsTimer = setTimeout(() => {
        setAppsList([]);
      }, 0);
      return () => clearTimeout(clearAppsTimer);
    }
    if (!isActive || rightTab !== 'apps') return undefined;

    const currentKey = deviceStatus?.serial || '__connected__';
    if (appsLoadedSerialRef.current === currentKey && appsList.length > 0) return undefined;

    const loadTimer = setTimeout(() => {
      void fetchMirrorApps(false);
    }, 0);
    return () => clearTimeout(loadTimer);
  }, [isActive, isAdbReady, rightTab, deviceStatus?.serial, appsList.length, fetchMirrorApps]);

  const handleOpenUrlOnPhone = async (overrideUrl = null) => {
    if (!isAdbReady || isOpeningUrl) return;
    const raw = String(overrideUrl ?? urlInput).trim();
    if (!raw) return;
    haptic.tick();
    setIsOpeningUrl(true);
    try {
      const res = await window.electronAPI?.openMirrorUrl?.(raw);
      if (res?.success) {
        const finalUrl = res.url || raw;
        let labelText = finalUrl;
        try {
          const parsed = new URL(finalUrl);
          labelText = parsed.hostname.replace(/^www\./i, '') + (parsed.pathname !== '/' ? parsed.pathname : '');
        } catch {}
        if (!overrideUrl) setUrlInput('');
        setRecentUrls((prev) => [finalUrl, ...prev.filter((u) => u !== finalUrl)].slice(0, 3));
        addLogRef.current?.('info', `Opened link on phone: ${finalUrl}`);
        onNotifyToastRef.current?.({
          uniqueID: 'mirror-url-open',
          type: 'success',
          body: `Opened ${labelText.slice(0, 38)} on phone`
        });
      } else {
        onNotifyToastRef.current?.({
          uniqueID: 'mirror-url-err',
          type: 'warning',
          body: res?.error || 'Could not open URL on phone.'
        });
      }
    } finally {
      setIsOpeningUrl(false);
    }
  };

  const handleLaunchMirrorApp = async (appItem) => {
    if (!isAdbReady || !appItem?.packageName || launchingPkg) return;
    haptic.tick();
    setLaunchingPkg(appItem.packageName);
    try {
      const res = await window.electronAPI?.launchMirrorApp?.(appItem.packageName, appItem.component || null);
      if (res?.success) {
        const appName = res.label || appItem.label;
        addLogRef.current?.('info', `Launched ${appName} (${appItem.packageName}) on phone.`);
        onNotifyToastRef.current?.({
          uniqueID: 'mirror-app-launch',
          type: 'info',
          body: `Opened ${appName}`
        });
      } else {
        onNotifyToastRef.current?.({
          uniqueID: 'mirror-app-err',
          type: 'warning',
          body: res?.error || `Could not open ${appItem.label}.`
        });
      }
    } finally {
      setLaunchingPkg(null);
    }
  };

  const pinnedQuickApps = useMemo(() => {
    if (!appsList.length) return [];
    const byPkg = new Map(appsList.map((a) => [a.packageName, a]));
    return QUICK_PINNED_PACKAGES.map((pkg) => byPkg.get(pkg)).filter(Boolean).slice(0, 6);
  }, [appsList]);

  const filteredApps = useMemo(() => {
    const q = appsSearch.trim().toLowerCase();
    return appsList.filter((item) => {
      if (appsFilter === 'user' && !item.isUser) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.packageName.toLowerCase().includes(q);
    });
  }, [appsList, appsFilter, appsSearch]);

  useEffect(() => {
    if (!isActive) return undefined;
    const t = setTimeout(() => {
      void refreshStatus();
    }, 0);
    return () => clearTimeout(t);
  }, [isActive, deviceStatus?.serial, deviceStatus?.transport, refreshStatus]);

  useEffect(() => {
    if (!recStatus?.active || recStatus.paused) {
      return undefined;
    }
    const updateSecs = () => {
      const base = recSyncedAtRef.current.elapsedMs || recStatus.elapsedMs || 0;
      const delta = Math.max(0, Date.now() - (recSyncedAtRef.current.at || Date.now()));
      setRecDisplaySecs(Math.floor((base + delta) / 1000));
    };
    const t = setInterval(updateSecs, 500);
    return () => clearInterval(t);
  }, [recStatus?.active, recStatus?.paused, recStatus?.elapsedMs]);

  useEffect(() => {
    if (!isActive || !isAdbReady || mirrorStatus.running) return undefined;
    refreshStatus();
    const hzPoll = setInterval(() => {
      if ((typeof document !== 'undefined' && document.hidden) || isEcoPowerMode()) return;
      refreshStatus();
    }, 6000);
    return () => clearInterval(hzPoll);
  }, [isActive, isAdbReady, mirrorStatus.running, refreshStatus]);

  useEffect(() => {
    if (!isExpandedStage) return;
    const onWinKey = (e) => {
      if (e.key === 'Escape' && document.activeElement !== canvasRef.current) {
        setIsExpandedStage(false);
      }
    };
    window.addEventListener('keydown', onWinKey);
    return () => window.removeEventListener('keydown', onWinKey);
  }, [isExpandedStage]);

  useEffect(() => {
    if (!isActive) return undefined;
    const onShortcutKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        captureShotActionRef.current?.();
      }
    };
    window.addEventListener('keydown', onShortcutKey);
    return () => window.removeEventListener('keydown', onShortcutKey);
  }, [isActive]);

  useEffect(() => {
    if (!mirrorStatus.running || !mirrorStatus.startedAt) {
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - mirrorStatus.startedAt) / 1000)));
      if (lastFrameAtRef.current > 0 && performance.now() - lastFrameAtRef.current > 1500) {
        fpsTimestampsRef.current = [];
        setLiveFps((prev) => (prev === 0 ? prev : 0));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [mirrorStatus.running, mirrorStatus.startedAt]);

  const formatDuration = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleToggleMirror = async (usePopout = false) => {
    const wantStop = Boolean(mirrorStatus.running && !usePopout);
    if (!wantStop && isBusy) return;
    haptic.tick();
    setIsBusy(true);
    try {
      if (wantStop) {
        isStartingRef.current = false;
        if (composedRecorderRef.current?.active) {
          await composedRecorderRef.current.stop();
          composedRecorderRef.current = null;
          await window.electronAPI?.stopMirrorRecording?.();
        }
        const res = await window.electronAPI?.stopScreenMirror?.();
        if (res) setMirrorStatus((prev) => ({ ...prev, ...res }));
        resetDecoder();
        addLog?.('info', 'Screen Mirror session stopped.');
      } else {
        if (composedRecorderRef.current?.active) {
          await composedRecorderRef.current.stop();
          composedRecorderRef.current = null;
          await window.electronAPI?.stopMirrorRecording?.();
        }
        isStartingRef.current = true;
        lastToastedErrRef.current = null;
        setCapturedPreview(null);
        resetDecoder();
        const res = await window.electronAPI?.startScreenMirror?.({
          preset,
          turnScreenOff,
          stayAwake,
          audioForward,
          popout: usePopout
        });
        if (res?.success) {
          setMirrorStatus((prev) => ({ ...prev, ...res }));
          addLog?.('success', usePopout ? `Opened external scrcpy window (${preset.toUpperCase()}).` : `Live Screen Mirror active inside Driver Hub (${preset.toUpperCase()}).`);
        } else {
          const msg = res?.error || 'Could not start Screen Mirror.';
          lastToastedErrRef.current = msg;
          addLog?.('warning', msg);
          onNotifyToast?.({
            uniqueID: 'mirror-error',
            type: 'warning',
            body: msg
          });
        }
      }
    } finally {
      isStartingRef.current = false;
      setIsBusy(false);
    }
  };

  const mapPointerCoords = (clientX, clientY) => {
    const canvas = canvasRef.current;
    const w = streamSizeRef.current.width || mirrorStatus.width || 1080;
    const h = streamSizeRef.current.height || mirrorStatus.height || 2400;
    if (!canvas) return { x: 0, y: 0, width: w, height: h };
    const rect = canvas.getBoundingClientRect();
    const nx = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
    const ny = rect.height > 0 ? Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) : 0;
    return {
      x: Math.round(nx * w),
      y: Math.round(ny * h),
      width: w,
      height: h
    };
  };

  const handleCanvasPointerDown = (e) => {
    if (!mirrorStatus.running || mirrorStatus.mode !== 'embedded') return;
    e.currentTarget.focus();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    isPointerDownRef.current = true;
    const pos = mapPointerCoords(e.clientX, e.clientY);
    window.electronAPI?.sendMirrorTouch?.({ action: 0, ...pos, pointerId: -1, pressure: 1 });
  };

  const handleCanvasPointerMove = (e) => {
    if (!isPointerDownRef.current || !mirrorStatus.running) return;
    const pos = mapPointerCoords(e.clientX, e.clientY);
    window.electronAPI?.sendMirrorTouch?.({ action: 2, ...pos, pointerId: -1, pressure: 1 });
  };

  const handleCanvasPointerUp = (e) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
    const pos = mapPointerCoords(e.clientX, e.clientY);
    window.electronAPI?.sendMirrorTouch?.({ action: 1, ...pos, pointerId: -1, pressure: 0 });
  };

  const handleCanvasWheel = (e) => {
    if (!mirrorStatus.running || mirrorStatus.mode !== 'embedded') return;
    e.preventDefault();
    const pos = mapPointerCoords(e.clientX, e.clientY);
    const vScroll = Math.max(-16, Math.min(16, -e.deltaY / 45));
    const hScroll = Math.max(-16, Math.min(16, -e.deltaX / 45));
    window.electronAPI?.sendMirrorScroll?.({ ...pos, hScroll, vScroll });
  };

  const handleCanvasKeyDown = async (e) => {
    if (!mirrorStatus.running || mirrorStatus.mode !== 'embedded') return;
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      captureShotActionRef.current?.();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      try {
        const clip = await navigator.clipboard.readText();
        if (clip) window.electronAPI?.sendMirrorText?.(clip);
      } catch {}
      return;
    }
    const specialMap = {
      Backspace: 'backspace',
      Enter: 'enter',
      Escape: 'back',
      Tab: 'tab',
      ArrowUp: 'dpad_up',
      ArrowDown: 'dpad_down',
      ArrowLeft: 'dpad_left',
      ArrowRight: 'dpad_right'
    };
    if (specialMap[e.key]) {
      e.preventDefault();
      window.electronAPI?.sendMirrorKey?.(specialMap[e.key]);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      window.electronAPI?.sendMirrorText?.(e.key);
    }
  };

  const handleSendKey = async (keyName, label) => {
    haptic.tick();
    const res = await window.electronAPI?.sendMirrorKey?.(keyName);
    if (!res?.success) {
      onNotifyToast?.({
        uniqueID: 'mirror-key-err',
        type: 'warning',
        body: res?.error || `Connect an ADB phone to send ${label}`
      });
    }
  };

  const handleRotate = async () => {
    haptic.tick();
    const currentlyActive = (streamSize.width > 0 && streamSize.width > streamSize.height) || rotateToggled;
    const optimisticNext = !currentlyActive;
    setRotateToggled(optimisticNext);
    try {
      const res = await window.electronAPI?.rotateMirrorDevice?.();
      if (res && typeof res.landscape === 'boolean') {
        setRotateToggled(res.landscape);
      } else if (res && res.success === false) {
        setRotateToggled(currentlyActive);
        onNotifyToast?.({ uniqueID: 'mirror-rot-err', type: 'warning', body: 'Could not rotate device screen' });
      }
    } catch {
      setRotateToggled(currentlyActive);
    }
  };

  const clearPowerHoldTimer = () => {
    if (powerHoldTimerRef.current) {
      clearTimeout(powerHoldTimerRef.current);
      powerHoldTimerRef.current = null;
    }
    setIsPowerHolding(false);
  };

  const handlePowerPointerDown = () => {
    if (!isAdbReady) return;
    clearPowerHoldTimer();
    powerHoldTriggeredRef.current = false;
    setIsPowerHolding(true);
    powerHoldTimerRef.current = setTimeout(async () => {
      powerHoldTriggeredRef.current = true;
      setIsPowerHolding(false);
      haptic.tick();
      const res = await window.electronAPI?.sendMirrorKey?.('power_long');
      if (res?.success) {
        const msg = res.via?.includes('samsung')
          ? 'Power Menu (Side + Vol Down)'
          : res.via?.includes('volup')
            ? 'Power Menu (Power + Vol Up)'
            : 'Power Menu opened';
        onNotifyToast?.({ uniqueID: 'mirror-pwr-menu', type: 'info', body: msg });
      } else {
        onNotifyToast?.({ uniqueID: 'mirror-key-err', type: 'warning', body: res?.error || 'Could not trigger Power Menu' });
      }
    }, 550);
  };

  const handlePowerPointerUp = () => {
    const alreadyLongPressed = powerHoldTriggeredRef.current;
    clearPowerHoldTimer();
    if (!isAdbReady || alreadyLongPressed) return;
    handleSendKey('power', 'Power');
  };

  const restartMirrorWithOptions = async (overrides = {}) => {
    if (isBusy) return { success: false };
    setIsBusy(true);
    isStartingRef.current = true;
    try {
      if (composedRecorderRef.current?.active) {
        await composedRecorderRef.current.stop();
        composedRecorderRef.current = null;
        await window.electronAPI?.stopMirrorRecording?.();
      }
      lastToastedErrRef.current = null;
      setCapturedPreview(null);
      resetDecoder();
      const nextOpts = {
        preset,
        turnScreenOff,
        stayAwake,
        audioForward,
        popout: mirrorStatus.mode === 'popout',
        ...overrides
      };
      const res = await window.electronAPI?.startScreenMirror?.(nextOpts);
      if (res?.success) {
        setMirrorStatus((prev) => ({ ...prev, ...res }));
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: 'mirror-error', type: 'warning', body: res.error });
      }
      return res;
    } finally {
      isStartingRef.current = false;
      setIsBusy(false);
    }
  };

  const handleSelectPreset = async (nextId) => {
    haptic.tick();
    setPreset(nextId);
    if (mirrorStatus.running) {
      await restartMirrorWithOptions({ preset: nextId });
      const label = QUALITY_PRESETS.find(p => p.id === nextId)?.label || nextId;
      onNotifyToast?.({ uniqueID: 'mirror-preset', type: 'info', body: `Switched quality to ${label}` });
    }
  };

  const handleToggleScreenOff = async (val) => {
    const next = Boolean(val);
    setTurnScreenOff(next);
    if (mirrorStatus.running) {
      if (mirrorStatus.mode === 'popout') {
        await restartMirrorWithOptions({ turnScreenOff: next });
      } else {
        window.electronAPI?.setMirrorDisplayPower?.(!next);
      }
    }
  };

  const handleToggleStayAwake = async (val) => {
    const next = Boolean(val);
    setStayAwake(next);
    if (mirrorStatus.running) {
      await restartMirrorWithOptions({ stayAwake: next });
    }
  };

  const handleToggleAudio = async (val) => {
    const next = Boolean(val);
    const activeRecording = Boolean(recStatus?.active || composedRecorderRef.current?.active);
    if (mirrorStatus.running && !activeRecording && isBusy) return;

    setAudioForward(next);
    audioForwardRef.current = next;
    audioPlayerRef.current?.setMuted(!next);

    if (!mirrorStatus.running) return;

    if (mirrorStatus.mode === 'popout' || !activeRecording) {
      const res = await restartMirrorWithOptions({ audioForward: next });
      if (res?.success) {
        onNotifyToast?.({
          uniqueID: 'mirror-audio',
          type: 'info',
          body: next ? 'Audio routed to PC speakers' : 'Audio restored to phone speakers'
        });
      }
      return;
    }

    const res = await window.electronAPI?.setMirrorAudio?.(next);
    if (res?.success) {
      onNotifyToast?.({
        uniqueID: 'mirror-audio',
        type: 'info',
        body: next
          ? 'Audio routed to PC speakers'
          : 'PC speakers muted — phone audio resumes after recording stops'
      });
    } else if (res?.error) {
      onNotifyToast?.({ uniqueID: 'mirror-audio-err', type: 'warning', body: res.error });
    }
  };

  const waitForStreamFrameReady = async (timeoutMs = 5500) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (hasRenderedRef.current && streamSizeRef.current.width > 0 && streamSizeRef.current.height > 0) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    return streamSizeRef.current.width > 0 && streamSizeRef.current.height > 0;
  };

  const handleToggleRecording = async () => {
    if (isRecordingBusy) return;
    haptic.tick();
    setIsRecordingBusy(true);
    try {
      if (recStatus?.active || composedRecorderRef.current?.active) {
        await composedRecorderRef.current?.stop();
        composedRecorderRef.current = null;
        const res = await window.electronAPI?.stopMirrorRecording?.();
        if (res?.success) {
          setRecStatus(null);
          setLastRecordedClip(res);
          if (!audioForwardRef.current && mirrorStatus.running && mirrorStatus.audioAvailable) {
            const rst = await restartMirrorWithOptions({ audioForward: false });
            if (rst?.success) {
              onNotifyToast?.({
                uniqueID: 'mirror-audio',
                type: 'info',
                body: 'Audio restored to phone speakers'
              });
            }
          }
        } else if (res?.error) {
          onNotifyToast?.({ uniqueID: 'mirror-rec-err', type: 'warning', body: res.error });
        }
        return;
      }

      if (!mirrorStatus.running) {
        if (!isAdbReady || !mirrorStatus.ready) return;
        setIsBusy(true);
        isStartingRef.current = true;
        try {
          lastToastedErrRef.current = null;
          setCapturedPreview(null);
          resetDecoder();
          const startRes = await window.electronAPI?.startScreenMirror?.({
            preset,
            turnScreenOff,
            stayAwake,
            audioForward,
            popout: false
          });
          if (!startRes?.success) {
            onNotifyToast?.({
              uniqueID: 'mirror-error',
              type: 'warning',
              body: startRes?.error || 'Could not start Screen Mirror for recording.'
            });
            return;
          }
          setMirrorStatus((prev) => ({ ...prev, ...startRes }));
          addLog?.('success', `Live Screen Mirror active inside Driver Hub (${preset.toUpperCase()}).`);
        } finally {
          isStartingRef.current = false;
          setIsBusy(false);
        }
      }

      const ready = await waitForStreamFrameReady(5500);
      if (!ready) {
        onNotifyToast?.({
          uniqueID: 'mirror-rec-err',
          type: 'warning',
          body: 'Waiting for first display frame timed out. Keep screen unlocked and retry.'
        });
        return;
      }

      const srcW = streamSizeRef.current.width || mirrorStatus.width || 720;
      const srcH = streamSizeRef.current.height || mirrorStatus.height || 1600;
      const compCfg = computeComposedCanvasConfig(srcW, srcH, recordFramingRef.current, preset);

      const composer = new MirrorComposedRecorder({
        onChunk: (payload) => window.electronAPI?.pushMirrorRecordedVideo?.(payload),
        onError: (err) => {
          console.warn('Composed recorder error:', err?.message || err);
        }
      });

      try {
        await composer.start({
          width: compCfg.width,
          height: compCfg.height,
          bitrate: compCfg.bitrate,
          previewCanvas: canvasRef.current,
          initialPtsUs: lastDecodedPtsUsRef.current
        });
      } catch (encErr) {
        onNotifyToast?.({
          uniqueID: 'mirror-rec-err',
          type: 'warning',
          body: encErr?.message || 'Could not initialize MP4 encoder.'
        });
        return;
      }

      const recRes = await window.electronAPI?.startMirrorRecording?.({
        includeAudio: recordAudioRef.current,
        composedMode: true,
        width: compCfg.width,
        height: compCfg.height
      });

      if (!recRes?.success) {
        await composer.stop().catch(() => {});
        onNotifyToast?.({ uniqueID: 'mirror-rec-err', type: 'warning', body: recRes?.error || 'Could not start recording.' });
        return;
      }

      composedRecorderRef.current = composer;
      recSyncedAtRef.current = { elapsedMs: recRes.elapsedMs || 0, at: Date.now() };
      setRecStatus(recRes);
      addLog?.('info', `Started single-MP4 screen recording (${compCfg.width}x${compCfg.height}).`);
      if (!audioForwardRef.current && recordAudioRef.current) {
        addLog?.('info', 'Recording video only — turn on "Route phone audio to PC" to capture sound.');
      }
    } finally {
      setIsRecordingBusy(false);
    }
  };

  const handlePauseResumeRecording = async () => {
    if (!recStatus?.active || isRecordingBusy) return;
    haptic.tick();
    if (recStatus.paused) {
      const res = await window.electronAPI?.resumeMirrorRecording?.();
      if (res?.success) {
        composedRecorderRef.current?.resume();
        recSyncedAtRef.current = { elapsedMs: res.elapsedMs || 0, at: Date.now() };
        setRecStatus(res);
      }
    } else {
      composedRecorderRef.current?.pause();
      const res = await window.electronAPI?.pauseMirrorRecording?.();
      if (res?.success) {
        recSyncedAtRef.current = { elapsedMs: res.elapsedMs || 0, at: Date.now() };
        setRecStatus(res);
      }
    }
  };

  const handleOpenRecordedClip = async (filePath) => {
    if (!filePath) return;
    haptic.tick();
    const res = await window.electronAPI?.openMirrorCapture?.(filePath);
    if (!res?.success) {
      onNotifyToast?.({
        uniqueID: 'mirror-clip-err',
        type: 'warning',
        body: res?.error || 'Could not open recording file.'
      });
    }
  };

  const handleCaptureScreenshot = async () => {
    if (!isAdbReady || isCapturing) return;
    haptic.tick();
    setIsCapturing(true);
    try {
      let canvasDataUrl = null;
      if (mirrorStatus.running && mirrorStatus.mode === 'embedded' && hasRenderedRef.current && canvasRef.current) {
        try {
          canvasDataUrl = canvasRef.current.toDataURL('image/png');
        } catch {}
      }
      const res = await window.electronAPI?.captureMirrorScreenshot?.(canvasDataUrl, {
        copyToClipboard: copyShotsRef.current
      });
      if (res?.success) {
        if (!mirrorStatus.running) {
          setCapturedPreview(res);
        }
        addLog?.(
          'success',
          `Saved device screenshot${res.copiedToClipboard ? ' & copied to clipboard' : ''}: ${res.filePath}`
        );
        onNotifyToast?.({
          uniqueID: 'mirror-shot-ok',
          type: 'success',
          body: res.copiedToClipboard
            ? 'Screenshot saved & copied — ready to Ctrl+V'
            : 'Screenshot saved cleanly'
        });
      } else {
        onNotifyToast?.({
          uniqueID: 'mirror-shot-err',
          type: 'warning',
          body: res?.error || 'Could not capture device screen'
        });
      }
    } finally {
      setIsCapturing(false);
    }
  };
  useEffect(() => {
    captureShotActionRef.current = handleCaptureScreenshot;
  });

  const handleCopyCapturedPreview = async () => {
    if (!capturedPreview) return;
    haptic.tick();
    const res = await window.electronAPI?.copyMirrorImage?.(capturedPreview.filePath || capturedPreview.dataUrl);
    if (res?.success) {
      setCopiedShotFeedback(true);
      if (copyFeedbackTimerRef.current) clearTimeout(copyFeedbackTimerRef.current);
      copyFeedbackTimerRef.current = setTimeout(() => {
        setCopiedShotFeedback(false);
      }, 1800);
      onNotifyToast?.({
        uniqueID: 'mirror-shot-copy',
        type: 'success',
        body: 'Copied to Windows clipboard — ready to Ctrl+V'
      });
    } else {
      onNotifyToast?.({
        uniqueID: 'mirror-shot-copy-err',
        type: 'warning',
        body: res?.error || 'Could not copy screenshot to clipboard'
      });
    }
  };

  const handleSyncEngine = async () => {
    if (isSyncingEngine) return;
    haptic.tick();
    setIsSyncingEngine(true);
    setSyncProgress({ percent: 5, message: 'Checking DriverHub GitHub manifest...' });
    try {
      const res = await window.electronAPI?.syncScrcpyEngine?.();
      if (res?.success) {
        setMirrorStatus((prev) => ({ ...prev, ...res }));
        onNotifyToast?.({
          uniqueID: 'scrcpy-synced',
          type: 'success',
          body: `scrcpy v${res.version} ready`
        });
      } else {
        onNotifyToast?.({
          uniqueID: 'scrcpy-sync-err',
          type: 'warning',
          body: res?.error || 'Could not sync scrcpy online'
        });
      }
    } finally {
      setIsSyncingEngine(false);
      setTimeout(() => setSyncProgress(null), 1200);
    }
  };

  const handleStageDragEnter = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleStageDragOver = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleStageDragLeave = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const reportMirrorTransferResult = (res, fallbackErr = 'Could not transfer file.') => {
    if (res?.success) {
      const parts = [];
      if (res.installedCount > 0) parts.push(`Installed ${res.installedCount} APK`);
      if (res.pushedCount > 0) parts.push(`Sent ${res.pushedCount} file(s) to Downloads`);
      const summary = parts.join(' & ') || 'Transfer completed cleanly';
      addLog?.('success', summary);
      onNotifyToast?.({ uniqueID: 'mirror-drop-ok', type: 'success', body: summary });
    } else if (res?.cancelled) {
      addLog?.('info', 'File transfer cancelled.');
      onNotifyToast?.({ uniqueID: 'mirror-drop-cancel', type: 'info', body: 'File transfer cancelled' });
    } else {
      const msg = res?.error || fallbackErr;
      addLog?.('warning', msg);
      onNotifyToast?.({ uniqueID: 'mirror-drop-err', type: 'warning', body: msg });
    }
  };

  const handleStageDrop = async (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    if (!isAdbReady) {
      onNotifyToast?.({
        uniqueID: 'mirror-drop-noadb',
        type: 'warning',
        body: 'Connect an authorized ADB phone before dropping APKs or files.'
      });
      return;
    }

    const fileList = Array.from(e.dataTransfer.files);
    const paths = fileList
      .map(f => window.electronAPI?.getDroppedFilePath?.(f) || f.path || '')
      .filter(Boolean);

    if (paths.length === 0) {
      onNotifyToast?.({ uniqueID: 'mirror-drop-empty', type: 'warning', body: 'Could not resolve dropped file path.' });
      return;
    }

    haptic.tick();
    const res = await window.electronAPI?.dropMirrorFiles?.(paths);
    reportMirrorTransferResult(res, 'Could not transfer dropped file.');
  };

  const handlePickFiles = async () => {
    if (!isAdbReady) {
      onNotifyToast?.({
        uniqueID: 'mirror-drop-noadb',
        type: 'warning',
        body: 'Connect an authorized ADB phone before installing APKs or sending files.'
      });
      return;
    }
    if (isPickingFiles || dropStatus?.active) return;

    haptic.tick();
    setIsPickingFiles(true);
    try {
      const res = await window.electronAPI?.pickMirrorFiles?.();
      if (!res || res.canceled) return;
      reportMirrorTransferResult(res, 'Could not transfer selected file.');
    } catch (err) {
      onNotifyToast?.({
        uniqueID: 'mirror-drop-err',
        type: 'warning',
        body: err?.message || 'File picker failed.'
      });
    } finally {
      setIsPickingFiles(false);
    }
  };

  const handleEnableWirelessMirror = async () => {
    if (isWirelessBusy || recStatus?.active) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.enableWirelessMirror?.();
      await refreshStatus();
      if (res?.success) {
        const msg = res.restartedMirror
          ? `Live mirror switched to Wi-Fi (${res.ip}:5555) — safe to unplug USB`
          : `Wireless Wi-Fi ready (${res.ip}:5555) — safe to unplug USB cable`;
        addLog?.('success', msg);
        onNotifyToast?.({ uniqueID: 'mirror-wifi-on', type: 'success', body: msg });
      } else {
        onNotifyToast?.({
          uniqueID: 'mirror-wifi-err',
          type: 'warning',
          body: res?.error || 'Could not enable Wireless Wi-Fi Mirror.'
        });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: 'mirror-wifi-err',
        type: 'warning',
        body: err?.message || 'Wireless setup failed.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const handleConnectWireless = async (targetOverride = null) => {
    if (isWirelessBusy || recStatus?.active) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const target = typeof targetOverride === 'string' && targetOverride.trim()
        ? targetOverride.trim()
        : manualIpInput.trim();
      const res = await window.electronAPI?.connectWirelessMirror?.(target || null);
      await refreshStatus();
      if (res?.success) {
        setShowManualIp(false);
        setManualIpInput('');
        addLog?.('success', `Connected to Wireless Wi-Fi ADB (${res.target}).`);
        onNotifyToast?.({
          uniqueID: 'mirror-wifi-on',
          type: 'success',
          body: `Wireless Wi-Fi connected (${res.target})`
        });
      } else {
        onNotifyToast?.({
          uniqueID: 'mirror-wifi-err',
          type: 'warning',
          body: res?.error || 'Could not connect to wireless phone IP.'
        });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: 'mirror-wifi-err',
        type: 'warning',
        body: err?.message || 'Wireless connection failed.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const handleDisconnectWireless = async () => {
    if (isWirelessBusy || recStatus?.active) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.disconnectWirelessMirror?.();
      await refreshStatus();
      if (res?.success) {
        addLog?.('info', 'Disconnected Wireless Wi-Fi ADB.');
        onNotifyToast?.({
          uniqueID: 'mirror-wifi-off',
          type: 'info',
          body: 'Wireless Wi-Fi ADB disconnected'
        });
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: 'mirror-wifi-err', type: 'warning', body: res.error });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: 'mirror-wifi-err',
        type: 'warning',
        body: err?.message || 'Could not disconnect Wi-Fi ADB.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const handleSwitchTransport = async (mode) => {
    if (isWirelessBusy || recStatus?.active || !mode) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.setMirrorTransport?.(mode);
      await refreshStatus();
      if (res?.success) {
        addLog?.('info', `Mirror transport switched to ${mode === 'wifi' ? 'Wi-Fi' : 'USB'}.`);
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: 'mirror-wifi-err', type: 'warning', body: res.error });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: 'mirror-wifi-err',
        type: 'warning',
        body: err?.message || 'Could not switch transport.'
      });
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const hasUsbTransport = Boolean(mirrorStatus.usbSerial || deviceStatus?.usbSerial);
  const hasWifiTransport = Boolean(mirrorStatus.wifiSerial || deviceStatus?.wifiSerial);
  const activeTransport = (mirrorStatus.running && mirrorStatus.transport)
    || deviceStatus?.transport
    || mirrorStatus.transport
    || (hasWifiTransport && !hasUsbTransport ? 'wifi' : hasUsbTransport ? 'usb' : null);
  const activeWifiIp = mirrorStatus.wirelessIp
    || deviceStatus?.wirelessIp
    || (mirrorStatus.wifiSerial?.includes(':') ? mirrorStatus.wifiSerial.split(':')[0] : null);
  const savedWireless = mirrorStatus.savedWireless || null;

  const activePresetMeta = QUALITY_PRESETS.find(p => p.id === preset) || QUALITY_PRESETS[0];
  const isLandscape = streamSize.width > 0 && streamSize.width > streamSize.height;
  const embeddedLive = mirrorStatus.running && mirrorStatus.mode === 'embedded';
  const isRotateHighlighted = embeddedLive && (isLandscape || rotateToggled);
  const displayElapsed = mirrorStatus.running && mirrorStatus.startedAt ? elapsedSeconds : 0;
  const activeHz = mirrorStatus.refreshRateHz;
  const leftStageSummary = embeddedLive && streamSize.width > 0
    ? `${streamSize.width}×${streamSize.height}${activeHz ? ` · ${activeHz} Hz` : ''}${liveFps >= 3 ? ` · ${liveFps} fps` : ''}`
    : `${mirrorStatus.resolution || activePresetMeta.detail}${activeHz ? ` · ${activeHz} Hz` : ' · 60 fps'}`;

  const targetRatio = streamSize.width > 0 && streamSize.height > 0
    ? streamSize.width / streamSize.height
    : 9 / 19.5;
  let bezelStyle;
  if (stageSize.width > 40 && stageSize.height > 40) {
    const maxW = Math.max(160, stageSize.width - 12);
    const maxH = Math.max(220, stageSize.height - 4);
    let fitW = Math.round(maxH * targetRatio);
    let fitH = Math.round(maxH);
    if (fitW > maxW) {
      fitW = Math.round(maxW);
      fitH = Math.round(maxW / targetRatio);
    }
    bezelStyle = { width: `${fitW}px`, height: `${fitH}px` };
  }

  const activeRecSeconds = recStatus?.active
    ? Math.max(recDisplaySecs, Math.floor((recStatus.elapsedMs || 0) / 1000))
    : 0;

  const hudPrimaryTempC = Number.isFinite(telemetry?.thermal?.skinTempC)
    ? telemetry.thermal.skinTempC
    : (Number.isFinite(telemetry?.battery?.tempC) ? telemetry.battery.tempC : null);
  const hudTempTone = (hudPrimaryTempC ?? 0) >= 43
    ? 'text-rose-400'
    : (hudPrimaryTempC ?? 0) >= 38
      ? 'text-amber-300'
      : 'text-emerald-300';
  const telemetryTempTone = (hudPrimaryTempC ?? 0) >= 43 || (telemetry?.thermal?.statusCode ?? 0) >= 2
    ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
    : (hudPrimaryTempC ?? 0) >= 38 || telemetry?.thermal?.statusCode === 1
      ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20';
  const hudFpsDisplay = embeddedLive
    ? (liveFps >= 3 ? `${liveFps} FPS` : (activeHz ? `${activeHz} Hz` : 'Live'))
    : (activeHz ? `${activeHz} Hz` : 'Idle');
  const hudWattsDisplay = Number.isFinite(telemetry?.battery?.watts)
    ? `${telemetry.battery.watts > 0 ? '+' : ''}${telemetry.battery.watts.toFixed(1)}W`
    : (Number.isFinite(telemetry?.battery?.level) ? `${telemetry.battery.level}%` : null);
  const ramPct = telemetry?.ram?.percent ?? 0;
  const ramBarColor = ramPct >= 90 ? 'bg-rose-500' : ramPct >= 78 ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="relative flex-1 flex flex-col h-full bg-transparent overflow-hidden no-drag-region select-none">
      {/* FLOATING TOP HEADER ISLAND */}
      <div className="shrink-0 pt-3 px-6 z-20">
        <div className="max-w-5xl mx-auto rounded-2xl dh-glass-chrome dh-floating-panel border px-5 py-3.5 transition-colors flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                {t('mirror.title', 'Screen Mirror')}
              </h2>
              {isAdbReady ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                  {activeTransport === 'wifi'
                    ? <Wifi className="w-3 h-3 shrink-0" />
                    : <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                  <span>
                    {deviceStatus.model || 'Android Device'} · {activeTransport === 'wifi' ? `Wi-Fi${activeWifiIp ? ` (${activeWifiIp})` : ''}` : 'USB'}
                  </span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onNavigateToMonitor}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 cursor-pointer hover:bg-amber-500/15 transition-colors"
                >
                  <AlertCircle className="w-3 h-3" />
                  <span>{t('mirror.waitingAdb', 'Connect ADB phone')}</span>
                </button>
              )}
            </div>
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-0.5 truncate">
              {t('mirror.subtitle', 'In-app H.264 mirror with mouse swipe, keyboard & wheel scroll')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isClearWebGL ? (
              <AdaptiveButtonGroup ariaLabel="Mirror utilities" material="clear" size="sm">
                {mirrorStatus.capturesDir && (
                  <>
                    <CleanTooltip content="Open Captures folder (screenshots & MP4 clips)" placement="below">
                      <AdaptiveButtonGroupItem
                        ariaLabel="Open Captures folder (screenshots & MP4 clips)"
                        onClick={() => window.electronAPI?.openFolder?.(mirrorStatus.capturesDir)}
                      >
                        <FolderOpen className="w-3.5 h-3.5 stroke-[1.75]" />
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                    <AdaptiveButtonGroupSeparator />
                  </>
                )}
                <CleanTooltip
                  content={isAdmin
                    ? 'Install .apk apps or push files to phone (recommended in Administrator mode)'
                    : 'Select .apk packages to install or files to send to Downloads'}
                  placement="below"
                >
                  <AdaptiveButtonGroupItem
                    ariaLabel={isPickingFiles || dropStatus?.active ? 'Sending files' : 'Send APK or file'}
                    disabled={isPickingFiles || Boolean(dropStatus?.active)}
                    onClick={handlePickFiles}
                  >
                    {isPickingFiles || dropStatus?.active
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin stroke-[1.75]" />
                      : <PackageImport className="w-3.5 h-3.5 stroke-[1.75]" />}
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
                <AdaptiveButtonGroupSeparator />
                <CleanTooltip content="Launch in separate external scrcpy window" placement="below">
                  <AdaptiveButtonGroupItem
                    ariaLabel="Pop Out window"
                    disabled={isBusy || !mirrorStatus.ready}
                    onClick={() => { void handleToggleMirror(true); }}
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" />
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
              </AdaptiveButtonGroup>
            ) : (
              <>
                {mirrorStatus.capturesDir && (
                  <CleanTooltip content="Open Captures folder (screenshots & MP4 clips)" placement="below">
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.openFolder?.(mirrorStatus.capturesDir)}
                      className="h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98]"
                    >
                      <FolderOpen className="w-3.5 h-3.5 stroke-[1.75]" />
                      <span>Captures</span>
                    </button>
                  </CleanTooltip>
                )}

                <CleanTooltip
                  content={isAdmin
                    ? 'Install .apk apps or push files to phone (recommended in Administrator mode)'
                    : 'Select .apk packages to install or files to send to Downloads'}
                  placement="below"
                >
                  <button
                    type="button"
                    disabled={isPickingFiles || Boolean(dropStatus?.active)}
                    onClick={handlePickFiles}
                    className="h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 active:scale-[0.98]"
                  >
                    {isPickingFiles || dropStatus?.active
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin stroke-[1.75]" />
                      : <PackageImport className="w-3.5 h-3.5 stroke-[1.75]" />}
                    <span>{isPickingFiles || dropStatus?.active ? 'Sending...' : 'Send APK / File'}</span>
                  </button>
                </CleanTooltip>

                <CleanTooltip content="Launch in separate external scrcpy window" placement="below">
                  <button
                    type="button"
                    disabled={isBusy || !mirrorStatus.ready}
                    onClick={() => handleToggleMirror(true)}
                    className="h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 active:scale-[0.98]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" />
                    <span>Pop Out</span>
                  </button>
                </CleanTooltip>
              </>
            )}

            <AdaptiveButton
              variant={mirrorStatus.running ? 'danger' : 'primary'}
              size="md"
              disabled={(!mirrorStatus.running && isBusy) || (!mirrorStatus.ready && !mirrorStatus.running)}
              onClick={() => { void handleToggleMirror(false); }}
              label={mirrorStatus.running ? 'Stop Mirror' : 'Start Mirror'}
              icon={
                isBusy && !mirrorStatus.running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : mirrorStatus.running ? (
                  <Square className={cn('w-3.5 h-3.5', !isClearWebGL && 'text-rose-500')} />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )
              }
              className={cn(
                'h-9 px-4 rounded-lg text-xs',
                mirrorStatus.running
                  ? 'bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-800 dark:text-[#ededed]'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
              )}
            />
          </div>
        </div>
      </div>

      {/* MAIN TWIN FLOATING PANELS */}
      <div className="flex-1 min-h-0 px-6 pt-2.5 pb-2.5 flex flex-col">
        <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 grid grid-cols-12 gap-3.5">
          {/* LEFT STAGE: LIVE IN-APP CANVAS BEZEL + HARDWARE KEYS + DRAG & DROP */}
          <div
            onDragEnter={handleStageDragEnter}
            onDragOver={handleStageDragOver}
            onDragLeave={handleStageDragLeave}
            onDrop={handleStageDrop}
            className={cn(
              isExpandedStage
                ? 'absolute inset-x-6 top-3 bottom-3 z-50 rounded-2xl border p-3.5 flex flex-col justify-between gap-2 overflow-hidden bg-[#fafafa] dark:bg-[#141416] border-black/[0.1] dark:border-white/[0.1] shadow-2xl'
                : 'col-span-12 lg:col-span-7 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-3 flex flex-col justify-between gap-2 overflow-hidden relative'
            )}
          >
            <div className="relative z-10 flex items-center justify-between gap-3 text-[11px] font-sans text-neutral-500 dark:text-[#85858b] shrink-0 overflow-visible">
              <span className="font-mono tabular-nums whitespace-nowrap shrink-0">{leftStageSummary}</span>
              <div className="flex items-center gap-2.5 min-w-0 shrink-0">
                {recStatus?.active ? (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 font-medium tabular-nums whitespace-nowrap',
                      recStatus.paused
                        ? 'text-amber-600 dark:text-amber-300'
                        : 'text-rose-600 dark:text-rose-400'
                    )}
                  >
                    <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', recStatus.paused ? 'bg-amber-500' : 'bg-rose-500 animate-pulse')} />
                    <span>{recStatus.paused ? 'Paused' : 'Rec'}</span>
                    <span className="font-mono">{formatDuration(activeRecSeconds)}</span>
                    {recStatus.bytesWritten >= 10240 && (
                      <span className="text-neutral-500 dark:text-[#a1a1a6] font-normal">
                        · {formatTransferBytes(recStatus.bytesWritten)}
                      </span>
                    )}
                  </span>
                ) : (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 font-medium tabular-nums whitespace-nowrap',
                      mirrorStatus.running ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-500 dark:text-[#85858b]'
                    )}
                  >
                    <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', mirrorStatus.running ? 'bg-emerald-500 animate-pulse' : 'bg-neutral-400 dark:bg-[#73737a]')} />
                    <span>
                      {mirrorStatus.running
                        ? (mirrorStatus.mode === 'popout' ? 'Pop-out' : 'Live')
                        : (capturedPreview ? 'Snapshot' : 'Idle')}
                    </span>
                    {mirrorStatus.running && (
                      <span className="font-mono">{formatDuration(displayElapsed)}</span>
                    )}
                  </span>
                )}
                <CleanTooltip content={isExpandedStage ? 'Exit full view (Esc)' : 'Expand full view'} placement="below">
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setIsExpandedStage(v => !v);
                    }}
                    aria-label={isExpandedStage ? 'Exit full view' : 'Expand full view'}
                    className={cn(
                      'h-7 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-[11px] font-sans font-medium transition-colors cursor-pointer active:scale-[0.97]',
                      isExpandedStage
                        ? 'bg-emerald-600/15 dark:bg-emerald-500/20 border-emerald-600/40 text-emerald-700 dark:text-emerald-300 shadow-xs'
                        : 'bg-white/85 dark:bg-[#19191b]/85 border-black/[0.08] dark:border-white/[0.1] text-neutral-700 dark:text-[#d4d4d8] hover:text-neutral-900 dark:hover:text-[#ededed]'
                    )}
                  >
                    {isExpandedStage ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                    <span>{isExpandedStage ? 'Exit' : 'Full'}</span>
                  </button>
                </CleanTooltip>
              </div>
            </div>

            {/* Detached Live Telemetry HUD Strip Above Bezel (never clips or blocks phone display) */}
            {showTelemetryHud && isAdbReady && (
              <div className="shrink-0 flex items-center justify-center">
                <div
                  aria-label="Live telemetry HUD"
                  className="max-w-full px-3 py-1 rounded-full bg-neutral-900/90 dark:bg-black/75 border border-black/10 dark:border-white/15 shadow-sm inline-flex items-center gap-2 text-[11px] font-mono tabular-nums text-white/95 whitespace-nowrap overflow-hidden"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  <span>{hudFpsDisplay}</span>
                  {hudPrimaryTempC !== null && (
                    <>
                      <span className="text-white/35">·</span>
                      <span className={hudTempTone}>{hudPrimaryTempC.toFixed(1)}°C</span>
                    </>
                  )}
                  {hudWattsDisplay && (
                    <>
                      <span className="text-white/35">·</span>
                      <span>{hudWattsDisplay}</span>
                    </>
                  )}
                  {Number.isFinite(telemetry?.ram?.usedGb) && Number.isFinite(telemetry?.ram?.totalGb) && (
                    <>
                      <span className="text-white/35">·</span>
                      <span className="text-white/80">{telemetry.ram.usedGb}/{telemetry.ram.totalGb} GB</span>
                    </>
                  )}
                  {telemetry?.foreground?.appLabel && (isExpandedStage || isLandscape) && (
                    <>
                      <span className="text-white/35">·</span>
                      <span className="text-emerald-300 truncate max-w-[140px]">{telemetry.foreground.appLabel}</span>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Interactive Phone Display Bezel — Dynamically Adapts to Window & Device Ratio */}
            <div ref={stageRef} className="flex-1 min-h-0 flex items-center justify-center py-0.5 overflow-hidden">
              <div
                className={cn(
                  'rounded-[24px] border-[3px] border-neutral-800 dark:border-neutral-700 bg-black shadow-lg p-1.5 flex flex-col relative overflow-hidden transition-all duration-150',
                  !bezelStyle && (isLandscape ? 'w-full max-w-[460px] aspect-[19.5/9]' : 'h-full aspect-[9/19.5]')
                )}
                style={bezelStyle}
              >
                {/* Live Hardware-Decoded WebCodecs Canvas */}
                <canvas
                  ref={canvasRef}
                  tabIndex={0}
                  data-glass-skip=""
                  data-native-wheel="true"
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  onWheel={handleCanvasWheel}
                  onKeyDown={handleCanvasKeyDown}
                  className={cn(
                    'w-full h-full rounded-[17px] bg-black outline-none focus:outline-none focus-visible:outline-none',
                    embeddedLive ? 'cursor-pointer block' : 'hidden'
                  )}
                />

                {/* Connecting Overlay While First Keyframe Arrives */}
                {embeddedLive && !hasRenderedFrame && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#08120e] text-center px-4 gap-2.5 z-10">
                    <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                    <div className="text-xs font-medium text-white">Starting scrcpy video stream...</div>
                    <div className="text-[10.5px] font-mono text-emerald-300/80">Waiting for first H.264 keyframe</div>
                  </div>
                )}

                {/* Drag-over target ONLY (never covers mirrored screen once file transfer starts) */}
                {isDragOver && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#061811]/88 backdrop-blur-sm border-2 border-dashed border-emerald-400/70 rounded-[17px] text-center px-4 gap-2.5 pointer-events-none">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                      <PackageImport className="w-5 h-5" />
                    </div>
                    <div className="text-xs font-semibold text-white">Drop APK to Install</div>
                    <p className="text-[10.5px] text-emerald-200/80 leading-snug">
                      Any non-APK file pushes to /sdcard/Download without interrupting mirror
                    </p>
                  </div>
                )}

                {/* Non-blocking Corner Progress Pill when Full View (expanded) is active */}
                {isExpandedStage && dropStatus?.active && (
                  <div className="absolute top-2.5 right-2.5 z-30 w-64 max-w-[calc(100%-20px)] rounded-xl bg-black/75 backdrop-blur-md border border-emerald-400/35 px-3 py-2 text-white shadow-lg">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-medium min-w-0">
                      <span className="truncate min-w-0 text-emerald-300" title={dropStatus.fileName}>{dropStatus.fileName}</span>
                      <span className="shrink-0 font-mono tabular-nums">{dropStatus.percent || 0}%</span>
                    </div>
                    <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden my-1.5">
                      <div className="h-full bg-emerald-400 transition-[width] duration-200" style={{ width: `${dropStatus.percent || 0}%` }} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono tabular-nums text-neutral-300">
                      <span>{formatTransferBytes(dropStatus.transferredBytes)} / {formatTransferBytes(dropStatus.totalBytes)}</span>
                      <span>{dropStatus.speedBps > 0 ? `${formatTransferBytes(dropStatus.speedBps)}/s` : 'Starting...'}</span>
                    </div>
                  </div>
                )}

                {/* Idle / Pop-Out / Screenshot Overlay */}
                {!embeddedLive && (
                  capturedPreview?.dataUrl ? (
                    <div className="relative w-full h-full">
                      <img
                        src={capturedPreview.dataUrl}
                        alt="Device screen capture"
                        className="w-full h-full object-contain rounded-[17px] bg-black"
                      />
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => { void handleCopyCapturedPreview(); }}
                          className="h-7 px-2.5 rounded-lg bg-black/70 hover:bg-black/85 backdrop-blur-md border border-white/15 text-[11px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          {copiedShotFeedback ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedShotFeedback ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          aria-label="Close snapshot preview"
                          onClick={() => setCapturedPreview(null)}
                          className="w-7 h-7 rounded-lg bg-black/70 hover:bg-black/85 backdrop-blur-md border border-white/15 text-white/85 hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-center px-3 gap-3 bg-gradient-to-b from-[#0f241c] to-[#08120e] rounded-[17px]">
                      <div
                        className={cn(
                          'w-11 h-11 rounded-2xl border flex items-center justify-center',
                          mirrorStatus.running
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                            : 'bg-white/[0.06] border-white/15 text-neutral-300'
                        )}
                      >
                        {mirrorStatus.running ? <TvMinimalPlay className="w-5 h-5" play /> : <Smartphone className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {mirrorStatus.running
                            ? 'Pop-Out Window Active'
                            : isAdbReady
                              ? 'Ready to Mirror Live'
                              : 'Waiting for ADB Phone'}
                        </div>
                        <p className="text-[10.5px] text-neutral-300/75 mt-1 leading-snug">
                          {mirrorStatus.running
                            ? 'Streaming in detached SDL window.'
                            : isAdbReady
                              ? 'Click Start Mirror to display & control your phone right here.'
                              : 'Plug phone via USB with USB Debugging enabled.'}
                        </p>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Hardware Navigation Strip */}
            <div className="shrink-0 flex items-center justify-center gap-1 flex-wrap pt-2 border-t border-black/[0.06] dark:border-white/[0.06] overflow-visible">
              {isClearWebGL ? (
                <AdaptiveButtonGroup ariaLabel="Phone hardware controls" material="clear" size="sm">
                  {[
                    { id: 'back', label: 'Back', Icon: ArrowLeft },
                    { id: 'home', label: 'Home', Icon: Home },
                    { id: 'recents', label: 'Recents', Icon: Layers },
                    { id: 'volume_down', label: 'Volume Down', Icon: Volume1 },
                    { id: 'volume_up', label: 'Volume Up', Icon: Volume2 }
                  ].map((btn) => (
                    <CleanTooltip key={btn.id} content={btn.label} placement="above">
                      <AdaptiveButtonGroupItem
                        ariaLabel={btn.label}
                        disabled={!isAdbReady}
                        onClick={() => handleSendKey(btn.id, btn.label)}
                      >
                        <btn.Icon className="w-3.5 h-3.5 stroke-[1.75]" />
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                  ))}

                  <AdaptiveButtonGroupSeparator />

                  <CleanTooltip content="Click: lock/wake · Hold: Power menu" placement="above">
                    <AdaptiveButtonGroupItem
                      ariaLabel={isPowerHolding ? 'Holding power' : 'Power'}
                      active={isPowerHolding}
                      disabled={!isAdbReady}
                      onPointerDown={handlePowerPointerDown}
                      onPointerUp={handlePowerPointerUp}
                      onPointerLeave={clearPowerHoldTimer}
                      onPointerCancel={clearPowerHoldTimer}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSendKey('power', 'Power');
                        }
                      }}
                    >
                      <Power className={cn('w-3.5 h-3.5 stroke-[1.75]', isPowerHolding && 'text-emerald-600 dark:text-emerald-400')} />
                    </AdaptiveButtonGroupItem>
                  </CleanTooltip>

                  {embeddedLive && (
                    <CleanTooltip content="Rotate screen" placement="above">
                      <AdaptiveButtonGroupItem
                        ariaLabel="Rotate screen"
                        active={isRotateHighlighted}
                        onClick={handleRotate}
                      >
                        <DeviceRotate className={cn('w-3.5 h-3.5 stroke-[1.75]', isRotateHighlighted && 'text-emerald-600 dark:text-emerald-400')} />
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                  )}

                  <CleanTooltip
                    content={copyShotsToClipboard ? 'Take screenshot & copy for Ctrl+V (Ctrl+Shift+S)' : 'Take phone screenshot (Ctrl+Shift+S)'}
                    placement="above"
                  >
                    <AdaptiveButtonGroupItem
                      ariaLabel="Take screenshot"
                      disabled={!isAdbReady || isCapturing}
                      onClick={handleCaptureScreenshot}
                    >
                      {isCapturing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 stroke-[1.75]" />}
                    </AdaptiveButtonGroupItem>
                  </CleanTooltip>

                  {mirrorStatus.mode !== 'popout' && (
                    recStatus?.active ? (
                      <>
                        <CleanTooltip content={recStatus.paused ? 'Resume recording' : 'Pause recording'} placement="above">
                          <AdaptiveButtonGroupItem
                            ariaLabel={recStatus.paused ? 'Resume recording' : 'Pause recording'}
                            active={recStatus.paused}
                            disabled={isRecordingBusy}
                            onClick={handlePauseResumeRecording}
                          >
                            {recStatus.paused
                              ? <Play className="w-3.5 h-3.5 stroke-[1.75] text-emerald-600 dark:text-emerald-400" />
                              : <Pause className="w-3.5 h-3.5 stroke-[1.75] text-amber-500" />}
                          </AdaptiveButtonGroupItem>
                        </CleanTooltip>
                        <CleanTooltip content="Stop recording" placement="above">
                          <AdaptiveButtonGroupItem
                            ariaLabel="Stop recording"
                            active
                            disabled={isRecordingBusy}
                            onClick={() => { void handleToggleRecording(); }}
                          >
                            <Square className="w-3 h-3 text-rose-500 fill-rose-500" />
                          </AdaptiveButtonGroupItem>
                        </CleanTooltip>
                      </>
                    ) : (
                      <CleanTooltip content="Record .mp4" placement="above">
                        <AdaptiveButtonGroupItem
                          ariaLabel="Record MP4 video"
                          disabled={!isAdbReady || !mirrorStatus.ready || isBusy || isRecordingBusy}
                          clearClassName="[&_svg.pulsoicon-video]:!size-[17px]"
                          onClick={() => { void handleToggleRecording(); }}
                        >
                          {isRecordingBusy
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            : <Video className="w-[17px] h-[17px] stroke-[1.45]" />}
                        </AdaptiveButtonGroupItem>
                      </CleanTooltip>
                    )
                  )}

                  {isExpandedStage && mirrorStatus.running && (
                    <>
                      <AdaptiveButtonGroupSeparator />
                      <CleanTooltip content="Stop mirroring" placement="above">
                        <AdaptiveButtonGroupItem
                          ariaLabel="Stop mirroring"
                          onClick={() => { void handleToggleMirror(false); }}
                        >
                          <Square className="w-3 h-3 text-rose-500" />
                        </AdaptiveButtonGroupItem>
                      </CleanTooltip>
                    </>
                  )}
                </AdaptiveButtonGroup>
              ) : (
                <>
                  {[
                    { id: 'back', label: 'Back', Icon: ArrowLeft },
                    { id: 'home', label: 'Home', Icon: Home },
                    { id: 'recents', label: 'Recents', Icon: Layers },
                    { id: 'volume_down', label: 'Vol-', Icon: Volume1 },
                    { id: 'volume_up', label: 'Vol+', Icon: Volume2 }
                  ].map((btn) => (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleSendKey(btn.id, btn.label)}
                      disabled={!isAdbReady}
                      className="h-7 px-1.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-[10.5px] font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
                    >
                      <btn.Icon className="w-3 h-3 stroke-[1.75] text-neutral-500 dark:text-[#85858b]" />
                      <span>{btn.label}</span>
                    </button>
                  ))}

                  <CleanTooltip content="Click: lock/wake · Hold: Power menu" placement="above">
                    <button
                      type="button"
                      onPointerDown={handlePowerPointerDown}
                      onPointerUp={handlePowerPointerUp}
                      onPointerLeave={clearPowerHoldTimer}
                      onPointerCancel={clearPowerHoldTimer}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSendKey('power', 'Power');
                        }
                      }}
                      disabled={!isAdbReady}
                      className={cn(
                        'h-7 px-1.5 rounded-lg border text-[10.5px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]',
                        isPowerHolding
                          ? 'bg-emerald-600/12 dark:bg-emerald-500/18 border-emerald-600/35 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed]'
                      )}
                    >
                      <Power className="w-3 h-3 stroke-[1.75] text-neutral-500 dark:text-[#85858b]" />
                      <span>{isPowerHolding ? 'Hold...' : 'Power'}</span>
                    </button>
                  </CleanTooltip>

                  {embeddedLive && (
                    <button
                      type="button"
                      onClick={handleRotate}
                      className={cn(
                        'h-7 px-1.5 rounded-lg border text-[10.5px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer active:scale-[0.98]',
                        isRotateHighlighted
                          ? 'bg-emerald-600/12 dark:bg-emerald-500/18 border-emerald-600/35 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed]'
                      )}
                    >
                      <DeviceRotate className={cn('w-3 h-3 stroke-[1.75]', isRotateHighlighted ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-500 dark:text-[#85858b]')} />
                      <span>Rotate</span>
                    </button>
                  )}

                  <CleanTooltip
                    content={copyShotsToClipboard ? 'Save & copy for Ctrl+V (Ctrl+Shift+S)' : 'Take screenshot (Ctrl+Shift+S)'}
                    placement="above"
                  >
                    <button
                      type="button"
                      onClick={handleCaptureScreenshot}
                      disabled={!isAdbReady || isCapturing}
                      className="h-7 px-2 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-[10.5px] font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
                    >
                      {isCapturing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3 stroke-[1.75] text-neutral-500 dark:text-[#85858b]" />}
                      <span>Shot</span>
                    </button>
                  </CleanTooltip>

                  {mirrorStatus.mode !== 'popout' && (
                    recStatus?.active ? (
                      <>
                        <CleanTooltip content={recStatus.paused ? 'Resume recording' : 'Pause recording'} placement="above">
                          <button
                            type="button"
                            onClick={handlePauseResumeRecording}
                            disabled={isRecordingBusy}
                            className="h-7 px-2 rounded-lg bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/15 text-[10.5px] font-medium text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
                          >
                            {recStatus.paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                            <span>{recStatus.paused ? 'Resume' : 'Pause'}</span>
                          </button>
                        </CleanTooltip>
                        <CleanTooltip content="Stop recording" placement="above">
                          <button
                            type="button"
                            onClick={() => { void handleToggleRecording(); }}
                            disabled={isRecordingBusy}
                            className="h-7 px-2 rounded-lg bg-rose-500/12 border border-rose-500/35 hover:bg-rose-500/20 text-[10.5px] font-medium text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
                          >
                            <Square className="w-2.5 h-2.5 fill-current" />
                            <span>Stop</span>
                          </button>
                        </CleanTooltip>
                      </>
                    ) : (
                      <CleanTooltip content="Record .mp4" placement="above">
                        <button
                          type="button"
                          onClick={() => { void handleToggleRecording(); }}
                          disabled={!isAdbReady || !mirrorStatus.ready || isBusy || isRecordingBusy}
                          className="h-7 px-2 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-[10.5px] font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
                        >
                          {isRecordingBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Video className="w-[15px] h-[15px] stroke-[1.45] text-neutral-500 dark:text-[#85858b]" />}
                          <span>Rec</span>
                        </button>
                      </CleanTooltip>
                    )
                  )}

                  {isExpandedStage && mirrorStatus.running && (
                    <button
                      type="button"
                      onClick={() => handleToggleMirror(false)}
                      className="h-7 px-2 rounded-lg bg-rose-500/10 border border-rose-500/25 hover:bg-rose-500/15 text-[10.5px] font-medium text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 transition-colors cursor-pointer active:scale-[0.98]"
                    >
                      <Square className="w-2.5 h-2.5" />
                      <span>Stop</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* RIGHT PANEL: CONTROLS, TELEMETRY & APPS SEGMENTED WORKSPACE */}
          <div className="col-span-12 lg:col-span-5 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border flex flex-col overflow-hidden">
            <div className="shrink-0 px-3.5 pt-3 pb-2.5 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-1.5 overflow-visible">
              <AdaptiveTabs
                ariaLabel="Mirror workspace sections"
                value={rightTab}
                onChange={(val) => {
                  haptic.tick();
                  setRightTab(val);
                }}
                size="sm"
                options={[
                  { value: 'controls', label: 'Controls' },
                  { value: 'telemetry', label: 'Telemetry' },
                  { value: 'apps', label: 'Apps' }
                ]}
              />

              <CleanTooltip
                content={showTelemetryHud ? 'Hide live HUD strip above bezel' : 'Show compact telemetry HUD strip above bezel'}
                placement="below"
              >
                <button
                  type="button"
                  aria-label="Toggle corner telemetry HUD"
                  onClick={() => {
                    haptic.tick();
                    setShowTelemetryHud((v) => !v);
                  }}
                  className={cn(
                    'shrink-0 h-7 px-2 rounded-lg border inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer active:scale-[0.98]',
                    showTelemetryHud
                      ? 'bg-emerald-500/14 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white/75 dark:bg-[#19191b]/85 border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] hover:text-neutral-900 dark:hover:text-[#ededed]'
                  )}
                >
                  <Activity className={cn('w-3 h-3 stroke-[1.8]', showTelemetryHud && 'text-emerald-600 dark:text-emerald-400')} />
                  <span>HUD</span>
                  {showTelemetryHud && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                </button>
              </CleanTooltip>
            </div>

            <div ref={rightPanelScrollRef} className="flex-1 min-h-0 p-4 pt-3 overflow-y-auto overflow-x-hidden custom-scrollbar-slim">
            <div data-scroll-spring className="w-full min-w-0 flex flex-col gap-3">
            {dropStatus?.active && (
              <div className="dh-surface-card rounded-xl bg-emerald-500/[0.08] dark:bg-emerald-500/[0.11] border border-emerald-600/25 dark:border-emerald-400/25 p-3.5 flex flex-col gap-2 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                          {dropStatus.kind === 'apk' ? 'Installing APK' : 'Sending to Downloads'}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-neutral-600 dark:text-[#a1a1a6]">
                          Item {dropStatus.current} of {dropStatus.total}
                        </span>
                      </div>
                      <p
                        title={dropStatus.fileName}
                        className="text-xs font-medium text-neutral-900 dark:text-[#ededed] break-all line-clamp-2 mt-0.5 leading-snug"
                      >
                        {dropStatus.fileName}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.electronAPI?.cancelMirrorTransfer?.()}
                    className="shrink-0 h-6 px-2 rounded-md bg-rose-500/10 hover:bg-rose-500/18 border border-rose-500/25 text-[10.5px] font-medium text-rose-600 dark:text-rose-400 cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                </div>

                <div className="w-full h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-[width] duration-200"
                    style={{ width: `${Math.max(2, dropStatus.percent || 0)}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono tabular-nums text-neutral-600 dark:text-[#a1a1a6] flex-wrap">
                  <span>
                    <strong className="text-emerald-700 dark:text-emerald-300 font-semibold">{dropStatus.percent || 0}%</strong>
                    {dropStatus.totalBytes > 0 && (
                      <> · {formatTransferBytes(dropStatus.transferredBytes)} / {formatTransferBytes(dropStatus.totalBytes)} ({formatTransferBytes(Math.max(0, dropStatus.totalBytes - (dropStatus.transferredBytes || 0)))} left)</>
                    )}
                  </span>
                  <span className="text-neutral-700 dark:text-[#d4d4d8]">
                    {dropStatus.speedBps > 0 ? `${formatTransferBytes(dropStatus.speedBps)}/s` : 'Starting...'}
                    {dropStatus.etaSeconds ? ` · ${formatTransferEta(dropStatus.etaSeconds)}` : ''}
                  </span>
                </div>
              </div>
            )}

            {lastRecordedClip?.filePath && !recStatus?.active && (
              <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-3.5 flex flex-col gap-2.5 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center text-neutral-600 dark:text-[#a1a1a6] shrink-0 mt-0.5">
                      <Film className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">
                          Saved recording
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-[#85858b] shrink-0">
                          {lastRecordedClip.approxFps ? `${lastRecordedClip.approxFps} fps · ` : ''}
                          {formatTransferBytes(lastRecordedClip.sizeBytes || 0)}
                        </span>
                      </div>
                      <p
                        title={lastRecordedClip.fileName}
                        className="text-[11px] text-neutral-500 dark:text-[#85858b] truncate mt-0.5"
                      >
                        {lastRecordedClip.fileName}
                        {lastRecordedClip.hasAudio ? ' · With audio' : ' · Video only'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss saved clip"
                    onClick={() => setLastRecordedClip(null)}
                    className="shrink-0 p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-[#ededed] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] cursor-pointer transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { void handleOpenRecordedClip(lastRecordedClip.filePath); }}
                    className="h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors active:scale-[0.98]"
                  >
                    <Play className="w-3 h-3" />
                    <span>Play</span>
                  </button>
                  {mirrorStatus.capturesDir && (
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.openFolder?.(mirrorStatus.capturesDir)}
                      className="h-7 px-3 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/70 dark:bg-[#232325] dark:hover:bg-[#2b2b2e] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer transition-colors active:scale-[0.98]"
                    >
                      <FolderOpen className="w-3 h-3" />
                      <span>Captures</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {rightTab === 'telemetry' ? (
              <div className="flex flex-col gap-2 min-w-0">
                <div className="pb-2.5 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3 overflow-visible">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                      Telemetry HUD Strip
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5 leading-snug">
                      Live FPS, temp, power &amp; RAM above mirror bezel
                    </div>
                  </div>
                  <AdaptiveSwitch
                    label="Telemetry HUD Strip"
                    isLabelHidden
                    size="sm"
                    checked={showTelemetryHud}
                    value={showTelemetryHud}
                    onChange={(val) => {
                      haptic.tick();
                      setShowTelemetryHud(Boolean(val));
                    }}
                  />
                </div>

                {!isAdbReady ? (
                  <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-5 text-center flex flex-col items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center text-neutral-500 dark:text-[#a1a1a6]">
                      <Activity className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                        Connect an ADB Phone
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-1 leading-relaxed">
                        Live foreground app, battery wattage, thermal headroom, and RAM telemetry appear here as soon as USB or Wi-Fi ADB connects.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Foreground App + Stream FPS/Hz Card */}
                    <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-2.5 px-3 flex items-center justify-between gap-3 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-medium text-neutral-500 dark:text-[#85858b]">
                          Foreground app
                        </div>
                        <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed] truncate mt-0.5">
                          {telemetry?.foreground?.appLabel || (isTelemetryLoading ? 'Reading device...' : 'Idle / Home')}
                        </div>
                        <div
                          title={telemetry?.foreground?.packageName || ''}
                          className="text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b] truncate mt-0.5"
                        >
                          {telemetry?.foreground?.packageName || 'Waiting for active window'}
                          {telemetry?.foreground?.activityName ? ` · ${telemetry.foreground.activityName}` : ''}
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-xs font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                          {hudFpsDisplay}
                        </div>
                        <div className="text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b] mt-0.5">
                          {embeddedLive && activeHz ? `${activeHz} Hz` : (activeTransport === 'wifi' ? 'Wi-Fi ADB' : 'USB ADB')}
                        </div>
                      </div>
                    </div>

                    {/* Full-Width Thermals Card */}
                    <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-2.5 px-3 flex flex-col gap-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-[#a1a1a6]">
                          <Thermometer className="w-3.5 h-3.5 shrink-0" />
                          <span>Thermals</span>
                        </span>
                        <span className={cn('px-2 py-0.5 rounded text-[10px] font-medium border shrink-0', telemetryTempTone)}>
                          {telemetry?.thermal?.statusLabel && telemetry.thermal.statusLabel !== 'Unknown'
                            ? telemetry.thermal.statusLabel
                            : (hudPrimaryTempC !== null ? (hudPrimaryTempC >= 42 ? 'Warm' : 'Cool') : '--')}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 min-w-0">
                        <span className="text-base font-semibold font-mono tabular-nums text-neutral-900 dark:text-[#ededed] leading-none">
                          {hudPrimaryTempC !== null ? `${hudPrimaryTempC.toFixed(1)}°C` : '--'}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-[#85858b] whitespace-nowrap">
                          {Number.isFinite(telemetry?.battery?.tempC)
                            ? `Batt ${telemetry.battery.tempC.toFixed(1)}°`
                            : 'Batt --'}
                          {Number.isFinite(peakTempC) ? ` · Peak ${peakTempC.toFixed(1)}°` : ''}
                        </span>
                      </div>
                    </div>

                    {/* Full-Width Power Card */}
                    <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-2.5 px-3 flex flex-col gap-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-600 dark:text-[#a1a1a6]">
                          <Zap className="w-3.5 h-3.5 shrink-0" />
                          <span>Power</span>
                        </span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-black/[0.04] dark:bg-white/[0.06] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.08] shrink-0 whitespace-nowrap">
                          {telemetry?.battery?.status || '--'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 min-w-0">
                        <span className="text-base font-semibold font-mono tabular-nums text-neutral-900 dark:text-[#ededed] leading-none">
                          {Number.isFinite(telemetry?.battery?.watts)
                            ? `${telemetry.battery.watts > 0 ? '+' : ''}${telemetry.battery.watts.toFixed(1)} W`
                            : (Number.isFinite(telemetry?.battery?.level) ? `${telemetry.battery.level}%` : '--')}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-[#85858b] whitespace-nowrap">
                          {Number.isFinite(telemetry?.battery?.currentMa)
                            ? `${telemetry.battery.currentMa > 0 ? '+' : ''}${telemetry.battery.currentMa} mA`
                            : (telemetry?.battery?.voltageMv ? `${(telemetry.battery.voltageMv / 1000).toFixed(2)} V` : 'Live draw')}
                          {Number.isFinite(telemetry?.battery?.level)
                            ? ` · ${telemetry.battery.level}%`
                            : ''}
                          {telemetry?.battery?.powerSource ? ` · ${telemetry.battery.powerSource}` : ''}
                        </span>
                      </div>
                    </div>

                    {/* System RAM Card (single-line value, zero wrap) */}
                    <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-2.5 px-3 flex flex-col gap-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-700 dark:text-[#d4d4d8] shrink-0">
                          <Cpu className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />
                          <span>Memory</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-neutral-800 dark:text-[#ededed] whitespace-nowrap">
                          {Number.isFinite(telemetry?.ram?.usedGb) && Number.isFinite(telemetry?.ram?.totalGb)
                            ? `${telemetry.ram.usedGb} / ${telemetry.ram.totalGb} GB (${telemetry.ram.percent}%)`
                            : '--'}
                        </span>
                      </div>

                      <div className="w-full h-1.5 rounded-full bg-black/[0.07] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={cn('h-full transition-[width] duration-300', ramBarColor)}
                          style={{ width: `${Math.min(100, Math.max(0, telemetry?.ram?.percent || 0))}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b]">
                        <span>
                          {Number.isFinite(telemetry?.ram?.freeGb)
                            ? `${telemetry.ram.freeGb} GB free`
                            : 'Sampling /proc/meminfo'}
                        </span>
                        <span>
                          {telemetry?.transport ? `${telemetry.transport.toUpperCase()} ADB` : ''}
                        </span>
                      </div>
                    </div>

                    {/* Footer Telemetry Refresh & Session Peak Reset */}
                    <div className="flex items-center justify-between gap-2 pt-0.5 text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b]">
                      <span className="whitespace-nowrap">
                        {telemetry?.probeMs
                          ? `Probe ${telemetry.probeMs} ms`
                          : 'Sampling 2.5s'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <CleanTooltip content="Reset session peak readings" placement="above">
                          <button
                            type="button"
                            aria-label="Reset session peaks"
                            onClick={() => {
                              haptic.tick();
                              setPeakTempC(hudPrimaryTempC);
                            }}
                            className="h-7 px-2 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center gap-1 text-[11px] font-sans cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset</span>
                          </button>
                        </CleanTooltip>
                        <CleanTooltip content="Sample hardware telemetry now" placement="above">
                          <button
                            type="button"
                            aria-label="Refresh telemetry"
                            disabled={isTelemetryLoading}
                            onClick={() => {
                              haptic.tick();
                              void fetchTelemetry(true);
                            }}
                            className="h-7 px-2 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center gap-1 text-[11px] font-sans cursor-pointer disabled:opacity-45 transition-colors"
                          >
                            <RefreshCw className={cn('w-3 h-3', isTelemetryLoading && 'animate-spin')} />
                            <span>Sample</span>
                          </button>
                        </CleanTooltip>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : rightTab === 'apps' ? (
              <div className="flex flex-col gap-2.5 min-w-0">
                {!isAdbReady ? (
                  <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-5 text-center flex flex-col items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center text-neutral-500 dark:text-[#a1a1a6]">
                      <LayoutGrid className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                        Connect an ADB Phone
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-1 leading-relaxed">
                        Send URLs straight to your phone browser or launch any installed Android app in 1 click over USB or Wi-Fi ADB.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Quick URL & Deep Link Launcher */}
                    <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-3 flex flex-col gap-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-900 dark:text-[#ededed] min-w-0">
                          <Link className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">Open URL or Deep Link</span>
                        </span>
                        <span className="text-[10px] font-mono text-neutral-500 dark:text-[#85858b] shrink-0">
                          {activeTransport === 'wifi' ? 'Wi-Fi' : 'USB'}
                        </span>
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleOpenUrlOnPhone();
                        }}
                        className="flex items-center gap-1.5 min-w-0"
                      >
                        <input
                          type="text"
                          aria-label="Phone URL or deep link"
                          value={urlInput}
                          onChange={(e) => setUrlInput(e.target.value)}
                          placeholder="Paste URL or deep link..."
                          className="min-w-0 flex-1 h-8 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08] text-xs text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 dark:placeholder:text-[#71717a] focus:outline-none focus:border-emerald-500/60"
                        />
                        <button
                          type="submit"
                          aria-label="Open URL on phone"
                          disabled={isOpeningUrl || !urlInput.trim()}
                          className="shrink-0 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors active:scale-[0.98]"
                        >
                          {isOpeningUrl ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowUpRight className="w-3 h-3" />}
                          <span>Open</span>
                        </button>
                      </form>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {QUICK_URL_SHORTCUTS.map((item) => (
                          <button
                            key={item.url}
                            type="button"
                            disabled={isOpeningUrl}
                            title={item.url}
                            onClick={() => { void handleOpenUrlOnPhone(item.url); }}
                            className="h-6 px-2 rounded-md bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.06] dark:border-white/[0.08] text-[10.5px] font-medium text-neutral-700 dark:text-[#d4d4d8] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 transition-colors"
                          >
                            <Globe className="w-2.5 h-2.5 text-neutral-500 dark:text-[#85858b]" />
                            <span>{item.label}</span>
                          </button>
                        ))}
                        {recentUrls.filter((u) => !QUICK_URL_SHORTCUTS.some((s) => s.url === u)).map((u) => {
                          let chipLabel = u.replace(/^https?:\/\//i, '');
                          try {
                            const parsed = new URL(u);
                            chipLabel = parsed.hostname.replace(/^www\./i, '');
                          } catch {}
                          return (
                            <button
                              key={u}
                              type="button"
                              disabled={isOpeningUrl}
                              title={u}
                              onClick={() => { void handleOpenUrlOnPhone(u); }}
                              className="h-6 px-2 rounded-md bg-emerald-500/10 hover:bg-emerald-500/18 border border-emerald-500/25 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 max-w-[120px] transition-colors"
                            >
                              <span className="truncate">{chipLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Mini App Drawer */}
                    <div className="flex flex-col gap-2 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <LayoutGrid className="w-3.5 h-3.5 text-neutral-600 dark:text-[#a1a1a6] shrink-0" />
                          <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">App Drawer</span>
                          <span className="px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-[10px] font-mono tabular-nums text-neutral-600 dark:text-[#a1a1a6]">
                            {filteredApps.length}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <div className="inline-flex rounded-lg bg-black/[0.05] dark:bg-white/[0.06] p-0.5 border border-black/[0.05] dark:border-white/[0.06]">
                            {[
                              { id: 'all', label: 'All' },
                              { id: 'user', label: 'User' }
                            ].map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => {
                                  haptic.tick();
                                  setAppsFilter(f.id);
                                }}
                                className={cn(
                                  'h-5 px-2 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors',
                                  appsFilter === f.id
                                    ? 'bg-white dark:bg-[#232325] text-neutral-900 dark:text-[#ededed] shadow-xs'
                                    : 'text-neutral-500 dark:text-[#85858b] hover:text-neutral-800 dark:hover:text-[#ededed]'
                                )}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                          <CleanTooltip content="Reload installed apps" placement="above">
                            <button
                              type="button"
                              aria-label="Reload installed apps"
                              disabled={isAppsLoading}
                              onClick={() => {
                                haptic.tick();
                                void fetchMirrorApps(true);
                              }}
                              className="w-6 h-6 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center justify-center cursor-pointer disabled:opacity-45 transition-colors"
                            >
                              <RefreshCw className={cn('w-3 h-3', isAppsLoading && 'animate-spin')} />
                            </button>
                          </CleanTooltip>
                        </div>
                      </div>

                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-neutral-400 dark:text-[#71717a] absolute left-2.5 pointer-events-none" />
                        <input
                          type="text"
                          aria-label="Search installed phone apps"
                          value={appsSearch}
                          onChange={(e) => setAppsSearch(e.target.value)}
                          placeholder="Search apps or package name..."
                          className="w-full h-8 pl-8 pr-7 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-xs text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 dark:placeholder:text-[#71717a] focus:outline-none focus:border-emerald-500/60"
                        />
                        {appsSearch && (
                          <button
                            type="button"
                            aria-label="Clear app search"
                            onClick={() => setAppsSearch('')}
                            className="absolute right-1.5 p-1 rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-[#ededed] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      {!appsSearch.trim() && pinnedQuickApps.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {pinnedQuickApps.map((appItem) => (
                            <button
                              key={`pin-${appItem.packageName}`}
                              type="button"
                              disabled={Boolean(launchingPkg)}
                              onClick={() => { void handleLaunchMirrorApp(appItem); }}
                              className="h-7 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/18 border border-emerald-500/25 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 transition-colors active:scale-[0.98]"
                            >
                              {launchingPkg === appItem.packageName
                                ? <Loader2 className="w-3 h-3 animate-spin" />
                                : <Play className="w-2.5 h-2.5" />}
                              <span>{appItem.label}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] overflow-hidden min-w-0">
                        {isAppsLoading && appsList.length === 0 ? (
                          <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-500 dark:text-[#85858b]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                            <span>Scanning launcher apps...</span>
                          </div>
                        ) : filteredApps.length === 0 ? (
                          <div className="py-5 px-3 text-center text-[11px] text-neutral-500 dark:text-[#85858b]">
                            {appsSearch.trim() ? 'No installed apps match your search.' : 'No launchable apps detected.'}
                          </div>
                        ) : (
                          <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                            {filteredApps.map((appItem) => {
                              const isLaunching = launchingPkg === appItem.packageName;
                              const badgeChar = (appItem.label || appItem.packageName).charAt(0).toUpperCase();
                              return (
                                <button
                                  key={appItem.packageName}
                                  type="button"
                                  disabled={Boolean(launchingPkg)}
                                  onClick={() => { void handleLaunchMirrorApp(appItem); }}
                                  className="w-full px-3 py-2 flex items-center justify-between gap-2.5 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors cursor-pointer disabled:opacity-55 min-w-0 group"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div
                                      className={cn(
                                        'w-6 h-6 rounded-md flex items-center justify-center text-[10.5px] font-semibold shrink-0 border',
                                        appItem.isUser
                                          ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                                          : 'bg-black/[0.04] dark:bg-white/[0.06] border-black/[0.06] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6]'
                                      )}
                                    >
                                      {badgeChar}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed] truncate leading-tight">
                                        {appItem.label}
                                      </div>
                                      <div className="text-[10px] font-mono text-neutral-500 dark:text-[#85858b] truncate mt-0.5">
                                        {appItem.packageName}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {appItem.isUser && (
                                      <span className="px-1.5 py-0.5 rounded bg-black/[0.04] dark:bg-white/[0.06] text-[9.5px] font-mono text-neutral-500 dark:text-[#a1a1a6]">
                                        User
                                      </span>
                                    )}
                                    {isLaunching ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                                    ) : (
                                      <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400 dark:text-[#71717a] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <>

            {/* Connection & Wireless Transport Row */}
            <div className="pb-3.5 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2.5 overflow-visible">
              <div className="flex items-center justify-between gap-3 overflow-visible">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-neutral-800 dark:text-[#ededed]">
                    Connection
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5 truncate">
                    {hasUsbTransport && hasWifiTransport
                      ? (activeTransport === 'wifi'
                        ? `Wi-Fi · ${activeWifiIp || 'Ready'} · Safe to unplug USB`
                        : `USB cable · Wi-Fi ${activeWifiIp || ''} ready`.trim())
                      : hasWifiTransport
                        ? `Wi-Fi · ${activeWifiIp || 'Connected'}:5555`
                        : hasUsbTransport
                          ? 'USB cable connected'
                          : savedWireless?.ip
                            ? `Last phone · ${savedWireless.ip}`
                            : 'Plug USB or connect via Wi-Fi IP'}
                  </div>
                </div>

                {hasUsbTransport && !hasWifiTransport && (
                  <button
                    type="button"
                    disabled={isWirelessBusy || isBusy || Boolean(recStatus?.active)}
                    onClick={() => { void handleEnableWirelessMirror(); }}
                    className="shrink-0 h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
                  >
                    {isWirelessBusy
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-500 dark:text-[#a1a1a6]" />
                      : <Wifi className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
                    <span>Go Wireless</span>
                  </button>
                )}

                {hasUsbTransport && hasWifiTransport && (
                  <div className="shrink-0 flex items-center gap-1.5 overflow-visible">
                    <div className={cn((isWirelessBusy || Boolean(recStatus?.active)) && 'opacity-50 pointer-events-none')}>
                      <AdaptiveTabs
                        ariaLabel="Active mirror transport"
                        value={activeTransport === 'wifi' ? 'wifi' : 'usb'}
                        onChange={(val) => { void handleSwitchTransport(val); }}
                        size="sm"
                        options={[
                          { value: 'usb', label: 'USB' },
                          { value: 'wifi', label: 'Wi-Fi' }
                        ]}
                      />
                    </div>
                    <CleanTooltip content="Disconnect Wi-Fi ADB" placement="above">
                      <button
                        type="button"
                        aria-label="Disconnect Wi-Fi ADB"
                        disabled={isWirelessBusy || Boolean(recStatus?.active)}
                        onClick={() => { void handleDisconnectWireless(); }}
                        className="w-7 h-7 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.97]"
                      >
                        {isWirelessBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WifiOff className="w-3.5 h-3.5 stroke-[1.75]" />}
                      </button>
                    </CleanTooltip>
                  </div>
                )}

                {!hasUsbTransport && hasWifiTransport && (
                  <button
                    type="button"
                    disabled={isWirelessBusy || Boolean(recStatus?.active)}
                    onClick={() => { void handleDisconnectWireless(); }}
                    className="shrink-0 h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
                  >
                    {isWirelessBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <WifiOff className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
                    <span>Disconnect</span>
                  </button>
                )}

                {!hasUsbTransport && !hasWifiTransport && (
                  <div className="shrink-0 flex items-center gap-1.5">
                    {savedWireless?.ip && (
                      <button
                        type="button"
                        disabled={isWirelessBusy}
                        onClick={() => { void handleConnectWireless(savedWireless.target || savedWireless.ip); }}
                        className="h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 active:scale-[0.98]"
                      >
                        {isWirelessBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
                        <span>Reconnect</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isWirelessBusy}
                      onClick={() => setShowManualIp((v) => !v)}
                      className="h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-700 dark:text-[#d4d4d8] cursor-pointer transition-colors"
                    >
                      {showManualIp ? 'Hide' : 'Enter IP'}
                    </button>
                  </div>
                )}
              </div>

              {!hasUsbTransport && !hasWifiTransport && showManualIp && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={manualIpInput}
                    onChange={(e) => setManualIpInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleConnectWireless();
                      }
                    }}
                    placeholder="192.168.1.45 or :5555"
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#121214] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 focus:outline-none focus:border-emerald-500/50"
                  />
                  <button
                    type="button"
                    disabled={isWirelessBusy || !manualIpInput.trim()}
                    onClick={() => { void handleConnectWireless(); }}
                    className="shrink-0 h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 transition-colors"
                  >
                    {isWirelessBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <span>Connect</span>}
                  </button>
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-semibold text-neutral-800 dark:text-[#ededed] mb-2">
                Stream quality presets
              </div>
              <div className="grid grid-cols-3 gap-2">
                {QUALITY_PRESETS.map((item) => {
                  const active = preset === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSelectPreset(item.id)}
                      className={cn(
                        'dh-surface-card text-left p-2.5 rounded-xl border transition-all cursor-pointer disabled:opacity-60 active:scale-[0.98]',
                        active
                          ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#a1a1a6] hover:border-black/[0.16] dark:hover:border-white/[0.16]'
                      )}
                    >
                      <div className="text-xs font-semibold leading-tight">{item.label}</div>
                      <div className="text-[10.5px] font-mono tabular-nums opacity-75 mt-1">{item.detail}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06] overflow-visible">
              {[
                {
                  label: 'Turn phone screen off',
                  desc: 'Save battery & keep OLED dark while mirroring',
                  checked: turnScreenOff,
                  onChange: handleToggleScreenOff
                },
                {
                  label: 'Keep device awake',
                  desc: 'Prevent auto-sleep during mirror sessions',
                  checked: stayAwake,
                  onChange: handleToggleStayAwake
                },
                {
                  label: 'Route phone audio to PC',
                  desc: 'Android 11+ PC audio (off plays on phone)',
                  checked: audioForward,
                  onChange: handleToggleAudio
                },
                {
                  label: 'Record phone audio',
                  desc: audioForward
                    ? 'Capture phone sound in .mp4 clips'
                    : 'Requires "Route phone audio to PC"',
                  checked: recordAudio,
                  onChange: setRecordAudio
                },
                {
                  label: 'Copy screenshots to clipboard',
                  desc: 'Ready for Ctrl+V in folders, WhatsApp, or Paint',
                  checked: copyShotsToClipboard,
                  onChange: setCopyShotsToClipboard
                }
              ].map((opt) => (
                <div key={opt.label} className="py-3 flex items-center justify-between gap-3 overflow-visible">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">{opt.label}</div>
                    <div className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5">{opt.desc}</div>
                  </div>
                  <AdaptiveSwitch
                    label={opt.label}
                    isLabelHidden
                    size="sm"
                    checked={opt.checked}
                    value={opt.checked}
                    onChange={(val) => {
                      haptic.tick();
                      opt.onChange(Boolean(val));
                    }}
                  />
                </div>
              ))}

              <div className="py-3 flex flex-wrap items-center justify-between gap-2 overflow-visible">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Recording frame</div>
                  <div className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5">
                    Keep one continuous .mp4 when phone rotates
                  </div>
                </div>
                <div className={cn('shrink-0', recStatus?.active && 'opacity-50 pointer-events-none')}>
                  <AdaptiveTabs
                    ariaLabel="Recording frame style"
                    value={recordFraming}
                    onChange={(val) => {
                      haptic.tick();
                      setRecordFraming(val);
                    }}
                    size="sm"
                    options={[
                      { value: 'match', label: 'Match' },
                      { value: '16:9', label: '16:9' }
                    ]}
                  />
                </div>
              </div>
            </div>

            {embeddedLive && (
              <div className="dh-surface-card px-3.5 py-2.5 rounded-xl bg-emerald-600/10 border border-emerald-600/20 text-[11px] text-emerald-800 dark:text-emerald-300 leading-relaxed">
                Click or drag inside the phone display to tap &amp; swipe, scroll mouse wheel to scroll apps, type on PC keyboard, or press Ctrl+V to paste clipboard text.
              </div>
            )}

            {/* Engine Card */}
            <div className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-3.5 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <TvMinimalPlay className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">scrcpy Engine</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                  <CheckCircle2 className="w-3 h-3" />
                  {mirrorStatus.ready ? `v${mirrorStatus.version || '5.0.1'} Ready` : 'Missing'}
                </span>
              </div>

              <p className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-relaxed">
                {isAdmin ? (
                  <>
                    Curated via DriverHub GitHub manifest using bundled <span className="font-mono">adb.exe</span> — click <strong className="font-medium text-neutral-700 dark:text-[#ededed]">Send APK / File</strong> above to install <span className="font-mono">.apk</span> or push files (Windows blocks Explorer drag-and-drop when running as Administrator).
                  </>
                ) : (
                  <>
                    Curated via DriverHub GitHub manifest using bundled <span className="font-mono">adb.exe</span> — drop <span className="font-mono">.apk</span> / files onto the phone display or click <strong className="font-medium text-neutral-700 dark:text-[#ededed]">Send APK / File</strong> above anytime.
                  </>
                )}
              </p>

              {syncProgress && (
                <div className="w-full">
                  <div className="flex items-center justify-between text-[10.5px] font-mono text-emerald-700 dark:text-emerald-300 mb-1">
                    <span className="truncate">{syncProgress.message}</span>
                    <span>{syncProgress.percent}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${syncProgress.percent || 0}%` }}
                    />
                  </div>
                </div>
              )}

              <AdaptiveButton
                variant="secondary"
                size="sm"
                onClick={() => { void handleSyncEngine(); }}
                disabled={isSyncingEngine}
                className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/70 dark:bg-[#232325] dark:hover:bg-[#2b2b2e] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed]"
                clearClassName="!w-full justify-center"
                icon={isSyncingEngine ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                ) : mirrorStatus.ready ? (
                  <RefreshCw className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
              >
                {mirrorStatus.ready ? 'Check for scrcpy updates' : 'Download scrcpy engine'}
              </AdaptiveButton>
            </div>
              </>
            )}
            </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
