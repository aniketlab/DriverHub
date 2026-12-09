import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Cpu,
  Database,
  Radio,
  Smartphone,
  RefreshCw,
  Check,
  Download,
  Loader2,
  ChevronDown,
  X,
  ExternalLink,
  AlertCircle
} from 'pulsoicon-react';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import { FluidScrollCard } from './FluidMotion';
import { DROPLET_SPRING } from '../utils/fluidMotion';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { haptic } from '../utils/soundEffects';
import { useLanguage } from '../utils/i18n.jsx';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

const FALLBACK_DEVICES = [
  {
    id: 'samsung::SM-A276E',
    brandSlug: 'samsung',
    brand: 'Samsung',
    marketingName: 'Samsung Galaxy A27',
    chipset: 'Snapdragon 6 Gen 3',
    chipCode: 'SM6475-AB',
    chipVendor: 'qualcomm',
    releaseYear: '2026',
    modelNumber: 'SM-A276E',
    source: 'bundled',
    recommendedDrivers: [
      { id: 'samsung_usb', dashboardKey: 'samsung', name: 'Samsung Mobile USB Driver', priority: 'critical', mode: 'ADB & Odin Download' },
      { id: 'qualcomm_9008', dashboardKey: 'qualcomm', name: 'Qualcomm HS-USB QDLoader 9008', priority: 'critical', mode: 'Emergency EDL' },
      { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'standard', mode: 'ADB Debugging' }
    ]
  },
  {
    id: 'xiaomi::26067PC09G',
    brandSlug: 'xiaomi',
    brand: 'Xiaomi',
    marketingName: 'Xiaomi Poco M8s',
    chipset: 'Dimensity 8400 Ultimate',
    chipCode: 'MT6899',
    chipVendor: 'mediatek',
    releaseYear: '2026',
    modelNumber: '26067PC09G',
    source: 'bundled',
    recommendedDrivers: [
      { id: 'mtk_brom', dashboardKey: 'mtk', name: 'MTK BROM Driver', priority: 'critical', mode: 'BootROM / Unbrick' },
      { id: 'mtk_vcom', dashboardKey: 'mtk', name: 'MTK VCOM Preloader', priority: 'critical', mode: 'PreLoader / Flash' },
      { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'standard', mode: 'ADB Debugging' }
    ]
  },
  {
    id: 'realme::RMX3760',
    brandSlug: 'realme',
    brand: 'Realme',
    marketingName: 'Realme C53',
    chipset: 'Unisoc Tiger T612',
    chipCode: 'T612',
    chipVendor: 'unisoc',
    releaseYear: '2024',
    modelNumber: 'RMX3760',
    source: 'bundled',
    recommendedDrivers: [
      { id: 'unisoc_spd', dashboardKey: 'unisoc', name: 'Unisoc / Spreadtrum (SPD) Drivers', priority: 'critical', mode: 'SPRD Diag / Flash' },
      { id: 'google_usb', dashboardKey: 'google', name: 'Google USB Driver', priority: 'standard', mode: 'ADB Debugging' }
    ]
  }
];

function getVendorVisual(vendor) {
  switch (vendor) {
    case 'qualcomm':
      return {
        label: 'Snapdragon',
        Icon: Cpu,
        iconBg: 'bg-rose-500/12 dark:bg-rose-500/15 border-rose-500/25 text-rose-600 dark:text-rose-400'
      };
    case 'mediatek':
      return {
        label: 'MediaTek',
        Icon: Database,
        iconBg: 'bg-blue-500/12 dark:bg-sky-500/15 border-blue-500/25 dark:border-sky-500/25 text-blue-600 dark:text-sky-400'
      };
    case 'unisoc':
      return {
        label: 'Unisoc',
        Icon: Radio,
        iconBg: 'bg-cyan-500/12 dark:bg-cyan-500/15 border-cyan-500/25 text-cyan-600 dark:text-cyan-400'
      };
    case 'samsung':
    case 'google':
      return {
        label: vendor === 'samsung' ? 'Exynos' : 'Tensor',
        Icon: Smartphone,
        iconBg: 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
      };
    default:
      return {
        label: 'Android SoC',
        Icon: Smartphone,
        iconBg: 'bg-[#f4f4f5] dark:bg-[#232325] border-black/[0.08] dark:border-white/[0.08] text-neutral-600 dark:text-[#a1a1a6]'
      };
  }
}

function formatSyncTime(iso) {
  if (!iso) return 'Offline DB ready';
  try {
    const d = new Date(iso);
    const diffMin = Math.round((Date.now() - d.getTime()) / 60000);
    if (diffMin < 1) return 'Synced just now';
    if (diffMin < 60) return `Synced ${diffMin}m ago`;
    return `Synced ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return 'Synced with cloud';
  }
}

export const DeviceExplorerPage = React.memo(function DeviceExplorerPage({
  packageStates = {},
  isInstalling = false,
  onInstallDrivers,
  onNavigateToMonitor,
  onNotifyToast,
  addLog = () => {}
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [brandFilter, setBrandFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [items, setItems] = useState([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [limit, setLimit] = useState(60);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [stats, setStats] = useState({
    totalDevices: 17074,
    totalBrands: 153,
    syncedDevicesCount: 0,
    brands: [],
    lastSyncedAt: null,
    lastSyncSource: 'Bundled MFDL DB'
  });
  const [selectedDevice, setSelectedDevice] = useState(null);
  const searchTimerRef = useRef(null);
  const listScrollRef = useRef(null);
  const filterRef = useRef({ query: '', brandFilter: 'all', vendorFilter: 'all', limit: 60 });
  filterRef.current = { query, brandFilter, vendorFilter, limit };

  const isPackageInstalled = (pkgId) => {
    if (packageStates[pkgId]?.installed) return true;
    return Boolean(packageStates[pkgId]?.installed);
  };

  const loadStats = async () => {
    try {
      if (window.electronAPI?.getDeviceCatalogStats) {
        const res = await window.electronAPI.getDeviceCatalogStats();
        if (res && typeof res.totalDevices === 'number') {
          setStats(res);
        }
      }
    } catch {}
  };

  const fetchCatalog = async (qVal, bVal, vVal, limVal) => {
    setIsLoading(true);
    try {
      if (window.electronAPI?.browseDevices) {
        const res = await window.electronAPI.browseDevices({
          query: qVal,
          brand: bVal,
          vendor: vVal,
          limit: limVal,
          offset: 0
        });
        const list = Array.isArray(res?.items) ? res.items : [];
        setItems(list);
        setTotalMatches(res?.total || list.length);
        setHasMore(Boolean(res?.hasMore));
        setSelectedDevice(prev => {
          if (prev && list.some(x => x.id === prev.id)) return prev;
          return list[0] || null;
        });
      } else {
        const qNorm = qVal.toLowerCase().trim();
        const list = FALLBACK_DEVICES.filter(d => {
          if (vVal !== 'all' && d.chipVendor !== vVal) return false;
          if (bVal !== 'all' && d.brandSlug !== bVal) return false;
          if (!qNorm) return true;
          return `${d.brand} ${d.marketingName} ${d.modelNumber} ${d.chipset} ${d.chipCode}`.toLowerCase().includes(qNorm);
        });
        setItems(list);
        setTotalMatches(list.length);
        setHasMore(false);
        setSelectedDevice(list[0] || null);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
    fetchCatalog('', 'all', 'all', 60);

    window.electronAPI?.onDeviceCatalogUpdated?.((syncInfo) => {
      loadStats();
      const cur = filterRef.current;
      fetchCatalog(cur.query, cur.brandFilter, cur.vendorFilter, cur.limit);
      if (syncInfo?.addedCount > 0) {
        addLog('success', `Device Explorer synced +${syncInfo.addedCount} new smartphone models.`);
      }
    });

    return () => {
      window.electronAPI?.removeDeviceCatalogListener?.();
    };
  }, []);

  // Reset list scroll cleanly when search or filter criteria change
  useEffect(() => {
    resetScrollContainerImmediate(listScrollRef.current);
  }, [query, brandFilter, vendorFilter]);

  // Debounced reactive browse when search/brand/vendor/limit changes
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      fetchCatalog(query, brandFilter, vendorFilter, limit);
    }, query ? 120 : 0);
    return () => clearTimeout(searchTimerRef.current);
  }, [query, brandFilter, vendorFilter, limit]);

  const handleSyncCatalog = async () => {
    if (isSyncing) return;
    haptic.tick();
    setIsSyncing(true);
    addLog('info', 'Checking GitHub & MFDL upstream catalog for new smartphone models...');

    try {
      if (window.electronAPI?.syncDeviceCatalog) {
        const res = await window.electronAPI.syncDeviceCatalog();
        await loadStats();
        await fetchCatalog(query, brandFilter, vendorFilter, limit);

        if (res?.online) {
          const msg = res.addedCount > 0
            ? `Synced +${res.addedCount} new smartphones (${res.totalDevices?.toLocaleString?.() || res.totalDevices} total)`
            : `Catalog verified up to date (${(res.totalDevices || stats.totalDevices).toLocaleString()} models)`;
          addLog('success', `${msg} via ${res.source}.`);
          onNotifyToast?.({
            uniqueID: 'device-catalog-sync',
            type: 'success',
            body: msg,
            autoHideDuration: 4500
          });
        } else {
          const offlineMsg = 'Offline mode active — searching local MFDL database';
          addLog('info', res?.error || offlineMsg);
          onNotifyToast?.({
            uniqueID: 'device-catalog-sync',
            type: 'info',
            body: offlineMsg,
            autoHideDuration: 4000
          });
        }
      }
    } catch (err) {
      addLog('error', `Catalog sync failed: ${err.message}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const activeDetails = selectedDevice || items[0] || null;
  const activeMissingDriverIds = useMemo(() => {
    if (!activeDetails?.recommendedDrivers) return [];
    return activeDetails.recommendedDrivers
      .filter(d => !isPackageInstalled(d.id, d.dashboardKey))
      .map(d => d.id);
  }, [activeDetails, packageStates]);

  const handleInstallPackages = (ids) => {
    if (!ids || ids.length === 0 || isInstalling) return;
    haptic.tick();
    onInstallDrivers?.(ids);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-transparent overflow-hidden no-drag-region select-none">
      {/* FLOATING LIQUID GLASS SEARCH & FILTER ISLAND */}
      <div className="shrink-0 pt-3 px-6 z-20">
        <div className="max-w-5xl mx-auto rounded-2xl dh-glass-chrome dh-floating-panel border px-5 py-4 transition-colors flex flex-col gap-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                  {t('explorer.title', 'Device Explorer')}
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-white dark:bg-[#19191b] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.08] dark:border-white/[0.08]">
                  {(stats.totalDevices || 17074).toLocaleString()} {t('explorer.models', 'models')} · {stats.totalBrands || 153} {t('explorer.brands', 'brands')}
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1 font-normal">
                {t('explorer.subtitle', 'Instant offline chipset & model lookup with GitHub and MFDL online catalog sync')}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <div className="h-8 px-2.5 rounded-lg bg-white/90 dark:bg-[#19191b]/90 border border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2 text-[11px] text-neutral-600 dark:text-[#a1a1a6]">
                <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', stats.lastSyncedAt ? 'bg-emerald-500' : 'bg-emerald-500/75')} />
                <span className="truncate">{formatSyncTime(stats.lastSyncedAt)}</span>
              </div>

              <CleanTooltip content="Check GitHub & MFDL feed for newly added smartphones" placement="below">
                <Button
                  variant="secondary"
                  size="md"
                  isDisabled={isSyncing}
                  onClick={handleSyncCatalog}
                  label={isSyncing ? t('explorer.syncing', 'Syncing') : t('explorer.syncBtn', 'Sync catalog')}
                  icon={<RefreshCw className={cn('w-3.5 h-3.5', isSyncing && 'animate-spin text-emerald-600 dark:text-emerald-400')} />}
                  className="px-3 rounded-lg text-xs"
                />
              </CleanTooltip>
            </div>
          </div>

          {/* Search Input + Brand Dropdown + SoC Segmented Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-3.5 h-3.5 text-neutral-400 dark:text-[#85858b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setLimit(60);
                  setQuery(e.target.value);
                }}
                placeholder={t('explorer.searchPlaceholder', 'Search phone, model code (SM-A276E, 26067PC09G), or SoC...')}
                className="w-full h-9 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] focus:border-emerald-600/60 dark:focus:border-emerald-500/60 rounded-lg pl-9 pr-8 text-xs text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 dark:placeholder:text-[#85858b] focus:outline-none transition-colors"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="w-5 h-5 rounded-md flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-[#ededed] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="relative shrink-0">
              <select
                value={brandFilter}
                onChange={(e) => {
                  setLimit(60);
                  setBrandFilter(e.target.value);
                }}
                className="appearance-none h-9 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-neutral-800 dark:text-[#ededed] text-xs font-medium rounded-lg pl-3 pr-8 focus:outline-none focus:border-emerald-600/60 cursor-pointer max-w-[165px] truncate"
              >
                <option value="all">All brands ({stats.totalBrands || 153})</option>
                {(stats.brands || []).map(b => (
                  <option key={b.slug} value={b.slug}>
                    {b.name} ({b.count})
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-neutral-400 dark:text-[#85858b] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <SegmentedControl
              label="Filter by SoC vendor"
              value={vendorFilter}
              onChange={(val) => {
                haptic.tick();
                setLimit(60);
                setVendorFilter(val);
              }}
              size="sm"
              className="shrink-0"
            >
              {[
                { id: 'all', label: 'All' },
                { id: 'qualcomm', label: 'Snapdragon' },
                { id: 'mediatek', label: 'MediaTek' },
                { id: 'unisoc', label: 'Unisoc' },
                { id: 'samsung', label: 'Exynos' },
                { id: 'google', label: 'Tensor' }
              ].map(v => (
                <SegmentedControlItem key={v.id} value={v.id} label={v.label} />
              ))}
            </SegmentedControl>
          </div>
        </div>
      </div>

      {/* MAIN SPLIT CATALOG + DEVICE INSPECTOR BOXES (Scroll cleanly inside own rounded containers) */}
      <div className="flex-1 min-h-0 px-6 pt-3 pb-3 flex flex-col">
        <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 grid grid-cols-12 gap-3.5">
          {/* LEFT CATALOG RESULTS BOX */}
          <div className="col-span-12 lg:col-span-7 h-full min-h-0 flex flex-col rounded-2xl dh-glass-chrome dh-floating-panel border overflow-hidden transition-colors">
            <div className="shrink-0 px-4 py-2.5 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-500 dark:text-[#85858b] font-mono tabular-nums">
              <span>
                {isLoading && items.length === 0
                  ? 'Searching catalog...'
                  : `${totalMatches.toLocaleString()} matching ${totalMatches === 1 ? 'device' : 'devices'}`}
              </span>
              {stats.syncedDevicesCount > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400">
                  +{stats.syncedDevicesCount.toLocaleString()} synced online
                </span>
              )}
            </div>

            <div ref={listScrollRef} className="flex-1 min-h-0 overflow-y-auto p-3 custom-scrollbar-slim">
            <div data-scroll-spring className="flex flex-col gap-2">

              {items.length === 0 && !isLoading ? (
                <motion.div
                  key="explorer-empty"
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: DROPLET_SPRING }}
                  className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-10 text-center flex flex-col items-center gap-2"
                >
                  <AlertCircle className="w-6 h-6 text-neutral-400 dark:text-[#85858b]" />
                  <h4 className="text-sm font-medium text-neutral-800 dark:text-[#ededed]">
                    No smartphone models match this filter
                  </h4>
                  <p className="text-xs text-neutral-500 dark:text-[#85858b] max-w-xs">
                    Try another model code, brand, or chipset keyword — or sync online catalog for recent releases.
                  </p>
                </motion.div>
              ) : (
                items.map((item) => {
                  const visual = getVendorVisual(item.chipVendor);
                  const VendorIcon = visual.Icon;
                  const isSelected = activeDetails?.id === item.id;
                  const missingCount = (item.recommendedDrivers || []).filter(
                    d => !isPackageInstalled(d.id, d.dashboardKey)
                  ).length;

                  return (
                    <FluidScrollCard
                      as="button"
                      key={item.id}
                      type="button"
                      data-icon-trigger
                      onClick={() => {
                        haptic.tick();
                        setSelectedDevice(item);
                      }}
                      className={cn(
                        'dh-scroll-card w-full text-left bg-white dark:bg-[#19191b] border rounded-xl px-4 py-3 flex items-center justify-between gap-3 transition-colors duration-150 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.04)] active:scale-[0.995]',
                        isSelected
                          ? 'border-emerald-600/60 dark:border-emerald-500/60 bg-emerald-500/[0.03] dark:bg-emerald-500/[0.05]'
                          : 'border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.16] dark:hover:border-white/[0.16]'
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className={cn('w-9 h-9 rounded-lg border flex items-center justify-center shrink-0', visual.iconBg)}>
                          <VendorIcon className="w-4 h-4 stroke-[1.75]" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13.5px] font-medium text-neutral-900 dark:text-[#ededed] truncate">
                              {item.marketingName}
                            </span>
                            {item.modelNumber && (
                              <span className="px-1.5 py-0.5 rounded text-[10.5px] font-mono tabular-nums bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                                {item.modelNumber}
                              </span>
                            )}
                            {item.releaseYear && (
                              <span className="px-1.5 py-0.5 rounded text-[10.5px] font-mono tabular-nums bg-[#f4f4f5] dark:bg-[#232325] text-neutral-500 dark:text-[#85858b] border border-black/[0.06] dark:border-white/[0.06]">
                                {item.releaseYear}
                              </span>
                            )}
                            {item.source === 'cloud' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                                Online sync
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-0.5 truncate">
                            {item.chipset || 'Android Hardware'}
                            {item.chipCode ? <span className="font-mono opacity-75"> ({item.chipCode})</span> : null}
                          </p>
                        </div>
                      </div>

                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 whitespace-nowrap',
                          missingCount === 0
                            ? 'bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 border-emerald-600/20'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                        )}
                      >
                        {missingCount === 0 ? 'Ready' : `${missingCount} missing`}
                      </span>
                    </FluidScrollCard>
                  );
                })
              )}

            {hasMore && (
              <div className="pt-2 flex justify-center">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setLimit(prev => prev + 60)}
                  label={`Show more (${(totalMatches - items.length).toLocaleString()} remaining)`}
                  className="px-4 rounded-lg text-xs"
                />
              </div>
            )}
            </div>
            </div>
          </div>

          {/* RIGHT DEVICE DETAIL & DRIVER INSPECTOR BOX */}
          <div className="col-span-12 lg:col-span-5 h-full min-h-0 rounded-2xl dh-glass-chrome dh-floating-panel border overflow-y-auto custom-scrollbar-slim p-5 flex flex-col gap-4 transition-colors">
            {activeDetails ? (
              <div data-scroll-spring className="flex flex-col gap-4 min-w-0">
                {(() => {
                  const visual = getVendorVisual(activeDetails.chipVendor);
                  const HeaderIcon = visual.Icon;
                  return (
                    <div className="flex items-start gap-3">
                      <div className={cn('w-11 h-11 rounded-xl border flex items-center justify-center shrink-0', visual.iconBg)}>
                        <HeaderIcon className="w-5 h-5 stroke-[1.75]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-base font-semibold text-neutral-900 dark:text-[#ededed] leading-snug">
                          {activeDetails.marketingName}
                        </h3>
                        <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-0.5">
                          {activeDetails.brand}
                          {activeDetails.releaseYear ? ` · Released ${activeDetails.releaseYear}` : ''}
                        </p>
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[10.5px] text-neutral-500 dark:text-[#85858b] block">Processor / SoC</span>
                    <span className="text-xs font-medium text-neutral-900 dark:text-[#ededed] mt-0.5 block leading-snug break-words" title={activeDetails.chipset}>
                      {activeDetails.chipset || 'Unknown'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[10.5px] text-neutral-500 dark:text-[#85858b] block">Hardware Code</span>
                    <span className="text-xs font-mono font-medium text-neutral-900 dark:text-[#ededed] mt-0.5 block truncate">
                      {activeDetails.chipCode || 'N/A'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[10.5px] text-neutral-500 dark:text-[#85858b] block">Model Code</span>
                    <span className="text-xs font-mono font-medium text-neutral-900 dark:text-[#ededed] mt-0.5 block truncate">
                      {activeDetails.modelNumber || 'Generic'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
                    <span className="text-[10.5px] text-neutral-500 dark:text-[#85858b] block">Catalog Source</span>
                    <span className="text-xs font-medium text-neutral-900 dark:text-[#ededed] mt-0.5 block truncate">
                      {activeDetails.source === 'cloud' ? 'Online Cloud Sync' : 'Offline MFDL DB'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b]">
                      Required Windows Drivers
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigateToMonitor?.()}
                      className="text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Open Device Monitor
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    {(activeDetails.recommendedDrivers || []).map(drv => {
                      const installed = isPackageInstalled(drv.id, drv.dashboardKey);
                      return (
                        <FluidScrollCard
                          key={drv.id}
                          className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed] leading-snug break-words">
                              {drv.name}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-[#85858b] truncate">
                              {drv.mode}
                            </div>
                          </div>

                          {installed ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 border border-emerald-600/20 shrink-0">
                              <Check className="w-3 h-3" strokeWidth={2.5} />
                              <span>Installed</span>
                            </span>
                          ) : (
                            <Button
                              variant="primary"
                              size="sm"
                              isDisabled={isInstalling}
                              onClick={() => handleInstallPackages([drv.id])}
                              label={isInstalling ? 'Working' : 'Install'}
                              icon={isInstalling ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                              className="px-2.5 rounded-md text-[11px] shrink-0"
                            />
                          )}
                        </FluidScrollCard>
                      );
                    })}
                  </div>
                </div>

                {activeMissingDriverIds.length > 0 && (
                  <Button
                    variant="primary"
                    size="lg"
                    width="100%"
                    isDisabled={isInstalling}
                    onClick={() => handleInstallPackages(activeMissingDriverIds)}
                    label={isInstalling ? 'Installing drivers' : `Install missing for device (${activeMissingDriverIds.length})`}
                    icon={isInstalling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    className="rounded-lg text-xs"
                  />
                )}

                <div className="pt-2.5 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2 text-[11px] text-neutral-400 dark:text-[#85858b]">
                  <span>Offline DB + GitHub &amp; MFDL sync</span>
                  <button
                    type="button"
                    onClick={() => window.electronAPI?.openExternalUrl?.('https://www.mfdl.io/')}
                    className="inline-flex items-center gap-1 hover:text-neutral-700 dark:hover:text-[#ededed] transition-colors cursor-pointer"
                  >
                    <span>Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
});
