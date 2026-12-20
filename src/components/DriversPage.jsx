import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Terminal, 
  Cpu, 
  Database,
  Radio,
  Usb,
  Search, 
  Check, 
  RefreshCw, 
  Loader2, 
  Download,
  AlertCircle,
  Volume2,
  VolumeX,
  Smartphone,
  ArrowUpRight,
  Wrench
} from 'pulsoicon-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import { DriverConflictModal } from './DriverConflictModal';
import { FluidAccordion, FluidMorphPill, FluidScrollCard, FluidSiblingItem } from './FluidMotion';
import {
  AdaptiveButton,
  AdaptiveButtonGroup,
  AdaptiveButtonGroupItem,
  AdaptiveButtonGroupSeparator,
  AdaptiveInput,
  AdaptiveSwitch,
  AdaptiveTabs,
  useAdaptiveGlass
} from './clear-glass';
import { DROPLET_SPRING, GLASS_EXIT, getCoupledDisplacementTransition } from '../utils/fluidMotion';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { haptic } from '../utils/soundEffects';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const DRIVER_DEFS = [
  {
    id: 'adb',
    category: 'Platform Tools',
    title: 'ADB Platform-Tools',
    desc: 'ADB and Fastboot binaries registered in system PATH',
    modeTag: 'ADB',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'terminal',
    iconBg: 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'google_usb',
    category: 'Google',
    title: 'Google & Multi-OEM USB ADB',
    desc: 'WinUSB ADB driver for Google, Xiaomi (VID_2717), OPPO, Realme & OnePlus',
    modeTag: 'ADB',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'download',
    iconBg: 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/25 text-amber-600 dark:text-amber-400',
  },
  {
    id: 'google_bootloader',
    category: 'Google',
    title: 'Google Bootloader Interface',
    desc: 'WinUSB Fastboot and Motorola bootloader + serial drivers',
    modeTag: 'Fastboot',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'download',
    iconBg: 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/25 text-amber-600 dark:text-amber-400',
  },
  {
    id: 'samsung_usb',
    category: 'Samsung (Galaxy / Odin)',
    title: 'Samsung Mobile USB Driver',
    desc: 'WHCP-signed Composite Bus, ADB, Odin Download Mode modem & RNDIS suite',
    modeTag: 'Odin & ADB',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'phone',
    iconBg: 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'mtk_vcom',
    category: 'MediaTek (MTK)',
    title: 'MTK VCOM Preloader',
    desc: 'Preloader COM port driver for flashing MediaTek devices',
    modeTag: 'Preloader',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'database',
    iconBg: 'bg-blue-500/12 dark:bg-sky-500/15 border-blue-500/25 dark:border-sky-500/25 text-blue-600 dark:text-sky-400',
  },
  {
    id: 'mtk_brom',
    category: 'MediaTek (MTK)',
    title: 'MTK BROM Driver',
    desc: 'BootROM USB driver for unbricking MediaTek devices',
    modeTag: 'BROM',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'chip',
    iconBg: 'bg-blue-500/12 dark:bg-sky-500/15 border-blue-500/25 dark:border-sky-500/25 text-blue-600 dark:text-sky-400',
  },
  {
    id: 'unisoc_spd',
    category: 'Unisoc (Spreadtrum)',
    title: 'Unisoc / Spreadtrum (SPD) Drivers',
    desc: 'Diag and Flash USB drivers for Unisoc Tiger and SC processors',
    modeTag: 'SPRD Diag',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'radio',
    iconBg: 'bg-cyan-500/12 dark:bg-cyan-500/15 border-cyan-500/25 text-cyan-600 dark:text-cyan-400',
  },
  {
    id: 'qualcomm_9008',
    category: 'Qualcomm (Snapdragon)',
    title: 'Qualcomm HS-USB QDLoader 9008',
    desc: 'Emergency Download (EDL) driver for unbricking Snapdragon phones',
    modeTag: 'EDL 9008',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'chip',
    iconBg: 'bg-rose-500/12 dark:bg-rose-500/15 border-rose-500/25 text-rose-600 dark:text-rose-400',
  },
  {
    id: 'usbdk',
    category: 'Kernel USB Filter',
    title: 'UsbDk USB Development Kit',
    desc: 'Kernel-level USB filter driver for BROM auth bypass and flashing',
    modeTag: 'Kernel filter',
    modeColor: 'bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]',
    iconType: 'usb',
    iconBg: 'bg-indigo-500/12 dark:bg-indigo-500/15 border-indigo-500/25 text-indigo-600 dark:text-indigo-400',
  }
];

export const DriversPage = React.memo(function DriversPage({
  packageStates = {},
  deviceStatus = null,
  isScanning = false,
  isInstalling = false,
  installingTarget = null,
  installProgress = {},
  driverUpdateMeta = {},
  isCheckingUpdates = false,
  onScan,
  onCheckDriverUpdates,
  onInstallDrivers,
  onNotifyToast,
  addLog,
  isActive = false,
}) {
  const { t } = useLanguage();
  const { isClearWebGL } = useAdaptiveGlass();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'installed' | 'updates' | 'not_installed'
  const listScrollRef = useRef(null);
  const [soundEnabled, setSoundEnabled] = useState(() => haptic.isEnabled());
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [conflictReport, setConflictReport] = useState(null);
  const [isConflictScanning, setIsConflictScanning] = useState(false);
  const [resolvingConflictId, setResolvingConflictId] = useState(null);
  const hasAutoConflictScannedRef = useRef(false);
  const [createRestorePoint, setCreateRestorePoint] = useState(() => {
    try {
      const saved = localStorage.getItem('driverhub_restore_point');
      if (saved !== null) return saved === 'true';
      const settingsCache = localStorage.getItem('driverhub_settings_cache');
      if (settingsCache) {
        const parsed = JSON.parse(settingsCache);
        if (typeof parsed.createRestorePoint === 'boolean') return parsed.createRestorePoint;
      }
      return true;
    } catch {
      return true;
    }
  });

  // Sync restore point setting if modified externally
  useEffect(() => {
    try {
      const saved = localStorage.getItem('driverhub_restore_point');
      if (saved !== null) {
        setCreateRestorePoint(saved === 'true');
      }
    } catch {}
  }, []);

  // Track installation transitions for "Vault Lock" SVG checkmark & Shockwave bursts
  const prevInstallingRef = useRef(isInstalling);
  const [recentlyInstalled, setRecentlyInstalled] = useState({});

  useEffect(() => {
    if (prevInstallingRef.current && !isInstalling) {
      const newRecent = {};
      const now = Date.now();
      DRIVER_DEFS.forEach(def => {
        if (packageStates[def.id]?.installed) {
          newRecent[def.id] = now;
        }
      });
      setRecentlyInstalled(newRecent);
      haptic.success();

      const timer = setTimeout(() => {
        setRecentlyInstalled({});
      }, 3200);
      return () => clearTimeout(timer);
    }
    prevInstallingRef.current = isInstalling;
  }, [isInstalling, packageStates]);

  const handleToggleRestorePoint = () => {
    const next = !createRestorePoint;
    haptic.pop(next);
    setCreateRestorePoint(next);
    try {
      localStorage.setItem('driverhub_restore_point', String(next));
      const settingsCache = localStorage.getItem('driverhub_settings_cache');
      const parsed = settingsCache ? JSON.parse(settingsCache) : {};
      localStorage.setItem('driverhub_settings_cache', JSON.stringify({ ...parsed, createRestorePoint: next }));
      if (window.electronAPI?.saveSettings) {
        window.electronAPI.saveSettings({ createRestorePoint: next });
      }
    } catch {}
  };

  const recommendedIds = useMemo(() => {
    if (!deviceStatus?.connected || !Array.isArray(deviceStatus?.recommendedDrivers)) {
      return new Set();
    }
    return new Set(deviceStatus.recommendedDrivers.map(d => d.id));
  }, [deviceStatus]);

  // Derive package full state (installed, version, updateAvailable)
  const packagesData = useMemo(() => {
    return DRIVER_DEFS.map(def => {
      const state = packageStates[def.id] || {};
      const installed = Boolean(state.installed);
      const updateAvailable = Boolean(state.updateAvailable);

      let status = 'not_installed';
      let statusLabel = t('dashboard.status.missing');
      let actionLabel = t('drivers.install');

      if (updateAvailable) {
        status = 'updates';
        statusLabel = t('dashboard.status.update');
        actionLabel = t('drivers.update');
      } else if (installed) {
        status = 'installed';
        statusLabel = t('dashboard.status.installed');
        actionLabel = t('drivers.reinstall');
      }

      return {
        ...def,
        installed,
        updateAvailable,
        version: state.version || null,
        latestVersion: state.latestVersion || null,
        changelog: state.changelog || null,
        updateSource: state.updateSource || 'bundled',
        status,
        statusLabel,
        actionLabel,
        isItemScanning: Boolean(state.isScanning),
        progress: installProgress[def.id]?.percent || 0,
        progressMessage: installProgress[def.id]?.message || null,
        isThisInstalling: isInstalling && (installingTarget === def.id || (Array.isArray(installingTarget) && installingTarget.includes(def.id)))
      };
    });
  }, [packageStates, isInstalling, installingTarget, installProgress, t]);

  // Initial selection: auto-select drivers needing attention (updates or not installed)
  const [selectedIds, setSelectedIds] = useState(() => {
    return new Set(
      packagesData
        .filter(p => p.status === 'not_installed' || p.status === 'updates')
        .map(p => p.id)
    );
  });

  const latestPackagesRef = useRef(packagesData);
  latestPackagesRef.current = packagesData;
  const isInstallingRef = useRef(isInstalling);
  isInstallingRef.current = isInstalling;

  const runConflictScan = async () => {
    if (isConflictScanning) return null;
    setIsConflictScanning(true);
    try {
      const res = await window.electronAPI?.scanDriverConflicts?.();
      if (res?.success) {
        setConflictReport(res);
      }
      return res || null;
    } catch {
      return null;
    } finally {
      setIsConflictScanning(false);
    }
  };

  useEffect(() => {
    if (!isActive || hasAutoConflictScannedRef.current) return undefined;
    const timer = setTimeout(() => {
      hasAutoConflictScannedRef.current = true;
      void runConflictScan();
    }, 550);
    return () => clearTimeout(timer);
  }, [isActive]);

  const handleOpenConflictResolver = () => {
    haptic.tick();
    setConflictModalOpen(true);
    if (!conflictReport || Date.now() - (conflictReport.scannedAt || 0) > 20000) {
      void runConflictScan();
    }
  };

  const handleResolveConflict = async (issue) => {
    if (!issue?.fixAction || resolvingConflictId) return;
    setResolvingConflictId(issue.id);
    try {
      const res = await window.electronAPI?.resolveDriverConflict?.(issue.fixAction);
      if (res?.success) {
        haptic.success();
        addLog?.('success', res.message || `Resolved: ${issue.title}`);
        onNotifyToast?.({
          uniqueID: `conflict-fix-${issue.id}`,
          type: 'success',
          body: res.message || 'Conflict resolved cleanly.'
        });
        await runConflictScan();
        onScan?.();
      } else {
        onNotifyToast?.({
          uniqueID: `conflict-err-${issue.id}`,
          type: 'warning',
          body: res?.error || 'Could not resolve this conflict automatically.'
        });
      }
    } catch (err) {
      onNotifyToast?.({
        uniqueID: `conflict-err-${issue.id}`,
        type: 'warning',
        body: err?.message || 'Driver conflict fix failed.'
      });
    } finally {
      setResolvingConflictId(null);
    }
  };

  const conflictCount = conflictReport?.summary?.total || 0;
  const hasCriticalConflict = (conflictReport?.summary?.critical || 0) > 0;

  // Reset search, active filter tab, scroll position, and default selection when leaving/returning to Drivers
  useEffect(() => {
    resetScrollContainerImmediate(listScrollRef.current);
    if (!isActive) {
      setSearchQuery('');
      setActiveFilter('all');
      if (!isInstallingRef.current) {
        setSelectedIds(
          new Set(
            latestPackagesRef.current
              .filter(p => p.status === 'not_installed' || p.status === 'updates')
              .map(p => p.id)
          )
        );
      }
    }
  }, [isActive]);

  // Calculate summary counts
  const counts = useMemo(() => {
    let installed = 0;
    let updates = 0;
    let notInstalled = 0;

    packagesData.forEach(p => {
      if (p.status === 'updates') updates++;
      else if (p.status === 'installed') installed++;
      else notInstalled++;
    });

    return {
      all: packagesData.length,
      installed,
      updates,
      not_installed: notInstalled,
      needAttention: updates + notInstalled
    };
  }, [packagesData]);

  // Filter and search
  const filteredPackages = useMemo(() => {
    return packagesData.filter(p => {
      // Filter by tab
      if (activeFilter !== 'all' && p.status !== activeFilter) {
        return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = p.title.toLowerCase().includes(q);
        const matchesDesc = p.desc.toLowerCase().includes(q);
        const matchesCategory = p.category.toLowerCase().includes(q);
        const matchesTag = p.modeTag.toLowerCase().includes(q);
        if (!matchesTitle && !matchesDesc && !matchesCategory && !matchesTag) {
          return false;
        }
      }
      return true;
    });
  }, [packagesData, activeFilter, searchQuery]);

  // Group by category
  const groupedCategories = useMemo(() => {
    const map = new Map();
    filteredPackages.forEach(p => {
      if (!map.has(p.category)) {
        map.set(p.category, []);
      }
      map.get(p.category).push(p);
    });
    return Array.from(map.entries());
  }, [filteredPackages]);

  // Selection actions with Haptics
  const handleToggleSelect = (id) => {
    const willBeChecked = !selectedIds.has(id);
    haptic.pop(willBeChecked);
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isAllVisibleSelected = filteredPackages.length > 0 && filteredPackages.every(p => selectedIds.has(p.id));

  const handleToggleSelectAll = () => {
    haptic.tick();
    if (isAllVisibleSelected) {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filteredPackages.forEach(p => next.delete(p.id));
        return next;
      });
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev);
        filteredPackages.forEach(p => next.add(p.id));
        return next;
      });
    }
  };

  // Execution Handlers with Haptic Audio
  const handleInstallSingle = (id) => {
    if (isInstalling) return;
    haptic.tick();
    const pkg = packagesData.find(p => p.id === id);
    onInstallDrivers?.([id], {
      createRestorePoint,
      useRemoteUpdates: Boolean(pkg?.updateAvailable)
    });
  };

  const handleInstallSelected = () => {
    if (isInstalling || selectedIds.size === 0) return;
    haptic.tick();
    const selectedList = Array.from(selectedIds);
    const hasUpdateTarget = selectedList.some(id => packagesData.find(p => p.id === id)?.updateAvailable);
    onInstallDrivers?.(selectedList, {
      createRestorePoint,
      useRemoteUpdates: hasUpdateTarget
    });
  };

  const updatablePackages = useMemo(
    () => packagesData.filter(p => p.updateAvailable),
    [packagesData]
  );

  const handleUpdateAllDrivers = () => {
    if (isInstalling || updatablePackages.length === 0) return;
    haptic.tick();
    onInstallDrivers?.(updatablePackages.map(p => p.id), {
      createRestorePoint,
      useRemoteUpdates: true
    });
  };

  const renderIcon = (type, activePlay = false) => {
    switch (type) {
      case 'terminal':
        return <Terminal className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
      case 'database':
        return <Database className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
      case 'radio':
        return <Radio className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
      case 'usb':
        return <Usb className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
      case 'phone':
        return <Smartphone className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
      case 'chip':
        return <Cpu className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
      case 'download':
      default:
        return <Download className="w-4 h-4 stroke-[1.75]" play={activePlay} />;
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent relative overflow-hidden no-drag-region select-none min-w-0">
      <div className="shrink-0 px-6 pt-5 pb-3 min-w-0">
        <div className="max-w-4xl w-full mx-auto flex flex-col gap-4 min-w-0">
        
        {/* TOP HEADER & SEARCH */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
              {t('drivers.title')}
            </h1>
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1 font-normal tabular-nums">
              {counts.all} packages · {counts.installed} installed · {counts.needAttention} need attention
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Search Input */}
            <div className="w-52">
              <AdaptiveInput
                value={searchQuery}
                onChange={(val) => setSearchQuery(val)}
                placeholder={t('drivers.searchPlaceholder')}
                ariaLabel={t('drivers.searchPlaceholder')}
                start={<Search className="w-3.5 h-3.5" />}
                size="sm"
                clearable
                className="w-full"
              />
            </div>

            {isClearWebGL ? (
              <AdaptiveButtonGroup ariaLabel="Driver catalog actions" material="clear" size="sm">
                <CleanTooltip content={conflictCount > 0 ? `${conflictCount} conflict/clutter item(s) found — click to resolve` : 'Driver & Port Conflict Resolver'} placement="above">
                  <AdaptiveButtonGroupItem
                    ariaLabel="Open Driver Conflict Resolver"
                    active={conflictModalOpen}
                    onClick={handleOpenConflictResolver}
                  >
                    <span className="relative inline-flex items-center justify-center">
                      <Wrench className={cn(
                        'w-3.5 h-3.5 stroke-[1.75]',
                        hasCriticalConflict
                          ? 'text-rose-600 dark:text-rose-400'
                          : conflictCount > 0
                            ? 'text-amber-600 dark:text-amber-400'
                            : ''
                      )} />
                      {conflictCount > 0 && (
                        <span className={cn(
                          'absolute -top-1 -right-1 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#19191b]',
                          hasCriticalConflict ? 'bg-rose-500' : 'bg-amber-500'
                        )} />
                      )}
                    </span>
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
                <AdaptiveButtonGroupSeparator />
                <CleanTooltip content="Check GitHub manifest for newer driver packs" placement="above">
                  <AdaptiveButtonGroupItem
                    ariaLabel="Check driver updates"
                    disabled={isCheckingUpdates || isScanning || isInstalling}
                    onClick={() => {
                      haptic.tick();
                      onCheckDriverUpdates?.();
                    }}
                  >
                    {isCheckingUpdates ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <ArrowUpRight className="w-3.5 h-3.5 stroke-[1.75] text-emerald-600 dark:text-emerald-400" />
                    )}
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
                <AdaptiveButtonGroupSeparator />
                <CleanTooltip content="Re-scan DriverStore" placement="above">
                  <AdaptiveButtonGroupItem
                    ariaLabel="Rescan DriverStore"
                    disabled={isScanning || isInstalling}
                    onClick={() => {
                      haptic.tick();
                      onScan?.();
                    }}
                  >
                    <RefreshCw className={cn("w-3.5 h-3.5 stroke-[1.75]", isScanning && "animate-spin text-emerald-600 dark:text-emerald-400")} />
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
                <AdaptiveButtonGroupSeparator />
                <CleanTooltip content={soundEnabled ? "Sound cues: On (Click to mute)" : "Sound cues: Muted (Click to enable)"} placement="above">
                  <AdaptiveButtonGroupItem
                    ariaLabel={soundEnabled ? "Mute audio cues" : "Enable audio cues"}
                    active={soundEnabled}
                    onClick={() => {
                      const next = haptic.toggle();
                      setSoundEnabled(next);
                    }}
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-3.5 h-3.5 stroke-[1.75] text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 stroke-[1.75]" />
                    )}
                  </AdaptiveButtonGroupItem>
                </CleanTooltip>
              </AdaptiveButtonGroup>
            ) : (
              <>
                {/* Driver Conflict Resolver Button */}
                <CleanTooltip content="Inspect port 5037 locks, PnP driver errors & duplicate INFs" placement="above">
                  <button
                    type="button"
                    onClick={handleOpenConflictResolver}
                    className={cn(
                      'h-9 px-3 bg-white dark:bg-[#19191b] border hover:bg-neutral-50 dark:hover:bg-[#232325] active:scale-[0.98] rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors duration-150 cursor-pointer',
                      hasCriticalConflict
                        ? 'border-rose-500/35 text-rose-700 dark:text-rose-300'
                        : conflictCount > 0
                          ? 'border-amber-500/35 text-amber-800 dark:text-amber-300'
                          : 'border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#ededed]'
                    )}
                  >
                    <Wrench className={cn(
                      'w-3.5 h-3.5 stroke-[1.75]',
                      hasCriticalConflict
                        ? 'text-rose-600 dark:text-rose-400'
                        : conflictCount > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-neutral-500 dark:text-[#a1a1a6]'
                    )} />
                    <span>Conflicts</span>
                    {conflictCount > 0 && (
                      <span className={cn(
                        'px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums leading-none',
                        hasCriticalConflict
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      )}>
                        {conflictCount}
                      </span>
                    )}
                  </button>
                </CleanTooltip>

                {/* Check GitHub Driver Updates Button */}
                <CleanTooltip content="Check GitHub manifest for newer driver packs" placement="above">
                  <button
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      onCheckDriverUpdates?.();
                    }}
                    disabled={isCheckingUpdates || isScanning || isInstalling}
                    className="h-9 px-3 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] active:scale-[0.98] rounded-lg text-xs font-medium text-neutral-700 dark:text-[#ededed] flex items-center gap-1.5 transition-colors duration-150 cursor-pointer disabled:opacity-50"
                  >
                    {isCheckingUpdates ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <ArrowUpRight className="w-3.5 h-3.5 stroke-[1.75] text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span>{isCheckingUpdates ? 'Checking' : 'Check updates'}</span>
                  </button>
                </CleanTooltip>

                {/* Refresh Status Button */}
                <CleanTooltip content="Re-scan DriverStore" placement="above">
                  <button
                    onClick={() => {
                      haptic.tick();
                      onScan?.();
                    }}
                    disabled={isScanning || isInstalling}
                    className="w-9 h-9 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] active:scale-[0.98] rounded-lg text-neutral-600 dark:text-[#a1a1a6] flex items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={cn("w-4 h-4 stroke-[1.75]", isScanning && "animate-spin text-emerald-600 dark:text-emerald-400")} />
                  </button>
                </CleanTooltip>

                {/* Tactile Audio Toggle */}
                <CleanTooltip content={soundEnabled ? "Sound cues: On (Click to mute)" : "Sound cues: Muted (Click to enable)"} placement="above">
                  <button
                    onClick={() => {
                      const next = haptic.toggle();
                      setSoundEnabled(next);
                    }}
                    className={cn(
                      "w-9 h-9 border rounded-lg transition-colors duration-150 cursor-pointer active:scale-[0.98] flex items-center justify-center",
                      soundEnabled 
                        ? "bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] text-emerald-600 dark:text-emerald-400 hover:bg-neutral-50 dark:hover:bg-[#232325]" 
                        : "bg-[#f4f4f5] dark:bg-[#19191b] border-black/[0.06] dark:border-white/[0.06] text-neutral-400 dark:text-[#85858b] hover:bg-neutral-200/70 dark:hover:bg-[#232325]"
                    )}
                  >
                    {soundEnabled ? (
                      <Volume2 className="w-4 h-4 stroke-[1.75]" />
                    ) : (
                      <VolumeX className="w-4 h-4 stroke-[1.75]" />
                    )}
                  </button>
                </CleanTooltip>
              </>
            )}
          </div>
        </div>

        {/* OTA-STYLE DRIVER UPDATES BANNER */}
        {counts.updates > 0 ? (
          <div className="dh-surface-card bg-amber-500/[0.07] dark:bg-amber-500/[0.09] [backdrop-filter:blur(var(--dh-glass-blur,16px))_saturate(var(--dh-glass-saturate,150%))] border border-amber-500/25 rounded-xl px-4 py-3 flex items-center justify-between gap-4 transition-colors">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/25 flex items-center justify-center shrink-0 mt-0.5">
                <Download className="w-4 h-4 text-amber-700 dark:text-amber-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                    {counts.updates} driver {counts.updates === 1 ? 'update' : 'updates'} available
                  </span>
                  <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/20">
                    {driverUpdateMeta?.source || 'GitHub Manifest'}
                  </span>
                </div>
                <p className="text-xs text-neutral-600 dark:text-[#a1a1a6] mt-0.5 truncate">
                  {updatablePackages.map(p => `${p.title} (v${p.version} -> v${p.latestVersion})`).join(' · ')}
                </p>
              </div>
            </div>
            <AdaptiveButton
              variant="primary"
              size="sm"
              onClick={handleUpdateAllDrivers}
              disabled={isInstalling}
              className="h-8 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium shrink-0"
              clearClassName="!bg-amber-600 text-white shrink-0"
            >
              Update all ({counts.updates})
            </AdaptiveButton>
          </div>
        ) : driverUpdateMeta?.checkedAt ? (
          <div className="dh-surface-card flex items-center justify-between px-3.5 py-2 rounded-lg bg-white/70 dark:bg-[#19191b]/70 border border-black/[0.06] dark:border-white/[0.06] text-[11.5px] text-neutral-500 dark:text-[#85858b]">
            <span className="flex items-center gap-2">
              <span className={cn('w-1.5 h-1.5 rounded-full', driverUpdateMeta.online ? 'bg-emerald-500' : 'bg-neutral-400')} />
              {driverUpdateMeta.online ? 'Synced with GitHub driver manifest' : 'Using offline bundled driver manifest'}
            </span>
            <span className="font-mono tabular-nums">
              {counts.installed} / {counts.all} ready
            </span>
          </div>
        ) : null}

        {/* FILTER TABS (CLEAR GLASS MAGNIFYING LENS / FROSTED MORPH PILL) */}
        {isClearWebGL ? (
          <AdaptiveTabs
            ariaLabel="Driver catalog filter"
            size="sm"
            value={activeFilter}
            onChange={(tabId) => {
              if (activeFilter !== tabId) haptic.tab();
              setActiveFilter(tabId);
            }}
            options={[
              {
                value: 'all',
                ariaLabel: `${t('drivers.filterAll')} ${counts.all}`,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{t('drivers.filterAll')}</span>
                    <span className="text-[11px] font-mono tabular-nums opacity-70">{counts.all}</span>
                  </span>
                )
              },
              {
                value: 'installed',
                ariaLabel: `${t('drivers.filterInstalled')} ${counts.installed}`,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{t('drivers.filterInstalled')}</span>
                    <span className="text-[11px] font-mono tabular-nums opacity-70">{counts.installed}</span>
                  </span>
                )
              },
              {
                value: 'updates',
                ariaLabel: `${t('drivers.filterUpdates')} ${counts.updates}`,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{t('drivers.filterUpdates')}</span>
                    <span className="text-[11px] font-mono tabular-nums opacity-70">{counts.updates}</span>
                  </span>
                )
              },
              {
                value: 'not_installed',
                ariaLabel: `${t('drivers.filterMissing')} ${counts.not_installed}`,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <span>{t('drivers.filterMissing')}</span>
                    <span className="text-[11px] font-mono tabular-nums opacity-70">{counts.not_installed}</span>
                  </span>
                )
              }
            ]}
          />
        ) : (
          <LayoutGroup id="drivers-filter-tabs">
            <div className="relative flex items-center p-1 bg-[#f4f4f5] dark:bg-[#0f0f10] rounded-lg w-fit border border-black/[0.06] dark:border-white/[0.06] select-none transition-colors">
              {[
                { id: 'all', label: t('drivers.filterAll'), count: counts.all },
                { id: 'installed', label: t('drivers.filterInstalled'), count: counts.installed },
                { id: 'updates', label: t('drivers.filterUpdates'), count: counts.updates },
                { id: 'not_installed', label: t('drivers.filterMissing'), count: counts.not_installed }
              ].map(tab => {
                const isActive = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      if (activeFilter !== tab.id) haptic.tab();
                      setActiveFilter(tab.id);
                    }}
                    className={cn(
                      "relative h-7 px-3 rounded-md text-xs transition-colors duration-150 cursor-pointer flex items-center gap-1.5",
                      isActive
                        ? "text-neutral-900 dark:text-[#ededed] font-medium"
                        : "text-neutral-500 dark:text-[#85858b] hover:text-neutral-800 dark:hover:text-[#ededed]"
                    )}
                  >
                    {isActive && (
                      <FluidMorphPill
                        layoutId="drivers-filter-pill"
                        className="absolute inset-0 bg-white dark:bg-[#232325] rounded-md shadow-[0_1px_2px_rgba(0,0,0,0.06)] border border-black/[0.06] dark:border-white/[0.08] pointer-events-none"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                    <span className={cn(
                      "relative z-10 text-[11px] font-mono tabular-nums transition-colors",
                      isActive
                        ? "text-neutral-600 dark:text-[#a1a1a6]"
                        : "text-neutral-400 dark:text-[#85858b]"
                    )}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )}
        </div>
      </div>

      {/* SCROLLABLE DRIVER PACKAGES CONTAINER BOX */}
      <div className="flex-1 min-h-0 px-6 pb-2 flex flex-col min-w-0">
        <div className="max-w-4xl w-full mx-auto flex-1 min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border overflow-hidden flex flex-col">
          <motion.div ref={listScrollRef} layoutScroll className="flex-1 min-h-0 overflow-y-auto p-4 custom-scrollbar-slim min-w-0">
            {/* DRIVERS LIST GROUPED BY CATEGORY (FLUID FILTER & SEARCH REFLOW) */}
            <LayoutGroup id="drivers-catalog">
              <div data-scroll-spring className="flex flex-col gap-5 pb-1">
            <AnimatePresence mode="popLayout" initial={false}>
              {groupedCategories.length === 0 ? (
                <motion.div
                  key="drivers-empty"
                  initial={{ opacity: 0, scale: 0.95, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0, transition: DROPLET_SPRING }}
                  exit={{ opacity: 0, scale: 0.95, y: -6, transition: GLASS_EXIT }}
                  className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-10 text-center flex flex-col items-center justify-center gap-2 my-2"
                >
                  <AlertCircle className="w-6 h-6 text-neutral-400 dark:text-[#85858b]" />
                  <h4 className="text-sm font-medium text-neutral-800 dark:text-[#ededed]">{t('drivers.noDrivers')}</h4>
                  <p className="text-xs text-neutral-500 dark:text-[#85858b] max-w-sm">
                    Adjust the search query or switch filters above
                  </p>
                </motion.div>
              ) : (
                groupedCategories.map(([category, items], groupIdx) => (
                  <motion.div
                    key={category}
                    layout="position"
                    initial={{ opacity: 0, y: 8, scale: 0.985 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      transition: {
                        ...DROPLET_SPRING,
                        layout: getCoupledDisplacementTransition(groupIdx)
                      }
                    }}
                    exit={{ opacity: 0, scale: 0.97, transition: GLASS_EXIT }}
                    className="flex flex-col gap-2"
                  >
                    {/* Category Header */}
                    <h3 className="text-xs font-medium text-neutral-500 dark:text-[#85858b] px-1">
                      {category}
                    </h3>

                    {/* Category Cards */}
                    <div className="flex flex-col gap-2">
                      <AnimatePresence mode="popLayout" initial={false}>
                        {items.map((item, itemIdx) => {
                          const isChecked = selectedIds.has(item.id);
                          const isCardInstalling = item.isThisInstalling;
                          const isRecentlyInstalled = Boolean(recentlyInstalled[item.id]);
                          const isRecommended = recommendedIds.has(item.id);

                          return (
                            <FluidSiblingItem key={item.id} index={itemIdx} animateMount>
                              <FluidScrollCard
                                data-icon-trigger
                                className={cn(
                                  "group bg-white dark:bg-[#19191b] rounded-xl p-4 transition-colors duration-150 flex flex-col relative overflow-hidden border shadow-[0_1px_2px_rgba(0,0,0,0.04)]",
                                  isCardInstalling
                                    ? "border-emerald-600/60 dark:border-emerald-500/60"
                                    : isChecked || isRecommended
                                      ? "border-emerald-600/45 dark:border-emerald-500/45 bg-emerald-600/[0.02] dark:bg-emerald-500/[0.03]"
                                      : "border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.14] dark:hover:border-white/[0.14]"
                                )}
                              >
                                <div className="flex items-center justify-between gap-4">
                                  {/* Left: Checkbox + Icon + Details */}
                                  <div className="flex items-center gap-3 min-w-0">
                                    {/* Checkbox */}
                                    <button
                                      type="button"
                                      onClick={() => handleToggleSelect(item.id)}
                                      className={cn(
                                        "w-4 h-4 rounded border flex items-center justify-center transition-colors duration-150 cursor-pointer shrink-0 active:scale-95",
                                        isChecked
                                          ? "bg-emerald-600 dark:bg-emerald-500 border-emerald-600 dark:border-emerald-500 text-white dark:text-[#092018]"
                                          : "border-neutral-300 dark:border-neutral-600 hover:border-neutral-400 bg-white dark:bg-[#232325]"
                                      )}
                                    >
                                      {isChecked && <Check className="w-3 h-3 stroke-[2.5]" />}
                                    </button>

                                    {/* Colored Hardware Icon Box */}
                                    <div className={cn(
                                      "w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-[1.03]",
                                      item.iconBg
                                    )}>
                                      {renderIcon(item.iconType, isCardInstalling)}
                                    </div>

                                    {/* Title & Description */}
                                    <div className="flex flex-col min-w-0">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <h4 className="text-sm font-medium text-neutral-900 dark:text-[#ededed] truncate">
                                          {item.title}
                                        </h4>
                                        {item.version && (
                                          <span className={cn(
                                            "text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded border",
                                            item.updateAvailable && item.latestVersion
                                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25"
                                              : "text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border-black/[0.06] dark:border-white/[0.06]"
                                          )}>
                                            {item.updateAvailable && item.latestVersion ? `v${item.version} → v${item.latestVersion}` : `v${item.version}`}
                                          </span>
                                        )}
                                        {isRecommended && (
                                          <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-md bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20 whitespace-nowrap">
                                            Optimal
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] truncate mt-0.5">
                                        {item.updateAvailable && item.changelog ? item.changelog : item.desc}
                                      </p>
                                    </div>
                                  </div>

                                  {/* Right: Mode Tag + Status + Action */}
                                  <div className="flex items-center gap-2.5 shrink-0">
                                    {/* Mode Tag */}
                                    <span className={cn(
                                      "text-[11px] font-mono px-2 py-0.5 rounded-md border select-none",
                                      item.modeColor
                                    )}>
                                      {item.modeTag}
                                    </span>

                                    {/* Status Badge */}
                                    <span className={cn(
                                      "text-[11px] font-medium px-2 py-0.5 rounded-md border select-none transition-colors",
                                      item.status === 'installed' && "bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 border-emerald-600/20",
                                      item.status === 'updates' && "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
                                      item.status === 'not_installed' && "bg-[#f4f4f5] dark:bg-[#232325] text-neutral-500 dark:text-[#85858b] border-black/[0.06] dark:border-white/[0.06]"
                                    )}>
                                      {item.statusLabel}
                                    </span>

                                    {/* Action Control */}
                                    <AnimatePresence mode="wait" initial={false}>
                                      {isCardInstalling ? (
                                        <motion.div
                                          key="installing"
                                          initial={{ opacity: 0, scale: 0.94 }}
                                          animate={{ opacity: 1, scale: 1, transition: DROPLET_SPRING }}
                                          exit={{ opacity: 0, scale: 0.94, transition: GLASS_EXIT }}
                                          className="min-w-[112px] h-8 px-2.5 bg-[#f4f4f5] dark:bg-[#232325] border border-emerald-600/30 rounded-lg flex items-center justify-between gap-2"
                                        >
                                          <span className="text-[11px] font-medium text-neutral-700 dark:text-[#ededed]">Installing</span>
                                          <span className="text-emerald-700 dark:text-emerald-400 font-mono font-medium tabular-nums text-xs">
                                            {item.progress}%
                                          </span>
                                        </motion.div>
                                      ) : isRecentlyInstalled ? (
                                        <motion.div
                                          key="verified"
                                          initial={{ opacity: 0, scale: 0.9 }}
                                          animate={{ opacity: 1, scale: 1, transition: DROPLET_SPRING }}
                                          exit={{ opacity: 0, scale: 0.94, transition: GLASS_EXIT }}
                                          className="min-w-[84px] h-8 px-2.5 bg-emerald-600/10 border border-emerald-600/25 text-emerald-700 dark:text-emerald-300 rounded-lg flex items-center justify-center gap-1.5 text-xs font-medium select-none"
                                        >
                                          <Check className="w-3.5 h-3.5 stroke-[2.2]" />
                                          <span>Verified</span>
                                        </motion.div>
                                      ) : (
                                        <motion.button
                                          key="action"
                                          initial={{ opacity: 0, scale: 0.94 }}
                                          animate={{ opacity: 1, scale: 1, transition: DROPLET_SPRING }}
                                          exit={{ opacity: 0, scale: 0.94, transition: GLASS_EXIT }}
                                          onClick={() => handleInstallSingle(item.id)}
                                          disabled={isInstalling}
                                          className={cn(
                                            "min-w-[84px] h-8 px-3 text-xs font-medium rounded-lg transition-colors duration-150 active:scale-[0.98] cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed",
                                            item.status === 'installed'
                                              ? "bg-white dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#ededed] hover:bg-neutral-50 dark:hover:bg-[#2c2c30]"
                                              : "bg-[#16a34a] dark:bg-[#10b981] hover:bg-[#15803d] dark:hover:bg-[#059669] text-white dark:text-[#092018]"
                                          )}
                                        >
                                          <span>{item.actionLabel}</span>
                                        </motion.button>
                                      )}
                                    </AnimatePresence>
                                  </div>
                                </div>

                                {/* Inline Fluid Spring Progress Bar */}
                                <FluidAccordion
                                  isOpen={isCardInstalling}
                                  innerClassName="mt-3 pt-2.5 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-1.5"
                                >
                                  <div className="flex items-center justify-between text-[11px] font-mono">
                                    <span className="text-neutral-600 dark:text-[#a1a1a6] truncate max-w-md">
                                      {item.progressMessage || 'Injecting INF package into Windows DriverStore'}
                                    </span>
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium tabular-nums text-xs shrink-0">
                                      {item.progress}%
                                    </span>
                                  </div>
                                  <div className="w-full bg-[#f4f4f5] dark:bg-[#232325] h-1.5 rounded-full overflow-hidden">
                                    <motion.div
                                      className="bg-emerald-600 dark:bg-emerald-500 h-full rounded-full"
                                      initial={false}
                                      animate={{ width: `${Math.max(item.progress, 5)}%` }}
                                      transition={DROPLET_SPRING}
                                    />
                                  </div>
                                </FluidAccordion>
                              </FluidScrollCard>
                            </FluidSiblingItem>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                ))
              )}
            </AnimatePresence>
          </div>
        </LayoutGroup>
          </motion.div>
        </div>
      </div>

      {/* FLOATING BOTTOM ACTION DOCK (Matches floating glass sidebar islands) */}
      <div className="shrink-0 px-6 pb-3 pt-1 z-20">
        <div className="max-w-4xl mx-auto rounded-2xl dh-glass-chrome dh-floating-panel border px-5 py-3 transition-colors flex items-center justify-between gap-4">
          
          {/* Left: Restore Point Toggle */}
          <div className="flex items-center gap-3 select-none overflow-visible">
            <AdaptiveSwitch
              label={t('settings.restorePoint')}
              isLabelHidden
              size="sm"
              checked={createRestorePoint}
              value={createRestorePoint}
              onChange={() => handleToggleRestorePoint()}
            />
            <div className="flex flex-col cursor-pointer" onClick={handleToggleRestorePoint}>
              <span className="text-xs font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                {t('settings.restorePoint')}
              </span>
              <span className="text-[11px] text-neutral-500 dark:text-[#85858b] leading-tight">
                {t('settings.restorePointDesc')}
              </span>
            </div>
          </div>

          {/* Right: Selection Counter + Select All + Install Selected */}
          <div className="flex items-center gap-2.5 overflow-visible">
            <span className="text-xs font-normal text-neutral-500 dark:text-[#85858b] tabular-nums">
              {selectedIds.size} selected
            </span>

            <AdaptiveButton
              variant="secondary"
              size="md"
              onClick={handleToggleSelectAll}
              label={isAllVisibleSelected ? 'Deselect all' : 'Select all'}
              className="h-8 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
            />

            <CleanTooltip content={selectedIds.size === 0 ? 'Select at least one package to install' : 'Install selected driver packages'} placement="above">
              <AdaptiveButton
                variant="primary"
                size="md"
                disabled={selectedIds.size === 0 || isInstalling}
                onClick={handleInstallSelected}
                label={isInstalling ? 'Installing drivers' : t('dashboard.installSelected')}
                icon={isInstalling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                endContent={!isInstalling && selectedIds.size > 0 ? (
                  <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 bg-black/15 dark:bg-black/20 rounded-md text-[11px] font-mono tabular-nums leading-none">
                    {selectedIds.size}
                  </span>
                ) : null}
                className={cn(
                  "h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm",
                  isInstalling && "min-w-[168px]"
                )}
                clearClassName={isInstalling ? "min-w-[168px]" : ""}
              />
            </CleanTooltip>
          </div>

        </div>
      </div>

      <DriverConflictModal
        isOpen={conflictModalOpen}
        onOpenChange={setConflictModalOpen}
        report={conflictReport}
        isScanning={isConflictScanning}
        resolvingId={resolvingConflictId}
        onRescan={() => { void runConflictScan(); }}
        onResolveIssue={handleResolveConflict}
      />

    </div>
  );
});
