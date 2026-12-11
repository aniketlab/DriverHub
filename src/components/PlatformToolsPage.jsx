import React, { useState, useEffect, useRef } from 'react';
import { 
  Check, 
  RefreshCw, 
  FolderOpen, 
  Play, 
  Square, 
  RotateCw, 
  Terminal,
  Loader2,
  AlertCircle,
  Smartphone
} from 'pulsoicon-react';
import { LayoutGroup, motion } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import { FluidAccordion, FluidMorphPill, FluidScrollCard, FluidSwitchContent } from './FluidMotion';
import {
  AdaptiveButton,
  AdaptiveButtonGroup,
  AdaptiveButtonGroupItem,
  AdaptiveButtonGroupSeparator,
  AdaptiveSwitch,
  useAdaptiveGlass
} from './clear-glass';
import { DROPLET_SPRING } from '../utils/fluidMotion';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { isEcoPowerMode, setPowerIdleLock } from '../utils/powerIdleManager';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const PlatformToolsPage = React.memo(function PlatformToolsPage({
  deviceStatus,
  isInstalling = false,
  installingTarget = null,
  installProgress = {},
  onInstallDrivers,
  onScan,
  onNavigateToDashboard,
  onNavigateToDeviceMonitor,
  addLog = () => {},
  isActive = false
}) {
  const { t } = useLanguage();
  const { isClearWebGL } = useAdaptiveGlass();
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [serverBusy, setServerBusy] = useState(false);
  const [terminalRunning, setTerminalRunning] = useState(false);

  // Core Platform-Tools Status State with persistent memory
  const [status, setStatus] = useState(() => {
    let inPathCached = false;
    let autoUpdateCached = false;
    try {
      inPathCached = localStorage.getItem('driverhub_pt_inpath') === 'true';
      autoUpdateCached = localStorage.getItem('driverhub_pt_autoupdate') === 'true';
    } catch {}

    return {
      installed: true,
      path: 'C:\\Users\\sharm\\AppData\\Local\\DriverHub\\platform-tools',
      version: '37.0.1',
      upToDate: true,
      inPath: inPathCached,
      autoUpdate: autoUpdateCached,
      serverRunning: true,
      serverPort: 5037,
      tools: [
        { name: 'adb.exe', desc: 'Talk to your phone over USB', exists: true },
        { name: 'fastboot.exe', desc: 'Flash and unlock in bootloader mode', exists: true },
        { name: 'mke2fs.exe', desc: 'Create ext4 filesystem images', exists: true },
        { name: 'sqlite3.exe', desc: 'Read databases pulled from the device', exists: true }
      ]
    };
  });

  // Global Install Tracker for ADB Platform-Tools
  const isInstallingAdb = isInstalling && (
    installingTarget === 'adb' || 
    (Array.isArray(installingTarget) && installingTarget.includes('adb'))
  );
  const adbProgress = installProgress?.adb || { percent: 0, message: '' };

  // Terminal state - NO FAKE MOCKUP! Initial state is clean loading prompt
  const [command, setCommand] = useState('adb devices');
  const [terminalOutput, setTerminalOutput] = useState('Scanning attached USB devices...');
  const prevDeviceRef = useRef(deviceStatus?.serial || null);
  const pageScrollRef = useRef(null);
  const terminalScrollRef = useRef(null);
  const terminalRunningRef = useRef(terminalRunning);
  terminalRunningRef.current = terminalRunning;

  // Load real status from Electron backend on mount
  const loadStatus = async () => {
    try {
      if (window.electronAPI?.getPlatformToolsStatus) {
        const res = await window.electronAPI.getPlatformToolsStatus();
        if (res) {
          setStatus(res);
          try {
            if (typeof res.inPath === 'boolean') localStorage.setItem('driverhub_pt_inpath', String(res.inPath));
            if (typeof res.autoUpdate === 'boolean') localStorage.setItem('driverhub_pt_autoupdate', String(res.autoUpdate));
          } catch {}
        }
      }
    } catch (err) {
      console.warn('Failed to fetch platform tools status:', err);
    }
  };

  // Run real command
  const handleRunCommand = async (cmdToRun = command, silent = false) => {
    const finalCmd = cmdToRun || command;
    if (!finalCmd) return;
    if (!silent) setTerminalRunning(true);
    try {
      if (window.electronAPI?.runTerminalCommand) {
        const res = await window.electronAPI.runTerminalCommand(finalCmd);
        setTerminalOutput(res.output || 'Command completed with no output.');
      } else {
        setTerminalOutput(`Simulated: ${finalCmd}\nOutput returned successfully.`);
      }
    } catch (err) {
      setTerminalOutput(`Error: ${err.message}`);
    } finally {
      if (!silent) setTerminalRunning(false);
    }
  };

  useEffect(() => {
    setPowerIdleLock('platform-tools-op', Boolean(terminalRunning || serverBusy || isInstallingAdb));
    return () => setPowerIdleLock('platform-tools-op', false);
  }, [terminalRunning, serverBusy, isInstallingAdb]);

  // Fetch status, reset transient terminal command/scroll when leaving, and poll ONLY while active
  useEffect(() => {
    resetScrollContainerImmediate(pageScrollRef.current);
    resetScrollContainerImmediate(terminalScrollRef.current);
    if (!isActive) {
      if (!terminalRunningRef.current) {
        setCommand('adb devices');
      }
      return undefined;
    }

    loadStatus();
    handleRunCommand('adb devices', true);

    const interval = setInterval(async () => {
      if ((typeof document !== 'undefined' && document.hidden) || isEcoPowerMode()) return;
      try {
        if (window.electronAPI?.getPlatformToolsStatus) {
          const res = await window.electronAPI.getPlatformToolsStatus();
          if (res) {
            setStatus(prev => {
              const unchanged =
                prev.serverRunning === res.serverRunning &&
                prev.installed === res.installed &&
                prev.path === res.path &&
                (typeof res.inPath !== 'boolean' || prev.inPath === res.inPath) &&
                (typeof res.autoUpdate !== 'boolean' || prev.autoUpdate === res.autoUpdate);
              if (unchanged) return prev;
              return {
                ...prev,
                serverRunning: res.serverRunning,
                inPath: typeof res.inPath === 'boolean' ? res.inPath : prev.inPath,
                autoUpdate: typeof res.autoUpdate === 'boolean' ? res.autoUpdate : prev.autoUpdate,
                installed: res.installed,
                path: res.path,
                tools: res.tools
              };
            });
            try {
              if (typeof res.inPath === 'boolean') localStorage.setItem('driverhub_pt_inpath', String(res.inPath));
              if (typeof res.autoUpdate === 'boolean') localStorage.setItem('driverhub_pt_autoupdate', String(res.autoUpdate));
            } catch {}
          }
        }
      } catch {}
    }, 4000);

    return () => clearInterval(interval);
  }, [isActive]);

  // When device connection changes (only while active): automatically refresh terminal output
  useEffect(() => {
    if (!isActive) return;
    if (prevDeviceRef.current !== (deviceStatus?.serial || (deviceStatus?.adb ? 'adb' : 'none'))) {
      prevDeviceRef.current = deviceStatus?.serial || (deviceStatus?.adb ? 'adb' : 'none');
      handleRunCommand(deviceStatus?.fastboot ? 'fastboot devices' : 'adb devices', true);
    }
  }, [isActive, deviceStatus?.serial, deviceStatus?.connected, deviceStatus?.adb, deviceStatus?.fastboot]);

  // When global installation finishes (while active), refresh local status
  useEffect(() => {
    if (isActive && !isInstalling) {
      loadStatus();
    }
  }, [isActive, isInstalling]);

  // 1. Toggle PATH
  const handleTogglePath = async () => {
    const nextVal = !status.inPath;
    setStatus(prev => ({ ...prev, inPath: nextVal }));
    try {
      localStorage.setItem('driverhub_pt_inpath', String(nextVal));
    } catch {}
    try {
      if (window.electronAPI?.toggleSystemPath) {
        const res = await window.electronAPI.toggleSystemPath(nextVal);
        if (res && typeof res.inPath === 'boolean') {
          setStatus(prev => ({ ...prev, inPath: res.inPath }));
          try { localStorage.setItem('driverhub_pt_inpath', String(res.inPath)); } catch {}
        }
      }
    } catch (err) {
      console.error('Toggle PATH failed:', err);
      setStatus(prev => ({ ...prev, inPath: !nextVal }));
      try { localStorage.setItem('driverhub_pt_inpath', String(!nextVal)); } catch {}
    }
  };

  // 2. Toggle Auto-Update
  const handleToggleAutoUpdate = async () => {
    const nextVal = !status.autoUpdate;
    setStatus(prev => ({ ...prev, autoUpdate: nextVal }));
    try {
      localStorage.setItem('driverhub_pt_autoupdate', String(nextVal));
    } catch {}
    try {
      if (window.electronAPI?.toggleAutoUpdate) {
        await window.electronAPI.toggleAutoUpdate(nextVal);
      }
    } catch (err) {
      console.error('Toggle Auto-Update failed:', err);
      setStatus(prev => ({ ...prev, autoUpdate: !nextVal }));
      try { localStorage.setItem('driverhub_pt_autoupdate', String(!nextVal)); } catch {}
    }
  };

  // 3. Open Folder in Explorer
  const handleOpenFolder = async () => {
    try {
      if (window.electronAPI?.openFolder) {
        await window.electronAPI.openFolder(status.path);
      }
    } catch (err) {
      console.error('Open folder error:', err);
    }
  };

  // 4. Change Location
  const handleChangeLocation = async () => {
    try {
      if (window.electronAPI?.changePlatformToolsLocation) {
        const res = await window.electronAPI.changePlatformToolsLocation();
        if (res && res.success && res.path) {
          loadStatus();
        }
      }
    } catch (err) {
      console.error('Change location error:', err);
    }
  };

  // 5. Global Unified Reinstall: triggers real download with full progress streaming across all tabs
  const handleReinstall = async () => {
    if (isInstallingAdb) return;
    if (onInstallDrivers) {
      onInstallDrivers(['adb'], { createRestorePoint: false });
    } else if (window.electronAPI?.reinstallPlatformTools) {
      try {
        await window.electronAPI.reinstallPlatformTools();
        await loadStatus();
      } catch (err) {
        console.error('Reinstall error:', err);
      }
    }
  };

  // 6. Check for updates
  const handleCheckUpdates = async () => {
    if (checkingUpdates) return;
    setCheckingUpdates(true);
    try {
      if (onScan) onScan();
      await new Promise(r => setTimeout(r, 700));
      await loadStatus();
    } finally {
      setCheckingUpdates(false);
    }
  };

  // 7. ADB Server Controls
  const handleServerAction = async (action) => {
    if (serverBusy) return;
    setServerBusy(true);
    try {
      if (window.electronAPI?.controlAdbServer) {
        const res = await window.electronAPI.controlAdbServer(action);
        if (res && typeof res.running === 'boolean') {
          setStatus(prev => ({ ...prev, serverRunning: res.running }));
          // If server restarted/started, auto-refresh terminal
          if (res.running) {
            setTimeout(() => handleRunCommand('adb devices', true), 600);
          }
        }
      }
    } catch (err) {
      console.error(`ADB server ${action} error:`, err);
    } finally {
      setServerBusy(false);
    }
  };

  const presetChips = [
    'adb devices',
    'fastboot devices',
    'adb reboot bootloader',
    'adb kill-server'
  ];

  return (
    <div ref={pageScrollRef} className="flex-1 flex flex-col h-full bg-transparent relative overflow-y-auto overflow-x-hidden no-drag-region p-6 pt-5 select-none min-w-0">
      <div data-scroll-spring className="max-w-5xl w-full mx-auto flex flex-col gap-5 min-w-0">
        
        {/* TOP HEADER */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
              {t('tools.title')}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1 font-normal">
              {t('tools.subtitle')}
            </p>
          </div>

          <CleanTooltip content="Check Google repository for Platform-Tools updates" placement="below">
            <AdaptiveButton
              variant="secondary"
              size="md"
              disabled={checkingUpdates || isInstallingAdb}
              onClick={handleCheckUpdates}
              label={checkingUpdates ? t('about.checkingUpdates') : t('about.checkForUpdates')}
              icon={<RefreshCw className={cn("w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#85858b]", checkingUpdates && "animate-spin text-emerald-600 dark:text-emerald-400")} />}
              className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs shrink-0"
              clearClassName="shrink-0"
            />
          </CleanTooltip>
        </div>

        {/* ROW 1: 2 MAIN CARDS (Platform-Tools Info + ADB Server) */}
        <div className="grid grid-cols-12 gap-4 items-stretch w-full min-w-0">
          
          {/* LEFT CARD: Platform-Tools Info (Cols 1-7) */}
          <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-7 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col justify-between gap-4 min-w-0 transition-colors">
            
            {/* Header */}
            <div className="flex items-center gap-3 min-w-0" data-icon-trigger>
              <div className="w-10 h-10 rounded-lg bg-emerald-500/12 dark:bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <Terminal className="w-5 h-5 stroke-[1.75]" play={isInstallingAdb} />
              </div>

              <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                <h3 className="text-base font-medium text-neutral-900 dark:text-[#ededed] tracking-tight leading-none">
                  {t('tools.statusInstalled')}
                </h3>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 border border-emerald-600/20">
                  {status.upToDate ? t('about.upToDate') : t('about.updateAvailable')}
                </span>
              </div>
            </div>

            {/* Path Box */}
            <div className="w-full bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] rounded-lg px-3 py-2 font-mono text-xs text-neutral-700 dark:text-[#a1a1a6] select-all truncate">
              {status.path}
            </div>

            {/* Download / Reinstall Progress Bar */}
            <FluidAccordion
              isOpen={isInstallingAdb}
              innerClassName="w-full bg-[#f4f4f5] dark:bg-[#232325] border border-emerald-600/25 rounded-lg p-3 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-neutral-800 dark:text-[#ededed] flex items-center gap-1.5 truncate max-w-[80%]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{adbProgress?.message || 'Deploying Platform-Tools'}</span>
                </span>
                <span className="font-mono font-medium tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                  {adbProgress?.percent || 0}%
                </span>
              </div>
              <div className="w-full bg-neutral-200 dark:bg-[#141415] h-1.5 rounded-full overflow-hidden">
                <motion.div
                  className="bg-emerald-600 dark:bg-emerald-500 h-full rounded-full"
                  initial={false}
                  animate={{ width: `${adbProgress?.percent || 0}%` }}
                  transition={DROPLET_SPRING}
                />
              </div>
            </FluidAccordion>

            {/* 2 Switch Toggles */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6 overflow-visible">
              <div className="flex items-center gap-2.5 group overflow-visible">
                <AdaptiveSwitch
                  label={t('tools.systemPath')}
                  isLabelHidden
                  size="sm"
                  checked={status.inPath}
                  value={status.inPath}
                  onChange={() => handleTogglePath()}
                />
                <span
                  onClick={handleTogglePath}
                  className="text-xs font-medium text-neutral-700 dark:text-[#a1a1a6] select-none cursor-pointer group-hover:text-neutral-900 dark:group-hover:text-[#ededed] transition-colors"
                >
                  {t('tools.systemPath')}
                </span>
              </div>

              <div className="flex items-center gap-2.5 group overflow-visible">
                <AdaptiveSwitch
                  label={t('tools.autoUpdate')}
                  isLabelHidden
                  size="sm"
                  checked={status.autoUpdate}
                  value={status.autoUpdate}
                  onChange={() => handleToggleAutoUpdate()}
                />
                <span
                  onClick={handleToggleAutoUpdate}
                  className="text-xs font-medium text-neutral-700 dark:text-[#a1a1a6] select-none cursor-pointer group-hover:text-neutral-900 dark:group-hover:text-[#ededed] transition-colors"
                >
                  {t('tools.autoUpdate')}
                </span>
              </div>
            </div>

            {/* Bottom 3 Action Buttons */}
            {isClearWebGL ? (
              <div className="pt-1 overflow-visible">
                <AdaptiveButtonGroup ariaLabel="Platform tools actions" material="clear" size="sm">
                  <CleanTooltip content="Open platform-tools folder in Windows File Explorer" placement="above">
                    <AdaptiveButtonGroupItem
                      ariaLabel="Open folder"
                      onClick={handleOpenFolder}
                    >
                      <FolderOpen className="w-3.5 h-3.5 stroke-[1.75]" />
                    </AdaptiveButtonGroupItem>
                  </CleanTooltip>
                  <AdaptiveButtonGroupSeparator />
                  <CleanTooltip content="Select a custom platform-tools directory" placement="above">
                    <AdaptiveButtonGroupItem
                      onClick={handleChangeLocation}
                    >
                      <span>{t('tools.change')}</span>
                    </AdaptiveButtonGroupItem>
                  </CleanTooltip>
                  <AdaptiveButtonGroupSeparator />
                  <CleanTooltip content="Re-extract and verify official platform-tools binaries" placement="above">
                    <AdaptiveButtonGroupItem
                      disabled={isInstallingAdb}
                      onClick={handleReinstall}
                    >
                      {isInstallingAdb && <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />}
                      <span>{isInstallingAdb ? 'Reinstalling' : t('tools.reinstall')}</span>
                    </AdaptiveButtonGroupItem>
                  </CleanTooltip>
                </AdaptiveButtonGroup>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <CleanTooltip content="Open platform-tools folder in Windows File Explorer" placement="above">
                  <AdaptiveButton
                    variant="secondary"
                    size="md"
                    onClick={handleOpenFolder}
                    label="Open folder"
                    icon={<FolderOpen className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#85858b]" />}
                    className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  />
                </CleanTooltip>

                <CleanTooltip content="Select a custom platform-tools directory" placement="above">
                  <AdaptiveButton
                    variant="secondary"
                    size="md"
                    onClick={handleChangeLocation}
                    label={t('tools.change')}
                    className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  />
                </CleanTooltip>

                <CleanTooltip content="Re-extract and verify official platform-tools binaries" placement="above">
                  <AdaptiveButton
                    variant="secondary"
                    size="md"
                    disabled={isInstallingAdb}
                    onClick={handleReinstall}
                    label={isInstallingAdb ? 'Reinstalling' : t('tools.reinstall')}
                    icon={isInstallingAdb ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" /> : null}
                    className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  />
                </CleanTooltip>
              </div>
            )}

          </FluidScrollCard>

          {/* RIGHT CARD: ADB SERVER (Cols 8-12) */}
          <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-5 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col justify-between min-h-[200px] min-w-0 transition-colors">
            
            {/* Top Label & Server State */}
            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b]">
                  {t('tools.adbServer')}
                </span>
                {status.serverRunning && (
                  <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 px-2 py-0.5 rounded border border-emerald-600/20">
                    tcp:{status.serverPort || 5037}
                  </span>
                )}
              </div>

              {/* Status Header */}
              <div className="flex items-center gap-2 mt-2.5">
                <span className={cn(
                  "w-2 h-2 rounded-full shrink-0",
                  status.serverRunning ? "bg-emerald-500" : "bg-neutral-400 dark:bg-[#85858b]"
                )} />
                <h4 className="text-2xl font-semibold text-neutral-900 dark:text-[#ededed] tracking-tight leading-none">
                  {status.serverRunning ? 'Running' : 'Stopped'}
                </h4>
              </div>

              {/* Live Connected Device Awareness */}
              <div className="mt-4">
                <FluidSwitchContent
                  contentKey={deviceStatus?.adb ? `adb-on-${deviceStatus?.serial || 'device'}` : deviceStatus?.fastboot ? 'fastboot' : deviceStatus?.connected ? 'mtp' : 'none'}
                >
                  {deviceStatus?.adb ? (
                    <div 
                      onClick={onNavigateToDeviceMonitor}
                      className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] hover:border-emerald-600/40 transition-colors cursor-pointer flex items-center justify-between gap-2 group"
                      title="Click to view full hardware telemetry in Device Monitor"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-md bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06] flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                          <Smartphone className="w-3.5 h-3.5" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-medium text-neutral-900 dark:text-[#ededed] truncate leading-tight">
                            {deviceStatus.model || 'Android Phone'}
                          </span>
                          <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 leading-none mt-1">
                            {deviceStatus.serial ? `${deviceStatus.serial} · ${deviceStatus.adbAuthorized !== false ? 'Authorized' : 'Unauthorized'}` : 'ADB Link Active'}
                          </span>
                        </div>
                      </div>
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] flex items-center gap-2 text-neutral-500 dark:text-[#85858b]">
                      <span className="w-1.5 h-1.5 rounded-full bg-neutral-400 dark:bg-[#85858b] shrink-0" />
                      <span className="text-xs font-mono truncate">
                        {deviceStatus?.fastboot ? 'Device in Fastboot Mode' : deviceStatus?.connected ? 'No ADB device (MTP Active)' : 'No devices attached'}
                      </span>
                    </div>
                  )}
                </FluidSwitchContent>
              </div>
            </div>

            {/* Bottom 2 Buttons */}
            <div className="flex items-center gap-2 mt-4">
              <CleanTooltip content="Restart ADB daemon" placement="above" className="flex-1 flex">
                <AdaptiveButton
                  variant="secondary"
                  size="md"
                  disabled={serverBusy}
                  onClick={() => handleServerAction('restart')}
                  label={t('tools.restartServer')}
                  icon={<RotateCw className={cn("w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#85858b]", serverBusy && "animate-spin")} />}
                  className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  clearClassName="!w-full justify-center"
                />
              </CleanTooltip>

              <CleanTooltip content={status.serverRunning ? "Stop ADB background daemon" : "Start ADB daemon"} placement="above" className="flex-1 flex">
                <AdaptiveButton
                  variant="secondary"
                  size="md"
                  disabled={serverBusy}
                  onClick={() => handleServerAction(status.serverRunning ? 'stop' : 'start')}
                  label={status.serverRunning ? t('tools.killServer') : t('tools.startServer')}
                  icon={status.serverRunning ? (
                    <Square className="w-3 h-3 text-neutral-500 dark:text-[#85858b]" />
                  ) : (
                    <Play className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  )}
                  className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  clearClassName="!w-full justify-center"
                />
              </CleanTooltip>
            </div>

          </FluidScrollCard>

        </div>

        {/* ROW 2: INCLUDED TOOLS */}
        <div className="flex flex-col gap-2">
          <h4 className="text-xs font-medium text-neutral-500 dark:text-[#85858b]">
            Included tools
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {status.tools.map((tool) => (
              <FluidScrollCard 
                key={tool.name}
                data-icon-trigger
                className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col justify-between min-h-[88px] hover:border-emerald-500/35 dark:hover:border-emerald-500/35 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-medium text-neutral-900 dark:text-[#ededed] text-[13px]">
                    {tool.name}
                  </span>
                  {tool.exists ? (
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={2} />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
                  )}
                </div>

                <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-2">
                  {tool.desc}
                </p>
              </FluidScrollCard>
            ))}
          </div>
        </div>

        {/* ROW 3: QUICK TERMINAL */}
        <FluidScrollCard className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-3 transition-colors">
          
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b]">
                {t('tools.quickCommands')}
              </span>

              {deviceStatus?.adb ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>{deviceStatus.model || 'Device'} Online (ADB)</span>
                </span>
              ) : deviceStatus?.fastboot ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-500" />
                  <span>{deviceStatus.model || 'Device'} Online (Fastboot)</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-normal bg-[#f4f4f5] dark:bg-[#232325] text-neutral-500 dark:text-[#85858b] border border-black/[0.06] dark:border-white/[0.06]">
                  <span className="w-1.5 h-1.5 rounded-full bg-neutral-400 dark:bg-[#85858b]" />
                  <span>{deviceStatus?.connected ? `${deviceStatus.model || 'Device'} (MTP Mode)` : 'Waiting for ADB / Fastboot device'}</span>
                </span>
              )}
            </div>

            {/* Quick Command Chips */}
            {isClearWebGL ? (
              <div className="overflow-visible">
                <AdaptiveButtonGroup ariaLabel="Quick ADB commands" material="clear" size="sm">
                  {presetChips.map((chip) => {
                    const isSelected = command === chip;
                    return (
                      <AdaptiveButtonGroupItem
                        key={chip}
                        active={isSelected}
                        onClick={() => {
                          setCommand(chip);
                          handleRunCommand(chip);
                        }}
                      >
                        <span className={cn('font-mono text-[11.5px]', isSelected && 'text-emerald-600 dark:text-emerald-400 font-semibold')}>
                          {chip}
                        </span>
                      </AdaptiveButtonGroupItem>
                    );
                  })}
                </AdaptiveButtonGroup>
              </div>
            ) : (
              <LayoutGroup id="pt-command-chips">
                <div className="flex flex-wrap items-center gap-1.5">
                  {presetChips.map((chip) => {
                    const isSelected = command === chip;
                    return (
                      <button
                        key={chip}
                        onClick={() => {
                          setCommand(chip);
                          handleRunCommand(chip);
                        }}
                        className={cn(
                          "relative px-2.5 py-1 rounded-md font-mono text-xs border transition-colors cursor-pointer",
                          isSelected
                            ? "text-emerald-700 dark:text-emerald-300 border-transparent font-medium"
                            : "bg-[#fafafa] dark:bg-[#232325] hover:bg-neutral-100 dark:hover:bg-[#2c2c30] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]"
                        )}
                      >
                        {isSelected && (
                          <FluidMorphPill
                            layoutId="pt-active-chip"
                            className="absolute inset-0 rounded-md bg-emerald-600/10 border border-emerald-600/25 pointer-events-none"
                          />
                        )}
                        <span className="relative z-10">{chip}</span>
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            )}
          </div>

          {/* Interactive Command Input Box */}
          <div className="flex items-center gap-2">
            <div className="flex-1 h-9 flex items-center bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] rounded-lg px-3 focus-within:border-emerald-600/60 dark:focus-within:border-emerald-500/60 transition-colors">
              <span className="font-mono text-neutral-400 dark:text-[#85858b] text-xs font-medium mr-2 select-none">
                {'>'}
              </span>
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRunCommand();
                }}
                placeholder="adb devices"
                className="w-full font-mono text-xs text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 dark:placeholder:text-[#85858b] bg-transparent focus:outline-none"
              />
            </div>

            <AdaptiveButton
              variant="primary"
              size="md"
              disabled={terminalRunning || !command.trim()}
              onClick={() => handleRunCommand()}
              label={terminalRunning ? 'Running' : t('tools.terminalRun')}
              icon={terminalRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
              className="h-9 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shrink-0 shadow-sm"
              clearClassName="shrink-0"
            />
          </div>

          {/* Terminal Output Screen */}
          <div ref={terminalScrollRef} data-preserve-scroll="true" className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] rounded-lg p-3.5 font-mono text-xs text-neutral-800 dark:text-[#ededed] leading-relaxed min-h-[88px] max-h-[180px] overflow-y-auto whitespace-pre-wrap select-text transition-colors custom-scrollbar-slim">
            {terminalOutput ? (
              terminalOutput.split('\n').map((line, idx) => {
                const isDeviceLine = /\bdevice\b/i.test(line) && !line.startsWith('List of');
                const isUnauthorized = /\bunauthorized\b/i.test(line);
                const isFastboot = /\bfastboot\b/i.test(line);
                const isError = /\berror\b|\bfailed\b/i.test(line);

                return (
                  <div key={idx} className="leading-5">
                    {isDeviceLine ? (
                      <span>
                        {line.replace(/\bdevice\b/, '')}
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">device</span>
                      </span>
                    ) : isUnauthorized ? (
                      <span className="text-amber-600 dark:text-amber-400 font-medium">{line}</span>
                    ) : isFastboot ? (
                      <span className="text-amber-600 dark:text-amber-400 font-medium">{line}</span>
                    ) : isError ? (
                      <span className="text-red-600 dark:text-red-400 font-medium">{line}</span>
                    ) : (
                      line
                    )}
                  </div>
                );
              })
            ) : (
              <span className="text-neutral-400 dark:text-[#85858b]">Terminal ready. Run an ADB or Fastboot command above.</span>
            )}
          </div>

        </FluidScrollCard>

      </div>
    </div>
  );
});
