import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { 
  Terminal, 
  ArrowDownToLine, 
  Cpu, 
  Database,
  RefreshCw, 
  ShieldCheck, 
  ShieldHeart,
  Smartphone,
  Laptop,
  FolderOpen
} from 'pulsoicon-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './CleanTooltip';
import { FluidDialog, FluidDropletItem, FluidScrollCard, FluidSiblingItem } from './FluidMotion';
import { AdaptiveButton } from './clear-glass';
import { DROPLET_SPRING, GLASS_EXIT, getCoupledDisplacementTransition } from '../utils/fluidMotion';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { useLanguage } from '../utils/i18n.jsx';

const LazyEmergencyRescueModal = lazy(() =>
  import('./EmergencyRescueModal').then((m) => ({ default: m.EmergencyRescueModal }))
);

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const DeviceMonitorPage = React.memo(function DeviceMonitorPage({
  deviceStatus,
  onRefresh,
  onNavigateToDrivers,
  onOpenPhoneStorage,
  onRebootBootloader,
  onRebootRecovery,
  onRebootSystem,
  onOpenShell,
  onNotifyToast,
  addLog,
  activityLogs = [],
  isRefreshing = false,
  isActive = false
}) {
  const { t } = useLanguage();
  const [showUsbGuide, setShowUsbGuide] = useState(false);
  const [rescueModalOpen, setRescueModalOpen] = useState(false);
  const pageScrollRef = useRef(null);

  useEffect(() => {
    resetScrollContainerImmediate(pageScrollRef.current);
    if (!isActive) {
      setShowUsbGuide(false);
    }
  }, [isActive]);
  const isConnected = deviceStatus?.connected;
  const hasError = Boolean(deviceStatus?.driverError);

  const isAdb = Boolean(deviceStatus?.adb);
  const isAdbUnauthorized = Boolean(deviceStatus?.adbUnauthorized);
  const isAdbOffline = Boolean(deviceStatus?.adbOffline) && !isAdb;
  const isFastboot = Boolean(deviceStatus?.fastboot);
  const isMtk = Boolean(deviceStatus?.mtk);
  const isQualcomm = Boolean(deviceStatus?.qualcomm);
  const isMtp = Boolean(deviceStatus?.mtp) && !isAdb && !isAdbOffline && !isFastboot && !isMtk && !isQualcomm;

  const rawSpeed = deviceStatus?.usbSpeed || 'USB 3.0';
  const isUsb3 = /3\.|superspeed/i.test(rawSpeed);

  // Real Storage parsing (object from PowerShell or string)
  const storageObj = typeof deviceStatus?.storage === 'object' && deviceStatus?.storage !== null ? deviceStatus.storage : null;
  const storageTotal = storageObj?.total || (typeof deviceStatus?.storage === 'string' && deviceStatus.storage !== 'Internal Storage' ? deviceStatus.storage : null);
  const storageFree = storageObj?.free || null;
  const storagePct = storageObj?.percent ? parseInt(storageObj.percent) : 0;

  // Authentic Battery display: Real percentage when ADB available, honest fallback otherwise (never fake %)
  const getBatteryLabel = () => {
    if (typeof deviceStatus?.battery === 'string' && deviceStatus.battery && deviceStatus.battery !== 'USB Powered' && deviceStatus.battery !== 'Charging') {
      return deviceStatus.battery;
    }
    if (typeof deviceStatus?.battery === 'object' && deviceStatus?.battery !== null) {
      if (deviceStatus.battery.level) {
        return `${deviceStatus.battery.level} • ${deviceStatus.battery.status || 'Charging'}`.trim();
      }
      return deviceStatus.battery.status || 'Charging';
    }
    if (isAdbUnauthorized) return 'USB Powered (Authorize USB)';
    if (isAdbOffline) return 'USB Powered (ADB Offline)';
    if (isMtp) return 'USB 5V Charging';
    return isAdb ? 'Reading battery...' : 'Host USB Powered';
  };

  const getBatteryPercent = () => {
    let val = null;
    if (typeof deviceStatus?.battery === 'string') val = deviceStatus.battery;
    else if (typeof deviceStatus?.battery === 'object' && deviceStatus?.battery !== null) {
      val = deviceStatus.battery.level;
    }
    const num = parseInt(val);
    return !isNaN(num) && num > 0 ? num : null;
  };

  const getStorageDisplay = () => {
    if (typeof deviceStatus?.storage === 'string' && deviceStatus.storage !== 'Internal Storage') return deviceStatus.storage;
    if (storageTotal) return `${storageTotal} Internal`;
    if (isAdbUnauthorized) return 'Protected (Tap Allow)';
    if (isAdbOffline) return 'ADB Offline / Protected';
    if (isAdb) return 'Reading storage...';
    return 'Protected (MTP / USB)';
  };


  return (
    <div ref={pageScrollRef} className="flex-1 flex flex-col h-full bg-transparent relative overflow-y-auto overflow-x-hidden no-drag-region p-6 pt-5 select-none min-w-0">
      <div data-scroll-spring className="max-w-6xl w-full mx-auto flex flex-col gap-5 min-w-0">
        
        {/* TOP HEADER */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
              {t('monitor.title')}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1">
              {t('monitor.subtitle')}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Status Pill Badge */}
            {isConnected ? (
              <div className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>{t('monitor.deviceConnected')}</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-normal bg-[#f4f4f5] dark:bg-[#19191b] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.08] dark:border-white/[0.08]">
                <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-65" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
                </span>
                <span>{t('dashboard.status.scanning')}</span>
              </div>
            )}

            {/* Emergency & Broken-Display Rescue Button */}
            <CleanTooltip content="Broken display X-Ray, USB OTG mouse, remote unlock & backup" placement="below">
              <AdaptiveButton
                variant="secondary"
                size="md"
                onClick={() => setRescueModalOpen(true)}
                label="Emergency Rescue"
                icon={<ShieldHeart className="w-3.5 h-3.5 stroke-[1.75] text-emerald-600 dark:text-emerald-400" />}
                className="h-9 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
              />
            </CleanTooltip>

            {/* Refresh Button */}
            <CleanTooltip content="Refresh live hardware and driver status" placement="below">
              <AdaptiveButton
                variant="secondary"
                size="md"
                disabled={isRefreshing}
                onClick={onRefresh}
                label={t('monitor.refresh')}
                icon={<RefreshCw className={cn("w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#85858b]", isRefreshing && "animate-spin")} />}
                className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
              />
            </CleanTooltip>
          </div>
        </div>

        {/* MAIN 2-COLUMN GRID */}
        <div className="grid grid-cols-12 gap-5 items-start w-full min-w-0">
          
          {/* LEFT COLUMN: HERO DEVICE SHOWCASE & CONTROLS (Cols 1-7) */}
          <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-7 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col justify-between min-h-[480px] min-w-0 transition-colors overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={isConnected ? 'connected' : 'disconnected'}
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  transition: {
                    y: DROPLET_SPRING,
                    scale: DROPLET_SPRING,
                    opacity: { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                  }
                }}
                exit={{
                  opacity: 0,
                  y: -8,
                  scale: 0.97,
                  transition: GLASS_EXIT
                }}
                className="flex-1 flex flex-col min-w-0"
              >
            {!isConnected ? (
              /* DISCONNECTED HERO STATE */
              <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
                
                {/* Device Centerpiece (Animated Phone + USB Plug Readiness) */}
                <div className="relative w-44 h-44 flex items-center justify-center mb-6">
                  <svg viewBox="0 0 200 200" className="w-full h-full absolute inset-0 pointer-events-none">
                    {/* Symmetrical Guide Rings */}
                    <circle cx="100" cy="100" r="76" fill="none" stroke="#F4F4F5" className="stroke-neutral-100 dark:stroke-[#232325]" strokeWidth="1.5" />
                    <circle cx="100" cy="100" r="56" fill="rgba(16, 185, 129, 0.03)" stroke="#10B981" strokeOpacity="0.25" strokeWidth="1.2" strokeDasharray="4 4" />

                    {/* Expanding Radar Signal Ring */}
                    <circle cx="100" cy="100" r="76" fill="none" stroke="#10B981" strokeWidth="1" className="dh-svg-radar" />
                  </svg>

                  <svg viewBox="0 0 200 200" className="w-full h-full relative z-10 dh-html-float-phone">
                    {/* Phone + Cable Group */}
                    <g>

                      <rect x="84.5" y="66" width="31" height="52" rx="6.5" fill="#FFFFFF" className="fill-white dark:fill-[#232325]" stroke="#10B981" strokeWidth="1.6" />
                      <rect x="87.5" y="69" width="25" height="46" rx="4.5" fill="#FAFAFA" className="fill-neutral-50 dark:fill-[#141415] stroke-neutral-200 dark:stroke-white/[0.08]" stroke="#E4E4E7" strokeWidth="0.8" />
                      <rect x="94.5" y="67.8" width="11" height="1.4" rx="0.7" fill="#A1A1AA" />

                      <g className="dh-svg-soft-pulse">
                        <line x1="100" y1="81" x2="100" y2="97" stroke="#10B981" strokeWidth="1.4" strokeLinecap="round" />
                        <path d="M 97.5 83.5 L 100 80 L 102.5 83.5 Z" fill="#10B981" />
                        <path d="M 100 89.5 L 95.5 86 L 95.5 83" fill="none" stroke="#10B981" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
                        <rect x="94.2" y="81.8" width="2.6" height="2.6" rx="0.4" fill="#10B981" />
                        <path d="M 100 91.5 L 104.5 88 L 104.5 85" fill="none" stroke="#10B981" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="104.5" cy="84" r="1.3" fill="#10B981" />
                        <circle cx="100" cy="98" r="1.6" fill="#10B981" />
                      </g>

                      <rect x="94.5" y="110.5" width="11" height="0.8" rx="0.4" fill="#E4E4E7" className="fill-neutral-200 dark:fill-white/10" />
                      <rect x="96" y="116.8" width="8" height="1.2" rx="0.6" fill="#E4E4E7" className="fill-neutral-200 dark:fill-white/10" />

                      {/* Connecting USB-C Plug */}
                      <g>
                        <line x1="100" y1="119" x2="100" y2="128" stroke="#10B981" strokeWidth="1.4" strokeDasharray="2 2" />
                        <rect x="96.8" y="128" width="6.4" height="6.5" rx="1.4" fill="#FFFFFF" className="fill-white dark:fill-[#232325]" stroke="#10B981" strokeWidth="1.1" />
                        <line x1="98.5" y1="130.5" x2="101.5" y2="130.5" stroke="#10B981" strokeWidth="0.8" />
                        <line x1="100" y1="134.5" x2="100" y2="140" stroke="#A1A1AA" strokeWidth="1.6" strokeLinecap="round" />
                      </g>
                    </g>
                  </svg>
                </div>

                <h3 className="text-xl font-semibold text-neutral-900 dark:text-[#ededed] tracking-tight mb-2">
                  {t('monitor.noDeviceTitle')}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] max-w-md leading-relaxed mb-6">
                  {t('monitor.noDeviceSubtitle')}
                </p>

                {/* 3 Troubleshooting Hints */}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span className="bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] text-xs font-normal px-3 py-1.5 rounded-lg border border-black/[0.06] dark:border-white/[0.06]">
                    Use a data cable
                  </span>
                  <span className="bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] text-xs font-normal px-3 py-1.5 rounded-lg border border-black/[0.06] dark:border-white/[0.06]">
                    Try another USB port
                  </span>
                  <span className="bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] text-xs font-normal px-3 py-1.5 rounded-lg border border-black/[0.06] dark:border-white/[0.06]">
                    Unlock the screen
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setRescueModalOpen(true)}
                  className="mt-5 h-8 px-3.5 rounded-lg bg-emerald-600/10 hover:bg-emerald-600/15 border border-emerald-600/25 text-xs font-medium text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ShieldHeart className="w-3.5 h-3.5" />
                  <span>Broken Screen / Dead-Phone Rescue</span>
                </button>

              </div>
            ) : (
              /* CONNECTED HERO STATE */
              <div className="flex flex-col gap-4 flex-1 justify-between">
                
                {/* Top Section: Connected Device Identity */}
                <div className="flex items-center gap-5">
                  <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                    <svg viewBox="0 0 160 160" className="w-full h-full relative z-10">
                      <circle 
                        cx="80" 
                        cy="80" 
                        r="60" 
                        fill="none" 
                        stroke={hasError ? "#F59E0B" : "#10B981"} 
                        strokeWidth="1" 
                        strokeDasharray="3 3" 
                        opacity="0.35"
                      />

                      <circle 
                        cx="80" 
                        cy="80" 
                        r="50" 
                        fill={hasError ? "rgba(245, 158, 11, 0.06)" : "rgba(16, 185, 129, 0.06)"} 
                        stroke={hasError ? "rgba(245, 158, 11, 0.2)" : "rgba(16, 185, 129, 0.2)"}
                        strokeWidth="1" 
                      />

                      <g>
                        <rect x="63.8" y="58" width="1.2" height="9" rx="0.6" fill={hasError ? "#F59E0B" : "#10B981"} />
                        <rect x="95" y="60" width="1.2" height="6" rx="0.6" fill={hasError ? "#F59E0B" : "#10B981"} />

                        <rect 
                          x="65" 
                          y="50" 
                          width="30" 
                          height="60" 
                          rx="5.5" 
                          fill="#FFFFFF" 
                          className="fill-white dark:fill-[#232325]"
                          stroke={hasError ? "#F59E0B" : "#10B981"} 
                          strokeWidth="1.5" 
                        />

                        <rect 
                          x="67.5" 
                          y="52.5" 
                          width="25" 
                          height="55" 
                          rx="4" 
                          fill={hasError ? "#FFFBEB" : "#FAFAFA"} 
                          className={hasError ? "fill-amber-50 dark:fill-amber-950/50 stroke-amber-200 dark:stroke-amber-800/60" : "fill-neutral-50 dark:fill-[#141415] stroke-neutral-200 dark:stroke-white/[0.08]"}
                          strokeWidth="0.8" 
                        />

                        <rect x="75.5" y="51.5" width="9" height="1" rx="0.5" fill="#A1A1AA" />
                        <circle cx="73" cy="52" r="0.5" fill="#A1A1AA" />

                        <circle 
                          cx="80" 
                          cy="74" 
                          r="11" 
                          fill={hasError ? "#F59E0B" : "#10B981"} 
                          className="dh-svg-badge-aura"
                        />

                        <circle 
                          cx="80" 
                          cy="74" 
                          r="8" 
                          fill={hasError ? "#F59E0B" : "#10B981"} 
                        />

                        {hasError ? (
                          <g>
                            <line x1="80" y1="71" x2="80" y2="74.5" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
                            <circle cx="80" cy="76.8" r="0.7" fill="#FFFFFF" />
                          </g>
                        ) : (
                          <path 
                            d="M 76.5 74 L 79 76.5 L 83.5 71.5" 
                            fill="none" 
                            stroke="#FFFFFF" 
                            strokeWidth="1.6" 
                            strokeLinecap="round" 
                            strokeLinejoin="round" 
                          />
                        )}

                        <rect x="74" y="102" width="12" height="0.8" rx="0.4" fill="#D4D4D8" className="fill-neutral-300 dark:fill-white/10" />
                        <rect x="76.5" y="109.2" width="7" height="1" rx="0.5" fill="#E4E4E7" className="fill-neutral-200 dark:fill-white/10" />

                        <circle cx="80" cy="110" r="1.1" fill={hasError ? "#FBBF24" : "#34D399"} />
                        <rect 
                          x="77" 
                          y="110" 
                          width="6" 
                          height="5.5" 
                          rx="1.2" 
                          fill="#FFFFFF" 
                          className="fill-white dark:fill-[#232325]"
                          stroke={hasError ? "#F59E0B" : "#10B981"} 
                          strokeWidth="1.1" 
                        />
                        <line x1="78.5" y1="112.8" x2="81.5" y2="112.8" stroke={hasError ? "#F59E0B" : "#10B981"} strokeWidth="0.7" />
                        <rect x="78.2" y="115.5" width="3.6" height="1.8" rx="0.5" fill="#E4E4E7" stroke="#D4D4D8" strokeWidth="0.5" />

                        <line 
                          x1="80" 
                          y1="117.3" 
                          x2="80" 
                          y2="125" 
                          stroke={hasError ? "#F59E0B" : "#10B981"} 
                          strokeWidth="1.8" 
                          strokeLinecap="round" 
                        />
                        <line 
                          x1="80" 
                          y1="117.3" 
                          x2="80" 
                          y2="125" 
                          stroke="#FFFFFF" 
                          strokeWidth="1" 
                          strokeDasharray="1.8 2.5" 
                          strokeLinecap="round"
                          className="dh-svg-soft-pulse"
                        />
                      </g>
                    </svg>
                  </div>

                  {/* Device Info & Status Badges */}
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-normal text-neutral-500 dark:text-[#85858b] mb-0.5">
                      Connected device
                    </span>
                    <h3 className="text-xl font-semibold text-neutral-900 dark:text-[#ededed] tracking-tight truncate leading-tight mb-1">
                      {deviceStatus?.model || 'Android Phone'}
                    </h3>
                    <p className="text-xs font-mono text-neutral-500 dark:text-[#a1a1a6] mb-3 truncate">
                      {deviceStatus?.rawModel && deviceStatus.rawModel !== deviceStatus.model ? `${deviceStatus.rawModel} · ` : ''}
                      {deviceStatus?.serial ? `Serial ${deviceStatus.serial}` : (deviceStatus?.mode || 'USB Mode')}
                    </p>

                    {/* Mode & Health Pills */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={cn(
                        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border",
                        isAdbOffline
                          ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                          : "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border-emerald-600/20"
                      )}>
                        <span className={cn("w-1.5 h-1.5 rounded-full", isAdbOffline ? "bg-amber-500" : "bg-emerald-500")} />
                        {deviceStatus?.adb ? 'ADB mode' : isAdbUnauthorized ? 'Authorize USB' : isAdbOffline ? 'ADB offline' : deviceStatus?.fastboot ? 'Fastboot mode' : deviceStatus?.mtk ? 'MTK BROM mode' : deviceStatus?.qualcomm ? 'Qualcomm EDL mode' : 'MTP mode'}
                      </span>

                      {deviceStatus?.chipset && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                          <Cpu className="w-3 h-3 text-neutral-500 dark:text-[#85858b]" />
                          <span>{deviceStatus.chipset}</span>
                          {deviceStatus.chipCode && <span className="opacity-70 text-[10px] font-mono">({deviceStatus.chipCode})</span>}
                        </span>
                      )}

                      {deviceStatus?.releaseYear && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06]">
                          {deviceStatus.releaseYear}
                        </span>
                      )}

                      <span className={cn(
                        "inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border",
                        deviceStatus?.driverError
                          ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                          : "bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] border-black/[0.06] dark:border-white/[0.06]"
                      )}>
                        {deviceStatus?.driverError ? 'Driver missing' : 'Driver OK'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* KINETIC HARDWARE DATA-BUS (Hero Moment) */}
                <div className="w-full overflow-hidden bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-3 transition-colors">
                  <div className="flex items-center justify-between gap-2 mb-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <div className="w-6 h-6 rounded-md bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-neutral-600 dark:text-[#a1a1a6] shrink-0">
                        <Laptop className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-[11px] font-medium text-neutral-800 dark:text-[#ededed] leading-none truncate">
                          Host PC
                        </span>
                        <span className="text-[10px] font-mono text-neutral-400 dark:text-[#85858b] leading-tight truncate">
                          USB Root Hub
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-md bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] shrink-0 max-w-[46%]">
                      <span className={cn(
                        "w-1.5 h-1.5 rounded-full shrink-0",
                        hasError ? "bg-amber-500" : isFastboot ? "bg-amber-500" : isAdbOffline ? "bg-amber-500" : "bg-emerald-500"
                      )} />
                      <span className="text-[10.5px] sm:text-[11px] font-medium text-neutral-700 dark:text-[#ededed] tabular-nums truncate">
                        {hasError 
                          ? "Link blocked · Driver missing" 
                          : isFastboot 
                          ? "Fastboot 2.0 · Bootloader Bus" 
                          : isAdb 
                          ? `USB ${isUsb3 ? '3.0' : '2.0'} · ADB Tunnel` 
                          : isAdbUnauthorized
                          ? `USB ${isUsb3 ? '3.0' : '2.0'} · RSA Auth Pending`
                          : isAdbOffline
                          ? `USB ${isUsb3 ? '3.0' : '2.0'} · ADB Offline`
                          : `USB ${isUsb3 ? '3.0 (5 Gbps)' : '2.0 (480 Mbps)'} · MTP`}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 min-w-0 flex-1">
                      <div className="flex flex-col items-end min-w-0">
                        <span className="text-[11px] font-medium text-neutral-800 dark:text-[#ededed] leading-none truncate max-w-full" title={deviceStatus?.model || 'Device'}>
                          {deviceStatus?.model || 'Device'}
                        </span>
                        <span className={cn(
                          "text-[10px] font-mono leading-tight truncate",
                          hasError || isAdbOffline ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"
                        )}>
                          {hasError ? "Link blocked" : isAdbUnauthorized ? "Auth pending" : "Active bus"}
                        </span>
                      </div>
                      <div className={cn(
                        "w-6 h-6 rounded-md border flex items-center justify-center shrink-0",
                        hasError || isAdbOffline
                          ? "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400" 
                          : "bg-emerald-600/10 border-emerald-600/25 text-emerald-600 dark:text-emerald-400"
                      )}>
                        <Smartphone className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  </div>

                  {/* Physical Fiber Laser Rail (SVG) */}
                  <div className="relative w-full h-3 flex items-center mt-1">
                    <svg className="w-full h-3 overflow-visible" preserveAspectRatio="none" viewBox="0 0 400 12">
                      <defs>
                        <linearGradient id="busGradientNormal" x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor="#94A3B8" stopOpacity="0.4" />
                          <stop offset="15%" stopColor={isFastboot ? "#F59E0B" : "#10B981"} stopOpacity="0.8" />
                          <stop offset="85%" stopColor={isFastboot ? "#F59E0B" : "#10B981"} stopOpacity="0.8" />
                          <stop offset="100%" stopColor="#94A3B8" stopOpacity="0.4" />
                        </linearGradient>

                        <linearGradient id="busGradientError" x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor="#94A3B8" />
                          <stop offset="45%" stopColor="#F59E0B" />
                          <stop offset="55%" stopColor="#EF4444" />
                          <stop offset="100%" stopColor="#94A3B8" />
                        </linearGradient>

                        <filter id="busGlow" x="-20%" y="-20%" width="140%" height="140%">
                          <feGaussianBlur stdDeviation="1" result="blur" />
                          <feComposite in="SourceGraphic" in2="blur" operator="over" />
                        </filter>
                      </defs>

                      {/* Base Physical Bus Track */}
                      <line
                        x1="8"
                        y1="6"
                        x2="392"
                        y2="6"
                        stroke="#E2E8F0"
                        className="stroke-slate-200 dark:stroke-slate-700"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />

                      {hasError ? (
                        /* Broken / Warning Interrupted Trace */
                        <g>
                          <line
                            x1="8"
                            y1="6"
                            x2="180"
                            y2="6"
                            stroke="url(#busGradientError)"
                            strokeWidth="2"
                            strokeDasharray="4 3"
                            strokeLinecap="round"
                          />
                          <circle cx="190" cy="6" r="3" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1">
                            <animate attributeName="opacity" values="1; 0.25; 1" dur="0.8s" repeatCount="indefinite" />
                          </circle>
                          <line
                            x1="200"
                            y1="6"
                            x2="392"
                            y2="6"
                            stroke="url(#busGradientError)"
                            strokeWidth="2"
                            strokeDasharray="4 3"
                            strokeLinecap="round"
                          />
                        </g>
                      ) : (
                        /* High-Tech Laser Photon Rail (Right to Left Kinetic Telemetry Stream: 392 -> 8) */
                        <g>
                          {/* Active Bus Underlay (Subtle in light, sleek in dark) */}
                          <line
                            x1="8"
                            y1="6"
                            x2="392"
                            y2="6"
                            stroke={isFastboot ? "#FDE68A" : "#A7F3D0"}
                            className={isFastboot ? "stroke-amber-300 dark:stroke-amber-950/50" : "stroke-emerald-200 dark:stroke-emerald-950/50"}
                            strokeWidth="2"
                            strokeOpacity="0.45"
                            strokeLinecap="round"
                          />

                          {/* Dynamic Moving Laser Pulse Stream (Right to Left: 392 -> 8) */}
                          <line
                            x1="392"
                            y1="6"
                            x2="8"
                            y2="6"
                            stroke={isFastboot ? "#F59E0B" : "#10B981"}
                            className={isFastboot ? "stroke-amber-500 dark:stroke-amber-400" : "stroke-emerald-500 dark:stroke-emerald-400"}
                            strokeWidth="2.4"
                            strokeDasharray="14 18"
                            strokeLinecap="round"
                            filter="url(#busGlow)"
                          >
                            <animate
                              attributeName="strokeDashoffset"
                              values="0; -64"
                              dur={isUsb3 ? "0.9s" : "1.5s"}
                              repeatCount="indefinite"
                            />
                          </line>

                          {/* Primary High-Intensity Photon Bead (Right to Left: 392 -> 8) */}
                          <circle cy="6" r="2.8" fill="#FFFFFF" stroke={isFastboot ? "#D97706" : "#059669"} strokeWidth="1.2" filter="url(#busGlow)">
                            <animate
                              attributeName="cx"
                              values="392; 8"
                              dur={isUsb3 ? "1.2s" : "2.0s"}
                              repeatCount="indefinite"
                            />
                          </circle>

                          {/* Secondary Trailing Energy Particle (Right to Left: 392 -> 8) */}
                          <circle cy="6" r="1.8" fill={isFastboot ? "#FDE68A" : "#6EE7B7"}>
                            <animate
                              attributeName="cx"
                              values="392; 8"
                              dur={isUsb3 ? "1.2s" : "2.0s"}
                              begin="0.6s"
                              repeatCount="indefinite"
                            />
                          </circle>
                        </g>
                      )}

                      {/* Terminal End Connector Pins */}
                      <circle cx="8" cy="6" r="2.5" fill="#64748B" />
                      <circle cx="392" cy="6" r="2.5" fill={hasError ? "#F59E0B" : isFastboot ? "#F59E0B" : "#10B981"} />
                    </svg>
                  </div>
                </div>

                {/* Middle Section: Specs Grid (6 Cards, responsive 2 cols on compact / 3 cols on wide) */}
                <div className="grid grid-cols-2 xl:grid-cols-3 gap-3 my-1 min-w-0">
                  <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 flex flex-col justify-between min-w-0">
                    <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">
                      {isMtp ? 'Connection mode' : (isFastboot ? 'Fastboot mode' : 'Android')}
                    </span>
                    <span
                      className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] mt-1 truncate"
                      title={isAdbUnauthorized ? 'Tap Allow USB Debugging on phone' : (isAdbOffline ? 'ADB Offline (Authorize USB)' : (deviceStatus?.androidVersion || ''))}
                    >
                      {isMtp 
                        ? 'MTP (File Transfer)' 
                        : isAdbUnauthorized
                          ? 'Tap Allow on Phone'
                        : isAdbOffline
                          ? 'ADB Offline (Authorize USB)'
                          : (isFastboot ? (deviceStatus?.androidVersion || 'Fastboot Bootloader') : (deviceStatus?.androidVersion || (isAdb ? 'Detecting OS...' : deviceStatus?.mode || 'Android')))}
                    </span>
                  </div>

                  <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">
                        {isMtp ? 'Power supply' : 'Battery'}
                      </span>
                      {isMtp && (
                        <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 px-1.5 py-0.5 rounded border border-emerald-600/20">
                          Charging
                        </span>
                      )}
                    </div>
                    <div className="mt-1">
                      <span className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] tabular-nums block truncate" title={getBatteryLabel()}>
                        {getBatteryLabel()}
                      </span>
                      {getBatteryPercent() ? (
                        <div className="w-full bg-neutral-200 dark:bg-[#232325] h-1 rounded-full mt-2 overflow-hidden">
                          <div 
                            className="bg-emerald-500 h-full rounded-full transition-[width] duration-300" 
                            style={{ width: `${getBatteryPercent()}%` }} 
                          />
                        </div>
                      ) : (
                        <div className="w-full bg-neutral-200 dark:bg-[#232325] h-1 rounded-full mt-2 overflow-hidden" />
                      )}
                    </div>
                  </div>

                  <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 flex flex-col justify-between">
                    <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">USB speed</span>
                    <span className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] tabular-nums mt-1">
                      {deviceStatus?.usbSpeed || 'USB 3.0'}
                    </span>
                  </div>

                  <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 flex flex-col justify-between">
                    <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">Driver</span>
                    <span className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] mt-1 truncate" title={deviceStatus?.driverName}>
                      {deviceStatus?.driverName || (isFastboot ? 'Android Bootloader Interface' : isAdb ? 'Google USB Driver' : 'MTP USB Device')}
                    </span>
                  </div>

                  {isMtp ? (
                    <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] hover:border-emerald-600/35 rounded-lg p-3 flex flex-col justify-between transition-colors group">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">Storage access</span>
                        <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">MTP</span>
                      </div>
                      <button
                        onClick={() => onOpenPhoneStorage?.(storageObj?.path)}
                        className="mt-1 inline-flex items-center justify-between text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer"
                        title="Click to open phone storage in Windows File Explorer"
                      >
                        <span className="truncate">Open Explorer</span>
                        <FolderOpen className="w-3.5 h-3.5 shrink-0 ml-1" />
                      </button>
                    </div>
                  ) : (
                    <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 flex flex-col justify-between">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">Bootloader</span>
                      <span className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] mt-1 truncate">
                        {deviceStatus?.bootloaderState || (isFastboot ? 'Bootloader Mode' : (isAdb && deviceStatus?.adbAuthorized ? 'Detecting...' : 'ADB Required'))}
                      </span>
                    </div>
                  )}

                  <div className="bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg p-3 flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] font-normal">Storage</span>
                      {storageFree && (
                        <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {storageFree} free
                        </span>
                      )}
                    </div>
                    <div className="mt-1">
                      <span className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] tabular-nums truncate block" title={getStorageDisplay()}>
                        {getStorageDisplay()}
                      </span>
                      <div className="w-full bg-neutral-200 dark:bg-[#232325] h-1 rounded-full mt-1.5 overflow-hidden">
                        <div 
                          className="bg-emerald-500 h-full rounded-full transition-[width] duration-300" 
                          style={{ width: `${storagePct}%` }} 
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom Section: Context-Aware Dynamic Action Buttons */}
                {isMtp ? (
                  <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <CleanTooltip content="Open phone storage folder in Windows File Explorer" placement="above">
                      <AdaptiveButton
                        variant="primary"
                        size="md"
                        onClick={() => onOpenPhoneStorage?.(storageObj?.path)}
                        label="Browse phone in Explorer"
                        icon={<FolderOpen className="w-3.5 h-3.5" />}
                        className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Learn how to turn on USB debugging" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        onClick={() => setShowUsbGuide(true)}
                        label="Enable USB debugging"
                        icon={<Terminal className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Refresh hardware status" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        disabled={isRefreshing}
                        onClick={onRefresh}
                        label="Refresh"
                        icon={<RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")} />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>
                  </div>
                ) : isAdb ? (
                  <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <CleanTooltip content="Execute: adb reboot bootloader" placement="above">
                      <AdaptiveButton
                        variant="primary"
                        size="md"
                        onClick={onRebootBootloader}
                        label={t('monitor.rebootBootloader')}
                        icon={<ArrowDownToLine className="w-3.5 h-3.5" />}
                        className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Execute: adb reboot recovery" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        onClick={onRebootRecovery}
                        label={t('monitor.rebootRecovery')}
                        icon={<ShieldCheck className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Open interactive cmd.exe adb shell terminal" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        onClick={onOpenShell}
                        label={t('monitor.openShell')}
                        icon={<Terminal className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Execute: adb reboot" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        onClick={onRebootSystem}
                        label={t('monitor.rebootSystem')}
                        icon={<RefreshCw className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>
                  </div>
                ) : isFastboot ? (
                  <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <CleanTooltip content="Execute: fastboot reboot" placement="above">
                      <AdaptiveButton
                        variant="primary"
                        size="md"
                        onClick={onRebootSystem}
                        label={t('monitor.rebootSystem')}
                        icon={<RefreshCw className="w-3.5 h-3.5" />}
                        className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Execute: fastboot reboot-bootloader" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        onClick={onRebootBootloader}
                        label={t('monitor.rebootBootloader')}
                        icon={<ArrowDownToLine className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Execute: fastboot reboot recovery" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        onClick={onRebootRecovery}
                        label={t('monitor.rebootRecovery')}
                        icon={<ShieldCheck className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>

                    <CleanTooltip content="Refresh hardware status" placement="above">
                      <AdaptiveButton
                        variant="secondary"
                        size="md"
                        disabled={isRefreshing}
                        onClick={onRefresh}
                        label={t('monitor.refresh')}
                        icon={<RefreshCw className={cn("w-3.5 h-3.5", isRefreshing && "animate-spin")} />}
                        className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                      />
                    </CleanTooltip>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-black/[0.06] dark:border-white/[0.06]">
                    <AdaptiveButton
                      variant="primary"
                      size="md"
                      onClick={() => onOpenPhoneStorage?.(storageObj?.path)}
                      label={t('monitor.openStorage')}
                      icon={<FolderOpen className="w-3.5 h-3.5" />}
                      className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
                    />
                    <AdaptiveButton
                      variant="secondary"
                      size="md"
                      disabled={isRefreshing}
                      onClick={onRefresh}
                      label={t('monitor.refresh')}
                      icon={<RefreshCw className={cn("w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]", isRefreshing && "animate-spin")} />}
                      className="h-9 px-3.5 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] text-xs"
                    />
                  </div>
                )}

              </div>
            )}
              </motion.div>
            </AnimatePresence>

          </FluidScrollCard>

          {/* RIGHT COLUMN: DETECTED MODES & LIVE ACTIVITY (Cols 8-12) */}
          <LayoutGroup id="monitor-right-column">
          <div className="col-span-12 lg:col-span-5 flex flex-col gap-4 min-w-0">
            
            <FluidSiblingItem index={0} className="min-w-0">
              <h4 className="text-xs font-medium text-neutral-500 dark:text-[#85858b] mb-2.5">
                {isConnected ? 'Detected modes' : 'Detectable modes'}
              </h4>

              {/* Stacked Mode Cards */}
              <div className="flex flex-col gap-2 min-w-0">
                <ModeCard
                  icon={<FolderOpen className="w-4 h-4 stroke-[1.75]" play={Boolean(deviceStatus?.mtp)} />}
                  iconBg="bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                  title="File Transfer (MTP)"
                  subtitle="Browse internal shared storage"
                  active={deviceStatus?.mtp}
                  hasError={deviceStatus?.driverError && deviceStatus?.mtp}
                  isConnected={isConnected}
                />

                <ModeCard
                  icon={<Terminal className="w-4 h-4 stroke-[1.75]" play={Boolean(deviceStatus?.adb)} />}
                  iconBg="bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                  title="ADB"
                  subtitle="USB debugging interface"
                  active={deviceStatus?.adb}
                  hasError={deviceStatus?.adbError}
                  isConnected={isConnected}
                />

                <ModeCard
                  icon={<ArrowDownToLine className="w-4 h-4 stroke-[1.75]" play={Boolean(deviceStatus?.fastboot)} />}
                  iconBg="bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/25 text-amber-600 dark:text-amber-400"
                  title="Fastboot"
                  subtitle="Bootloader flashing mode"
                  active={deviceStatus?.fastboot}
                  hasError={deviceStatus?.fastbootError}
                  isConnected={isConnected}
                />

                <ModeCard
                  icon={<Database className="w-4 h-4 stroke-[1.75]" play={Boolean(deviceStatus?.mtk)} />}
                  iconBg="bg-blue-500/12 dark:bg-sky-500/15 border-blue-500/25 dark:border-sky-500/25 text-blue-600 dark:text-sky-400"
                  title="MTK BROM / Preloader"
                  subtitle="Power off, then plug in"
                  active={deviceStatus?.mtk}
                  hasError={deviceStatus?.mtkError}
                  isConnected={isConnected}
                />

                <ModeCard
                  icon={<Cpu className="w-4 h-4 stroke-[1.75]" play={Boolean(deviceStatus?.qualcomm)} />}
                  iconBg="bg-rose-500/12 dark:bg-rose-500/15 border-rose-500/25 text-rose-600 dark:text-rose-400"
                  title="Qualcomm EDL (9008)"
                  subtitle="Vol Up + Down, then plug in"
                  active={deviceStatus?.qualcomm}
                  hasError={deviceStatus?.qualcommError}
                  isConnected={isConnected}
                />
              </div>
            </FluidSiblingItem>

            <AnimatePresence mode="popLayout" initial={false}>
              {/* When Disconnected: CTA Button */}
              {!isConnected ? (
                <FluidDropletItem key="monitor-cta" index={1} sheen={false}>
                  <AdaptiveButton
                    variant="primary"
                    size="md"
                    onClick={onNavigateToDrivers}
                    className="w-full h-10 bg-[#16a34a] dark:bg-[#10b981] hover:bg-[#15803d] dark:hover:bg-[#059669] text-white dark:text-[#092018] font-medium px-4 rounded-lg text-sm"
                    clearClassName="!w-full justify-center"
                  >
                    {t('drivers.install')}
                  </AdaptiveButton>
                </FluidDropletItem>
              ) : (
                /* When Connected: Activity Log Card */
                <FluidDropletItem key="monitor-activity" index={1} sheen={false} className="min-w-0">
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-medium text-neutral-500 dark:text-[#85858b]">
                      Activity
                    </h4>
                    <span className="text-[11px] text-neutral-400 dark:text-[#85858b] font-mono">live events</span>
                  </div>
                  
                  <div className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-3.5 font-mono text-[11px] flex flex-col gap-2 min-h-[156px] min-w-0 overflow-hidden transition-colors">
                    {activityLogs.length > 0 ? (
                      <AnimatePresence initial={false}>
                        {activityLogs.slice(-6).map((item, idx) => (
                          <motion.div
                            key={`${item.time}-${item.text}-${idx}`}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0, transition: DROPLET_SPRING }}
                            className="flex items-start gap-2 leading-relaxed min-w-0"
                          >
                            <span className="text-neutral-400 dark:text-[#85858b] shrink-0 font-mono tabular-nums text-[10px] mt-0.5 select-none">
                              {item.time || '10:42:07'}
                            </span>
                            <span className={cn(
                              "min-w-0 break-all flex-1 text-[11px] leading-snug",
                              item.highlight ? "text-emerald-700 dark:text-emerald-400 font-medium" : "text-neutral-700 dark:text-[#ededed]"
                            )}>
                              {item.text}
                            </span>
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    ) : (
                      <div className="text-neutral-400 dark:text-[#85858b]">Waiting for USB activity events</div>
                    )}
                  </div>
                </FluidDropletItem>
              )}
            </AnimatePresence>

          </div>
          </LayoutGroup>

        </div>

      </div>

      {/* HOW TO ENABLE USB DEBUGGING MODAL DIALOG */}
      <FluidDialog
        isOpen={showUsbGuide}
        onOpenChange={setShowUsbGuide}
        width={440}
        title="Enable USB debugging"
        subtitle="Unlocks Fastboot, Recovery, and shell access"
        startContent={
          <div className="w-8 h-8 rounded-lg bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06] flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
            <Terminal className="w-4 h-4" />
          </div>
        }
        footer={
          <AdaptiveButton
            variant="primary"
            size="md"
            onClick={() => {
              setShowUsbGuide(false);
              onRefresh?.();
            }}
            label="Done"
            className="w-full h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs shadow-sm"
            clearClassName="!w-full justify-center"
          />
        }
      >
        <div className="flex flex-col gap-2 text-xs text-neutral-600 dark:text-[#a1a1a6]">
          <div className="flex items-start gap-3 p-3 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
            <span className="w-5 h-5 rounded-md bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 font-mono font-medium flex items-center justify-center shrink-0 text-[11px] tabular-nums">1</span>
            <div>
              <span className="font-medium text-neutral-900 dark:text-[#ededed]">Open Settings</span>
              <p className="text-neutral-500 dark:text-[#85858b] text-[11px] mt-0.5">Go to Settings &gt; About phone</p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
            <span className="w-5 h-5 rounded-md bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 font-mono font-medium flex items-center justify-center shrink-0 text-[11px] tabular-nums">2</span>
            <div>
              <span className="font-medium text-neutral-900 dark:text-[#ededed]">Tap Build Number 7 times</span>
              <p className="text-neutral-500 dark:text-[#85858b] text-[11px] mt-0.5">Tap Build Number until Developer Options unlocks</p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
            <span className="w-5 h-5 rounded-md bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 font-mono font-medium flex items-center justify-center shrink-0 text-[11px] tabular-nums">3</span>
            <div>
              <span className="font-medium text-neutral-900 dark:text-[#ededed]">Open Developer Options</span>
              <p className="text-neutral-500 dark:text-[#85858b] text-[11px] mt-0.5">Navigate to System &gt; Developer options</p>
            </div>
          </div>

          <div className="flex items-start gap-3 p-3 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06]">
            <span className="w-5 h-5 rounded-md bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 font-mono font-medium flex items-center justify-center shrink-0 text-[11px] tabular-nums">4</span>
            <div>
              <span className="font-medium text-neutral-900 dark:text-[#ededed]">Enable USB debugging</span>
              <p className="text-neutral-500 dark:text-[#85858b] text-[11px] mt-0.5">Toggle USB debugging ON and tap Allow on your phone</p>
            </div>
          </div>
        </div>
      </FluidDialog>

      <Suspense fallback={null}>
        {rescueModalOpen && isActive && (
          <LazyEmergencyRescueModal
            isOpen={rescueModalOpen && isActive}
            onOpenChange={setRescueModalOpen}
            deviceStatus={deviceStatus}
            onNavigateToDrivers={onNavigateToDrivers}
            onNotifyToast={onNotifyToast}
            addLog={addLog}
          />
        )}
      </Suspense>
    </div>
  );
});

function ModeCard({ icon, iconBg, title, subtitle, active, hasError, isConnected }) {
  const statusText = active ? 'Active' : hasError ? 'Missing' : isConnected ? 'Idle' : 'Waiting';

  return (
    <motion.div
      layout="position"
      transition={{ layout: getCoupledDisplacementTransition(0) }}
      data-icon-trigger
      className={cn(
        "group border rounded-xl p-3 flex items-center justify-between transition-colors duration-200",
        active
          ? "bg-emerald-500/[0.06] dark:bg-emerald-950/25 border-emerald-600/40 dark:border-emerald-500/40 text-neutral-900 dark:text-[#ededed]"
          : hasError
            ? "bg-amber-500/[0.06] dark:bg-amber-950/20 border-amber-500/45 text-neutral-900 dark:text-[#ededed]"
            : "bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] hover:border-emerald-500/30 dark:hover:border-emerald-500/30 text-neutral-700 dark:text-[#a1a1a6]"
      )}
    >
      <div className="flex items-center gap-3 min-w-0 pr-2 flex-1">
        <div className={cn(
          "w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border transition-transform duration-200 group-hover:scale-[1.03]",
          hasError
            ? "bg-amber-500/12 border-amber-500/25 text-amber-600 dark:text-amber-400"
            : iconBg || "bg-[#f4f4f5] dark:bg-[#232325] border-black/[0.06] dark:border-white/[0.06] text-neutral-500 dark:text-[#85858b]"
        )}>
          {icon}
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <span className="text-[13px] font-medium truncate text-neutral-900 dark:text-[#ededed]" title={title}>{title}</span>
          <span className="text-xs text-neutral-500 dark:text-[#85858b] truncate" title={subtitle}>{subtitle}</span>
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={statusText}
          initial={{ opacity: 0, scale: 0.92, y: 3 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: DROPLET_SPRING }}
          exit={{ opacity: 0, scale: 0.92, y: -3, transition: { duration: 0.14 } }}
          className={cn(
            "text-[11px] font-mono shrink-0 px-2 py-0.5 rounded-md border transition-colors",
            active
              ? "text-emerald-700 dark:text-emerald-300 bg-emerald-600/10 border-emerald-600/20"
              : hasError
                ? "text-amber-700 dark:text-amber-300 bg-amber-500/10 border-amber-500/25"
                : "text-neutral-400 dark:text-[#85858b] border-transparent"
          )}
        >
          {statusText}
        </motion.span>
      </AnimatePresence>
    </motion.div>
  );
}
