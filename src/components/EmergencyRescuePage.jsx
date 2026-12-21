import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ShieldHeart,
  RefreshCw,
  Loader2,
  FolderOpen,
  Lock,
  Cpu,
  Download,
  CheckCircle2,
  AlertTriangle,
  Usb,
  KeyboardBox,
  Smartphone
} from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { AdaptiveButton } from './clear-glass';
import { haptic } from '../utils/soundEffects';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const RESCUE_CATEGORIES = [
  { id: 'dcim', label: 'Camera & Screenshots', pathHint: 'DCIM' },
  { id: 'whatsapp', label: 'WhatsApp Media & Backups', pathHint: 'Android/media/.../WhatsApp' },
  { id: 'downloads', label: 'Downloads', pathHint: 'Download' },
  { id: 'documents', label: 'Documents', pathHint: 'Documents' },
  { id: 'pictures', label: 'Pictures', pathHint: 'Pictures' }
];

export const EmergencyRescuePage = React.memo(function EmergencyRescuePage({
  deviceStatus,
  onNavigateToDrivers,
  onNotifyToast,
  addLog,
  isActive = false
}) {
  const pageScrollRef = useRef(null);
  const [probe, setProbe] = useState(null);
  const [isProbing, setIsProbing] = useState(false);

  // Dead-touch OTG + Remote Unlock state
  const [otgBusy, setOtgBusy] = useState(false);
  const [otgStatus, setOtgStatus] = useState(null);
  const [unlockPin, setUnlockPin] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockResult, setUnlockResult] = useState(null);

  // 1-Click Backup state
  const [selectedCats, setSelectedCats] = useState(() => new Set(['dcim', 'whatsapp', 'downloads']));
  const [backupDest, setBackupDest] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupProgress, setBackupProgress] = useState(null);
  const [lastBackupOutput, setLastBackupOutput] = useState(null);

  const runProbe = useCallback(async () => {
    setIsProbing(true);
    try {
      const res = await window.electronAPI?.probeEmergencyRescue?.({
        brand: deviceStatus?.brand || null,
        model: deviceStatus?.model || null,
        usbSpeed: deviceStatus?.usbSpeed || null
      });
      if (res?.success) {
        setProbe(res);
      }
    } finally {
      setIsProbing(false);
    }
  }, [deviceStatus?.brand, deviceStatus?.model, deviceStatus?.usbSpeed]);

  useEffect(() => {
    resetScrollContainerImmediate(pageScrollRef.current);
    if (!isActive) return undefined;
    const t = setTimeout(() => {
      void runProbe();
    }, 0);
    const unsub = window.electronAPI?.onRescueBackupProgress?.((prog) => {
      setBackupProgress(prog);
    });
    return () => {
      clearTimeout(t);
      unsub?.();
    };
  }, [isActive, runProbe]);

  const handleLaunchOtg = async (keyboardOnly = false) => {
    if (otgBusy) return;
    haptic.tick();
    setOtgBusy(true);
    setOtgStatus(null);
    try {
      const res = await window.electronAPI?.launchUsbOtgControl?.({ keyboardOnly });
      setOtgStatus(res || { success: false, error: 'Failed to open USB HID controller.' });
      if (res?.success) {
        haptic.success();
        addLog?.('info', 'Launched USB OTG Mouse & Keyboard window.');
      }
    } finally {
      setOtgBusy(false);
    }
  };

  const handleRemoteUnlock = async () => {
    if (unlockBusy || !unlockPin) return;
    haptic.tick();
    setUnlockBusy(true);
    setUnlockResult(null);
    try {
      const res = await window.electronAPI?.remoteUnlockAdbDevice?.({ pinOrPassword: unlockPin });
      setUnlockResult(res);
      if (res?.success) {
        haptic.success();
        setUnlockPin('');
        void runProbe();
      }
    } finally {
      setUnlockBusy(false);
    }
  };

  const toggleCategory = (catId) => {
    haptic.tick();
    setSelectedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const handleChooseDest = async () => {
    haptic.tick();
    const res = await window.electronAPI?.pickRescueFolder?.();
    if (res && !res.canceled && res.path) {
      setBackupDest(res.path);
    }
  };

  const handleStartBackup = async () => {
    if (backupBusy || selectedCats.size === 0) return;
    haptic.tick();
    setBackupBusy(true);
    setLastBackupOutput(null);
    setBackupProgress({ active: true, percent: 5, category: 'Preparing', detail: 'Starting emergency backup...' });
    try {
      const mode = adbAuthorized ? 'adb' : mtpAvailable ? 'mtp' : 'auto';
      const res = await window.electronAPI?.startEmergencyBackup?.({
        categories: Array.from(selectedCats),
        destDir: backupDest,
        mode
      });
      setLastBackupOutput(res);
      if (res?.success) {
        haptic.success();
        addLog?.('success', res.message || 'Emergency backup completed.');
        onNotifyToast?.({
          uniqueID: 'rescue-backup-ok',
          type: 'success',
          body: res.message || 'Emergency backup finished!'
        });
      } else if (res?.error && !res?.cancelled) {
        onNotifyToast?.({
          uniqueID: 'rescue-backup-err',
          type: 'warning',
          body: res.error
        });
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const adbState = probe?.adb?.state || 'missing';
  const adbAuthorized = adbState === 'authorized';
  const adbUnauthorized = adbState === 'unauthorized';
  const mtpAvailable = Boolean(probe?.mtp?.available);
  const fastbootActive = Boolean(probe?.fastboot?.active);
  const samsungAt = probe?.samsungAt || null;
  const comPorts = probe?.comPorts || [];
  const usbdkReady = Boolean(probe?.usbdkInstalled);

  const getSituationBanner = () => {
    if (adbAuthorized) {
      return {
        cls: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300',
        title: 'ADB Authorized — Black-Screen Shield Active',
        desc: probe?.adb?.isLocked === true
          ? 'Phone screen appears locked. Use Remote Screen Unlock or start 1-Click Backup directly.'
          : 'This PC is trusted. Unlock, mirror, or pull Photos/WhatsApp/Docs safely.'
      };
    }
    if (mtpAvailable) {
      return {
        cls: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300',
        title: 'Unlocked MTP Storage Active (No ADB Required)',
        desc: `Windows sees "${probe?.mtp?.deviceName || 'Phone'}" storage. Use 1-Click Backup on the right to pull Photos & Media.`
      };
    }
    if (adbUnauthorized) {
      return {
        cls: 'bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300',
        title: 'USB Debugging ON — RSA Trust Prompt Waiting on Phone',
        desc: 'Android blocks automatic RSA bypass. If your display is visible with dead touch, launch USB OTG Mouse below to click "Allow".'
      };
    }
    if (fastbootActive) {
      return {
        cls: 'bg-cyan-500/10 border-cyan-500/25 text-cyan-800 dark:text-cyan-300',
        title: 'Board Alive in Fastboot Mode',
        desc: `Bootloader responded (${probe.fastboot.product || probe.fastboot.serial}) — battery voltage & slot read without touch.`
      };
    }
    if (samsungAt || comPorts.length > 0) {
      return {
        cls: 'bg-indigo-500/10 border-indigo-500/25 text-indigo-800 dark:text-indigo-300',
        title: samsungAt ? 'Samsung Modem AT Probe Read (ADB Off)' : 'Low-Level Flash / Service COM Port Alive',
        desc: samsungAt
          ? `Detected ${samsungAt.model || 'Samsung'} on ${samsungAt.port} without USB Debugging.`
          : `Board responding on ${comPorts[0]?.name || 'service COM port'} — motherboard is alive.`
      };
    }
    return {
      cls: 'bg-white/70 dark:bg-[#19191b]/80 border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#d4d4d8]',
      title: 'Waiting for Device Channel (USB / Fastboot / MTP / Modem)',
      desc: 'Plug in your phone via a data cable. Even with a black or broken screen, Driver Hub inspects every non-ADB channel on demand.'
    };
  };

  const banner = getSituationBanner();

  return (
    <div ref={pageScrollRef} className="flex-1 flex flex-col h-full bg-transparent relative overflow-y-auto overflow-x-hidden no-drag-region p-6 pt-5 select-none min-w-0">
      <div data-scroll-spring className="max-w-6xl w-full mx-auto flex flex-col gap-4 min-w-0 pb-4">

        {/* TOP HEADER */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <ShieldHeart className="w-5 h-5 stroke-[1.75]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                Emergency Rescue
              </h2>
              <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-0.5 truncate">
                Dead-phone hardware X-Ray, USB OTG dead-touch mouse, remote unlock &amp; 1-click backup
              </p>
            </div>
          </div>

          <AdaptiveButton
            variant="secondary"
            size="md"
            disabled={isProbing}
            onClick={() => {
              haptic.tick();
              void runProbe();
            }}
            label={isProbing ? 'Probing...' : 'Re-scan Channels'}
            icon={<RefreshCw className={cn('w-3.5 h-3.5 stroke-[1.75]', isProbing && 'animate-spin text-emerald-600 dark:text-emerald-400')} />}
            className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs shrink-0"
          />
        </div>

        {/* LIVE CHANNEL SITUATION BANNER */}
        <div className={cn('dh-surface-card rounded-xl border px-4 py-3 text-xs transition-colors', banner.cls)}>
          <div className="font-semibold flex items-center gap-2">
            {isProbing && !probe ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Smartphone className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.title}</span>
          </div>
          <p className="text-[11.5px] opacity-90 mt-1 leading-relaxed">{banner.desc}</p>
        </div>

        {/* 2-COLUMN BENTO WORKSPACE */}
        <div className="grid grid-cols-12 gap-4 items-start min-w-0">

          {/* LEFT COLUMN: X-RAY + OTG + REMOTE UNLOCK */}
          <div className="col-span-12 lg:col-span-7 flex flex-col gap-4 min-w-0">

            {/* 4-Channel X-Ray Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Blackout Shield */}
              <div className="dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-3.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-[#85858b]">Blackout Shield (ADB Key)</span>
                  {adbAuthorized ? (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">Ready</span>
                  ) : adbUnauthorized ? (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">Trust Pending</span>
                  ) : (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.07] text-neutral-500">Idle</span>
                  )}
                </div>
                <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                  {adbAuthorized ? 'PC Key Permanently Trusted' : adbUnauthorized ? 'RSA Prompt Unconfirmed' : 'ADB Not Attached'}
                </div>
                <div className="text-[11px] font-mono text-neutral-500 dark:text-[#85858b] truncate">
                  {probe?.adb?.rsaKey?.exists ? `RSA ${probe.adb.rsaKey.fingerprint}` : 'No ~/.android/adbkey.pub yet'}
                </div>
              </div>

              {/* Fastboot Probe */}
              <div className="dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-3.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-[#85858b]">Fastboot Hardware Probe</span>
                  <Cpu className="w-3.5 h-3.5 text-neutral-400" />
                </div>
                {fastbootActive ? (
                  <>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                      {probe.fastboot.product || 'Fastboot'} · Slot {probe.fastboot.slot || '?'}
                    </div>
                    <div className="text-[11px] text-neutral-600 dark:text-[#a1a1a6] truncate">
                      Battery: {probe.fastboot.batteryVoltage || 'Reported'} · Lock: {probe.fastboot.unlocked === 'yes' ? 'Unlocked' : 'Locked'}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">Not in Fastboot</div>
                    <div className="text-[11px] text-neutral-500 dark:text-[#85858b]">Hold Power + Vol Down on black screen to read battery mV &amp; lock</div>
                  </>
                )}
              </div>

              {/* Samsung AT Modem / COM Ports */}
              <div className="dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-3.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-[#85858b]">Modem AT / Service COM</span>
                  <Usb className="w-3.5 h-3.5 text-neutral-400" />
                </div>
                {samsungAt ? (
                  <>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                      {samsungAt.model || 'Samsung Galaxy'} ({samsungAt.port})
                    </div>
                    <div className="text-[11px] text-neutral-600 dark:text-[#a1a1a6] truncate">
                      {samsungAt.firmware || 'AT Firmware Read'} {samsungAt.country ? `· ${samsungAt.country}` : ''}
                    </div>
                  </>
                ) : comPorts.length > 0 ? (
                  <>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed] truncate">
                      {comPorts[0].name}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-[#85858b]">
                      {comPorts[0].errorCode ? `Driver Code ${comPorts[0].errorCode}` : 'Port enumerated cleanly'}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">No Flash/Modem Ports</div>
                    <div className="text-[11px] text-neutral-500 dark:text-[#85858b]">Reads Samsung Modem AT &amp; detects EDL 9008 / MTK VCOM</div>
                  </>
                )}
              </div>

              {/* MTP & HDMI Alt-Mode */}
              <div className="dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-3.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-neutral-500 dark:text-[#85858b]">MTP &amp; HDMI Alt-Mode</span>
                  <FolderOpen className="w-3.5 h-3.5 text-neutral-400" />
                </div>
                <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                  {mtpAvailable ? `MTP Open (${probe.mtp.accessibleFolders?.length || 0} folders)` : 'MTP Locked / Closed'}
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-snug">
                  {probe?.hdmiHint || 'USB-C HDMI works on USB 3.x flagships'}
                </div>
              </div>
            </div>

            {/* Dead-Touch USB OTG HID Controller */}
            <div className="dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-4 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                  Dead Touch? USB HID Mouse &amp; Keyboard (No ADB Needed)
                </span>
                <span
                  className={cn(
                    'text-[10.5px] font-medium px-2 py-0.5 rounded border shrink-0',
                    usbdkReady
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                      : 'bg-amber-500/12 text-amber-800 dark:text-amber-300 border-amber-500/25'
                  )}
                >
                  {usbdkReady ? 'UsbDk Ready' : 'UsbDk Missing'}
                </span>
              </div>
              <p className="text-[11.5px] text-neutral-600 dark:text-[#a1a1a6] leading-relaxed">
                When touch is broken but display is visible, turn your PC mouse/keyboard into a physical USB OTG mouse (`scrcpy --otg`) to enter PIN or tap &quot;Allow USB Debugging&quot;.
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {!usbdkReady ? (
                  <button
                    type="button"
                    onClick={() => onNavigateToDrivers?.()}
                    className="h-8 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Install UsbDk in Drivers Tab</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={otgBusy}
                      onClick={() => { void handleLaunchOtg(false); }}
                      className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {otgBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Usb className="w-3.5 h-3.5" />}
                      <span>Launch USB OTG Mouse &amp; Keyboard</span>
                    </button>
                    <button
                      type="button"
                      disabled={otgBusy}
                      onClick={() => { void handleLaunchOtg(true); }}
                      className="h-8 px-3 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      <KeyboardBox className="w-3.5 h-3.5" />
                      <span>Keyboard Only</span>
                    </button>
                  </>
                )}
              </div>

              {otgStatus && (
                <div
                  className={cn(
                    'rounded-lg px-3 py-2 text-[11.5px] border leading-snug',
                    otgStatus.success
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
                  )}
                >
                  {otgStatus.success ? otgStatus.message : otgStatus.error}
                </div>
              )}
            </div>

            {/* Remote Screen Unlock */}
            <div className="dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-neutral-900 dark:text-[#ededed] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Remote Screen Unlock (Pre-Authorized ADB)</span>
                </div>
                {!adbAuthorized && (
                  <span className="text-[10.5px] text-neutral-500">Requires Authorized ADB</span>
                )}
              </div>
              <p className="text-[11px] text-neutral-500 dark:text-[#85858b]">
                Wakes black display, swipes lockscreen, and enters PIN/password locally (never saved or logged).
              </p>

              <div className="flex items-center gap-2">
                <input
                  type="password"
                  value={unlockPin}
                  disabled={!adbAuthorized || unlockBusy}
                  onChange={(e) => setUnlockPin(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && unlockPin && adbAuthorized) {
                      e.preventDefault();
                      void handleRemoteUnlock();
                    }
                  }}
                  placeholder={adbAuthorized ? 'Enter phone PIN or password...' : 'Connect an ADB-authorized phone first'}
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#121214] border border-black/[0.1] dark:border-white/[0.1] text-xs font-mono text-neutral-900 dark:text-[#ededed] focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!adbAuthorized || !unlockPin || unlockBusy}
                  onClick={() => { void handleRemoteUnlock(); }}
                  className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-45 shrink-0 inline-flex items-center gap-1.5"
                >
                  {unlockBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Unlock Phone'}
                </button>
              </div>

              {unlockResult && (
                <div
                  className={cn(
                    'rounded-lg px-2.5 py-1.5 text-[11px] border',
                    unlockResult.success
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
                  )}
                >
                  {unlockResult.success ? unlockResult.message : unlockResult.error}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: 1-CLICK EMERGENCY BACKUP */}
          <div className="col-span-12 lg:col-span-5 dh-surface-card rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b] p-4 flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-[#ededed]">
                  1-Click Media Rescue
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-0.5">
                  Channel:{' '}
                  <span className={cn('font-medium', adbAuthorized || mtpAvailable ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400')}>
                    {adbAuthorized ? 'ADB High-Speed Pull' : mtpAvailable ? 'Windows MTP (No ADB)' : 'Waiting for unlocked channel'}
                  </span>
                </p>
              </div>
              <span className="text-[11px] font-mono text-neutral-500 dark:text-[#85858b]">
                {selectedCats.size} selected
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {RESCUE_CATEGORIES.map((cat) => {
                const checked = selectedCats.has(cat.id);
                const meta = probe?.adb?.categories?.[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={backupBusy}
                    onClick={() => toggleCategory(cat.id)}
                    className={cn(
                      'text-left rounded-xl p-2.5 border transition-colors cursor-pointer disabled:opacity-60 flex items-center justify-between gap-2',
                      checked
                        ? 'bg-emerald-500/[0.08] border-emerald-500/35 text-neutral-900 dark:text-[#ededed]'
                        : 'bg-[#fafafa] dark:bg-[#121214] border-black/[0.07] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6]'
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{cat.label}</div>
                      <div className="text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b] truncate">
                        {cat.pathHint}{meta?.sizeMb > 0 ? ` · ~${meta.sizeMb} MB` : ''}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'w-4 h-4 rounded border flex items-center justify-center shrink-0 text-[10px]',
                        checked
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-neutral-300 dark:border-neutral-600'
                      )}
                    >
                      {checked ? '✓' : ''}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Destination picker */}
            <div className="flex items-center gap-2 pt-1">
              <div className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-[#f4f4f5] dark:bg-[#121214] border border-black/[0.07] dark:border-white/[0.08] flex items-center text-[11px] font-mono text-neutral-600 dark:text-[#a1a1a6] truncate">
                {backupDest || 'Desktop\\DriverHub-Rescue-<time>'}
              </div>
              <button
                type="button"
                disabled={backupBusy}
                onClick={() => { void handleChooseDest(); }}
                className="h-8 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-neutral-200/75 dark:bg-[#232325] dark:hover:bg-[#2c2c30] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed] cursor-pointer disabled:opacity-45 shrink-0"
              >
                Folder
              </button>
            </div>

            {backupProgress && backupBusy && (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-2.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="text-emerald-700 dark:text-emerald-300 truncate">{backupProgress.category || 'Rescuing'}</span>
                  <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">{backupProgress.percent || 0}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden">
                  <div className="h-full bg-emerald-500 transition-all duration-200" style={{ width: `${Math.max(5, backupProgress.percent || 0)}%` }} />
                </div>
                <div className="text-[10.5px] font-mono text-neutral-500 dark:text-[#85858b] truncate">
                  {backupProgress.detail}
                </div>
              </div>
            )}

            {lastBackupOutput && !backupBusy && (
              <div
                className={cn(
                  'rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2',
                  lastBackupOutput.success
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
                )}
              >
                <span className="min-w-0 truncate flex items-center gap-1.5">
                  {lastBackupOutput.success ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span className="truncate">{lastBackupOutput.success ? lastBackupOutput.message : lastBackupOutput.error}</span>
                </span>
                {lastBackupOutput.outputDir && (
                  <button
                    type="button"
                    onClick={() => window.electronAPI?.openFolder?.(lastBackupOutput.outputDir)}
                    className="shrink-0 text-[11px] font-medium underline cursor-pointer"
                  >
                    Open
                  </button>
                )}
              </div>
            )}

            {backupBusy ? (
              <button
                type="button"
                onClick={() => window.electronAPI?.cancelEmergencyBackup?.()}
                className="w-full h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer"
              >
                Cancel Backup
              </button>
            ) : (
              <button
                type="button"
                disabled={(!adbAuthorized && !mtpAvailable) || selectedCats.size === 0}
                onClick={() => { void handleStartBackup(); }}
                className="w-full h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Rescue Selected Folders</span>
              </button>
            )}

            <p className="text-[10.5px] text-neutral-500 dark:text-[#85858b] text-center">
              Zero telemetry — PIN &amp; files never leave your PC
            </p>
          </div>
        </div>
      </div>
    </div>
  );
});
