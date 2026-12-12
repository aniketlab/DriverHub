import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  BatteryCharging,
  Trash,
  Undo2,
  Shield,
  RefreshCw,
  Search,
  Check,
  Loader2,
  AlertCircle,
  Cpu,
  HardDrive,
  Lock,
  Smartphone,
  Ban
} from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { FluidDialog, FluidScrollCard } from './FluidMotion';
import {
  AdaptiveButton,
  AdaptiveInput,
  AdaptiveSlideToConfirm,
  AdaptiveTabs,
  useAdaptiveGlass
} from './clear-glass';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { haptic } from '../utils/soundEffects';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const PowerToolboxPage = React.memo(function PowerToolboxPage({
  deviceStatus,
  onNavigateToMonitor,
  onNotifyToast,
  addLog,
  isActive = false
}) {
  const { t } = useLanguage();
  const { isClearWebGL } = useAdaptiveGlass();
  const [subTab, setSubTab] = useState('health');
  const [pendingUninstallTargets, setPendingUninstallTargets] = useState(null);
  const [diagnostics, setDiagnostics] = useState(null);
  const [isLoadingDiag, setIsLoadingDiag] = useState(false);

  const [debloatState, setDebloatState] = useState({ connected: false, brand: null, model: null, packages: [], historyCount: 0 });
  const [isLoadingDebloat, setIsLoadingDebloat] = useState(false);
  const [tierFilter, setTierFilter] = useState('safe');
  const [debloatSearch, setDebloatSearch] = useState('');
  const [selectedPkgs, setSelectedPkgs] = useState(() => new Set());
  const [isRunningDebloatAction, setIsRunningDebloatAction] = useState(false);
  const debloatListRef = useRef(null);
  const healthLeftScrollRef = useRef(null);
  const healthRightScrollRef = useRef(null);
  const isRunningDebloatRef = useRef(isRunningDebloatAction);
  isRunningDebloatRef.current = isRunningDebloatAction;

  const isAdbReady = Boolean(deviceStatus?.connected && deviceStatus?.adb);

  const fetchDiagnostics = useCallback(async () => {
    setIsLoadingDiag(true);
    try {
      if (window.electronAPI?.getToolboxDiagnostics) {
        const res = await window.electronAPI.getToolboxDiagnostics();
        setDiagnostics(res || null);
      }
    } finally {
      setIsLoadingDiag(false);
    }
  }, []);

  const fetchDebloatCatalog = useCallback(async () => {
    setIsLoadingDebloat(true);
    try {
      if (window.electronAPI?.scanDebloatPackages) {
        const res = await window.electronAPI.scanDebloatPackages();
        if (res) {
          setDebloatState(res);
          if (res.connected) {
            const pkgs = res.packages || [];
            const hasSafe = pkgs.some(p => p.tier === 'safe' && p.status === 'installed');
            const hasCaution = pkgs.some(p => p.tier === 'caution' && p.status === 'installed');
            setTierFilter((prev) => {
              if (prev !== 'safe') return prev;
              if (hasSafe) return 'safe';
              if (hasCaution) return 'caution';
              return 'all';
            });
          } else {
            setSelectedPkgs(new Set());
          }
        }
      }
    } finally {
      setIsLoadingDebloat(false);
    }
  }, []);

  useEffect(() => {
    resetScrollContainerImmediate(debloatListRef.current);
    resetScrollContainerImmediate(healthLeftScrollRef.current);
    resetScrollContainerImmediate(healthRightScrollRef.current);
    if (!isActive) {
      setSubTab('health');
      setTierFilter('safe');
      setDebloatSearch('');
      if (!isRunningDebloatRef.current) {
        setPendingUninstallTargets(null);
        setSelectedPkgs(new Set());
      }
      return;
    }
    fetchDiagnostics();
    fetchDebloatCatalog();
  }, [isActive, fetchDiagnostics, fetchDebloatCatalog, isAdbReady, deviceStatus?.serial, deviceStatus?.transport]);

  useEffect(() => {
    resetScrollContainerImmediate(debloatListRef.current);
  }, [subTab, tierFilter, debloatSearch]);

  const counts = useMemo(() => {
    const pkgs = debloatState.packages || [];
    return {
      total: pkgs.length,
      safe: pkgs.filter(p => p.tier === 'safe' && p.status === 'installed').length,
      safeTotal: pkgs.filter(p => p.tier === 'safe').length,
      caution: pkgs.filter(p => p.tier === 'caution').length,
      user: pkgs.filter(p => p.tier === 'user').length,
      system: pkgs.filter(p => p.tier === 'system').length,
      protected: pkgs.filter(p => p.tier === 'protected').length,
      inactive: pkgs.filter(p => p.status === 'disabled' || p.status === 'removed').length
    };
  }, [debloatState.packages]);

  const filteredPackages = useMemo(() => {
    const q = debloatSearch.trim().toLowerCase();
    return (debloatState.packages || []).filter((p) => {
      if (tierFilter === 'inactive') {
        if (p.status !== 'disabled' && p.status !== 'removed') return false;
      } else if (tierFilter !== 'all') {
        if (p.tier !== tierFilter) return false;
      }
      if (!q) return true;
      return (
        (p.label || '').toLowerCase().includes(q) ||
        (p.packageName || '').toLowerCase().includes(q) ||
        (p.vendor || '').toLowerCase().includes(q) ||
        (p.desc || '').toLowerCase().includes(q)
      );
    });
  }, [debloatState.packages, tierFilter, debloatSearch]);

  const selectableSafePackages = useMemo(() => {
    return (debloatState.packages || [])
      .filter(p => p.tier === 'safe' && p.status === 'installed')
      .map(p => p.packageName);
  }, [debloatState.packages]);

  const togglePackageSelection = (pkgName) => {
    haptic.tick();
    setSelectedPkgs((prev) => {
      const next = new Set(prev);
      if (next.has(pkgName)) next.delete(pkgName);
      else next.add(pkgName);
      return next;
    });
  };

  const handleDisableSelected = async (overrideList = null) => {
    const targets = overrideList || Array.from(selectedPkgs);
    if (targets.length === 0 || isRunningDebloatAction) return;
    haptic.tick();
    setIsRunningDebloatAction(true);
    try {
      const res = await window.electronAPI?.disableDebloatPackages?.(targets);
      const okCount = (res?.results || []).filter(r => r.success).length;
      if (okCount > 0) {
        addLog?.('success', `Debloater disabled ${okCount} package(s) safely for user 0.`);
        onNotifyToast?.({
          uniqueID: 'debloat-disable-ok',
          type: 'success',
          body: `Disabled ${okCount} app(s)`
        });
        setSelectedPkgs(new Set());
        await fetchDebloatCatalog();
      } else {
        const reason = res?.results?.[0]?.message || 'Could not disable package(s). Check ADB authorization.';
        addLog?.('warning', reason);
        onNotifyToast?.({ uniqueID: 'debloat-disable-err', type: 'warning', body: reason });
      }
    } finally {
      setIsRunningDebloatAction(false);
    }
  };

  const handleUninstallSelected = async (overrideList = null) => {
    const targets = overrideList || Array.from(selectedPkgs);
    if (targets.length === 0 || isRunningDebloatAction) return;
    haptic.tick();
    setIsRunningDebloatAction(true);
    try {
      const res = await window.electronAPI?.uninstallDebloatPackages?.(targets);
      const okCount = (res?.results || []).filter(r => r.success).length;
      if (okCount > 0) {
        addLog?.('success', `Debloater removed ${okCount} package(s) cleanly for user 0.`);
        onNotifyToast?.({
          uniqueID: 'debloat-ok',
          type: 'success',
          body: `Removed ${okCount} package(s)`
        });
        setSelectedPkgs(new Set());
        await fetchDebloatCatalog();
      } else {
        const reason = res?.results?.[0]?.message || 'Could not remove package(s). Check ADB authorization.';
        addLog?.('warning', reason);
        onNotifyToast?.({ uniqueID: 'debloat-err', type: 'warning', body: reason });
      }
    } finally {
      setIsRunningDebloatAction(false);
    }
  };

  const requestUninstallSelected = (overrideList = null) => {
    const targets = overrideList || Array.from(selectedPkgs);
    if (targets.length === 0 || isRunningDebloatAction) return;
    const hasHighRiskTier = targets.some((pkgName) => {
      const match = debloatState.packages?.find((p) => p.packageName === pkgName);
      return match && match.tier !== 'safe' && match.tier !== 'user';
    });
    if (hasHighRiskTier || targets.length > 5) {
      haptic.tick();
      setPendingUninstallTargets(targets);
      return;
    }
    handleUninstallSelected(targets);
  };

  const handleRestorePackages = async (overrideList = null) => {
    if (isRunningDebloatAction) return;
    haptic.tick();
    setIsRunningDebloatAction(true);
    try {
      const res = await window.electronAPI?.restoreDebloatPackages?.(overrideList || []);
      const okCount = (res?.results || []).filter(r => r.success).length;
      if (okCount > 0) {
        addLog?.('success', `Restored ${okCount} previously removed package(s).`);
        onNotifyToast?.({
          uniqueID: 'debloat-restore-ok',
          type: 'success',
          body: `Restored ${okCount} package(s)`
        });
        await fetchDebloatCatalog();
      } else {
        onNotifyToast?.({
          uniqueID: 'debloat-restore-none',
          type: 'info',
          body: 'No removed packages needed restoration.'
        });
      }
    } finally {
      setIsRunningDebloatAction(false);
    }
  };

  const batt = diagnostics?.battery || {};
  const stor = diagnostics?.storage || {};
  const ram = diagnostics?.ram || {};
  const sys = diagnostics?.system || {};
  const rawModel = deviceStatus?.model || debloatState?.model || sys.model || 'Android';
  const rawBrand = debloatState?.brand || '';
  const deviceLabel = rawBrand && !rawModel.toLowerCase().startsWith(rawBrand.toLowerCase())
    ? `${rawBrand} ${rawModel}`
    : rawModel;

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent overflow-hidden no-drag-region select-none">
      {/* FLOATING TOP HEADER ISLAND */}
      <div className="shrink-0 pt-3 px-6 z-20">
        <div className="max-w-5xl mx-auto rounded-2xl dh-glass-chrome dh-floating-panel border px-5 py-4 transition-colors flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                {t('toolbox.title', 'Power Toolbox')}
              </h2>
              {isAdbReady ? (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-white dark:bg-[#19191b] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.08] dark:border-white/[0.08]">
                  {deviceLabel} · {deviceStatus.chipset || sys.soc || 'ADB'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onNavigateToMonitor}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25 cursor-pointer"
                >
                  <AlertCircle className="w-3 h-3" />
                  <span>No ADB device</span>
                </button>
              )}
            </div>
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1">
              {t('toolbox.subtitle', 'Live battery & hardware telemetry, 1-click safe bloatware cleaner, and diagnostics')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <AdaptiveTabs
              ariaLabel="Toolbox sections"
              value={subTab}
              onChange={(val) => {
                haptic.tab();
                setSubTab(val);
              }}
              size="sm"
              options={[
                { value: 'health', label: 'Battery & Hardware' },
                {
                  value: 'debloat',
                  label: debloatState.connected && counts.safe > 0 ? `ADB Debloater (${counts.safe} Bloat)` : 'ADB Debloater'
                },
                { value: 'roadmap', label: 'Phase 4 Roadmap' }
              ]}
            />

            <AdaptiveButton
              variant="secondary"
              size="sm"
              onClick={() => {
                haptic.tick();
                fetchDiagnostics();
                fetchDebloatCatalog();
              }}
              disabled={isLoadingDiag || isLoadingDebloat}
              aria-label="Refresh telemetry"
              icon={<RefreshCw className={cn('w-3.5 h-3.5', (isLoadingDiag || isLoadingDebloat) && 'animate-spin text-emerald-600 dark:text-emerald-400')} />}
              className="w-8 h-8 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6] hover:text-neutral-900 dark:hover:text-[#ededed]"
            />
          </div>
        </div>
      </div>

      {/* MAIN CONTENT BODY INSIDE CONTAINED FLOATING PANELS */}
      <div className="flex-1 min-h-0 px-6 pt-3 pb-3 flex flex-col">
        <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 flex flex-col">

          {/* TAB 1: BATTERY & HARDWARE HEALTH */}
          {subTab === 'health' && (
            diagnostics?.connected ? (
              <div className="flex-1 min-h-0 grid grid-cols-12 gap-3.5">
                {/* LEFT BOX: BATTERY DIAGNOSTICS */}
                <div ref={healthLeftScrollRef} className="col-span-12 lg:col-span-6 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-5 overflow-y-auto custom-scrollbar-slim">
                  <div data-scroll-spring className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-neutral-500 dark:text-[#a1a1a6]">
                      Battery Diagnostics (<span className="font-mono">dumpsys battery</span>)
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                      <BatteryCharging className="w-3 h-3" />
                      Health: {batt.health || 'Good'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-4xl font-bold tracking-tight text-neutral-900 dark:text-[#ededed] font-mono tabular-nums">
                      {typeof batt.level === 'number' ? `${batt.level}%` : '--'}
                    </span>
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 font-mono">
                      {batt.status || 'Unknown'}
                      {batt.chargingWatts ? ` · ${batt.chargingWatts}W` : ''}
                    </span>
                  </div>

                  <div className="w-full h-2.5 rounded-full bg-black/[0.07] dark:bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${Math.min(100, Math.max(0, batt.level || 0))}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <FluidScrollCard className="dh-surface-card p-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.06] dark:border-white/[0.06]">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] block">Temperature</span>
                      <span className="text-base font-semibold font-mono tabular-nums text-neutral-900 dark:text-[#ededed] mt-0.5 block">
                        {batt.temperatureC !== null && batt.temperatureC !== undefined ? `${batt.temperatureC} °C` : 'N/A'}
                      </span>
                    </FluidScrollCard>
                    <FluidScrollCard className="dh-surface-card p-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.06] dark:border-white/[0.06]">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] block">Charge Cycles</span>
                      <span className="text-base font-semibold font-mono tabular-nums text-neutral-900 dark:text-[#ededed] mt-0.5 block">
                        {batt.cycleCount !== null && batt.cycleCount !== undefined ? `${batt.cycleCount} cycles` : 'Not exposed'}
                      </span>
                    </FluidScrollCard>
                    <FluidScrollCard className="dh-surface-card p-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.06] dark:border-white/[0.06]">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] block">Voltage</span>
                      <span className="text-base font-semibold font-mono tabular-nums text-neutral-900 dark:text-[#ededed] mt-0.5 block">
                        {batt.voltageMv ? `${batt.voltageMv.toLocaleString()} mV` : 'N/A'}
                      </span>
                    </FluidScrollCard>
                    <FluidScrollCard className="dh-surface-card p-3 rounded-xl bg-white dark:bg-[#19191b] border border-black/[0.06] dark:border-white/[0.06]">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] block">Design Capacity</span>
                      <span className="text-base font-semibold font-mono tabular-nums text-neutral-900 dark:text-[#ededed] mt-0.5 block">
                        {batt.designCapacityMah ? `${batt.designCapacityMah.toLocaleString()} mAh` : (batt.technology || 'Not exposed')}
                      </span>
                    </FluidScrollCard>
                  </div>
                  </div>
                </div>

                {/* RIGHT BOX: STORAGE, RAM & SOC TELEMETRY */}
                <div ref={healthRightScrollRef} className="col-span-12 lg:col-span-6 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-5 overflow-y-auto custom-scrollbar-slim">
                  <div data-scroll-spring className="flex flex-col gap-4">
                  <span className="text-xs font-medium text-neutral-500 dark:text-[#a1a1a6]">
                    Storage, RAM &amp; SoC Telemetry
                  </span>

                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-neutral-800 dark:text-[#ededed] flex items-center gap-1.5">
                          <HardDrive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          Internal Storage (<span className="font-mono">/data</span>)
                        </span>
                        <span className="font-mono tabular-nums text-neutral-600 dark:text-[#a1a1a6]">
                          {stor.usedGb && stor.totalGb ? `${stor.usedGb} / ${stor.totalGb} GB (${stor.percent}%)` : 'N/A'}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-black/[0.07] dark:bg-white/[0.08] overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${stor.percent || 0}%` }} />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-neutral-800 dark:text-[#ededed] flex items-center gap-1.5">
                          <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          Active RAM
                        </span>
                        <span className="font-mono tabular-nums text-neutral-600 dark:text-[#a1a1a6]">
                          {ram.usedGb && ram.totalGb ? `${ram.usedGb} / ${ram.totalGb} GB (${ram.percent}%)` : 'N/A'}
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-black/[0.07] dark:bg-white/[0.08] overflow-hidden">
                        <div className="h-full rounded-full bg-sky-500 transition-all" style={{ width: `${ram.percent || 0}%` }} />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-black/[0.06] dark:border-white/[0.06] pt-1">
                    {[
                      { label: 'Android & Security Patch', value: sys.androidVersion ? `Android ${sys.androidVersion} · ${sys.securityPatch || ''}` : 'N/A' },
                      { label: 'Chipset / ABI', value: `${deviceStatus?.chipset || sys.soc || 'Unknown'} · ${sys.abi || ''}` },
                      { label: 'Active Slot / Bootloader', value: `${sys.slot || 'N/A'} · ${sys.bootloaderState || 'Unknown'}` },
                      { label: 'Uptime', value: sys.uptime || 'N/A' }
                    ].map((row) => (
                      <div key={row.label} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <span className="text-neutral-500 dark:text-[#85858b]">{row.label}</span>
                        <span className="font-mono text-neutral-900 dark:text-[#ededed] text-right truncate">{row.value}</span>
                      </div>
                    ))}
                  </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-8 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Smartphone className="w-6 h-6" />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-[#ededed]">
                  Connect an authorized ADB phone for live hardware telemetry
                </h3>
                <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] max-w-md leading-relaxed">
                  Power Toolbox reads live battery temperature, charge cycles, voltage, <span className="font-mono">/data</span> storage, RAM, A/B slot, and bootloader state straight from <span className="font-mono">adb shell dumpsys</span> — zero synthetic numbers.
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <AdaptiveButton
                    variant="secondary"
                    size="md"
                    onClick={fetchDiagnostics}
                    disabled={isLoadingDiag}
                    label={isLoadingDiag ? 'Checking ADB' : 'Retry ADB Check'}
                    icon={<RefreshCw className={cn('w-3.5 h-3.5', isLoadingDiag && 'animate-spin')} />}
                    className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  />
                  <AdaptiveButton
                    variant="primary"
                    size="md"
                    onClick={onNavigateToMonitor}
                    label="Open Device Monitor"
                    className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
                  />
                </div>
              </div>
            )
          )}

          {/* TAB 2: REAL-TIME MULTI-BRAND ADB DEBLOATER */}
          {subTab === 'debloat' && (
            !debloatState.connected ? (
              <div className="flex-1 min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-8 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <Shield className="w-6 h-6" />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-[#ededed]">
                  Connect an authorized ADB phone to scan &amp; inspect real apps
                </h3>
                <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] max-w-lg leading-relaxed">
                  Driver Hub reads only the actual packages installed on your phone in real time — supporting OnePlus, OPPO, Realme, Xiaomi / HyperOS, Samsung One UI, Vivo / iQOO, Motorola, Transsion, and Pixel. Core system packages stay locked against bootloops.
                </p>
                {debloatState.historyCount > 0 && (
                  <span className="px-2.5 py-1 rounded-md text-[11px] font-mono bg-black/[0.04] dark:bg-white/[0.06] text-neutral-600 dark:text-[#a1a1a6]">
                    {debloatState.historyCount} previously disabled/removed package(s) tracked for restore
                  </span>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <AdaptiveButton
                    variant="secondary"
                    size="md"
                    onClick={fetchDebloatCatalog}
                    disabled={isLoadingDebloat}
                    label={isLoadingDebloat ? 'Scanning Phone' : 'Scan Connected Phone'}
                    icon={<RefreshCw className={cn('w-3.5 h-3.5', isLoadingDebloat && 'animate-spin')} />}
                    className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                  />
                  <AdaptiveButton
                    variant="primary"
                    size="md"
                    onClick={onNavigateToMonitor}
                    label="Open Device Monitor"
                    className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
                  />
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col gap-3">
                {/* Toolbar Box */}
                <div className="shrink-0 rounded-2xl dh-glass-chrome dh-floating-panel border p-3.5 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[
                        { id: 'safe', label: 'Safe Bloat', count: counts.safeTotal, cls: 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border-emerald-600/20' },
                        { id: 'caution', label: 'Optional OEM', count: counts.caution, cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' },
                        { id: 'user', label: 'User Apps', count: counts.user, cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20' },
                        { id: 'all', label: 'All Installed', count: counts.total, cls: 'bg-black/[0.05] dark:bg-white/[0.07] text-neutral-800 dark:text-[#ededed]' },
                        { id: 'inactive', label: 'Disabled / Removed', count: counts.inactive, cls: 'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20' },
                        { id: 'protected', label: 'Protected', count: counts.protected, cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20' }
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            haptic.tick();
                            setTierFilter(f.id);
                          }}
                          className={cn(
                            'h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all',
                            f.cls,
                            tierFilter === f.id ? 'ring-1 ring-emerald-500/50' : 'border-transparent opacity-80 hover:opacity-100'
                          )}
                        >
                          <span>{f.label}</span>
                          <span className="font-mono tabular-nums">({f.count})</span>
                        </button>
                      ))}
                    </div>

                    {selectableSafePackages.length > 0 && tierFilter === 'safe' && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.tick();
                          const allSelected = selectableSafePackages.every(p => selectedPkgs.has(p));
                          if (allSelected) {
                            setSelectedPkgs(new Set());
                          } else {
                            setSelectedPkgs(new Set(selectableSafePackages));
                          }
                        }}
                        className="h-7 px-2.5 rounded-lg bg-emerald-600/10 border border-emerald-600/25 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/15 cursor-pointer transition-colors"
                      >
                        {selectableSafePackages.every(p => selectedPkgs.has(p))
                          ? 'Clear Selection'
                          : `Select All Safe (${selectableSafePackages.length})`}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex-1 min-w-[200px] max-w-xs">
                      <AdaptiveInput
                        value={debloatSearch}
                        onChange={(val) => setDebloatSearch(val)}
                        placeholder={`Search ${counts.total} packages on ${deviceLabel}...`}
                        ariaLabel="Search installed packages"
                        start={<Search className="w-3.5 h-3.5" />}
                        size="sm"
                        clearable
                        className="w-full"
                      />
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <AdaptiveButton
                        variant="secondary"
                        size="sm"
                        disabled={isRunningDebloatAction || (counts.inactive === 0 && debloatState.historyCount === 0)}
                        onClick={() => handleRestorePackages()}
                        label={`Restore (${Math.max(counts.inactive, debloatState.historyCount || 0)})`}
                        icon={<Undo2 className="w-3.5 h-3.5" />}
                        className="h-8 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />

                      <AdaptiveButton
                        variant="secondary"
                        size="sm"
                        disabled={selectedPkgs.size === 0 || isRunningDebloatAction}
                        onClick={() => handleDisableSelected()}
                        label={`Disable (${selectedPkgs.size})`}
                        icon={<Ban className="w-3.5 h-3.5" />}
                        className="h-8 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />

                      <AdaptiveButton
                        variant="danger"
                        size="sm"
                        disabled={selectedPkgs.size === 0 || isRunningDebloatAction}
                        onClick={() => requestUninstallSelected()}
                        label={isRunningDebloatAction ? 'Applying...' : `Remove (${selectedPkgs.size})`}
                        icon={isRunningDebloatAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash className="w-3.5 h-3.5" />}
                        className="h-8 px-3 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs shadow-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Scrollable Package Box */}
                <div className="flex-1 min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border overflow-hidden flex flex-col">
                  <div ref={debloatListRef} className="flex-1 min-h-0 overflow-y-auto p-3 custom-scrollbar-slim">
                    <div data-scroll-spring className="flex flex-col gap-2">
                    {filteredPackages.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
                        <p className="text-xs font-medium text-neutral-600 dark:text-[#a1a1a6]">
                          {debloatSearch.trim()
                            ? `No packages match "${debloatSearch.trim()}" in this view.`
                            : tierFilter === 'safe'
                              ? `No known preinstalled bloatware detected on ${deviceLabel} — switch to Optional OEM or All Installed to inspect remaining apps.`
                              : 'No packages in this category on your device.'}
                        </p>
                      </div>
                    ) : (
                      filteredPackages.map((pkg) => {
                        const isProtected = pkg.tier === 'protected';
                        const isInstalled = pkg.status === 'installed';
                        const isDisabled = pkg.status === 'disabled';
                        const isRemoved = pkg.status === 'removed';
                        const canSelect = !isProtected && isInstalled;
                        const checked = selectedPkgs.has(pkg.packageName);

                        const tierBadge = pkg.tier === 'safe'
                          ? { text: 'Safe Bloat', cls: 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border-emerald-600/20' }
                          : pkg.tier === 'caution'
                            ? { text: 'Optional OEM', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' }
                            : pkg.tier === 'user'
                              ? { text: 'User App', cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20' }
                              : pkg.tier === 'protected'
                                ? { text: 'Protected', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20' }
                                : { text: 'System', cls: 'bg-black/[0.04] dark:bg-white/[0.06] text-neutral-600 dark:text-[#a1a1a6] border-black/[0.08] dark:border-white/[0.08]' };

                        return (
                          <FluidScrollCard
                            key={pkg.packageName}
                            className={cn(
                              'bg-white dark:bg-[#19191b] border rounded-xl px-4 py-3 flex items-center justify-between gap-3 transition-colors',
                              checked
                                ? 'border-emerald-600/50 dark:border-emerald-500/50'
                                : 'border-black/[0.08] dark:border-white/[0.08]'
                            )}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              {canSelect ? (
                                <button
                                  type="button"
                                  onClick={() => togglePackageSelection(pkg.packageName)}
                                  aria-label={`Select ${pkg.label}`}
                                  className={cn(
                                    'w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 cursor-pointer transition-colors',
                                    checked
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'border-neutral-400 dark:border-neutral-600 hover:border-emerald-500'
                                  )}
                                >
                                  {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                                </button>
                              ) : (
                                <div className="w-4 h-4 flex items-center justify-center shrink-0 text-neutral-400">
                                  {isProtected && <Lock className="w-3.5 h-3.5 text-rose-500/75" />}
                                </div>
                              )}

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed]">
                                    {pkg.label}
                                  </span>
                                  <span className={cn('px-1.5 py-0.5 rounded text-[10px] font-medium border', tierBadge.cls)}>
                                    {tierBadge.text}
                                  </span>
                                  {isDisabled && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                                      Disabled
                                    </span>
                                  )}
                                  {isRemoved && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/[0.05] dark:bg-white/[0.07] text-neutral-500 dark:text-[#a1a1a6] border border-black/[0.08] dark:border-white/[0.08]">
                                      Removed (User 0)
                                    </span>
                                  )}
                                  <span className="text-[10.5px] text-neutral-400 dark:text-[#85858b]">
                                    {pkg.vendor}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-neutral-500 dark:text-[#85858b] mt-0.5 truncate">
                                  {pkg.packageName} · <span className="font-sans">{pkg.desc}</span>
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 flex items-center gap-1.5">
                              {isProtected ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-black/[0.04] dark:bg-white/[0.05] text-neutral-500 dark:text-[#85858b]">
                                  <Shield className="w-3 h-3" />
                                  Locked
                                </span>
                              ) : (isRemoved || isDisabled) ? (
                                <button
                                  type="button"
                                  disabled={isRunningDebloatAction}
                                  onClick={() => handleRestorePackages([pkg.packageName])}
                                  className="h-7 px-2.5 rounded-lg bg-emerald-600/10 border border-emerald-600/25 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/15 cursor-pointer disabled:opacity-45"
                                >
                                  {isDisabled ? 'Enable' : 'Restore'}
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={isRunningDebloatAction}
                                    onClick={() => handleDisableSelected([pkg.packageName])}
                                    className="h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-amber-500/10 hover:text-amber-700 dark:bg-[#232325] dark:hover:bg-amber-500/15 dark:hover:text-amber-300 border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-700 dark:text-[#ededed] cursor-pointer transition-colors disabled:opacity-45"
                                  >
                                    Disable
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isRunningDebloatAction}
                                    onClick={() => requestUninstallSelected([pkg.packageName])}
                                    className="h-7 px-2.5 rounded-lg bg-[#f4f4f5] hover:bg-rose-500/10 hover:text-rose-600 dark:bg-[#232325] dark:hover:bg-rose-500/15 dark:hover:text-rose-400 border border-black/[0.08] dark:border-white/[0.08] text-[11px] font-medium text-neutral-700 dark:text-[#ededed] cursor-pointer transition-colors disabled:opacity-45"
                                  >
                                    Uninstall
                                  </button>
                                </>
                              )}
                            </div>
                          </FluidScrollCard>
                        );
                      })
                    )}
                    </div>
                  </div>
                </div>
              </div>
            )
          )}

          {/* TAB 3: PHASE 4 ROADMAP */}
          {subTab === 'roadmap' && (
            <div data-scroll-spring className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {[
                {
                  phase: 'Phase 4 · Wireless',
                  title: 'Wireless ADB Bridge',
                  desc: '1-click adb tcpip 5555 pairing, local Wi-Fi IP memory & cable-free Screen Mirror'
                },
                {
                  phase: 'Phase 4 · Flashing',
                  title: 'Fastboot Image Assistant',
                  desc: 'Drag-and-drop boot.img / recovery.img flasher with getvar slot A/B safety checks'
                },
                {
                  phase: 'Phase 4 · Emergency',
                  title: 'Broken-Screen Data Rescue',
                  desc: 'Pull DCIM Photos, Downloads & WhatsApp backups over authorized ADB onto PC'
                }
              ].map((card) => (
                <FluidScrollCard key={card.title} className="dh-surface-card rounded-2xl dh-glass-chrome dh-floating-panel border p-5 flex flex-col gap-2">
                  <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">{card.phase}</span>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-[#ededed]">{card.title}</h3>
                  <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-relaxed">{card.desc}</p>
                </FluidScrollCard>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* HIGH-RISK / BULK UNINSTALL SAFETY CONFIRMATION DIALOG */}
      <FluidDialog
        isOpen={Boolean(pendingUninstallTargets)}
        onOpenChange={(open) => {
          if (!open) setPendingUninstallTargets(null);
        }}
        width={430}
        title="Confirm OEM Package Removal"
        subtitle={`Removing ${(pendingUninstallTargets || []).length} package(s) for user 0`}
        startContent={
          <div className="w-8 h-8 rounded-lg bg-rose-500/12 border border-rose-500/25 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
            <Shield className="w-4 h-4" />
          </div>
        }
        footer={
          isClearWebGL ? (
            <div className="w-full flex flex-col gap-2">
              <AdaptiveSlideToConfirm
                pendingLabel="Removing packages..."
                successLabel="Removed"
                onConfirm={async () => {
                  const targets = pendingUninstallTargets;
                  setPendingUninstallTargets(null);
                  if (targets?.length) await handleUninstallSelected(targets);
                }}
              >
                Slide to uninstall {(pendingUninstallTargets || []).length} package(s)
              </AdaptiveSlideToConfirm>
              <AdaptiveButton
                variant="secondary"
                size="sm"
                onClick={() => setPendingUninstallTargets(null)}
                clearClassName="!w-full justify-center"
              >
                Cancel
              </AdaptiveButton>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-2 w-full">
              <AdaptiveButton
                variant="secondary"
                size="md"
                onClick={() => setPendingUninstallTargets(null)}
                className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-xs text-neutral-700 dark:text-[#ededed]"
              >
                Cancel
              </AdaptiveButton>
              <AdaptiveButton
                variant="danger"
                size="md"
                onClick={() => {
                  const targets = pendingUninstallTargets;
                  setPendingUninstallTargets(null);
                  if (targets?.length) handleUninstallSelected(targets);
                }}
                className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs"
              >
                Confirm Uninstall ({(pendingUninstallTargets || []).length})
              </AdaptiveButton>
            </div>
          )
        }
      >
        <div className="flex flex-col gap-2 text-xs text-neutral-600 dark:text-[#a1a1a6]">
          <p className="leading-relaxed">
            This removes packages for user 0 (reversible via <span className="font-mono text-neutral-800 dark:text-[#ededed]">Restore</span> without root, though Optional OEM packages may provide vendor features).
          </p>
          <div className="max-h-32 overflow-y-auto rounded-lg bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.06] p-2 font-mono text-[11px] flex flex-col gap-1">
            {(pendingUninstallTargets || []).map((pkg) => (
              <div key={pkg} className="truncate text-neutral-800 dark:text-[#ededed]">
                {pkg}
              </div>
            ))}
          </div>
        </div>
      </FluidDialog>
    </div>
  );
});
