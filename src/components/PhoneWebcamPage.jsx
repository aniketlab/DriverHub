import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Webcam,
  Video,
  Camera,
  Flashlight,
  Mic,
  MicOff,
  FlipHorizontal,
  RefreshCw,
  ExternalLink,
  Maximize2,
  Minimize2,
  Play,
  Square,
  Pause,
  FolderOpen,
  Wifi,
  WifiOff,
  Copy,
  Check,
  X,
  Film,
  Aperture,
  AlertCircle,
  Loader2,
  MonitorPlay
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
import { setPowerIdleLock } from '../utils/powerIdleManager';
import { MirrorAudioPlayer } from '../utils/mirrorAudioPlayer';
import { MirrorComposedRecorder, computeComposedCanvasConfig } from '../utils/mirrorComposedRecorder';
import {
  extractAvcCodecFromAnnexB,
  isAnnexBKeyframe,
  concatUint8,
  formatTransferBytes
} from '../utils/mirrorStreamUtils';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const WEBCAM_QUALITY_TIERS = [
  { id: '720p', label: '720p HD', targetSize: '1280x720', detail: '1280×720 · 6 Mbps' },
  { id: '1080p', label: '1080p FHD', targetSize: '1920x1080', detail: '1920×1080 · 12 Mbps' },
  { id: '4k', label: '4K UHD', targetSize: '3840x2160', detail: '3840×2160 · 22 Mbps' }
];

function formatDuration(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function normalizeWebcamMirrorStatus(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.running && (raw.sourceMode || 'display') !== 'camera') {
    return {
      ...raw,
      running: false,
      mode: 'embedded',
      pid: null,
      startedAt: null,
      resolution: null,
      width: 0,
      height: 0,
      audioActive: false,
      audioAvailable: false,
      recording: null,
      displayMirrorActiveElsewhere: true
    };
  }
  return { ...raw, displayMirrorActiveElsewhere: false };
}

function pickCameraByFacing(cameras, facing) {
  if (!Array.isArray(cameras) || cameras.length === 0) return null;
  return cameras.find((c) => c.facing === facing) || cameras[0];
}

function cameraSupportsTier(cam, tierId) {
  if (!cam) return true;
  if (tierId === '4k') {
    if (Array.isArray(cam.sizes) && cam.sizes.length > 0) {
      return cam.sizes.includes('3840x2160');
    }
    return (cam.maxWidth || 0) >= 3840;
  }
  if (tierId === '1080p') {
    if (Array.isArray(cam.sizes) && cam.sizes.length > 0) {
      return cam.sizes.includes('1920x1080') || cam.maxWidth >= 1920;
    }
    return true;
  }
  return true;
}

function resolveCameraSizeForTier(cam, tierId) {
  const tier = WEBCAM_QUALITY_TIERS.find((t) => t.id === tierId) || WEBCAM_QUALITY_TIERS[1];
  const sizes = Array.isArray(cam?.sizes) ? cam.sizes : [];
  if (sizes.length === 0) return tier.targetSize;
  if (sizes.includes(tier.targetSize)) return tier.targetSize;

  const targetW = parseInt(tier.targetSize.split('x')[0], 10);
  const candidates = sizes
    .map((s) => {
      const [w, h] = s.split('x').map((n) => parseInt(n, 10));
      return { str: s, w, h, ratioDiff: h > 0 ? Math.abs(w / h - 16 / 9) : 99 };
    })
    .filter((item) => item.w > 0 && item.h > 0 && item.w <= targetW)
    .sort((a, b) => (Math.abs(a.ratioDiff - b.ratioDiff) > 0.08 ? a.ratioDiff - b.ratioDiff : b.w - a.w));

  return candidates[0]?.str || sizes[0] || tier.targetSize;
}

export function PhoneWebcamPage({
  isActive = false,
  deviceStatus,
  onNavigateToMonitor,
  onNotifyToast,
  addLog
}) {
  const { t } = useLanguage();
  const glass = useAdaptiveGlass();
  const isClearWebGL = glass.resolvedEngine === 'clear-webgl';

  const [webcamStatus, setWebcamStatus] = useState({
    ready: true,
    hasEmbeddedServer: true,
    hasPopoutExe: true,
    running: false,
    mode: 'embedded',
    sourceMode: 'display',
    transport: null,
    preferredTransport: 'usb',
    usbSerial: null,
    wifiSerial: null,
    wirelessIp: null,
    savedWireless: null,
    displayMirrorActiveElsewhere: false,
    capturesDir: null,
    width: 0,
    height: 0,
    resolution: null,
    audioActive: false,
    audioAvailable: false,
    lastError: null,
    startedAt: null,
    version: '5.0.1'
  });

  const [cameras, setCameras] = useState([]);
  const [cameraProbe, setCameraProbe] = useState({
    probed: false,
    loading: false,
    supported: true,
    androidSdk: null,
    error: null
  });

  const [cameraFacing, setCameraFacing] = useState('back');
  const [resolutionTier, setResolutionTier] = useState('1080p');
  const [cameraFps, setCameraFps] = useState(30);
  const [mirrorFlip, setMirrorFlip] = useState(false);
  const [cameraTorch, setCameraTorch] = useState(false);
  const [cameraMic, setCameraMic] = useState(true);
  const [monitorMicOnPc, setMonitorMicOnPc] = useState(false);
  const [stopOnPhoneSleep, setStopOnPhoneSleep] = useState(true);
  const [virtualCamEnabled, setVirtualCamEnabled] = useState(true);
  const [vcamStatus, setVcamStatus] = useState({
    binariesReady: false,
    installed: false,
    scope: 'none',
    needsUpdate: false,
    streamingToVirtualCam: false
  });
  const [isVcamBusy, setIsVcamBusy] = useState(false);
  const [copyShotsToClipboard, setCopyShotsToClipboard] = useState(true);

  const [isBusy, setIsBusy] = useState(false);
  const [isWirelessBusy, setIsWirelessBusy] = useState(false);
  const [showManualIp, setShowManualIp] = useState(false);
  const [manualIpInput, setManualIpInput] = useState('');
  const [isCapturing, setIsCapturing] = useState(false);
  const [capturedPreview, setCapturedPreview] = useState(null);
  const [copiedShotFeedback, setCopiedShotFeedback] = useState(false);
  const [isExpandedStage, setIsExpandedStage] = useState(false);
  const [streamSize, setStreamSize] = useState({ width: 0, height: 0 });
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [liveFps, setLiveFps] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [hasRenderedFrame, setHasRenderedFrame] = useState(false);
  const [recStatus, setRecStatus] = useState(null);
  const [recDisplaySecs, setRecDisplaySecs] = useState(0);
  const [isRecordingBusy, setIsRecordingBusy] = useState(false);
  const [lastRecordedClip, setLastRecordedClip] = useState(null);

  const canvasRef = useRef(null);
  const canvasCtxRef = useRef(null);
  const stageRef = useRef(null);
  const rightPanelScrollRef = useRef(null);
  const decoderRef = useRef(null);
  const configuredCodecRef = useRef(null);
  const hasRenderedRef = useRef(false);
  const configChunkRef = useRef(null);
  const sentInitialKeyRef = useRef(false);
  const fpsTimestampsRef = useRef([]);
  const lastFpsUpdateRef = useRef(0);
  const streamSizeRef = useRef({ width: 0, height: 0 });
  const isStartingRef = useRef(false);
  const lastToastedErrRef = useRef(null);
  const audioPlayerRef = useRef(null);
  const monitorMicRef = useRef(monitorMicOnPc);
  useEffect(() => {
    monitorMicRef.current = monitorMicOnPc;
  }, [monitorMicOnPc]);
  const cameraMicRef = useRef(cameraMic);
  useEffect(() => {
    cameraMicRef.current = cameraMic;
  }, [cameraMic]);
  const mirrorFlipRef = useRef(mirrorFlip);
  useEffect(() => {
    mirrorFlipRef.current = mirrorFlip;
    if (composedRecorderRef.current) {
      composedRecorderRef.current.mirrorFlip = mirrorFlip;
    }
  }, [mirrorFlip]);
  const copyShotsRef = useRef(copyShotsToClipboard);
  useEffect(() => {
    copyShotsRef.current = copyShotsToClipboard;
  }, [copyShotsToClipboard]);

  const onNotifyToastRef = useRef(onNotifyToast);
  const addLogRef = useRef(addLog);
  useEffect(() => {
    onNotifyToastRef.current = onNotifyToast;
    addLogRef.current = addLog;
  }, [onNotifyToast, addLog]);

  const webcamRunningRef = useRef(Boolean(webcamStatus.running));
  webcamRunningRef.current = Boolean(webcamStatus.running);

  const composedRecorderRef = useRef(null);
  const lastDecodedPtsUsRef = useRef(0);
  const recSyncedAtRef = useRef({ elapsedMs: 0, at: 0 });
  const copyFeedbackTimerRef = useRef(null);
  const probedSerialRef = useRef(null);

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
    setLiveFps(0);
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
          const fw = frame.displayWidth || frame.codedWidth || 1280;
          const fh = frame.displayHeight || frame.codedHeight || 720;
          if (canvas.width !== fw || canvas.height !== fh) {
            canvas.width = fw;
            canvas.height = fh;
            canvasCtxRef.current = canvas.getContext('2d', { alpha: false, desynchronized: true });
            if (canvasCtxRef.current) {
              canvasCtxRef.current.imageSmoothingEnabled = true;
              canvasCtxRef.current.imageSmoothingQuality = 'high';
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
        console.warn('Webcam VideoDecoder warning:', err?.message || err);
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
        const normalized = normalizeWebcamMirrorStatus(res);
        if (normalized) setWebcamStatus(normalized);
      }
      if (window.electronAPI?.getVirtualCamStatus) {
        const vcam = await window.electronAPI.getVirtualCamStatus();
        if (vcam) setVcamStatus(vcam);
      }
    } catch {}
  }, []);

  const fetchPhoneCameras = useCallback(async (force = false) => {
    if (!isAdbReady || !window.electronAPI?.listPhoneCameras) return;
    setCameraProbe((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await window.electronAPI.listPhoneCameras({ force });
      if (res?.success && Array.isArray(res.cameras)) {
        probedSerialRef.current = res.serial || deviceStatus?.serial || null;
        setCameras(res.cameras);
        setCameraProbe({
          probed: true,
          loading: false,
          supported: res.supported !== false,
          androidSdk: res.androidSdk || null,
          error: res.supported === false ? (res.error || 'Android 12+ required for Phone Webcam.') : null
        });
        if (res.cameras.length > 0) {
          setCameraFacing((cur) => (res.cameras.some((c) => c.facing === cur) ? cur : res.cameras[0].facing));
        }
      } else {
        setCameraProbe({
          probed: true,
          loading: false,
          supported: false,
          androidSdk: res?.androidSdk || null,
          error: res?.error || 'Could not query phone camera sensors.'
        });
      }
    } catch (err) {
      setCameraProbe({
        probed: true,
        loading: false,
        supported: false,
        androidSdk: null,
        error: err?.message || 'Camera query failed.'
      });
    }
  }, [isAdbReady, deviceStatus?.serial]);

  useEffect(() => {
    if (!isActive || !isAdbReady) return;
    const currentKey = deviceStatus?.serial || deviceStatus?.model || 'connected';
    if (!cameraProbe.probed || (probedSerialRef.current && probedSerialRef.current !== currentKey && deviceStatus?.serial)) {
      void fetchPhoneCameras(false);
    }
  }, [isActive, isAdbReady, deviceStatus?.serial, deviceStatus?.model, cameraProbe.probed, fetchPhoneCameras]);

  useEffect(() => {
    if (!isAdbReady) {
      probedSerialRef.current = null;
      setCameras([]);
      setCameraProbe({ probed: false, loading: false, supported: true, androidSdk: null, error: null });
    }
  }, [isAdbReady]);

  useEffect(() => {
    if (!audioPlayerRef.current) {
      audioPlayerRef.current = new MirrorAudioPlayer();
    }
    audioPlayerRef.current.setMuted(!monitorMicRef.current);

    refreshStatus();
    const api = window.electronAPI;
    const unsubs = [];

    if (api?.onMirrorStateChanged) {
      unsubs.push(api.onMirrorStateChanged((rawNext) => {
        if (!rawNext) return;
        const isCamSession = rawNext.sourceMode === 'camera';
        const next = normalizeWebcamMirrorStatus(rawNext);
        setWebcamStatus((prev) => ({ ...prev, ...next }));

        if (isCamSession && next.recording !== undefined) {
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
          if (isCamSession && next.lastError && lastToastedErrRef.current !== next.lastError) {
            lastToastedErrRef.current = next.lastError;
            onNotifyToastRef.current?.({
              uniqueID: 'webcam-error',
              type: 'warning',
              body: next.lastError
            });
          }
        }
      }));
    }

    if (api?.onMirrorAudioMeta) {
      unsubs.push(api.onMirrorAudioMeta((meta) => {
        if (meta?.sourceMode !== 'camera') return;
        audioPlayerRef.current?.setMuted(!monitorMicRef.current);
        void audioPlayerRef.current?.configure(meta);
      }));
    }

    if (api?.onMirrorAudioChunk) {
      unsubs.push(api.onMirrorAudioChunk((packet) => {
        if (packet?.sourceMode !== 'camera') return;
        if (!monitorMicRef.current) return;
        audioPlayerRef.current?.decodeChunk(packet);
      }));
    }

    if (api?.onMirrorRecordingState) {
      unsubs.push(api.onMirrorRecordingState((state) => {
        if (state && state.sourceMode !== 'camera') return;
        if (state?.active) {
          recSyncedAtRef.current = { elapsedMs: state.elapsedMs || 0, at: Date.now() };
          setRecStatus(state);
          setRecDisplaySecs(Math.floor((state.elapsedMs || 0) / 1000));
        } else {
          setRecStatus(null);
          setRecDisplaySecs(0);
        }
      }));
    }

    if (api?.onMirrorRecordingFinished) {
      unsubs.push(api.onMirrorRecordingFinished((clip) => {
        if (clip?.sourceMode !== 'camera') return;
        setRecStatus(null);
        setRecDisplaySecs(0);
        if (clip?.success) {
          setLastRecordedClip(clip);
          const mb = formatTransferBytes(clip.sizeBytes || 0);
          const fpsTag = clip.approxFps >= 5 ? `${clip.approxFps} FPS` : 'MP4';
          addLogRef.current?.('success', `Saved webcam clip (${fpsTag}, ${mb}): ${clip.filePath}`);
          onNotifyToastRef.current?.({
            uniqueID: 'webcam-rec-saved',
            type: 'success',
            body: `Saved webcam ${fpsTag} clip (${mb})${clip.hasAudio ? ' with mic' : ''}`
          });
        }
      }));
    }

    if (api?.onMirrorStreamMeta) {
      unsubs.push(api.onMirrorStreamMeta((meta) => {
        if (meta?.sourceMode !== 'camera') return;
        if (meta?.width && meta?.height) {
          streamSizeRef.current = { width: meta.width, height: meta.height };
          setStreamSize({ width: meta.width, height: meta.height });
        }
      }));
    }

    if (api?.onMirrorVideoChunk) {
      unsubs.push(api.onMirrorVideoChunk((packet) => {
        if (!packet || !packet.data || packet.sourceMode !== 'camera') return;
        const bytes = packet.data instanceof Uint8Array ? packet.data : new Uint8Array(packet.data);

        if (packet.isConfig) {
          configChunkRef.current = bytes;
          sentInitialKeyRef.current = false;
          const codecStr = extractAvcCodecFromAnnexB(bytes);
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
          return;
        }
        const isKey = rawIsKey;
        if (isKey && !configChunkRef.current) {
          return;
        }
        if (!isKey && dec.decodeQueueSize > 25) {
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
          console.warn('Webcam VideoDecoder decode error, resetting:', err?.message || err);
          sentInitialKeyRef.current = false;
          configuredCodecRef.current = null;
          try {
            if (decoderRef.current && decoderRef.current.state !== 'closed') {
              decoderRef.current.close();
            }
          } catch {}
          decoderRef.current = null;
        }
      }));
    }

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
    document.addEventListener('visibilitychange', handleVisibilityRecovery);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityRecovery);
      unsubs.forEach((fn) => fn?.());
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
  }, [isExpandedStage]);

  useEffect(() => {
    setPowerIdleLock('webcam', Boolean(webcamStatus.running));
    return () => setPowerIdleLock('webcam', false);
  }, [webcamStatus.running]);

  useEffect(() => {
    audioPlayerRef.current?.setTransport?.(webcamStatus.transport === 'wifi' ? 'wifi' : 'usb');
  }, [webcamStatus.transport]);

  useEffect(() => {
    resetScrollContainerImmediate(rightPanelScrollRef.current);
    if (isActive) {
      void refreshStatus();
    } else {
      setIsExpandedStage(false);
      setShowManualIp(false);
      setManualIpInput('');
      setCopiedShotFeedback(false);
      if (copyFeedbackTimerRef.current) {
        clearTimeout(copyFeedbackTimerRef.current);
        copyFeedbackTimerRef.current = null;
      }
    }
  }, [isActive, refreshStatus]);

  useEffect(() => {
    if (!webcamStatus.running || !webcamStatus.startedAt) {
      setElapsedSeconds(0);
      return undefined;
    }
    const updateTick = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - webcamStatus.startedAt) / 1000)));
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [webcamStatus.running, webcamStatus.startedAt]);

  useEffect(() => {
    if (!recStatus?.active) {
      setRecDisplaySecs(0);
      return undefined;
    }
    const tick = () => {
      const sync = recSyncedAtRef.current;
      const ms = recStatus.paused
        ? sync.elapsedMs
        : sync.elapsedMs + Math.max(0, Date.now() - sync.at);
      setRecDisplaySecs(Math.floor(ms / 1000));
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [recStatus?.active, recStatus?.paused]);

  const activeCameraMeta = pickCameraByFacing(cameras, cameraFacing);
  const supports4k = cameraSupportsTier(activeCameraMeta, '4k');
  const supports1080p = cameraSupportsTier(activeCameraMeta, '1080p');
  const supports60Fps = !activeCameraMeta || !Array.isArray(activeCameraMeta.fps) || activeCameraMeta.fps.includes(60);
  const effectiveTier = resolutionTier === '4k' && !supports4k ? '1080p' : resolutionTier;
  const effectiveFps = cameraFps === 60 && !supports60Fps ? 30 : cameraFps;
  const resolvedCamSize = resolveCameraSizeForTier(activeCameraMeta, effectiveTier);
  const effectiveTorch = Boolean(cameraTorch && cameraFacing === 'back');

  const buildCameraStartOptions = (overrides = {}) => {
    const nextFacing = overrides.cameraFacing ?? cameraFacing;
    const nextCamMeta = pickCameraByFacing(cameras, nextFacing);
    const rawTier = overrides.resolutionTier ?? resolutionTier;
    const nextTier = rawTier === '4k' && !cameraSupportsTier(nextCamMeta, '4k') ? '1080p' : rawTier;
    const rawFps = overrides.cameraFps ?? cameraFps;
    const next60Ok = !nextCamMeta || !Array.isArray(nextCamMeta.fps) || nextCamMeta.fps.includes(60);
    const nextFps = rawFps === 60 && !next60Ok ? 30 : rawFps;
    const nextSize = overrides.cameraSize ?? resolveCameraSizeForTier(nextCamMeta, nextTier);
    const nextTorch = nextFacing === 'back' && Boolean(overrides.cameraTorch ?? cameraTorch);
    const nextMic = overrides.cameraMic ?? cameraMic;
    const nextMonitor = overrides.monitorMicOnPc ?? monitorMicOnPc;
    const nextFlip = overrides.mirrorFlip ?? mirrorFlip;
    const nextSleepGuard = overrides.stopOnPhoneSleep ?? stopOnPhoneSleep;
    const nextVirtualCam = overrides.virtualCamEnabled ?? (virtualCamEnabled && vcamStatus.installed);

    return {
      sourceMode: 'camera',
      cameraFacing: nextFacing,
      cameraSize: nextSize,
      cameraFps: nextFps,
      cameraTorch: nextTorch,
      cameraMic: nextMic,
      audioForward: Boolean(nextMic && nextMonitor),
      mirrorFlip: Boolean(nextFlip),
      stopOnPhoneSleep: Boolean(nextSleepGuard),
      virtualCamEnabled: Boolean(nextVirtualCam),
      popout: overrides.popout ?? (webcamStatus.mode === 'popout')
    };
  };

  const handleToggleWebcam = async (usePopout = false) => {
    if (isBusy) return;
    haptic.tick();
    const wantStop = Boolean(webcamStatus.running && !usePopout);
    setIsBusy(true);
    isStartingRef.current = !wantStop;

    try {
      if (wantStop) {
        if (composedRecorderRef.current?.active) {
          await composedRecorderRef.current.stop();
          composedRecorderRef.current = null;
        }
        await window.electronAPI?.stopScreenMirror?.();
        resetDecoder();
        setWebcamStatus((prev) => ({ ...prev, running: false, audioActive: false }));
        addLog?.('info', 'Phone Webcam stopped.');
        return;
      }

      if (cameras.length > 0 && cameraProbe.supported === false) {
        onNotifyToast?.({
          uniqueID: 'webcam-unsupported',
          type: 'warning',
          body: cameraProbe.error || 'Android 12+ required for Phone Webcam.'
        });
        return;
      }

      if (composedRecorderRef.current?.active) {
        await composedRecorderRef.current.stop();
        composedRecorderRef.current = null;
        await window.electronAPI?.stopMirrorRecording?.();
      }
      lastToastedErrRef.current = null;
      setCapturedPreview(null);
      resetDecoder();

      const opts = buildCameraStartOptions({ popout: Boolean(usePopout) });
      const res = await window.electronAPI?.startScreenMirror?.(opts);
      if (res?.success) {
        const normalized = normalizeWebcamMirrorStatus(res);
        setWebcamStatus((prev) => ({ ...prev, ...normalized }));
        addLog?.('success', `${usePopout ? 'Pop-Out' : 'In-App'} Phone Webcam live (${opts.cameraFacing} · ${opts.cameraSize} @ ${opts.cameraFps}fps).`);
      } else if (res?.error) {
        onNotifyToast?.({
          uniqueID: 'webcam-error',
          type: 'warning',
          body: res.error
        });
      }
    } finally {
      isStartingRef.current = false;
      setIsBusy(false);
    }
  };

  const restartWebcamWithOptions = async (overrides = {}) => {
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

      const opts = buildCameraStartOptions(overrides);
      const res = await window.electronAPI?.startScreenMirror?.(opts);
      if (res?.success) {
        const normalized = normalizeWebcamMirrorStatus(res);
        setWebcamStatus((prev) => ({ ...prev, ...normalized }));
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: 'webcam-error', type: 'warning', body: res.error });
      }
      return res;
    } finally {
      isStartingRef.current = false;
      setIsBusy(false);
    }
  };

  const handleSelectFacing = async (nextFacing) => {
    if (nextFacing === cameraFacing || isBusy) return;
    haptic.tick();
    const nextCam = pickCameraByFacing(cameras, nextFacing);
    const nextTier = resolutionTier === '4k' && !cameraSupportsTier(nextCam, '4k') ? '1080p' : resolutionTier;
    const nextFps = cameraFps === 60 && nextCam?.fps && !nextCam.fps.includes(60) ? 30 : cameraFps;
    const nextTorch = nextFacing === 'back' ? cameraTorch : false;
    setCameraFacing(nextFacing);
    if (nextTier !== resolutionTier) setResolutionTier(nextTier);
    if (nextFps !== cameraFps) setCameraFps(nextFps);
    if (nextFacing !== 'back' && cameraTorch) setCameraTorch(false);
    if (webcamStatus.running) {
      await restartWebcamWithOptions({
        cameraFacing: nextFacing,
        resolutionTier: nextTier,
        cameraFps: nextFps,
        cameraTorch: nextTorch
      });
    }
  };

  const handleSelectResolution = async (tierId) => {
    if (tierId === resolutionTier || isBusy) return;
    if (tierId === '4k' && !supports4k) return;
    haptic.tick();
    setResolutionTier(tierId);
    if (webcamStatus.running) {
      await restartWebcamWithOptions({ resolutionTier: tierId });
    }
  };

  const handleSelectFps = async (fps) => {
    if (fps === cameraFps || isBusy) return;
    if (fps === 60 && !supports60Fps) return;
    haptic.tick();
    setCameraFps(fps);
    if (webcamStatus.running) {
      await restartWebcamWithOptions({ cameraFps: fps });
    }
  };

  const handleToggleTorch = async (val) => {
    const next = Boolean(val) && cameraFacing === 'back';
    haptic.tick();
    setCameraTorch(next);
    if (webcamStatus.running) {
      await restartWebcamWithOptions({ cameraTorch: next });
    }
  };

  const handleToggleMic = async (val) => {
    const next = Boolean(val);
    haptic.tick();
    setCameraMic(next);
    if (!next && monitorMicOnPc) {
      setMonitorMicOnPc(false);
      audioPlayerRef.current?.setMuted(true);
    }
    if (webcamStatus.running) {
      await restartWebcamWithOptions({
        cameraMic: next,
        monitorMicOnPc: next ? monitorMicOnPc : false
      });
    }
  };

  const handleToggleMonitorMic = async (val) => {
    const next = Boolean(val) && cameraMic;
    haptic.tick();
    setMonitorMicOnPc(next);
    monitorMicRef.current = next;
    audioPlayerRef.current?.setMuted(!next);

    if (!webcamStatus.running) return;
    if (webcamStatus.mode === 'popout') {
      await restartWebcamWithOptions({ monitorMicOnPc: next });
      return;
    }
    const res = await window.electronAPI?.setMirrorAudio?.(next);
    if (res?.success) {
      onNotifyToast?.({
        uniqueID: 'webcam-monitor-audio',
        type: 'info',
        body: next ? 'Monitoring phone mic on PC speakers' : 'PC speaker monitor muted (mic still records in MP4)'
      });
    }
  };

  const waitForCameraFrameReady = async (timeoutMs = 5500) => {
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
        } else if (res?.error) {
          onNotifyToast?.({ uniqueID: 'webcam-rec-err', type: 'warning', body: res.error });
        }
        return;
      }

      if (!webcamStatus.running || webcamStatus.mode !== 'embedded') {
        if (!isAdbReady || !webcamStatus.ready) return;
        setIsBusy(true);
        isStartingRef.current = true;
        try {
          lastToastedErrRef.current = null;
          setCapturedPreview(null);
          resetDecoder();
          const opts = buildCameraStartOptions({ popout: false });
          const startRes = await window.electronAPI?.startScreenMirror?.(opts);
          if (!startRes?.success) {
            onNotifyToast?.({
              uniqueID: 'webcam-error',
              type: 'warning',
              body: startRes?.error || 'Could not start Phone Webcam for recording.'
            });
            return;
          }
          const normalized = normalizeWebcamMirrorStatus(startRes);
          setWebcamStatus((prev) => ({ ...prev, ...normalized }));
        } finally {
          isStartingRef.current = false;
          setIsBusy(false);
        }
      }

      const ready = await waitForCameraFrameReady(5500);
      if (!ready) {
        onNotifyToast?.({
          uniqueID: 'webcam-rec-err',
          type: 'warning',
          body: 'Waiting for camera video frame timed out. Ensure camera access is allowed on phone.'
        });
        return;
      }

      const srcW = streamSizeRef.current.width || webcamStatus.width || 1280;
      const srcH = streamSizeRef.current.height || webcamStatus.height || 720;
      const compPreset = srcW >= 1920 ? 'original' : 'hd';
      const compCfg = computeComposedCanvasConfig(srcW, srcH, 'match', compPreset);

      const composer = new MirrorComposedRecorder({
        onChunk: (payload) => window.electronAPI?.pushMirrorRecordedVideo?.(payload),
        onError: (err) => {
          console.warn('Webcam composed recorder error:', err?.message || err);
        }
      });

      try {
        await composer.start({
          width: compCfg.width,
          height: compCfg.height,
          bitrate: compCfg.bitrate,
          previewCanvas: canvasRef.current,
          initialPtsUs: lastDecodedPtsUsRef.current,
          mirrorFlip: mirrorFlipRef.current
        });
      } catch (encErr) {
        onNotifyToast?.({
          uniqueID: 'webcam-rec-err',
          type: 'warning',
          body: encErr?.message || 'Could not initialize MP4 encoder.'
        });
        return;
      }

      const recRes = await window.electronAPI?.startMirrorRecording?.({
        includeAudio: cameraMicRef.current,
        composedMode: true,
        width: compCfg.width,
        height: compCfg.height
      });

      if (!recRes?.success) {
        await composer.stop().catch(() => {});
        onNotifyToast?.({ uniqueID: 'webcam-rec-err', type: 'warning', body: recRes?.error || 'Could not start recording.' });
        return;
      }

      composedRecorderRef.current = composer;
      recSyncedAtRef.current = { elapsedMs: recRes.elapsedMs || 0, at: Date.now() };
      setRecStatus(recRes);
      addLog?.('info', `Recording webcam MP4 (${compCfg.width}x${compCfg.height}${cameraMicRef.current ? ', mic' : ''}).`);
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

  const handleCapturePhoto = async () => {
    if (!embeddedLive || !hasRenderedRef.current || !canvasRef.current || isCapturing) return;
    haptic.tick();
    setIsCapturing(true);
    try {
      const src = canvasRef.current;
      let dataUrl = null;
      if (mirrorFlipRef.current) {
        const tmp = document.createElement('canvas');
        tmp.width = src.width || 1280;
        tmp.height = src.height || 720;
        const tCtx = tmp.getContext('2d');
        if (tCtx) {
          tCtx.translate(tmp.width, 0);
          tCtx.scale(-1, 1);
          tCtx.drawImage(src, 0, 0, tmp.width, tmp.height);
          dataUrl = tmp.toDataURL('image/png');
        }
      }
      if (!dataUrl) {
        dataUrl = src.toDataURL('image/png');
      }

      const res = await window.electronAPI?.captureMirrorScreenshot?.(dataUrl, {
        copyToClipboard: copyShotsRef.current
      });
      if (res?.success) {
        addLog?.('success', `Saved webcam photo${res.copiedToClipboard ? ' & copied to clipboard' : ''}: ${res.filePath}`);
        onNotifyToast?.({
          uniqueID: 'webcam-photo-ok',
          type: 'success',
          body: res.copiedToClipboard
            ? 'Webcam photo saved & copied — ready to Ctrl+V'
            : 'Webcam photo saved cleanly'
        });
      } else {
        onNotifyToast?.({
          uniqueID: 'webcam-photo-err',
          type: 'warning',
          body: res?.error || 'Could not capture webcam snapshot.'
        });
      }
    } finally {
      setIsCapturing(false);
    }
  };

  const handleOpenRecordedClip = async (filePath) => {
    if (!filePath) return;
    haptic.tick();
    const res = await window.electronAPI?.openMirrorCapture?.(filePath);
    if (!res?.success) {
      onNotifyToast?.({
        uniqueID: 'webcam-clip-err',
        type: 'warning',
        body: res?.error || 'Could not open recording file.'
      });
    }
  };

  const handleCopyCapturedPreview = async () => {
    if (!capturedPreview) return;
    haptic.tick();
    const res = await window.electronAPI?.copyMirrorImage?.(capturedPreview.filePath || capturedPreview.dataUrl);
    if (res?.success) {
      setCopiedShotFeedback(true);
      if (copyFeedbackTimerRef.current) clearTimeout(copyFeedbackTimerRef.current);
      copyFeedbackTimerRef.current = setTimeout(() => setCopiedShotFeedback(false), 1800);
      onNotifyToast?.({
        uniqueID: 'webcam-copy-ok',
        type: 'success',
        body: 'Copied to Windows clipboard — ready to Ctrl+V'
      });
    }
  };

  const handleToggleMirrorFlip = (val) => {
    const next = Boolean(val);
    haptic.tick();
    setMirrorFlip(next);
    window.electronAPI?.setWebcamMirrorFlip?.(next);
  };

  const handleToggleSleepGuard = (val) => {
    const next = Boolean(val);
    haptic.tick();
    setStopOnPhoneSleep(next);
    window.electronAPI?.setWebcamSleepGuard?.(next);
  };

  const handleInstallVirtualCam = async () => {
    if (isVcamBusy) return;
    haptic.tick();
    setIsVcamBusy(true);
    try {
      const res = await window.electronAPI?.installVirtualCamDriver?.();
      if (res) setVcamStatus(res);
      if (res?.success) {
        addLog?.('success', `Virtual Camera "${res.deviceName || 'DriverHub PhoneWebcam'}" enabled (${res.mfReady ? 'Win11 FrameServer + DirectShow' : res.scope}).`);
        onNotifyToast?.({
          uniqueID: 'webcam-vcam-ok',
          type: 'success',
          body: res.mfReady
            ? `${res.deviceName || 'DriverHub PhoneWebcam (Win11)'} ready — selectable in WhatsApp, Google Meet, Zoom & Discord`
            : 'DriverHub PhoneWebcam registered — restart any open Chrome/Meet or Zoom window once to select it'
        });
      } else {
        onNotifyToast?.({
          uniqueID: 'webcam-vcam-err',
          type: 'warning',
          body: res?.error || 'Could not register DriverHub PhoneWebcam.'
        });
      }
    } finally {
      setIsVcamBusy(false);
    }
  };

  const handleUninstallVirtualCam = async () => {
    if (isVcamBusy || webcamStatus.running) return;
    haptic.tick();
    setIsVcamBusy(true);
    try {
      const res = await window.electronAPI?.uninstallVirtualCamDriver?.();
      if (res) setVcamStatus(res);
      if (res?.success) {
        addLog?.('info', 'DriverHub PhoneWebcam driver unregistered.');
        onNotifyToast?.({
          uniqueID: 'webcam-vcam-off',
          type: 'info',
          body: 'DriverHub PhoneWebcam removed from Windows cameras'
        });
      } else {
        onNotifyToast?.({
          uniqueID: 'webcam-vcam-err',
          type: 'warning',
          body: res?.error || 'Could not unregister Virtual Camera.'
        });
      }
    } finally {
      setIsVcamBusy(false);
    }
  };

  const handleEnableWireless = async () => {
    if (isWirelessBusy || recStatus?.active) return;
    haptic.tick();
    setIsWirelessBusy(true);
    try {
      const res = await window.electronAPI?.enableWirelessMirror?.();
      await refreshStatus();
      if (res?.success) {
        const msg = res.restartedMirror
          ? `Phone Webcam switched to Wi-Fi (${res.ip}:5555) — safe to unplug USB`
          : `Wireless Wi-Fi ready (${res.ip}:5555) — safe to unplug USB cable`;
        addLog?.('success', msg);
        onNotifyToast?.({ uniqueID: 'webcam-wifi-on', type: 'success', body: msg });
      } else {
        onNotifyToast?.({
          uniqueID: 'webcam-wifi-err',
          type: 'warning',
          body: res?.error || 'Could not enable Wireless Wi-Fi ADB.'
        });
      }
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
        onNotifyToast?.({ uniqueID: 'webcam-wifi-on', type: 'success', body: `Wireless Wi-Fi connected (${res.target})` });
      } else {
        onNotifyToast?.({
          uniqueID: 'webcam-wifi-err',
          type: 'warning',
          body: res?.error || 'Could not connect to wireless phone IP.'
        });
      }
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
        onNotifyToast?.({ uniqueID: 'webcam-wifi-off', type: 'info', body: 'Wireless Wi-Fi ADB disconnected' });
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: 'webcam-wifi-err', type: 'warning', body: res.error });
      }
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
        addLog?.('info', `Webcam transport switched to ${mode === 'wifi' ? 'Wi-Fi' : 'USB'}.`);
      } else if (res?.error) {
        onNotifyToast?.({ uniqueID: 'webcam-wifi-err', type: 'warning', body: res.error });
      }
    } finally {
      setIsWirelessBusy(false);
    }
  };

  const hasUsbTransport = Boolean(webcamStatus.usbSerial || deviceStatus?.usbSerial);
  const hasWifiTransport = Boolean(webcamStatus.wifiSerial || deviceStatus?.wifiSerial);
  const activeTransport = (webcamStatus.running && webcamStatus.transport)
    || deviceStatus?.transport
    || webcamStatus.transport
    || (hasUsbTransport ? 'usb' : hasWifiTransport ? 'wifi' : webcamStatus.preferredTransport);
  const activeWifiIp = webcamStatus.wirelessIp
    || deviceStatus?.wirelessIp
    || (webcamStatus.wifiSerial?.includes(':') ? webcamStatus.wifiSerial.split(':')[0] : null);
  const savedWireless = webcamStatus.savedWireless || null;

  const embeddedLive = webcamStatus.running && webcamStatus.mode === 'embedded';
  const displayElapsed = webcamStatus.running && webcamStatus.startedAt ? elapsedSeconds : 0;
  const activeRecSeconds = recStatus?.active
    ? Math.max(recDisplaySecs, Math.floor((recStatus.elapsedMs || 0) / 1000))
    : 0;

  const leftStageSummary = embeddedLive && streamSize.width > 0
    ? `${streamSize.width}×${streamSize.height} · ${liveFps >= 3 ? `${liveFps} FPS` : `${effectiveFps} FPS`} · ${cameraFacing === 'front' ? 'Front' : 'Back'}`
    : `${resolvedCamSize.replace('x', '×')} · ${effectiveFps} fps · ${cameraFacing === 'front' ? 'Front' : 'Back'}`;

  const targetRatio = streamSize.width > 0 && streamSize.height > 0
    ? streamSize.width / streamSize.height
    : 16 / 9;

  let frameBoxStyle;
  if (stageSize.width > 40 && stageSize.height > 40) {
    const maxW = Math.max(200, stageSize.width - 8);
    const maxH = Math.max(140, stageSize.height - 4);
    let fitW = Math.round(maxW);
    let fitH = Math.round(maxW / targetRatio);
    if (fitH > maxH) {
      fitH = Math.round(maxH);
      fitW = Math.round(maxH * targetRatio);
    }
    frameBoxStyle = { width: `${fitW}px`, height: `${fitH}px` };
  }

  const studioBarActions = [
    {
      id: 'flip-lens',
      label: `Switch to ${cameraFacing === 'back' ? 'Front' : 'Back'} Lens`,
      Icon: RefreshCw,
      active: false,
      disabled: !isAdbReady || isBusy || cameras.length < 2,
      onClick: () => { void handleSelectFacing(cameraFacing === 'back' ? 'front' : 'back'); }
    },
    {
      id: 'mirror-flip',
      label: mirrorFlip ? 'Disable Horizontal Mirror' : 'Mirror Flip horizontally',
      Icon: FlipHorizontal,
      active: mirrorFlip,
      disabled: false,
      onClick: () => { handleToggleMirrorFlip(!mirrorFlip); }
    },
    {
      id: 'torch',
      label: cameraFacing !== 'back' ? 'Torch unavailable on Front camera' : (effectiveTorch ? 'Turn off Rear Torch' : 'Turn on Rear Torch'),
      Icon: Flashlight,
      active: effectiveTorch,
      disabled: !isAdbReady || isBusy || cameraFacing !== 'back',
      onClick: () => { void handleToggleTorch(!cameraTorch); }
    },
    {
      id: 'mic',
      label: cameraMic ? 'Disable Phone Mic' : 'Enable Phone Mic',
      Icon: cameraMic ? Mic : MicOff,
      active: cameraMic,
      disabled: isBusy || Boolean(recStatus?.active),
      onClick: () => { void handleToggleMic(!cameraMic); }
    }
  ];

  const webcamControlDisabled = isBusy || Boolean(recStatus?.active);

  return (
    <div className="relative flex-1 flex flex-col h-full bg-transparent overflow-hidden no-drag-region select-none">
      {/* TOP FLOATING HEADER */}
      <div className="shrink-0 pt-3 px-6 z-20">
        <div className="max-w-5xl mx-auto rounded-2xl dh-glass-chrome dh-floating-panel border px-5 py-3.5 transition-colors flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                {t('webcam.title', 'Phone Webcam')}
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
              {t('webcam.subtitle', 'Use Android 12+ as a native Windows webcam for Meet, Zoom & Discord')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isClearWebGL ? (
              <AdaptiveButtonGroup ariaLabel="Webcam utilities" material="clear" size="sm">
                {webcamStatus.capturesDir && (
                  <>
                    <CleanTooltip content="Open Captures folder (webcam clips & photos)" placement="below">
                      <AdaptiveButtonGroupItem
                        ariaLabel="Open Captures folder"
                        onClick={() => window.electronAPI?.openFolder?.(webcamStatus.capturesDir)}
                      >
                        <FolderOpen className="w-3.5 h-3.5 stroke-[1.75]" />
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                    <AdaptiveButtonGroupSeparator />
                  </>
                )}
                <CleanTooltip content="Launch Pop-Out Camera window for OBS Virtual Camera, Zoom & Meet" placement="below">
                  <AdaptiveButtonGroupItem
                    ariaLabel="Pop Out Camera"
                    disabled={isBusy || !webcamStatus.ready || !isAdbReady}
                    onClick={() => { void handleToggleWebcam(true); }}
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" />
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
              </AdaptiveButtonGroup>
            ) : (
              <>
                {webcamStatus.capturesDir && (
                  <CleanTooltip content="Open Captures folder (webcam clips & photos)" placement="below">
                    <button
                      type="button"
                      onClick={() => window.electronAPI?.openFolder?.(webcamStatus.capturesDir)}
                      className="h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98]"
                    >
                      <FolderOpen className="w-3.5 h-3.5 stroke-[1.75]" />
                      <span>Captures</span>
                    </button>
                  </CleanTooltip>
                )}

                <CleanTooltip content="Launch Pop-Out Camera window for OBS Virtual Camera, Zoom & Meet" placement="below">
                  <button
                    type="button"
                    disabled={isBusy || !webcamStatus.ready || !isAdbReady}
                    onClick={() => { void handleToggleWebcam(true); }}
                    className="h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 active:scale-[0.98]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 stroke-[1.75]" />
                    <span>Pop Out</span>
                  </button>
                </CleanTooltip>
              </>
            )}

            <AdaptiveButton
              variant={webcamStatus.running ? 'danger' : 'primary'}
              size="md"
              disabled={(!webcamStatus.running && (isBusy || !isAdbReady)) || (!webcamStatus.ready && !webcamStatus.running)}
              onClick={() => { void handleToggleWebcam(false); }}
              label={webcamStatus.running ? 'Stop Webcam' : 'Start Webcam'}
              icon={
                isBusy && !webcamStatus.running ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : webcamStatus.running ? (
                  <Square className={cn('w-3.5 h-3.5', !isClearWebGL && 'text-rose-500')} />
                ) : (
                  <Webcam className="w-3.5 h-3.5" play={isAdbReady && !isBusy} />
                )
              }
              className={cn(
                'h-9 px-4 rounded-lg text-xs',
                webcamStatus.running
                  ? 'bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-800 dark:text-[#ededed]'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
              )}
            />
          </div>
        </div>
      </div>

      {/* MAIN TWIN WORKSPACE */}
      <div className="flex-1 min-h-0 px-6 pt-2.5 pb-2.5 flex flex-col">
        <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 grid grid-cols-12 gap-3.5">
          {/* LEFT STUDIO PREVIEW STAGE */}
          <div
            className={cn(
              isExpandedStage
                ? 'absolute inset-x-6 top-3 bottom-3 z-50 rounded-2xl border p-3.5 flex flex-col justify-between gap-2 overflow-hidden bg-[#fafafa] dark:bg-[#141416] border-black/[0.1] dark:border-white/[0.1] shadow-2xl'
                : 'col-span-12 lg:col-span-7 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-3 flex flex-col justify-between gap-2 overflow-hidden relative'
            )}
          >
            {/* Stage Status Header */}
            <div className="relative z-10 flex items-center justify-between gap-3 text-[11px] font-sans text-neutral-500 dark:text-[#85858b] shrink-0 overflow-visible">
              <span className="font-mono tabular-nums whitespace-nowrap shrink-0">{leftStageSummary}</span>
              <div className="flex items-center gap-2.5 min-w-0 shrink-0">
                {recStatus?.active ? (
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 font-medium tabular-nums whitespace-nowrap',
                      recStatus.paused ? 'text-amber-600 dark:text-amber-300' : 'text-rose-600 dark:text-rose-400'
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
                      'inline-flex items-center gap-1.5 font-medium whitespace-nowrap',
                      webcamStatus.running ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-500 dark:text-[#85858b]'
                    )}
                  >
                    <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', webcamStatus.running ? 'bg-emerald-500' : 'bg-neutral-400 dark:bg-neutral-600')} />
                    <span>
                      {webcamStatus.running
                        ? (webcamStatus.mode === 'popout'
                          ? 'Pop-Out'
                          : (webcamStatus.virtualCamActive ? 'VirtualCam · Live' : 'Live'))
                        : 'Idle'}
                    </span>
                    {webcamStatus.running && (
                      <span className="font-mono tabular-nums">· {formatDuration(displayElapsed)}</span>
                    )}
                  </span>
                )}

                <CleanTooltip content={isExpandedStage ? 'Exit full view' : 'Expand camera preview'} placement="above">
                  <button
                    type="button"
                    aria-label={isExpandedStage ? 'Exit full view' : 'Expand camera preview'}
                    onClick={() => {
                      haptic.tick();
                      setIsExpandedStage((v) => !v);
                    }}
                    className="h-6 px-2 rounded-md bg-white/85 dark:bg-[#19191b]/85 border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-100 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer transition-colors"
                  >
                    {isExpandedStage ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                    <span>{isExpandedStage ? 'Fit' : 'Full'}</span>
                  </button>
                </CleanTooltip>
              </div>
            </div>

            {/* Center 16:9 Studio Canvas Frame */}
            <div ref={stageRef} className="flex-1 min-h-0 flex items-center justify-center py-0.5 overflow-hidden">
              <div
                className={cn(
                  'rounded-2xl border border-black/[0.12] dark:border-white/[0.12] bg-black shadow-lg flex flex-col relative overflow-hidden transition-all duration-150',
                  !frameBoxStyle && 'w-full aspect-video max-h-full'
                )}
                style={frameBoxStyle}
              >
                <canvas
                  ref={canvasRef}
                  data-glass-skip=""
                  style={{ transform: mirrorFlip ? 'scaleX(-1)' : undefined }}
                  className={cn(
                    'w-full h-full object-contain bg-black',
                    embeddedLive ? 'block' : 'hidden'
                  )}
                />

                {embeddedLive && !hasRenderedFrame && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#08120e] text-center px-4 gap-2.5 z-10">
                    <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                    <div className="text-xs font-medium text-white">Starting Android Camera2 stream...</div>
                    <div className="text-[10.5px] font-mono text-emerald-300/80">
                      {cameraFacing === 'front' ? 'Front' : 'Back'} · {resolvedCamSize} · {effectiveFps} FPS
                    </div>
                  </div>
                )}

                {!embeddedLive && (
                  capturedPreview?.dataUrl ? (
                    <div className="relative w-full h-full">
                      <img
                        src={capturedPreview.dataUrl}
                        alt="Webcam capture"
                        className="w-full h-full object-contain bg-black"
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
                    <div className="flex-1 flex flex-col items-center justify-center text-center px-5 gap-3 bg-gradient-to-b from-[#0f241c] to-[#08120e]">
                      <div
                        className={cn(
                          'w-12 h-12 rounded-2xl border flex items-center justify-center',
                          webcamStatus.running
                            ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                            : 'bg-white/[0.06] border-white/15 text-neutral-300'
                        )}
                      >
                        <Webcam className="w-5 h-5" play={webcamStatus.running} />
                      </div>
                      <div className="max-w-sm">
                        <div className="text-xs font-semibold text-white">
                          {webcamStatus.running
                            ? 'Pop-Out Camera Active'
                            : webcamStatus.displayMirrorActiveElsewhere
                              ? 'Screen Mirror Active'
                              : isAdbReady
                                ? 'Ready for Phone Webcam'
                                : 'Connect an Android 12+ Phone'}
                        </div>
                        <p className="text-[11px] text-neutral-300/75 mt-1 leading-relaxed">
                          {webcamStatus.running
                            ? 'Streaming in detached "Driver Hub — Phone Webcam" window.'
                            : webcamStatus.displayMirrorActiveElsewhere
                              ? 'Screen Mirror is currently streaming under Tools -> Screen Mirror. Starting Webcam will switch cleanly.'
                              : isAdbReady
                                ? 'Click Start Webcam to stream here & output to "DriverHub PhoneWebcam" in Google Meet, Zoom & Discord.'
                                : 'Plug USB with USB Debugging enabled, or connect wirelessly via IP on the right.'}
                        </p>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Bottom Camera Quick Strip */}
            <div className="shrink-0 flex items-center justify-center gap-1.5 flex-wrap pt-2 border-t border-black/[0.06] dark:border-white/[0.06] overflow-visible">
              {isClearWebGL ? (
                <AdaptiveButtonGroup ariaLabel="Webcam quick actions" material="clear" size="sm">
                  {studioBarActions.map((act) => (
                    <CleanTooltip key={act.id} content={act.label} placement="above">
                      <AdaptiveButtonGroupItem
                        ariaLabel={act.label}
                        disabled={act.disabled}
                        onClick={act.onClick}
                      >
                        <act.Icon className={cn('w-4 h-4', act.active && 'text-emerald-600 dark:text-emerald-400')} />
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                  ))}
                  <AdaptiveButtonGroupSeparator />
                  <CleanTooltip content={embeddedLive ? 'Save webcam snapshot (PNG)' : 'Start in-app preview to capture photo'} placement="above">
                    <AdaptiveButtonGroupItem
                      ariaLabel="Capture webcam snapshot"
                      disabled={!embeddedLive || !hasRenderedFrame || isCapturing}
                      onClick={() => { void handleCapturePhoto(); }}
                    >
                      {isCapturing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                    </AdaptiveButtonGroupItem>
                  </CleanTooltip>
                  {webcamStatus.mode !== 'popout' && (
                    <CleanTooltip content={recStatus?.active ? 'Stop recording MP4' : 'Record webcam to MP4'} placement="above">
                      <AdaptiveButtonGroupItem
                        ariaLabel={recStatus?.active ? 'Stop recording MP4' : 'Record webcam to MP4'}
                        disabled={!isAdbReady || !webcamStatus.ready || isBusy || isRecordingBusy}
                        onClick={() => { void handleToggleRecording(); }}
                      >
                        {isRecordingBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : recStatus?.active ? (
                          <Square className="w-4 h-4 text-rose-500 animate-pulse" />
                        ) : (
                          <Video className="w-4 h-4" />
                        )}
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                  )}
                  {recStatus?.active && (
                    <CleanTooltip content={recStatus.paused ? 'Resume recording' : 'Pause recording'} placement="above">
                      <AdaptiveButtonGroupItem
                        ariaLabel={recStatus.paused ? 'Resume recording' : 'Pause recording'}
                        disabled={isRecordingBusy}
                        onClick={() => { void handlePauseResumeRecording(); }}
                      >
                        {recStatus.paused ? <Play className="w-4 h-4 text-emerald-500" /> : <Pause className="w-4 h-4 text-amber-500" />}
                      </AdaptiveButtonGroupItem>
                    </CleanTooltip>
                  )}
                </AdaptiveButtonGroup>
              ) : (
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.06]">
                  {studioBarActions.map((act) => (
                    <CleanTooltip key={act.id} content={act.label} placement="above">
                      <button
                        type="button"
                        aria-label={act.label}
                        disabled={act.disabled}
                        onClick={act.onClick}
                        className={cn(
                          'w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                          act.active
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                            : 'text-neutral-700 dark:text-[#d4d4d8] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
                        )}
                      >
                        <act.Icon className="w-4 h-4" />
                      </button>
                    </CleanTooltip>
                  ))}
                  <div className="w-px h-4 bg-black/[0.08] dark:bg-white/[0.1] mx-0.5" />
                  <CleanTooltip content={embeddedLive ? 'Save webcam snapshot (PNG)' : 'Start in-app preview to capture photo'} placement="above">
                    <button
                      type="button"
                      aria-label="Capture webcam snapshot"
                      disabled={!embeddedLive || !hasRenderedFrame || isCapturing}
                      onClick={() => { void handleCapturePhoto(); }}
                      className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-neutral-700 dark:text-[#d4d4d8] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isCapturing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                    </button>
                  </CleanTooltip>
                  {webcamStatus.mode !== 'popout' && (
                    <CleanTooltip content={recStatus?.active ? 'Stop recording MP4' : 'Record webcam to MP4'} placement="above">
                      <button
                        type="button"
                        aria-label={recStatus?.active ? 'Stop recording MP4' : 'Record webcam to MP4'}
                        disabled={!isAdbReady || !webcamStatus.ready || isBusy || isRecordingBusy}
                        onClick={() => { void handleToggleRecording(); }}
                        className={cn(
                          'w-8 h-8 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                          recStatus?.active
                            ? 'bg-rose-500/15 text-rose-500 border border-rose-500/30'
                            : 'text-neutral-700 dark:text-[#d4d4d8] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
                        )}
                      >
                        {isRecordingBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : recStatus?.active ? (
                          <Square className="w-4 h-4 animate-pulse" />
                        ) : (
                          <Video className="w-4 h-4" />
                        )}
                      </button>
                    </CleanTooltip>
                  )}
                  {recStatus?.active && (
                    <CleanTooltip content={recStatus.paused ? 'Resume recording' : 'Pause recording'} placement="above">
                      <button
                        type="button"
                        aria-label={recStatus.paused ? 'Resume recording' : 'Pause recording'}
                        disabled={isRecordingBusy}
                        onClick={() => { void handlePauseResumeRecording(); }}
                        className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-neutral-700 dark:text-[#d4d4d8] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-40"
                      >
                        {recStatus.paused ? <Play className="w-4 h-4 text-emerald-500" /> : <Pause className="w-4 h-4 text-amber-500" />}
                      </button>
                    </CleanTooltip>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT CAMERA STUDIO CONTROLS */}
          <div className="col-span-12 lg:col-span-5 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Aperture className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed] truncate">
                  Camera Controls
                </span>
              </div>
              {cameraProbe.androidSdk ? (
                <span className="px-2 py-0.5 rounded-md text-[10.5px] font-mono tabular-nums bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 shrink-0">
                  Camera2 · API {cameraProbe.androidSdk}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-black/[0.04] dark:bg-white/[0.06] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.08] shrink-0">
                  Android 12+
                </span>
              )}
            </div>

            <div ref={rightPanelScrollRef} className="flex-1 min-h-0 p-4 pt-3 overflow-y-auto overflow-x-hidden custom-scrollbar-slim">
              <div data-scroll-spring className="w-full min-w-0 flex flex-col gap-3">
                {/* Saved Clip Card */}
                {lastRecordedClip?.filePath && !recStatus?.active && (
                  <div className="dh-surface-card rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] p-3 flex flex-col gap-2 min-w-0">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center text-neutral-600 dark:text-[#a1a1a6] shrink-0 mt-0.5">
                          <Film className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Saved recording</span>
                            <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-[#85858b] shrink-0">
                              {lastRecordedClip.approxFps ? `${lastRecordedClip.approxFps} fps · ` : ''}
                              {formatTransferBytes(lastRecordedClip.sizeBytes || 0)}
                            </span>
                          </div>
                          <p title={lastRecordedClip.fileName} className="text-[11px] text-neutral-500 dark:text-[#85858b] truncate mt-0.5">
                            {lastRecordedClip.fileName}{lastRecordedClip.hasAudio ? ' · With mic' : ' · Video only'}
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
                        className="h-7 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Play className="w-3 h-3" />
                        <span>Play</span>
                      </button>
                      {webcamStatus.capturesDir && (
                        <button
                          type="button"
                          onClick={() => window.electronAPI?.openFolder?.(webcamStatus.capturesDir)}
                          className="h-7 px-3 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/70 dark:bg-[#232325] dark:hover:bg-[#2b2b2e] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span>Captures</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Windows Virtual Camera Card (Direct Google Meet / Zoom / Discord Integration) */}
                <div className="dh-surface-card rounded-xl bg-white/85 dark:bg-[#19191b]/85 border border-black/[0.08] dark:border-white/[0.08] p-3 flex flex-col gap-2 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="inline-flex items-center gap-1.5 min-w-0">
                      <MonitorPlay className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed] truncate">
                        DriverHub PhoneWebcam
                      </span>
                    </div>
                    {vcamStatus.installed ? (
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[10px] font-medium border shrink-0',
                          webcamStatus.running && webcamStatus.virtualCamActive
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-black/[0.04] dark:bg-white/[0.06] text-neutral-600 dark:text-[#a1a1a6] border-black/[0.08] dark:border-white/[0.08]'
                        )}
                      >
                        {webcamStatus.running && webcamStatus.virtualCamActive
                          ? 'Live Output'
                          : (vcamStatus.mfReady && vcamStatus.win11MfSupported
                              ? 'Win11 Ready'
                              : (vcamStatus.scope === 'system' ? 'System Ready' : 'User Ready'))}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isVcamBusy || !vcamStatus.binariesReady}
                        onClick={() => { void handleInstallVirtualCam(); }}
                        className="h-6 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-medium cursor-pointer disabled:opacity-45 transition-colors shrink-0 inline-flex items-center gap-1"
                      >
                        {isVcamBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>{isVcamBusy ? 'Enabling...' : 'Enable Driver'}</span>
                      </button>
                    )}
                  </div>

                  {vcamStatus.installed ? (
                    <>
                      <div className="flex items-center justify-between gap-3 pt-0.5">
                        <span className="text-[11px] text-neutral-600 dark:text-[#a1a1a6] leading-snug">
                          Select{' '}
                          <strong className="font-medium text-neutral-800 dark:text-[#ededed]">
                            {vcamStatus.deviceName || 'DriverHub PhoneWebcam'}
                          </strong>{' '}
                          in {vcamStatus.mfReady ? 'WhatsApp, Meet, Zoom & Discord' : 'Meet, Zoom & Discord'}
                        </span>
                        <AdaptiveSwitch
                          label="Stream to Virtual Camera"
                          isLabelHidden
                          size="sm"
                          checked={virtualCamEnabled}
                          value={virtualCamEnabled}
                          disabled={webcamControlDisabled}
                          onChange={(val) => {
                            const next = Boolean(val);
                            haptic.tick();
                            setVirtualCamEnabled(next);
                            if (webcamStatus.running && webcamStatus.mode !== 'popout') {
                              void restartWebcamWithOptions({ virtualCamEnabled: next });
                            }
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-black/[0.05] dark:border-white/[0.05]">
                        <span className="text-[10.5px] text-neutral-500 dark:text-[#85858b] truncate">
                          {vcamStatus.needsUpdate
                            ? 'Updated build ready — click Update'
                            : (vcamStatus.mfReady
                                ? 'WhatsApp, Meet & Zoom ready'
                                : (vcamStatus.win11MfSupported && !vcamStatus.isAdmin
                                    ? 'Reopen Chrome once · Run Admin for WhatsApp'
                                    : 'Registered · Reopen Chrome/Zoom once'))}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {vcamStatus.needsUpdate && (
                            <button
                              type="button"
                              disabled={isVcamBusy || webcamStatus.running}
                              onClick={() => { void handleInstallVirtualCam(); }}
                              className="h-5 px-2 rounded bg-emerald-600/15 hover:bg-emerald-600/25 text-[10px] font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-40"
                            >
                              Update
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={isVcamBusy || webcamStatus.running}
                            onClick={() => { void handleUninstallVirtualCam(); }}
                            className="h-5 px-2 rounded bg-black/[0.04] hover:bg-rose-500/12 dark:bg-white/[0.05] dark:hover:bg-rose-500/15 text-[10px] font-medium text-neutral-600 dark:text-[#a1a1a6] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer disabled:opacity-40 transition-colors"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                      {vcamStatus.binariesReady
                        ? 'Register our native Windows webcam driver so WhatsApp, Google Meet, Zoom & Chrome see your phone directly.'
                        : 'Virtual camera binaries not bundled in this build.'}
                    </p>
                  )}
                </div>

                {/* Connection Row (Independent USB / Wi-Fi Wireless ADB) */}
                <div className="pb-3 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2.5 overflow-visible">
                  <div className="flex items-center justify-between gap-3 overflow-visible">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-neutral-800 dark:text-[#ededed]">Connection</div>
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
                        disabled={isWirelessBusy || webcamControlDisabled}
                        onClick={() => { void handleEnableWireless(); }}
                        className="shrink-0 h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
                      >
                        {isWirelessBusy
                          ? <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-500" />
                          : <Wifi className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#a1a1a6]" />}
                        <span>Go Wireless</span>
                      </button>
                    )}

                    {hasUsbTransport && hasWifiTransport && (
                      <div className="shrink-0 flex items-center gap-1.5 overflow-visible">
                        <div className={cn((isWirelessBusy || Boolean(recStatus?.active)) && 'opacity-50 pointer-events-none')}>
                          <AdaptiveTabs
                            ariaLabel="Webcam connection transport"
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
                            className="w-7 h-7 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45"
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
                        className="shrink-0 h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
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
                            className="h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-800 dark:text-[#ededed] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
                          >
                            {isWirelessBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3 stroke-[1.75]" />}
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
                          if (e.key === 'Enter' && manualIpInput.trim()) {
                            void handleConnectWireless(manualIpInput);
                          }
                        }}
                        placeholder="192.168.1.45 or ip:port"
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        disabled={!manualIpInput.trim() || isWirelessBusy}
                        onClick={() => { void handleConnectWireless(manualIpInput); }}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-45"
                      >
                        Connect
                      </button>
                    </div>
                  )}
                </div>

                {/* Android 12+ Compatibility Error if unsupported */}
                {cameraProbe.probed && cameraProbe.error && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                    {cameraProbe.error}
                  </div>
                )}

                {/* Camera Lens Selector */}
                <div className="pb-3 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-800 dark:text-[#ededed]">Camera Lens</span>
                    <CleanTooltip content="Re-scan phone camera sensors" placement="above">
                      <button
                        type="button"
                        disabled={!isAdbReady || cameraProbe.loading || webcamControlDisabled}
                        onClick={() => { void fetchPhoneCameras(true); }}
                        className="h-6 px-2 rounded-md bg-black/[0.04] dark:bg-white/[0.05] hover:bg-black/[0.08] dark:hover:bg-white/[0.09] text-[10.5px] font-medium text-neutral-600 dark:text-[#a1a1a6] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <RefreshCw className={cn('w-3 h-3', cameraProbe.loading && 'animate-spin')} />
                        <span>{cameraProbe.loading ? 'Scanning...' : 'Scan Sensors'}</span>
                      </button>
                    </CleanTooltip>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {['back', 'front'].map((facingId) => {
                      const camInfo = cameras.find((c) => c.facing === facingId);
                      const available = cameras.length === 0 || Boolean(camInfo);
                      const active = cameraFacing === facingId;
                      return (
                        <button
                          key={facingId}
                          type="button"
                          disabled={webcamControlDisabled || !available}
                          onClick={() => { void handleSelectFacing(facingId); }}
                          className={cn(
                            'rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
                            active
                              ? 'bg-emerald-500/12 border-emerald-500/40 text-neutral-900 dark:text-[#ededed]'
                              : 'bg-white/75 dark:bg-[#19191b]/85 border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#d4d4d8] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                          )}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className={cn('text-xs font-semibold', active && 'text-emerald-700 dark:text-emerald-300')}>
                              {facingId === 'back' ? 'Back Camera' : 'Front Camera'}
                            </span>
                            {active && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />}
                          </div>
                          <div className="text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b] mt-0.5 truncate">
                            {camInfo
                              ? `${(camInfo.maxResolution || 'HD').replace('x', '×')} · ${Math.max(...(camInfo.fps || [30]))}fps`
                              : (facingId === 'back' ? 'Main · Torch' : 'Selfie')}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Resolution & Frame Rate */}
                <div className="pb-3 border-b border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 overflow-visible">
                    <span className="text-xs font-semibold text-neutral-800 dark:text-[#ededed]">Resolution &amp; FPS</span>
                    <div className={cn(webcamControlDisabled && 'opacity-50 pointer-events-none')}>
                      <AdaptiveTabs
                        ariaLabel="Camera frame rate"
                        value={String(effectiveFps)}
                        onChange={(val) => { void handleSelectFps(Number(val)); }}
                        size="sm"
                        options={[
                          { value: '30', label: '30 FPS' },
                          { value: '60', label: '60 FPS', disabled: !supports60Fps }
                        ]}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {WEBCAM_QUALITY_TIERS.map((tier) => {
                      const supported = tier.id === '4k' ? supports4k : (tier.id === '1080p' ? supports1080p : true);
                      const selected = effectiveTier === tier.id;
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          disabled={webcamControlDisabled || !supported}
                          onClick={() => { void handleSelectResolution(tier.id); }}
                          className={cn(
                            'rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                            selected
                              ? 'bg-emerald-500/12 border-emerald-500/40'
                              : 'bg-white/75 dark:bg-[#19191b]/85 border-black/[0.08] dark:border-white/[0.08] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                          )}
                        >
                          <div className={cn('text-xs font-semibold', selected ? 'text-emerald-700 dark:text-emerald-300' : 'text-neutral-800 dark:text-[#ededed]')}>
                            {tier.label}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-500 dark:text-[#85858b] mt-0.5 leading-tight truncate">
                            {supported ? tier.detail.split(' · ')[0] : 'No 4K'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Studio Switches */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Mirror Flip (Selfie)</div>
                      <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                        Flip preview, photos &amp; MP4 recordings horizontally
                      </div>
                    </div>
                    <AdaptiveSwitch
                      label="Mirror Flip"
                      isLabelHidden
                      size="sm"
                      checked={mirrorFlip}
                      value={mirrorFlip}
                      onChange={(val) => { handleToggleMirrorFlip(val); }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Stop if phone locks</div>
                      <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                        {stopOnPhoneSleep
                          ? 'Auto-stop camera when phone screen sleeps (safe mode)'
                          : 'Streams even with phone screen off to save OLED battery'}
                      </div>
                    </div>
                    <AdaptiveSwitch
                      label="Stop if phone locks"
                      isLabelHidden
                      size="sm"
                      checked={stopOnPhoneSleep}
                      value={stopOnPhoneSleep}
                      onChange={(val) => { handleToggleSleepGuard(val); }}
                    />
                  </div>

                  <div className={cn('flex items-center justify-between gap-3', cameraFacing !== 'back' && 'opacity-50')}>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Rear Torch (Flashlight)</div>
                      <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                        {cameraFacing === 'back' ? 'Turn on back LED light during webcam stream' : 'Switch to Back Camera to use LED torch'}
                      </div>
                    </div>
                    <AdaptiveSwitch
                      label="Rear Torch"
                      isLabelHidden
                      size="sm"
                      checked={effectiveTorch}
                      value={effectiveTorch}
                      disabled={webcamControlDisabled || cameraFacing !== 'back'}
                      onChange={(val) => { void handleToggleTorch(val); }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Include Phone Mic</div>
                      <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                        Capture phone voice mic into .mp4 recordings
                      </div>
                    </div>
                    <AdaptiveSwitch
                      label="Include Phone Mic"
                      isLabelHidden
                      size="sm"
                      checked={cameraMic}
                      value={cameraMic}
                      disabled={webcamControlDisabled}
                      onChange={(val) => { void handleToggleMic(val); }}
                    />
                  </div>

                  {cameraMic && (
                    <div className="flex items-center justify-between gap-3 pl-2.5 border-l-2 border-emerald-500/30">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Monitor Mic on PC Speakers</div>
                        <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                          Keep OFF unless using headphones to avoid feedback
                        </div>
                      </div>
                      <AdaptiveSwitch
                        label="Monitor Mic on PC Speakers"
                        isLabelHidden
                        size="sm"
                        checked={monitorMicOnPc}
                        value={monitorMicOnPc}
                        disabled={isBusy}
                        onChange={(val) => { void handleToggleMonitorMic(val); }}
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">Copy photos to clipboard</div>
                      <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                        Ready for Ctrl+V in apps, chats, or folders
                      </div>
                    </div>
                    <AdaptiveSwitch
                      label="Copy photos to clipboard"
                      isLabelHidden
                      size="sm"
                      checked={copyShotsToClipboard}
                      value={copyShotsToClipboard}
                      onChange={(val) => {
                        haptic.tick();
                        setCopyShotsToClipboard(Boolean(val));
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
