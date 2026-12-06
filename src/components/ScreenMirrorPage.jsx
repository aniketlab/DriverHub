import React, { useState, useEffect, useCallback } from 'react';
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
  Download
} from 'pulsoicon-react';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import { haptic } from '../utils/soundEffects';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const QUALITY_PRESETS = [
  { id: 'hd', label: '1080p HD', detail: '1920px · 12 Mbps' },
  { id: 'fast', label: '720p Fast', detail: '1280px · 6 Mbps' },
  { id: 'original', label: 'Original', detail: 'Native · 20 Mbps' }
];

export function ScreenMirrorPage({
  deviceStatus,
  onNavigateToMonitor,
  onNotifyToast,
  addLog
}) {
  const { t } = useLanguage();
  const [mirrorStatus, setMirrorStatus] = useState({
    ready: true,
    version: '5.0.1',
    source: 'offline-bundle',
    running: false,
    resolution: null,
    capturesDir: '',
    logs: []
  });
  const [preset, setPreset] = useState('hd');
  const [turnScreenOff, setTurnScreenOff] = useState(true);
  const [stayAwake, setStayAwake] = useState(true);
  const [audioForward, setAudioForward] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isSyncingEngine, setIsSyncingEngine] = useState(false);
  const [syncProgress, setSyncProgress] = useState(null);
  const [capturedPreview, setCapturedPreview] = useState(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const isAdbReady = Boolean(deviceStatus?.connected && deviceStatus?.adb);

  const refreshStatus = useCallback(async () => {
    try {
      if (window.electronAPI?.getMirrorStatus) {
        const res = await window.electronAPI.getMirrorStatus();
        if (res) setMirrorStatus(res);
      }
    } catch {}
  }, []);

  useEffect(() => {
    refreshStatus();
    const api = window.electronAPI;
    if (api?.onMirrorStateChanged) {
      api.onMirrorStateChanged((next) => {
        if (next) setMirrorStatus((prev) => ({ ...prev, ...next }));
      });
    }
    if (api?.onMirrorDownloadProgress) {
      api.onMirrorDownloadProgress((prog) => {
        setSyncProgress(prog);
      });
    }
    return () => {
      api?.removeMirrorListeners?.();
    };
  }, [refreshStatus]);

  useEffect(() => {
    if (!mirrorStatus.running || !mirrorStatus.startedAt) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - mirrorStatus.startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [mirrorStatus.running, mirrorStatus.startedAt]);

  const formatDuration = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleToggleMirror = async () => {
    if (isBusy) return;
    haptic.tick();
    setIsBusy(true);
    try {
      if (mirrorStatus.running) {
        const res = await window.electronAPI?.stopScreenMirror?.();
        if (res) setMirrorStatus((prev) => ({ ...prev, ...res }));
        addLog?.('info', 'Screen Mirror session stopped.');
      } else {
        const res = await window.electronAPI?.startScreenMirror?.({
          preset,
          turnScreenOff,
          stayAwake,
          audioForward,
          alwaysOnTop
        });
        if (res?.success) {
          setMirrorStatus((prev) => ({ ...prev, ...res }));
          addLog?.('success', `Started scrcpy mirror window (${preset.toUpperCase()}).`);
          onNotifyToast?.({
            uniqueID: 'mirror-started',
            type: 'success',
            body: 'Screen Mirror window launched'
          });
        } else {
          const msg = res?.error || 'Could not launch Screen Mirror.';
          addLog?.('warning', msg);
          onNotifyToast?.({
            uniqueID: 'mirror-error',
            type: 'warning',
            body: msg
          });
        }
      }
    } finally {
      setIsBusy(false);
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

  const handleCaptureScreenshot = async () => {
    if (isCapturing) return;
    haptic.tick();
    setIsCapturing(true);
    try {
      const res = await window.electronAPI?.captureMirrorScreenshot?.();
      if (res?.success) {
        setCapturedPreview(res);
        addLog?.('success', `Saved device screenshot: ${res.filePath}`);
        onNotifyToast?.({
          uniqueID: 'mirror-shot-ok',
          type: 'success',
          body: 'Screenshot saved cleanly'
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

  const handleSyncEngine = async () => {
    if (isSyncingEngine) return;
    haptic.tick();
    setIsSyncingEngine(true);
    setSyncProgress({ percent: 5, message: 'Checking Genymobile/scrcpy...' });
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

  const activePresetMeta = QUALITY_PRESETS.find(p => p.id === preset) || QUALITY_PRESETS[0];

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent overflow-hidden no-drag-region select-none">
      {/* FLOATING TOP HEADER ISLAND */}
      <div className="shrink-0 pt-3 px-6 z-20">
        <div className="max-w-5xl mx-auto rounded-2xl dh-glass-chrome dh-floating-panel border px-5 py-4 transition-colors flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                {t('mirror.title', 'Screen Mirror')}
              </h2>
              {isAdbReady ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>{deviceStatus.model || 'Android Device'} · ADB</span>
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
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1">
              {t('mirror.subtitle', 'Low-latency scrcpy display mirror with PC mouse & keyboard control, screen-off privacy, and clipboard sync')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {mirrorStatus.capturesDir && (
              <CleanTooltip content="Open screenshots folder" placement="below">
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => window.electronAPI?.openFolder?.(mirrorStatus.capturesDir)}
                  label="Captures"
                  icon={<FolderOpen className="w-3.5 h-3.5 stroke-[1.75]" />}
                  className="px-3 rounded-lg text-xs"
                />
              </CleanTooltip>
            )}

            <Button
              variant={mirrorStatus.running ? 'secondary' : 'primary'}
              size="lg"
              isDisabled={isBusy || (!mirrorStatus.ready && !mirrorStatus.running)}
              onClick={handleToggleMirror}
              label={mirrorStatus.running ? 'Stop Mirror' : 'Start Mirror'}
              icon={
                isBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : mirrorStatus.running ? (
                  <Square className="w-3.5 h-3.5 text-rose-500" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )
              }
              className="px-4 rounded-lg text-xs"
            />
          </div>
        </div>
      </div>

      {/* MAIN TWIN FLOATING PANELS */}
      <div className="flex-1 min-h-0 px-6 pt-3 pb-3 flex flex-col">
        <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 grid grid-cols-12 gap-3.5">
          {/* LEFT STAGE: PHONE BEZEL + HARDWARE KEYS */}
          <div className="col-span-12 lg:col-span-7 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-4 flex flex-col justify-between gap-2.5 overflow-y-auto custom-scrollbar-slim">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-neutral-500 dark:text-[#85858b]">
              <span>
                {mirrorStatus.resolution || activePresetMeta.detail} · 60 FPS
              </span>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 font-medium',
                  mirrorStatus.running ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-500 dark:text-[#85858b]'
                )}
              >
                <span className={cn('w-1.5 h-1.5 rounded-full', mirrorStatus.running ? 'bg-emerald-500 animate-pulse' : 'bg-neutral-400 dark:bg-[#73737a]')} />
                {mirrorStatus.running ? `LIVE · ${formatDuration(elapsedSeconds)}` : (capturedPreview ? 'SNAPSHOT READY' : 'IDLE')}
              </span>
            </div>

            {/* Device Bezel Stage */}
            <div className="flex-1 flex items-center justify-center min-h-[240px] py-1">
              <div className="w-[192px] h-[312px] rounded-[26px] border-[3px] border-neutral-800 dark:border-neutral-700 bg-gradient-to-b from-[#0f241c] to-[#08120e] shadow-lg p-2 flex flex-col relative overflow-hidden">
                {/* Notch Pill */}
                <div className="mx-auto w-14 h-2.5 rounded-full bg-black/75 border border-white/10 shrink-0 mb-1.5" />

                {capturedPreview?.dataUrl ? (
                  <img
                    src={capturedPreview.dataUrl}
                    alt="Device screen capture"
                    className="flex-1 w-full h-full object-contain rounded-[18px] bg-black"
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center px-4 gap-3">
                    <div
                      className={cn(
                        'w-12 h-12 rounded-2xl border flex items-center justify-center',
                        mirrorStatus.running
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                          : 'bg-white/[0.06] border-white/15 text-neutral-300'
                      )}
                    >
                      {mirrorStatus.running ? (
                        <TvMinimalPlay className="w-6 h-6" play />
                      ) : (
                        <Smartphone className="w-6 h-6" />
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {mirrorStatus.running
                          ? 'Mirror Window Active'
                          : isAdbReady
                            ? 'Ready to Stream'
                            : 'Waiting for ADB Phone'}
                      </div>
                      <p className="text-[11px] text-neutral-300/75 mt-1 leading-snug">
                        {mirrorStatus.running
                          ? 'Click, scroll & type directly in the launched scrcpy window.'
                          : isAdbReady
                            ? 'Click Start Mirror above or Snapshot below to capture live display.'
                            : 'Plug phone via USB with USB Debugging enabled.'}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'px-2.5 py-0.5 rounded-full text-[10px] font-mono border',
                        mirrorStatus.running
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35'
                          : 'bg-white/[0.06] text-neutral-300 border-white/15'
                      )}
                    >
                      {mirrorStatus.running ? 'STREAMING USB' : (isAdbReady ? 'ADB READY' : 'DISCONNECTED')}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Hardware Navigation Strip */}
            <div className="flex items-center justify-center gap-1 flex-wrap pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
              {[
                { id: 'back', label: 'Back', Icon: ArrowLeft },
                { id: 'home', label: 'Home', Icon: Home },
                { id: 'recents', label: 'Recents', Icon: Layers },
                { id: 'volume_down', label: 'Vol -', Icon: Volume1 },
                { id: 'volume_up', label: 'Vol +', Icon: Volume2 },
                { id: 'power', label: 'Power', Icon: Power }
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => handleSendKey(btn.id, btn.label)}
                  disabled={!isAdbReady}
                  className="h-7 px-2 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-[11px] font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                  <btn.Icon className="w-3 h-3 stroke-[1.75] text-neutral-500 dark:text-[#85858b]" />
                  <span>{btn.label}</span>
                </button>
              ))}

              <button
                type="button"
                onClick={handleCaptureScreenshot}
                disabled={!isAdbReady || isCapturing}
                className="h-7 px-2.5 rounded-lg bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-600/25 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/15 inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98]"
              >
                {isCapturing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3 stroke-[1.75]" />}
                <span>Snapshot</span>
              </button>
            </div>
          </div>

          {/* RIGHT PANEL: QUALITY PRESETS + TOGGLES + ENGINE SYNC */}
          <div className="col-span-12 lg:col-span-5 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-5 flex flex-col gap-4 overflow-y-auto custom-scrollbar-slim">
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
                      onClick={() => {
                        haptic.tick();
                        setPreset(item.id);
                      }}
                      className={cn(
                        'text-left p-2.5 rounded-xl border transition-colors cursor-pointer',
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

            <div className="flex flex-col divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
              {[
                {
                  label: 'Turn phone screen off',
                  desc: 'Save battery & keep OLED dark while mirroring',
                  checked: turnScreenOff,
                  onChange: setTurnScreenOff
                },
                {
                  label: 'Keep device awake',
                  desc: 'Prevent auto-sleep during USB sessions',
                  checked: stayAwake,
                  onChange: setStayAwake
                },
                {
                  label: 'Route phone audio to PC',
                  desc: 'Android 11+ low-latency USB audio stream',
                  checked: audioForward,
                  onChange: setAudioForward
                },
                {
                  label: 'Always on top',
                  desc: 'Keep mirror window pinned over other apps',
                  checked: alwaysOnTop,
                  onChange: setAlwaysOnTop
                }
              ].map((opt) => (
                <div key={opt.label} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed]">{opt.label}</div>
                    <div className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5">{opt.desc}</div>
                  </div>
                  <Switch
                    label={opt.label}
                    isLabelHidden
                    size="sm"
                    value={opt.checked}
                    onChange={(val) => {
                      haptic.tick();
                      opt.onChange(Boolean(val));
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Engine Card */}
            <div className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-3.5 flex flex-col gap-2.5">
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
                Shares Driver Hub’s bundled Platform-Tools (<span className="font-mono">adb.exe</span>) to prevent port 5037 restarts.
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

              <button
                type="button"
                onClick={handleSyncEngine}
                disabled={isSyncingEngine}
                className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/70 dark:bg-[#232325] dark:hover:bg-[#2b2b2e] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
              >
                {isSyncingEngine ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                ) : mirrorStatus.ready ? (
                  <RefreshCw className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>{mirrorStatus.ready ? 'Check for scrcpy updates' : 'Download scrcpy engine'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
