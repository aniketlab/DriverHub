import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { flushSync } from 'react-dom';
import { 
  Download, 
  MonitorSmartphone, 
  Settings, 
  LayoutDashboard, 
  Database, 
  ChevronRight, 
  Loader2, 
  FolderOpen,
  RefreshCw,
  Terminal,
  ShieldCheck,
  ShieldAlert,
  ShieldHeart,
  Copy,
  Check,
  AlertTriangle,
  Zap,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Radio,
  Search,
  Smartphone,
  TvMinimalPlay,
  Webcam,
  Toolbox
} from 'pulsoicon-react';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { createStaticSource } from '@astryxdesign/core/Typeahead';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CleanTooltip } from './components/CleanTooltip';
import { ToastTray } from './components/ToastTray';
import {
  FluidAccordion,
  FluidMotionProvider,
  FluidMorphPill,
  FluidSiblingItem,
  FluidSwitchContent
} from './components/FluidMotion';
import { DROPLET_SPRING, GLASS_EXIT, getCoupledDisplacementTransition } from './utils/fluidMotion';
import { resetScrollContainerImmediate } from './utils/originScrollEngine';
import { useLanguage } from './utils/i18n.jsx';
import { haptic } from './utils/soundEffects';
import { applyLiquidGlass, useLiquidGlass } from './utils/liquidGlass';
import {
  ClearGlassProvider,
  ClearGlassScope,
  AdaptiveButton,
  AdaptiveActionButton,
  AdaptiveCheckbox,
  AdaptivePopover,
  AdaptivePopoverTrigger,
  AdaptivePopoverContent,
  AdaptivePopoverTitle,
  AdaptivePopoverDescription,
  AdaptivePopoverClose
} from './components/clear-glass';
import { initPowerIdleManager, setPowerIdleLock, wakePowerIdle } from './utils/powerIdleManager';

const loadDeviceMonitorPage = () => import('./components/DeviceMonitorPage').then(m => ({ default: m.DeviceMonitorPage }));
const loadDriversPage = () => import('./components/DriversPage').then(m => ({ default: m.DriversPage }));
const loadDeviceExplorerPage = () => import('./components/DeviceExplorerPage').then(m => ({ default: m.DeviceExplorerPage }));
const loadScreenMirrorPage = () => import('./components/ScreenMirrorPage').then(m => ({ default: m.ScreenMirrorPage }));
const loadPhoneWebcamPage = () => import('./components/PhoneWebcamPage').then(m => ({ default: m.PhoneWebcamPage }));
const loadPowerToolboxPage = () => import('./components/PowerToolboxPage').then(m => ({ default: m.PowerToolboxPage }));
const loadEmergencyRescuePage = () => import('./components/EmergencyRescuePage').then(m => ({ default: m.EmergencyRescuePage }));
const loadPlatformToolsPage = () => import('./components/PlatformToolsPage').then(m => ({ default: m.PlatformToolsPage }));
const loadSettingsPage = () => import('./components/SettingsPage').then(m => ({ default: m.SettingsPage }));
const loadCommandPalette = () => import('@astryxdesign/core/CommandPalette').then(m => ({ default: m.CommandPalette }));

const DeviceMonitorPage = lazy(loadDeviceMonitorPage);
const DriversPage = lazy(loadDriversPage);
const DeviceExplorerPage = lazy(loadDeviceExplorerPage);
const ScreenMirrorPage = lazy(loadScreenMirrorPage);
const PhoneWebcamPage = lazy(loadPhoneWebcamPage);
const PowerToolboxPage = lazy(loadPowerToolboxPage);
const EmergencyRescuePage = lazy(loadEmergencyRescuePage);
const PlatformToolsPage = lazy(loadPlatformToolsPage);
const SettingsPage = lazy(loadSettingsPage);
const LazyCommandPalette = lazy(loadCommandPalette);

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

function formatLogTime() {
  try {
    return new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  } catch {
    return '';
  }
}

function App({ theme, setTheme, activeTab, setActiveTab }) {
  const { t } = useLanguage();
  const { isClearWebGL, glassMode, glassScene } = useLiquidGlass();
  const [toasts, setToasts] = useState([]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notifyToast = useCallback(({ uniqueID, type = 'info', body, autoHideDuration = 3500, actionLabel, onAction }) => {
    wakePowerIdle();
    const toastId = uniqueID || `${Date.now()}-${Math.random()}`;
    const updatedAt = Date.now();
    setToasts((prev) => {
      const existingIdx = prev.findIndex((item) => item.id === toastId);
      const nextItem = { id: toastId, type, body, autoHideDuration, actionLabel, onAction, updatedAt };
      if (existingIdx !== -1) {
        const clone = [...prev];
        clone[existingIdx] = nextItem;
        return clone;
      }
      return [...prev.slice(-1), nextItem];
    });
  }, []);

  const showToastRef = useRef(notifyToast);
  useEffect(() => {
    showToastRef.current = notifyToast;
  });

  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [hasOpenedCommandPalette, setHasOpenedCommandPalette] = useState(false);
  const [visitedTabs, setVisitedTabs] = useState(() => new Set(['Dashboard']));
  const [isScanning, setIsScanning] = useState(false);
  const [installingTarget, setInstallingTarget] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isElevating, setIsElevating] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [settingsNavRequest, setSettingsNavRequest] = useState(null);
  const [appBuildInfo, setAppBuildInfo] = useState({
    isPortable: false,
    buildType: 'setup',
    version: '1.0.0'
  });
  const [updateState, setUpdateState] = useState({
    status: 'idle', // 'idle' | 'checking' | 'up_to_date' | 'update_available' | 'downloading' | 'downloaded' | 'error'
    info: null,
    progress: 0,
    speed: 0,
    transferred: 0,
    total: 0,
    downloadedFilePath: null,
    error: null,
    lastCheckedTime: 'Not checked yet'
  });

  const prevDeviceJsonRef = useRef('');
  const applyMonitorStatusRef = useRef(null);
  const themeTransitionTimerRef = useRef(null);
  const viewsContainerRef = useRef(null);
  const terminalLogsRef = useRef(null);

  const logIdRef = useRef(1);

  // Dynamic live terminal logs (bounded ring buffer to keep DOM & React lean)
  const [logs, setLogs] = useState(() => [
    { id: 0, type: 'info', text: 'DriverHub v1.0 initialized. Live Device Monitor active.', time: formatLogTime() }
  ]);

  const addLog = useCallback((type, text) => {
    const id = logIdRef.current++;
    setLogs(prev => [...prev.slice(-149), { id, type, text, time: formatLogTime() }]);
  }, []);

  const [copiedLogs, setCopiedLogs] = useState(false);

  // Mount tabs lazily on first visit and warm secondary chunks during idle after startup
  useEffect(() => initPowerIdleManager(), []);

  useEffect(() => {
    setPowerIdleLock('scan', isScanning);
    setPowerIdleLock('install', Boolean(installingTarget));
    return () => {
      setPowerIdleLock('scan', false);
      setPowerIdleLock('install', false);
    };
  }, [isScanning, installingTarget]);

  useEffect(() => {
    if (!activeTab) return;
    setVisitedTabs(prev => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  useEffect(() => {
    if (isCommandPaletteOpen && !hasOpenedCommandPalette) {
      setHasOpenedCommandPalette(true);
    }
  }, [isCommandPaletteOpen, hasOpenedCommandPalette]);

  useEffect(() => {
    const warmChunks = () => {
      loadDriversPage().catch(() => {});
      loadDeviceExplorerPage().catch(() => {});
      loadDeviceMonitorPage().catch(() => {});
      loadScreenMirrorPage().catch(() => {});
      loadPhoneWebcamPage().catch(() => {});
      loadPowerToolboxPage().catch(() => {});
      loadEmergencyRescuePage().catch(() => {});
      loadPlatformToolsPage().catch(() => {});
      loadSettingsPage().catch(() => {});
      loadCommandPalette().catch(() => {});
    };
    const timer = setTimeout(warmChunks, 1800);
    return () => clearTimeout(timer);
  }, []);

  const copyLogsToClipboard = () => {
    try {
      const text = logs.map(l => `[${l.time || ''}] [${l.type}] ${l.text}`).join('\n');
      navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      notifyToast({
        uniqueID: 'logs-copied',
        type: 'success',
        body: 'Terminal logs copied to clipboard',
        autoHideDuration: 2500
      });
      setTimeout(() => setCopiedLogs(false), 2000);
    } catch (e) {
      console.warn('Copy logs failed:', e);
    }
  };

  // Global Cmd/Ctrl+K shortcut to open Command Palette
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Universal Tab Reset (Scroll + Transient Modals/Palettes):
  // When switching away and returning to any section, start cleanly from the top
  useEffect(() => {
    setIsCommandPaletteOpen(false);
    try {
      if (document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur?.();
      }
    } catch {}
    const resetScroll = () => {
      if (viewsContainerRef.current) {
        const scrollables = viewsContainerRef.current.querySelectorAll('.overflow-y-auto:not([data-preserve-scroll="true"])');
        scrollables.forEach(el => {
          resetScrollContainerImmediate(el);
        });
      }
    };
    resetScroll();
    const rafId = requestAnimationFrame(resetScroll);
    const timerId = setTimeout(resetScroll, 50);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
    };
  }, [activeTab]);

  const applyTheme = (targetTheme, _event = null, isInitial = false) => {
    const computeIsDark = (th) => {
      if (th === 'dark') return true;
      if (th === 'system') {
        return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      }
      return false;
    };

    const isDarkBefore = document.documentElement.classList.contains('dark');
    const isDarkAfter = computeIsDark(targetTheme);

    const commitThemeChange = (syncNativeOverlay = true) => {
      if (isDarkAfter) {
        document.documentElement.classList.add('dark');
        document.documentElement.dataset.theme = 'dark';
        document.documentElement.style.colorScheme = 'dark';
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.dataset.theme = 'light';
        document.documentElement.style.colorScheme = 'light';
      }

      setTheme(targetTheme);
      try {
        localStorage.setItem('driverhub_theme', targetTheme);
      } catch {}

      if (syncNativeOverlay && window.electronAPI?.setWindowTheme) {
        window.electronAPI.setWindowTheme(isDarkAfter ? 'dark' : 'light');
      }
    };

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    // Fast-path: initial boot, reduced motion preference, or identical resolved palette
    if (isInitial || prefersReducedMotion || isDarkBefore === isDarkAfter) {
      commitThemeChange(true);
      return;
    }

    if (themeTransitionTimerRef.current) {
      clearTimeout(themeTransitionTimerRef.current);
      themeTransitionTimerRef.current = null;
    }

    // Fallback smooth CSS crossfade when View Transitions API is unavailable
    if (!document.startViewTransition) {
      document.documentElement.classList.add('theme-smooth-fallback');
      commitThemeChange(true);
      themeTransitionTimerRef.current = setTimeout(() => {
        document.documentElement.classList.remove('theme-smooth-fallback');
        themeTransitionTimerRef.current = null;
      }, 390);
      return;
    }

    const cleanup = () => {
      document.documentElement.classList.remove('theme-view-transitioning');
      if (window.electronAPI?.setWindowTheme) {
        window.electronAPI.setWindowTheme(isDarkAfter ? 'dark' : 'light');
      }
    };

    // Pause mid-element CSS color transitions during snapshot capture so old/new frames stay pixel-locked
    document.documentElement.classList.add('theme-view-transitioning');

    try {
      const transition = document.startViewTransition(() => {
        flushSync(() => {
          commitThemeChange(false);
        });
      });

      if (transition.finished) {
        transition.finished.finally(cleanup);
      } else {
        themeTransitionTimerRef.current = setTimeout(cleanup, 460);
      }

      transition.ready.then(() => {
        document.documentElement.animate(
          { opacity: [0, 1] },
          {
            duration: 380,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'both',
            pseudoElement: '::view-transition-new(root)'
          }
        );

        // Sync Windows native titleBarOverlay at the optical midpoint of the cross-dissolve
        themeTransitionTimerRef.current = setTimeout(() => {
          if (window.electronAPI?.setWindowTheme) {
            window.electronAPI.setWindowTheme(isDarkAfter ? 'dark' : 'light');
          }
        }, 150);
      }).catch(() => {
        cleanup();
      });
    } catch {
      cleanup();
      commitThemeChange(true);
    }
  };

  useEffect(() => {
    const initTheme = async () => {
      try {
        if (window.electronAPI?.getSettings) {
          const s = await window.electronAPI.getSettings();
          if (s) {
            try {
              localStorage.setItem('driverhub_settings_cache', JSON.stringify(s));
            } catch {}
            applyLiquidGlass({
              glassMode: s.glassMode || 'frosted',
              glassFrost: typeof s.glassFrost === 'number' ? s.glassFrost : undefined,
              glassScene: s.glassScene || 'emerald'
            });
            if (s.theme) {
              applyTheme(s.theme, null, true);
              return;
            }
          }
        }
      } catch {}
      const saved = localStorage.getItem('driverhub_theme') || 'light';
      applyTheme(saved, null, true);
    };
    initTheme();
  }, []);

  useEffect(() => {
    if (theme !== 'system') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('system', null, false);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, [theme]);

  // Initial and reactive check for Windows Administrator elevation & window state
  useEffect(() => {
    const checkAdminStatus = async () => {
      try {
        if (window.electronAPI?.checkAdmin) {
          const elevated = await window.electronAPI.checkAdmin();
          setIsAdmin(Boolean(elevated));
        } else if (window.electronAPI?.getSettings) {
          const s = await window.electronAPI.getSettings();
          if (s && typeof s.isAdmin === 'boolean') {
            setIsAdmin(s.isAdmin);
          }
        }
      } catch (err) {
        console.warn('Could not check admin status:', err);
      }
    };
    checkAdminStatus();

    const api = window.electronAPI;
    if (api?.windowIsMaximized) {
      api.windowIsMaximized().then((m) => setIsMaximized(Boolean(m))).catch(() => {});
    }
    if (api?.onWindowMaximizedChanged) {
      api.onWindowMaximizedChanged((m) => setIsMaximized(Boolean(m)));
    }
    return () => {
      api?.removeWindowMaximizedListener?.();
    };
  }, []);

  const openSettingsAbout = () => {
    setSettingsNavRequest({ view: 'about', nonce: Date.now() });
    setActiveTab('Settings');
  };

  const handleCheckAppUpdates = async (silent = false) => {
    if (updateState.status === 'checking' || updateState.status === 'downloading') return;
    setUpdateState(prev => ({
      ...prev,
      status: prev.status === 'downloaded' ? 'downloaded' : 'checking',
      error: null
    }));
    if (!silent) {
      addLog('info', 'Checking GitHub Releases for Driver Hub updates...');
    }

    try {
      if (window.electronAPI?.checkForUpdates) {
        const res = await window.electronAPI.checkForUpdates();
        const nowStr = `Today, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        if (res.buildType) {
          setAppBuildInfo(prev => ({
            ...prev,
            isPortable: Boolean(res.isPortable),
            buildType: res.buildType,
            version: res.currentVersion || prev.version
          }));
        }

        if (res.updateAvailable) {
          setUpdateState(prev => ({
            ...prev,
            status: 'update_available',
            info: res,
            lastCheckedTime: nowStr,
            error: null
          }));
          addLog('success', `Driver Hub ${res.latestVersion} available (${res.assetKind === 'portable' ? 'Portable' : 'Setup'} OTA).`);
          showToastRef.current({
            uniqueID: 'app-ota-update',
            type: 'update',
            body: `Driver Hub ${res.latestVersion} is ready to update`,
            actionLabel: 'View & update →',
            onAction: openSettingsAbout,
            autoHideDuration: 7000
          });
        } else if (res.success === false) {
          setUpdateState(prev => ({
            ...prev,
            status: 'error',
            info: res,
            error: res.message || 'Could not reach GitHub Releases',
            lastCheckedTime: nowStr
          }));
          if (!silent) addLog('error', `Update check failed: ${res.message || 'Unknown error'}`);
        } else {
          setUpdateState(prev => ({
            ...prev,
            status: 'up_to_date',
            info: res,
            lastCheckedTime: nowStr,
            error: null
          }));
          if (!silent) addLog('info', res.message || 'Driver Hub is up to date.');
        }
      } else {
        await new Promise(r => setTimeout(r, 600));
        const nowStr = `Today, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        setUpdateState(prev => ({
          ...prev,
          status: 'up_to_date',
          lastCheckedTime: nowStr
        }));
      }
    } catch (err) {
      setUpdateState(prev => ({
        ...prev,
        status: 'error',
        error: err.message || 'Failed to check GitHub releases'
      }));
      if (!silent) addLog('error', `Update check failed: ${err.message || 'Unknown error'}`);
    }
  };

  const handleDownloadAppUpdate = async () => {
    const info = updateState.info;
    if (!info || updateState.status === 'downloading') return;
    if (!info.downloadUrl || !info.hasInstaller) {
      if (info.htmlUrl) window.electronAPI?.openExternalUrl?.(info.htmlUrl);
      return;
    }

    setUpdateState(prev => ({
      ...prev,
      status: 'downloading',
      progress: 0,
      speed: 0,
      transferred: 0,
      total: info.assetSize || 0,
      error: null
    }));
    addLog('info', `Downloading ${info.assetName || info.latestVersion}...`);

    try {
      const res = await window.electronAPI?.downloadUpdate?.({
        downloadUrl: info.downloadUrl,
        assetName: info.assetName,
        expectedSha256: info.expectedSha256 || null
      });
      if (res?.filePath) {
        setUpdateState(prev => ({
          ...prev,
          status: 'downloaded',
          progress: 100,
          downloadedFilePath: res.filePath
        }));
        addLog('success', res?.verified
          ? `Update ${info.latestVersion} downloaded and SHA-256 verified. Ready to restart & apply.`
          : `Update ${info.latestVersion} downloaded cleanly. Ready to restart & apply.`);
      }
    } catch (err) {
      setUpdateState(prev => ({
        ...prev,
        status: 'error',
        error: err.message || 'Download failed'
      }));
      addLog('error', `OTA download failed: ${err.message || 'Unknown error'}`);
      notifyToast({
        uniqueID: 'app-ota-update',
        type: 'error',
        body: `Update download failed: ${err.message || 'Network error'}`,
        autoHideDuration: 5500
      });
    }
  };

  const handleInstallAppUpdate = async () => {
    const filePath = updateState.downloadedFilePath;
    if (!filePath) return;
    const isPort = updateState.info?.assetKind === 'portable' || appBuildInfo.isPortable;
    addLog('warning', isPort ? 'Applying portable update and restarting Driver Hub...' : 'Launching Setup updater with Administrator permissions...');
    try {
      const res = await window.electronAPI?.installUpdate?.({
        filePath,
        assetKind: updateState.info?.assetKind || appBuildInfo.buildType
      });
      if (res && res.success === false) {
        throw new Error(res.error || 'Could not start update');
      }
    } catch (err) {
      addLog('error', `Update launch failed: ${err.message}`);
      notifyToast({
        uniqueID: 'app-ota-update',
        type: 'error',
        body: err.message || 'Could not install update',
        autoHideDuration: 5500
      });
    }
  };

  // Load runtime build mode (Portable vs Setup), subscribe to OTA events, and run optional startup update check
  useEffect(() => {
    let cancelled = false;
    window.electronAPI?.getAppBuildInfo?.().then((info) => {
      if (!cancelled && info) {
        setAppBuildInfo(info);
      }
    }).catch(() => {});

    window.electronAPI?.onUpdateDownloadProgress?.((p) => {
      setUpdateState(prev => ({
        ...prev,
        status: 'downloading',
        progress: p.percent || 0,
        speed: p.speed || 0,
        transferred: p.transferred || 0,
        total: p.total || prev.total
      }));
    });

    window.electronAPI?.onUpdateDownloaded?.((data) => {
      setUpdateState(prev => ({
        ...prev,
        status: 'downloaded',
        progress: 100,
        downloadedFilePath: data.filePath
      }));
    });

    const autoCheckTimer = setTimeout(async () => {
      try {
        const s = await window.electronAPI?.getSettings?.();
        const shouldAutoCheck = s ? (s.autoCheckAppUpdates ?? s.checkForDriverUpdates ?? true) : true;
        if (!cancelled && shouldAutoCheck) {
          handleCheckAppUpdates(true);
        }
      } catch {}
    }, 1800);

    return () => {
      cancelled = true;
      clearTimeout(autoCheckTimer);
      window.electronAPI?.removeUpdateListeners?.();
    };
  }, []);

  // Individual driver scan states (Dashboard)
  const [driverStates, setDriverStates] = useState({
    adb: { scanning: false, scanned: false, installed: false, path: null },
    google: { scanning: false, scanned: false, installed: false },
    samsung: { scanning: false, scanned: false, installed: false, name: null },
    qualcomm: { scanning: false, scanned: false, installed: false, name: null },
    mtk: { scanning: false, scanned: false, installed: false, name: null },
    unisoc: { scanning: false, scanned: false, installed: false, name: null }
  });

  // Granular driver packages state for dedicated Drivers page
  const [packageStates, setPackageStates] = useState({
    adb: { installed: false, version: null, updateAvailable: false, isScanning: false },
    google_usb: { installed: false, version: null, updateAvailable: false, isScanning: false },
    google_bootloader: { installed: false, version: null, updateAvailable: false, isScanning: false },
    samsung_usb: { installed: false, version: null, updateAvailable: false, isScanning: false },
    mtk_vcom: { installed: false, version: null, updateAvailable: false, isScanning: false },
    mtk_brom: { installed: false, version: null, updateAvailable: false, isScanning: false },
    unisoc_spd: { installed: false, version: null, updateAvailable: false, isScanning: false },
    qualcomm_9008: { installed: false, version: null, updateAvailable: false, isScanning: false },
    usbdk: { installed: false, version: null, updateAvailable: false, isScanning: false }
  });

  const [driverUpdateMeta, setDriverUpdateMeta] = useState({
    checkedAt: null,
    online: false,
    source: null
  });
  const [isCheckingDriverUpdates, setIsCheckingDriverUpdates] = useState(false);

  // Real-time live connected device state (with Brand & Model)
  const [deviceStatus, setDeviceStatus] = useState({
    connected: false,
    adb: false,
    fastboot: false,
    mtk: false,
    qualcomm: false,
    mtp: false,
    fastbootError: false,
    adbError: false,
    mtkError: false,
    qualcommError: false,
    driverError: false,
    brand: null,
    model: null,
    rawModel: null,
    mode: null
  });

  const [selectedDrivers, setSelectedDrivers] = useState({
    adb: true,
    google: false,
    qualcomm: false,
    mtk: false,
    unisoc: false
  });

  const [isInstalling, setIsInstalling] = useState(false);
  const [isQuickFixing, setIsQuickFixing] = useState(false);
  const [installProgress, setInstallProgress] = useState({
    adb: { percent: 0, message: '' },
    google: { percent: 0, message: '' },
    qualcomm: { percent: 0, message: '' },
    qualcomm_9008: { percent: 0, message: '' },
    mtk: { percent: 0, message: '' },
    unisoc: { percent: 0, message: '' },
    unisoc_spd: { percent: 0, message: '' }
  });

  const prevDeviceRef = useRef({ 
    connected: false, 
    adb: false, 
    fastboot: false, 
    mtk: false, 
    qualcomm: false,
    mtp: false,
    fastbootError: false,
    qualcommError: false,
    driverError: false 
  });

  // Auto-scroll terminal log to bottom on new log entry
  useEffect(() => {
    if (terminalLogsRef.current) {
      terminalLogsRef.current.scrollTop = terminalLogsRef.current.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    // 1. Listen for progressive scan events from Electron backend
    if (window.electronAPI?.onScanStep) {
      window.electronAPI.onScanStep((event) => {
        const { target, state, data } = event;

        if (state === 'scanning') {
          if (['adb', 'google', 'samsung', 'qualcomm', 'mtk', 'unisoc'].includes(target)) {
            setDriverStates(prev => ({
              ...prev,
              [target]: { ...prev[target], scanning: true }
            }));
          }

          setPackageStates(prev => ({
            ...prev,
            [target]: { ...prev[target], isScanning: true }
          }));

          if (target === 'adb') addLog('pending', 'Searching system PATH & LocalAppData for ADB Platform-Tools...');
          if (target === 'google') addLog('pending', 'Querying Windows DriverStore for Google USB Bootloader Driver...');
          if (target === 'samsung') addLog('pending', 'Scanning DriverStore for Samsung Mobile USB & Odin Drivers...');
          if (target === 'qualcomm') addLog('pending', 'Scanning DriverStore for Qualcomm HS-USB QDLoader 9008 Drivers...');
          if (target === 'mtk') addLog('pending', 'Scanning DriverStore for MediaTek VCOM & Preloader Drivers...');
          if (target === 'unisoc') addLog('pending', 'Scanning DriverStore for Unisoc / Spreadtrum (SPD) Drivers...');
        } 
        else if (state === 'done') {
          if (['adb', 'google', 'samsung', 'qualcomm', 'mtk', 'unisoc'].includes(target)) {
            setDriverStates(prev => ({
              ...prev,
              [target]: { 
                scanning: false, 
                scanned: true, 
                installed: data.installed, 
                path: data.path || null,
                name: data.name || null
              }
            }));
          }

          setPackageStates(prev => ({
            ...prev,
            [target]: {
              ...prev[target],
              isScanning: false,
              installed: Boolean(data?.installed),
              version: data?.version || prev[target]?.version || null,
              latestVersion: data?.latestVersion || prev[target]?.latestVersion || null,
              latestDriverDate: data?.latestDriverDate || prev[target]?.latestDriverDate || null,
              changelog: data?.changelog || prev[target]?.changelog || null,
              updateSource: data?.updateSource || prev[target]?.updateSource || 'bundled',
              updateAvailable: Boolean(data?.updateAvailable)
            }
          }));

          if (target === 'adb') {
            if (data.installed) addLog('success', `ADB Platform-Tools detected at: ${data.path}`);
            else addLog('warning', 'ADB Platform-Tools not found on this PC.');
          }
          if (target === 'google') {
            if (data.installed) addLog('success', `Bootloader Driver detected (${data.name || 'Android WinUSB'}).`);
            else addLog('warning', 'Android Bootloader Driver missing from DriverStore.');
          }
          if (target === 'samsung') {
            if (data.installed) addLog('success', `Samsung Mobile USB detected (${data.name || 'Samsung USB'}).`);
            else addLog('warning', 'Samsung Mobile USB Driver not found in DriverStore.');
          }
          if (target === 'qualcomm') {
            if (data.installed) addLog('success', `Qualcomm Drivers detected (${data.name || 'QDLoader 9008'}).`);
            else addLog('warning', 'Qualcomm QDLoader 9008 drivers not found.');
          }
          if (target === 'mtk') {
            if (data.installed) addLog('success', `MediaTek Drivers detected (${data.name || 'VCOM'}).`);
            else addLog('warning', 'MediaTek BROM/Preloader drivers not found.');
          }
          if (target === 'unisoc') {
            if (data.installed) addLog('success', `Unisoc Drivers detected (${data.name || 'SPD Diag'}).`);
            else addLog('warning', 'Unisoc / Spreadtrum drivers not found.');
          }
        }
      });
    }

    let cancelled = false;
    const applyMonitorStatus = (status) => {
      if (cancelled || !status || typeof status !== 'object') return;
      const nextJson = JSON.stringify(status || {});
      if (nextJson === prevDeviceJsonRef.current) {
        return;
      }
      prevDeviceJsonRef.current = nextJson;
      wakePowerIdle();
      setDeviceStatus(status);

      const wasConnected = prevDeviceRef.current.connected;
      const isNowConnected = status.connected;

      if (!wasConnected && isNowConnected) {
        const brandStr = String(status.brand || '').trim();
        const modelStr = String(status.model || '').trim();
        const deviceLabel = modelStr
          ? (brandStr && !modelStr.toLowerCase().startsWith(brandStr.toLowerCase()) ? `${brandStr} ${modelStr}` : modelStr)
          : (brandStr || 'Android Device');
        if (status.driverError) {
          addLog('warning', `USB Plugged: ${deviceLabel} detected (${status.mode || 'Device'}). Driver missing in Windows Device Manager.`);
          showToastRef.current({
            uniqueID: 'device-connection',
            type: 'error',
            body: `${deviceLabel}: driver missing (Code ${status.missingDriverInfo?.errorCode || '28'})`,
            autoHideDuration: 6000
          });
        } else {
          addLog('success', `USB Plugged: ${deviceLabel} connected (${status.mode || 'USB'}).`);
          showToastRef.current({
            uniqueID: 'device-connection',
            type: 'success',
            body: `${deviceLabel} connected (${status.mode || 'USB'})`,
            autoHideDuration: 4000
          });
        }
      } else if (wasConnected && !isNowConnected) {
        addLog('info', 'USB Unplugged: Device disconnected.');
        showToastRef.current({
          uniqueID: 'device-connection',
          type: 'info',
          body: 'USB device disconnected',
          autoHideDuration: 3000
        });
      } else if (wasConnected && isNowConnected) {
        if (!prevDeviceRef.current.adb && status.adb) {
          addLog('success', 'ADB Debugging mode activated.');
        } else if (!prevDeviceRef.current.fastboot && status.fastboot) {
          addLog('success', 'Fastboot Bootloader mode connected.');
        } else if (status.fastbootError && !prevDeviceRef.current.fastbootError) {
          addLog('warning', 'Fastboot device detected, but Windows driver is missing (Code 28 / Yellow mark).');
        } else if (!prevDeviceRef.current.mtp && status.mtp) {
          addLog('info', 'File Transfer (MTP) mode active.');
        } else if (!prevDeviceRef.current.adbUnauthorized && status.adbUnauthorized) {
          addLog('warning', 'USB Debugging awaiting RSA authorization on phone screen.');
        }
      }

      prevDeviceRef.current = status;
    };
    applyMonitorStatusRef.current = applyMonitorStatus;

    // 2. Listen for real-time Device Monitor events AND fetch current snapshot on mount (prevents missing initial 350ms broadcast)
    if (window.electronAPI?.onDeviceMonitorUpdate) {
      window.electronAPI.onDeviceMonitorUpdate(applyMonitorStatus);
    }
    window.electronAPI?.getConnectedDevices?.().then(applyMonitorStatus).catch(() => {});

    // 3. Listen for 1-Click driver installer progress
    if (window.electronAPI?.onInstallStep) {
      window.electronAPI.onInstallStep((step) => {
        setInstallProgress(prev => ({
          ...prev,
          [step.target]: {
            percent: step.percent,
            message: step.message
          }
        }));

        if (step.error) {
          addLog('error', step.message);
        } else if (step.percent === 100) {
          addLog('success', step.message);
        } else if (step.percent === 5 || step.percent === 10 || step.percent === 30 || step.percent === 60 || step.percent === 72 || step.percent === 75 || step.percent === 88 || step.percent === 95) {
          addLog('info', step.message);
        }
      });
    }

    // 4. Listen for background GitHub Driver Manifest updates
    if (window.electronAPI?.onDriverUpdatesChecked) {
      window.electronAPI.onDriverUpdatesChecked((info) => {
        if (info?.packages) {
          setPackageStates(prev => {
            const next = { ...prev };
            for (const [id, data] of Object.entries(info.packages)) {
              next[id] = {
                ...next[id],
                installed: Boolean(data?.installed),
                version: data?.version || next[id]?.version || null,
                latestVersion: data?.latestVersion || next[id]?.latestVersion || null,
                latestDriverDate: data?.latestDriverDate || next[id]?.latestDriverDate || null,
                changelog: data?.changelog || next[id]?.changelog || null,
                updateSource: data?.updateSource || 'bundled',
                updateAvailable: Boolean(data?.updateAvailable)
              };
            }
            return next;
          });
        }
        setDriverUpdateMeta({
          checkedAt: info?.checkedAt || new Date().toISOString(),
          online: Boolean(info?.online),
          source: info?.source || 'Offline Bundled Manifest'
        });
      });
    }

    // Initial driver scan on app startup
    const initTimer = setTimeout(() => {
      handleScan();
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(initTimer);
      if (window.electronAPI?.removeScanStepListener) {
        window.electronAPI.removeScanStepListener();
      }
      if (window.electronAPI?.removeDeviceMonitorListener) {
        window.electronAPI.removeDeviceMonitorListener();
      }
      if (window.electronAPI?.removeInstallStepListener) {
        window.electronAPI.removeInstallStepListener();
      }
      if (window.electronAPI?.removeDriverUpdatesListener) {
        window.electronAPI.removeDriverUpdatesListener();
      }
    };
  }, []);

  const handleCheckDriverUpdates = async () => {
    if (isCheckingDriverUpdates) return;
    setIsCheckingDriverUpdates(true);
    addLog('info', 'Checking GitHub driver manifest for newer INF & tool updates...');
    try {
      if (window.electronAPI?.checkDriverUpdates) {
        const res = await window.electronAPI.checkDriverUpdates();
        if (res?.packages) {
          setPackageStates(prev => {
            const next = { ...prev };
            for (const [id, data] of Object.entries(res.packages)) {
              next[id] = {
                ...next[id],
                installed: Boolean(data?.installed),
                version: data?.version || next[id]?.version || null,
                latestVersion: data?.latestVersion || next[id]?.latestVersion || null,
                latestDriverDate: data?.latestDriverDate || next[id]?.latestDriverDate || null,
                changelog: data?.changelog || next[id]?.changelog || null,
                updateSource: data?.updateSource || 'bundled',
                updateAvailable: Boolean(data?.updateAvailable)
              };
            }
            return next;
          });
        }
        setDriverUpdateMeta({
          checkedAt: res?.checkedAt || new Date().toISOString(),
          online: Boolean(res?.online),
          source: res?.source || 'Offline Bundled Manifest'
        });
        const cnt = res?.updatesAvailableCount || 0;
        if (cnt > 0) {
          addLog('warning', `${cnt} driver update(s) available via ${res.source || 'GitHub'}.`);
          notifyToast({
            uniqueID: 'driver-manifest-check',
            type: 'info',
            body: `${cnt} driver ${cnt === 1 ? 'update' : 'updates'} available`,
            actionLabel: 'View',
            onAction: () => setActiveTab('Drivers'),
            autoHideDuration: 5000
          });
        } else {
          addLog('success', `All installed drivers match the latest manifest (${res?.source || 'Offline'}).`);
          notifyToast({
            uniqueID: 'driver-manifest-check',
            type: 'success',
            body: 'All drivers are up to date',
            autoHideDuration: 3500
          });
        }
      }
    } catch (err) {
      addLog('error', `Driver update check failed: ${err.message}`);
    } finally {
      setIsCheckingDriverUpdates(false);
    }
  };

  const handleRefreshMonitorAndScan = async () => {
    window.electronAPI?.getConnectedDevices?.().then((s) => applyMonitorStatusRef.current?.(s)).catch(() => {});
    return handleScan();
  };

  const handleScan = async () => {
    setIsScanning(true);
    addLog('info', '--- Initiating Comprehensive System Driver Scan ---');

    try {
      await window.electronAPI.scanPc();
      addLog('success', 'Full system scan completed successfully. Review packages above.');
    } catch (err) {
      console.error("Scan error:", err);
      addLog('error', `Scan process interrupted: ${err.message || 'Unknown error'}`);
    } finally {
      setIsScanning(false);
    }
  };

  const handleInstall = async () => {
    const toInstall = Object.keys(selectedDrivers).filter(k => selectedDrivers[k]);
    if (toInstall.length === 0) return;

    setIsInstalling(true);
    addLog('info', `--- Initiating 1-Click Installation for: ${toInstall.map(t => t.toUpperCase()).join(', ')} ---`);

    try {
      const results = await window.electronAPI.installDrivers(toInstall);
      if (results.adb && results.adb.success) {
        setDriverStates(prev => ({
          ...prev,
          adb: {
            ...prev.adb,
            scanned: true,
            installed: true,
            path: results.adb.path
          }
        }));
        addLog('success', `ADB Platform-Tools ready at: ${results.adb.path}`);
        addLog('success', 'Windows User PATH updated. ADB & Fastboot commands are globally available.');
      }
      const gRes = results.google || results.google_usb || results.google_bootloader;
      if (gRes && gRes.success) {
        setDriverStates(prev => ({
          ...prev,
          google: {
            ...prev.google,
            scanned: true,
            installed: true,
            name: gRes.name || 'Google USB Bootloader Driver'
          }
        }));
        addLog('success', `${gRes.name || 'Google USB Bootloader Driver'} installed into Windows DriverStore.`);
      }
      const mRes = results.mtk || results.mtk_vcom || results.mtk_brom;
      if (mRes && mRes.success) {
        setDriverStates(prev => ({
          ...prev,
          mtk: {
            ...prev.mtk,
            scanned: true,
            installed: true,
            name: mRes.name || 'MediaTek USB VCOM / Preloader Driver'
          }
        }));
        addLog('success', `${mRes.name || 'MediaTek Drivers'} installed into Windows DriverStore.`);
      }
      if ((results.qualcomm && results.qualcomm.success) || (results.qualcomm_9008 && results.qualcomm_9008.success)) {
        const qRes = results.qualcomm || results.qualcomm_9008;
        setDriverStates(prev => ({
          ...prev,
          qualcomm: {
            ...prev.qualcomm,
            scanned: true,
            installed: true,
            name: qRes.name || 'Qualcomm HS-USB QDLoader 9008 Driver'
          }
        }));
        addLog('success', `${qRes.name || 'Qualcomm HS-USB QDLoader 9008'} installed into Windows DriverStore.`);
      }
      if ((results.unisoc && results.unisoc.success) || (results.unisoc_spd && results.unisoc_spd.success)) {
        const uRes = results.unisoc || results.unisoc_spd;
        setDriverStates(prev => ({
          ...prev,
          unisoc: {
            ...prev.unisoc,
            scanned: true,
            installed: true,
            name: uRes.name || 'Unisoc / Spreadtrum SPD Driver'
          }
        }));
        addLog('success', `${uRes.name || 'Unisoc / Spreadtrum SPD Driver'} installed into Windows DriverStore.`);
      }
      // Surface any driver installation failures clearly
      const failedEntries = Object.entries(results || {}).filter(([, r]) => r && r.success === false);
      const succeededEntries = Object.entries(results || {}).filter(([, r]) => r && r.success);
      failedEntries.forEach(([key, r]) => {
        addLog('error', `${key.toUpperCase()} installation failed: ${r.error || 'Unknown error'}`);
      });

      // Hold 100% completion state for a smooth visual transition
      await new Promise(r => setTimeout(r, 600));
      if (failedEntries.length > 0 && succeededEntries.length === 0) {
        notifyToast({
          uniqueID: 'driver-install',
          type: 'error',
          body: failedEntries[0][1]?.error || 'Driver installation failed',
          autoHideDuration: 5500
        });
      } else if (failedEntries.length > 0) {
        notifyToast({
          uniqueID: 'driver-install',
          type: 'warning',
          body: `Installed ${succeededEntries.length}, ${failedEntries.length} failed — check logs`,
          autoHideDuration: 5000
        });
      } else {
        notifyToast({
          uniqueID: 'driver-install',
          type: 'success',
          body: 'Selected drivers installed successfully',
          autoHideDuration: 4000
        });
      }
      handleScan();
    } catch (err) {
      console.error('Installation error:', err);
      addLog('error', `Installation interrupted: ${err.message || 'Unknown error'}`);
      notifyToast({
        uniqueID: 'driver-install',
        type: 'error',
        body: `Install failed: ${err.message || 'Unknown error'}`,
        autoHideDuration: 5500
      });
    } finally {
      setIsInstalling(false);
    }
  };

  const handleQuickFixDriver = async (target, driverKey) => {
    const installTarget = target || (driverKey === 'qualcomm' ? 'qualcomm_9008' : (driverKey === 'unisoc' ? 'unisoc_spd' : driverKey));
    if (!installTarget) return;

    setIsInstalling(true);
    setIsQuickFixing(true);
    addLog('info', `--- Initiating 1-Click Smart Quick-Fix for: ${installTarget.toUpperCase()} ---`);

    try {
      if (window.electronAPI?.installDrivers) {
        const results = await window.electronAPI.installDrivers([installTarget]);
        const res = results[installTarget] || (driverKey && results[driverKey]) || Object.values(results).find(r => r && r.success);
        if (res && res.success) {
          addLog('success', `Driver fixed and registered in DriverStore: ${res.name || installTarget}`);
          notifyToast({
            uniqueID: 'driver-install',
            type: 'success',
            body: `${res.name || installTarget} fixed and registered`,
            autoHideDuration: 4500
          });
          if (driverKey) {
            setDriverStates(prev => ({
              ...prev,
              [driverKey]: {
                ...prev[driverKey],
                scanned: true,
                installed: true,
                name: res.name || installTarget
              }
            }));
          }
        }
        await new Promise(r => setTimeout(r, 600));
        await handleScan();
      }
    } catch (err) {
      console.error('Quick fix failed:', err);
      addLog('error', `Quick-fix error: ${err.message || 'Unknown error'}`);
      notifyToast({
        uniqueID: 'driver-install',
        type: 'error',
        body: `Quick-fix failed: ${err.message || 'Unknown error'}`,
        autoHideDuration: 5500
      });
    } finally {
      setIsInstalling(false);
      setIsQuickFixing(false);
    }
  };

  const handleInstallDrivers = async (targets = ['adb'], options = { createRestorePoint: true, useRemoteUpdates: false }) => {
    if (!targets || targets.length === 0) return;
    setIsInstalling(true);
    setInstallingTarget(targets.length === 1 ? targets[0] : targets);
    addLog('info', `--- Initiating ${options?.useRemoteUpdates ? 'Update' : 'Installation'} for: ${targets.map(t => t.toUpperCase()).join(', ')} ---`);
    if (!isAdmin && targets.some(t => t !== 'adb')) {
      addLog('warning', 'Administrator permission needed — requesting Windows UAC approval automatically...');
    }
    if (options.createRestorePoint) {
      addLog('info', 'Creating Windows System Restore Point backup first...');
    }

    try {
      if (window.electronAPI?.installDrivers) {
        const results = await window.electronAPI.installDrivers({
          targets,
          createRestorePoint: options.createRestorePoint,
          useRemoteUpdates: Boolean(options?.useRemoteUpdates)
        });

        const succeededTargets = [];
        const failedTargets = [];

        setPackageStates(prev => {
          const next = { ...prev };
          targets.forEach(t => {
            const res = results?.[t];
            if (res && res.success === false) {
              failedTargets.push({ target: t, error: res.error });
            } else {
              succeededTargets.push(t);
              next[t] = {
                ...next[t],
                installed: true,
                updateAvailable: false
              };
            }
          });
          return next;
        });

        failedTargets.forEach(({ target, error }) => {
          addLog('error', `${target.toUpperCase()} installation failed: ${error || 'Unknown error'}`);
        });

        if (succeededTargets.length > 0) {
          addLog('success', `Completed cleanly for: ${succeededTargets.join(', ')}.`);
        }

        if (failedTargets.length > 0 && succeededTargets.length === 0) {
          notifyToast({
            uniqueID: 'driver-install',
            type: 'error',
            body: failedTargets[0].error || `Failed to install ${targets.join(', ').toUpperCase()}`,
            autoHideDuration: 5500
          });
        } else if (failedTargets.length > 0) {
          notifyToast({
            uniqueID: 'driver-install',
            type: 'warning',
            body: `Completed ${succeededTargets.length} package(s), ${failedTargets.length} failed`,
            autoHideDuration: 5000
          });
        } else {
          notifyToast({
            uniqueID: 'driver-install',
            type: 'success',
            body: `Ready: ${succeededTargets.map(t => t.toUpperCase()).join(', ')}`,
            autoHideDuration: 4000
          });
        }
        await handleScan();
      } else {
        addLog('warning', `Driver install simulated for: ${targets.join(', ')} (Mock mode).`);
      }
      await new Promise(r => setTimeout(r, 600));
    } catch (err) {
      console.error('Driver installation error:', err);
      addLog('error', `Installation interrupted: ${err.message || 'Unknown error'}`);
      notifyToast({
        uniqueID: 'driver-install',
        type: 'error',
        body: err.message || 'Driver installation failed',
        autoHideDuration: 5500
      });
    } finally {
      setIsInstalling(false);
      setInstallingTarget(null);
      handleScan();
    }
  };

  const handleRebootDevice = async (mode) => {
    try {
      addLog('info', `Sending reboot command: ${mode}...`);
      if (window.electronAPI?.rebootDevice) {
        const res = await window.electronAPI.rebootDevice(mode);
        addLog('success', res.message || `Rebooting to ${mode}...`);
      } else {
        addLog('warning', `Reboot to ${mode} (Mock - Electron API unavailable)`);
      }
    } catch (err) {
      addLog('error', `Reboot failed: ${err.message}`);
    }
  };

  const handleOpenAdbShell = async () => {
    try {
      addLog('info', 'Opening ADB shell terminal...');
      if (window.electronAPI?.openAdbShell) {
        const res = await window.electronAPI.openAdbShell();
        addLog('success', res.message || 'ADB shell launched in terminal window.');
      } else {
        addLog('warning', 'ADB Shell (Mock - Electron API unavailable)');
      }
    } catch (err) {
      addLog('error', `Failed to open ADB shell: ${err.message}`);
    }
  };

  const handleOpenPhoneStorage = async (path) => {
    try {
      addLog('info', 'Opening phone internal storage in File Explorer...');
      if (window.electronAPI?.openPhoneStorage) {
        const res = await window.electronAPI.openPhoneStorage(path);
        addLog('success', res.message || 'Phone storage opened in Windows File Explorer.');
      } else {
        addLog('warning', 'Phone Storage (Mock - Electron API unavailable)');
      }
    } catch (err) {
      addLog('error', `Failed to open phone storage: ${err.message}`);
    }
  };

  const handleElevateAdmin = async () => {
    if (isAdmin) {
      addLog('info', 'Driver Hub is already running with Administrator privileges.');
      return;
    }

    setIsElevating(true);
    addLog('warning', 'Requesting Administrator permissions via Windows UAC prompt...');

    try {
      if (window.electronAPI?.relaunchAsAdmin) {
        const res = await window.electronAPI.relaunchAsAdmin();
        if (!res || !res.success) {
          setIsElevating(false);
          addLog('warning', 'Administrator relaunch was cancelled or denied by user.');
        }
      } else {
        setTimeout(() => {
          setIsElevating(false);
          setIsAdmin(true);
          addLog('success', 'Driver Hub elevated to Administrator mode (Simulated).');
        }, 1200);
      }
    } catch (err) {
      setIsElevating(false);
      addLog('error', `Elevation error: ${err.message || 'Unknown error'}`);
    }
  };

  const selectedCount = Object.values(selectedDrivers).filter(Boolean).length;

  const isAnyDeviceConnected = deviceStatus.connected;
  const hasPendingAppUpdate =
    updateState.status === 'update_available' ||
    updateState.status === 'downloaded' ||
    updateState.status === 'downloading';

  const driverUpdateCount = useMemo(
    () => Object.values(packageStates).filter(p => Boolean(p?.updateAvailable)).length,
    [packageStates]
  );

  const recommendedDashboardKeys = useMemo(() => {
    if (!deviceStatus.connected || !Array.isArray(deviceStatus.recommendedDrivers)) {
      return new Set();
    }
    return new Set(deviceStatus.recommendedDrivers.map(d => d.dashboardKey).filter(Boolean));
  }, [deviceStatus.connected, deviceStatus.recommendedDrivers]);

  const missingRecommendedPackageIds = useMemo(() => {
    if (!deviceStatus.connected || !Array.isArray(deviceStatus.recommendedDrivers)) return [];
    return deviceStatus.recommendedDrivers
      .filter(d => d.id && !packageStates[d.id]?.installed)
      .map(d => d.id);
  }, [deviceStatus.connected, deviceStatus.recommendedDrivers, packageStates]);

  const activityLogs = useMemo(
    () => logs.map(l => ({ time: l.time, text: l.text, highlight: l.type === 'success' })),
    [logs]
  );

  const actionsRef = useRef({});
  actionsRef.current = {
    handleScan,
    handleRefreshMonitorAndScan,
    handleCheckDriverUpdates,
    handleInstallDrivers,
    handleRebootDevice,
    handleOpenAdbShell,
    handleOpenPhoneStorage,
    handleElevateAdmin,
    handleCheckAppUpdates,
    handleDownloadAppUpdate,
    handleInstallAppUpdate,
    applyTheme
  };

  const stableCallbacks = useMemo(() => ({
    onScan: () => actionsRef.current.handleScan(),
    onRefreshMonitor: () => actionsRef.current.handleRefreshMonitorAndScan(),
    onCheckDriverUpdates: () => actionsRef.current.handleCheckDriverUpdates(),
    onInstallDrivers: (...args) => actionsRef.current.handleInstallDrivers(...args),
    onOpenPhoneStorage: (...args) => actionsRef.current.handleOpenPhoneStorage(...args),
    onRebootBootloader: () => actionsRef.current.handleRebootDevice('bootloader'),
    onRebootRecovery: () => actionsRef.current.handleRebootDevice('recovery'),
    onRebootSystem: () => actionsRef.current.handleRebootDevice('system'),
    onOpenAdbShell: () => actionsRef.current.handleOpenAdbShell(),
    onElevateAdmin: () => actionsRef.current.handleElevateAdmin(),
    onCheckForUpdates: () => actionsRef.current.handleCheckAppUpdates(false),
    onDownloadUpdate: () => actionsRef.current.handleDownloadAppUpdate(),
    onInstallUpdate: () => actionsRef.current.handleInstallAppUpdate(),
    onThemeChange: (newTheme, event) => actionsRef.current.applyTheme(newTheme, event, false),
    navDrivers: () => setActiveTab('Drivers'),
    navMonitor: () => setActiveTab('Device Monitor'),
    navRescue: () => setActiveTab('Emergency Rescue'),
    navDashboard: () => setActiveTab('Dashboard')
  }), [setActiveTab]);

  const commandItems = useMemo(() => {
    const items = [
      { id: 'nav:Dashboard', label: 'Go to Dashboard', auxiliaryData: { group: 'Navigation', hint: 'Tab', aliases: ['home', 'overview', 'main'] } },
      { id: 'nav:Drivers', label: 'Go to Drivers', auxiliaryData: { group: 'Navigation', hint: 'Tab', aliases: ['packages', 'adb', 'mtk', 'qualcomm', 'unisoc', 'restore'] } },
      { id: 'nav:Device Explorer', label: 'Go to Device Explorer', auxiliaryData: { group: 'Navigation', hint: '17k+ DB', aliases: ['explorer', 'phones', 'catalog', 'search', 'mfdl', 'chipset'] } },
      { id: 'nav:Screen Mirror', label: 'Go to Screen Mirror', auxiliaryData: { group: 'Navigation', hint: 'scrcpy', aliases: ['mirror', 'scrcpy', 'display', 'cast', 'screen', 'screenshot'] } },
      { id: 'nav:Phone Webcam', label: 'Go to Phone Webcam', auxiliaryData: { group: 'Navigation', hint: 'Camera', aliases: ['webcam', 'camera', 'cam', 'obs', 'zoom', 'meet', 'mic'] } },
      { id: 'nav:Power Toolbox', label: 'Go to Power Toolbox', auxiliaryData: { group: 'Navigation', hint: 'Health & Debloat', aliases: ['toolbox', 'battery', 'health', 'debloat', 'bloatware', 'cycles', 'ram'] } },
      { id: 'nav:Emergency Rescue', label: 'Go to Emergency Rescue', auxiliaryData: { group: 'Navigation', hint: 'Broken Display', aliases: ['rescue', 'broken', 'dead', 'otg', 'unlock', 'backup', 'xray'] } },
      { id: 'nav:Platform Tools', label: 'Go to Platform Tools', auxiliaryData: { group: 'Navigation', hint: 'Tab', aliases: ['adb', 'fastboot', 'terminal', 'shell', 'path'] } },
      { id: 'nav:Device Monitor', label: 'Go to Device Monitor', auxiliaryData: { group: 'Navigation', hint: 'Tab', aliases: ['usb', 'diagnostics', 'live', 'phone', 'reboot'] } },
      { id: 'nav:Settings', label: 'Go to Settings', auxiliaryData: { group: 'Navigation', hint: 'Tab', aliases: ['theme', 'language', 'preferences', 'about'] } },
      { id: 'action:scan', label: 'Scan PC for installed drivers', auxiliaryData: { group: 'Drivers', hint: 'Action', aliases: ['scan', 'refresh', 'detect', 'check'] } },
      { id: 'action:install-selected', label: `Install selected drivers (${selectedCount})`, auxiliaryData: { group: 'Drivers', hint: 'Install', aliases: ['install', 'setup', 'fix'] } },
      { id: 'action:copy-logs', label: 'Copy terminal console logs', auxiliaryData: { group: 'Utilities', hint: 'Clipboard', aliases: ['copy', 'logs', 'console'] } },
      { id: 'action:check-updates', label: 'Check for Driver Hub updates', auxiliaryData: { group: 'Utilities', hint: 'OTA', aliases: ['update', 'release', 'version', 'ota'] } },
      { id: 'action:device-manager', label: 'Open Windows Device Manager', auxiliaryData: { group: 'Utilities', hint: 'devmgmt.msc', aliases: ['devmgmt', 'windows', 'ports'] } }
    ];

    if (deviceStatus.driverError && deviceStatus.missingDriverInfo) {
      items.push({
        id: 'action:quick-fix',
        label: `Fix missing driver (${deviceStatus.missingDriverInfo.driverKey || 'Device'})`,
        auxiliaryData: { group: 'Quick Fix', hint: `Code ${deviceStatus.missingDriverInfo.errorCode || '28'}`, aliases: ['fix', 'code 28', 'repair'] }
      });
    }

    if (deviceStatus.adb) {
      items.push(
        { id: 'device:reboot-bootloader', label: 'Reboot device to Bootloader', auxiliaryData: { group: 'Connected Device', hint: 'Fastboot', aliases: ['fastboot', 'bootloader', 'restart'] } },
        { id: 'device:reboot-recovery', label: 'Reboot device to Recovery', auxiliaryData: { group: 'Connected Device', hint: 'Recovery', aliases: ['recovery', 'restart'] } },
        { id: 'device:open-storage', label: 'Open phone internal storage', auxiliaryData: { group: 'Connected Device', hint: 'Explorer', aliases: ['files', 'mtp', 'explorer', 'sdcard'] } }
      );
    }

    items.push(
      { id: 'theme:light', label: 'Switch theme to Light', auxiliaryData: { group: 'Appearance', hint: 'Light', aliases: ['light', 'bright', 'day'] } },
      { id: 'theme:dark', label: 'Switch theme to Dark', auxiliaryData: { group: 'Appearance', hint: 'Dark', aliases: ['dark', 'night'] } },
      { id: 'theme:system', label: 'Use System theme preference', auxiliaryData: { group: 'Appearance', hint: 'Auto', aliases: ['system', 'windows', 'auto'] } }
    );

    return items;
  }, [selectedCount, deviceStatus.adb, deviceStatus.driverError, deviceStatus.missingDriverInfo]);

  const commandSource = useMemo(
    () => createStaticSource(commandItems, { keywords: (item) => item.auxiliaryData?.aliases ?? [] }),
    [commandItems]
  );

  const handleCommandSelect = (commandId) => {
    if (!commandId) return;
    haptic.tick();
    if (commandId.startsWith('nav:')) {
      const targetTab = commandId.slice(4);
      if (targetTab === 'Settings') {
        setSettingsNavRequest({ view: 'settings', nonce: Date.now() });
      }
      setActiveTab(targetTab);
      return;
    }
    if (commandId === 'action:scan') {
      if (!isScanning && !isInstalling) handleScan();
      return;
    }
    if (commandId === 'action:install-selected') {
      if (!isInstalling && !isScanning && selectedCount > 0) handleInstall();
      return;
    }
    if (commandId === 'action:copy-logs') {
      copyLogsToClipboard();
      return;
    }
    if (commandId === 'action:check-updates') {
      openSettingsAbout();
      handleCheckAppUpdates(false);
      return;
    }
    if (commandId === 'action:device-manager') {
      window.electronAPI?.openDeviceManager?.();
      return;
    }
    if (commandId === 'action:quick-fix') {
      handleQuickFixDriver(deviceStatus.missingDriverInfo?.target, deviceStatus.missingDriverInfo?.driverKey);
      return;
    }
    if (commandId === 'device:reboot-bootloader') {
      handleRebootDevice('bootloader');
      return;
    }
    if (commandId === 'device:reboot-recovery') {
      handleRebootDevice('recovery');
      return;
    }
    if (commandId === 'device:open-storage') {
      handleOpenPhoneStorage();
      return;
    }
    if (commandId.startsWith('theme:')) {
      applyTheme(commandId.slice(6), null, false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-full bg-[#fafafa] dark:bg-[#141415] text-neutral-900 dark:text-[#ededed] overflow-hidden font-sans relative transition-colors duration-200 select-none">
      {/* Subtle Brand Atmosphere (Dynamic tint feeding Liquid Glass chrome across scenes) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-100 dark:opacity-95 transition-[background-image] duration-300"
        style={{
          backgroundImage: isClearWebGL
            ? 'radial-gradient(66% 52% at 14% 8%, var(--dh-ambient-a, rgba(16, 185, 129, 0.28)), transparent 70%), radial-gradient(54% 48% at 86% 90%, var(--dh-ambient-b, rgba(14, 165, 233, 0.22)), transparent 72%), radial-gradient(40% 38% at 58% 18%, var(--dh-ambient-c, rgba(52, 211, 153, 0.18)), transparent 70%)'
            : 'radial-gradient(64% 48% at 14% 6%, var(--dh-ambient-a, rgba(16, 185, 129, 0.14)), transparent 72%), radial-gradient(52% 45% at 88% 92%, var(--dh-ambient-b, rgba(14, 165, 233, 0.095)), transparent 74%)'
        }}
      />

      {/* 1. TOP UNIFIED TITLE BAR (Continuous edge-to-edge Liquid Glass Chrome) */}
      <header
        onDoubleClick={(e) => {
          if (e.target.closest('.no-drag-region')) return;
          window.electronAPI?.windowToggleMaximize?.();
        }}
        className="h-10 w-full dh-glass-header border-b flex items-center justify-between pl-4 pr-0 select-none drag-region shrink-0 z-40 transition-colors"
      >
        <div className="flex items-center gap-2 no-drag-region" data-icon-trigger>
          <span className="w-6 h-6 rounded-md bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center shrink-0">
            <MonitorSmartphone className="w-3.5 h-3.5 stroke-[1.75] text-emerald-600 dark:text-emerald-400 shrink-0" />
          </span>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold text-[15px] tracking-tight leading-none text-neutral-900 dark:text-[#ededed]">
              <span className="text-emerald-600 dark:text-emerald-400">Driver</span> Hub
            </span>
            <span className="text-xs text-neutral-500 dark:text-[#85858b] font-normal leading-none">
              {t('header.subtitle')}
            </span>
          </div>
        </div>

        <div className="flex items-stretch h-full no-drag-region shrink-0">
        {/* Custom Seamless Windows Caption Controls (Zero broken titleBarOverlay step) */}
        <div className="flex items-stretch h-full no-drag-region shrink-0">
          <button
            type="button"
            aria-label="Minimize window"
            onClick={() => window.electronAPI?.windowMinimize?.()}
            className="w-11 h-full flex items-center justify-center text-neutral-600 dark:text-[#a1a1a6] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-neutral-900 dark:hover:text-[#ededed] transition-colors cursor-pointer"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M1.5 5.25H8.5" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
            onClick={() => window.electronAPI?.windowToggleMaximize?.()}
            className="w-11 h-full flex items-center justify-center text-neutral-600 dark:text-[#a1a1a6] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-neutral-900 dark:hover:text-[#ededed] transition-colors cursor-pointer"
          >
            {isMaximized ? (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path d="M3 2.5H7.5V7" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round" />
                <rect x="1.5" y="3.5" width="5" height="5" rx="0.6" stroke="currentColor" strokeWidth="1.05" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <rect x="1.75" y="1.75" width="6.5" height="6.5" rx="0.7" stroke="currentColor" strokeWidth="1.05" />
              </svg>
            )}
          </button>
          <button
            type="button"
            aria-label="Close window"
            onClick={() => window.electronAPI?.windowClose?.()}
            className="w-11 h-full flex items-center justify-center text-neutral-600 dark:text-[#a1a1a6] hover:bg-[#e81123] hover:text-white transition-colors cursor-pointer"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M2 2L8 8M8 2L2 8" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        </div>
      </header>

      {/* 2. BODY CONTAINER BELOW TITLE BAR */}
      <div className="flex flex-1 overflow-hidden h-[calc(100vh-40px)] w-full relative z-10">
        {/* LEFT FLOATING GLASS SIDEBAR ISLAND */}
        <aside className="py-3 pl-3 pr-0 h-full relative z-10 no-drag-region shrink-0 select-none flex">
          <div className="w-[224px] dh-glass-chrome dh-floating-panel border rounded-2xl flex flex-col justify-between p-3.5 h-full transition-colors overflow-y-auto no-scrollbar">
          <div className="flex flex-col gap-3">
            <div className="pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  haptic.tick();
                  setIsCommandPaletteOpen(true);
                }}
                aria-label="Open command palette (Ctrl+K)"
                className="group w-full h-9 px-3 rounded-lg bg-black/[0.035] hover:bg-black/[0.06] dark:bg-white/[0.04] dark:hover:bg-white/[0.07] border border-transparent hover:border-black/[0.06] dark:hover:border-white/[0.06] flex items-center justify-between gap-2 text-[13px] text-neutral-600 dark:text-[#a1a1a6] transition-colors cursor-pointer active:scale-[0.98]"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="w-4 h-4 flex items-center justify-center shrink-0">
                    <Search className="w-4 h-4 stroke-[1.75] text-neutral-500 dark:text-[#85858b] group-hover:text-neutral-800 dark:group-hover:text-[#ededed] transition-colors" />
                  </span>
                  <span className="truncate font-normal group-hover:text-neutral-900 dark:group-hover:text-[#ededed] transition-colors">Quick search</span>
                </span>
                <span className="text-[11px] font-mono text-neutral-400 dark:text-[#73737a] shrink-0">
                  Ctrl K
                </span>
              </button>
            </div>

            <LayoutGroup id="sidebar-nav">
              <div className="flex flex-col">
                <span className="text-[11px] font-medium text-neutral-500 dark:text-[#73737a] px-3 pt-1 pb-1.5 select-none">
                  {t('nav.zoneCore', 'Core')}
                </span>
                <nav className="flex flex-col gap-0.5">
                  <NavItem icon={LayoutDashboard} label={t('nav.dashboard')} active={activeTab === 'Dashboard'} onClick={() => setActiveTab('Dashboard')} />
                  <NavItem icon={Download} label={t('nav.drivers')} active={activeTab === 'Drivers'} badgeCount={driverUpdateCount} onClick={() => setActiveTab('Drivers')} />
                  <NavItem icon={Smartphone} label={t('nav.deviceExplorer', 'Device Explorer')} active={activeTab === 'Device Explorer'} onClick={() => setActiveTab('Device Explorer')} />
                </nav>

                <span className="text-[11px] font-medium text-neutral-500 dark:text-[#73737a] px-3 pt-4 pb-1.5 select-none">
                  {t('nav.zoneTools', 'Tools')}
                </span>
                <nav className="flex flex-col gap-0.5">
                  <NavItem icon={TvMinimalPlay} label={t('nav.screenMirror', 'Screen Mirror')} active={activeTab === 'Screen Mirror'} onClick={() => setActiveTab('Screen Mirror')} />
                  <NavItem icon={Webcam} label={t('nav.phoneWebcam', 'Phone Webcam')} active={activeTab === 'Phone Webcam'} onClick={() => setActiveTab('Phone Webcam')} />
                  <NavItem icon={Toolbox} label={t('nav.powerToolbox', 'Power Toolbox')} active={activeTab === 'Power Toolbox'} onClick={() => setActiveTab('Power Toolbox')} />
                  <NavItem icon={ShieldHeart} label={t('nav.emergencyRescue', 'Emergency Rescue')} active={activeTab === 'Emergency Rescue'} onClick={() => setActiveTab('Emergency Rescue')} />
                  <NavItem icon={MonitorSmartphone} label={t('nav.deviceMonitor')} active={activeTab === 'Device Monitor'} onClick={() => setActiveTab('Device Monitor')} />
                  <NavItem icon={Terminal} label={t('nav.platformTools')} active={activeTab === 'Platform Tools'} onClick={() => setActiveTab('Platform Tools')} />
                </nav>

                <span className="text-[11px] font-medium text-neutral-500 dark:text-[#73737a] px-3 pt-4 pb-1.5 select-none">
                  {t('nav.zoneSystem', 'System')}
                </span>
                <nav className="flex flex-col gap-0.5">
                  <NavItem
                    icon={Settings}
                    label={t('nav.settings')}
                    active={activeTab === 'Settings'}
                    badgeCount={hasPendingAppUpdate ? 1 : 0}
                    onClick={() => {
                      setSettingsNavRequest({ view: 'settings', nonce: Date.now() });
                      setActiveTab('Settings');
                    }}
                  />
                </nav>
              </div>
            </LayoutGroup>
          </div>

          <div className="pt-2">
            {isAdmin ? (
              <div 
                data-icon-trigger
                className="w-full overflow-hidden bg-emerald-500/[0.08] dark:bg-emerald-950/30 border border-emerald-500/25 dark:border-emerald-500/30 rounded-xl p-3 text-xs relative transition-colors"
                title="Driver Hub is running with Administrator privileges"
              >
                <div className="flex items-center justify-between gap-2 mb-1 min-w-0">
                  <div className="flex items-center gap-1.5 font-medium text-emerald-950 dark:text-emerald-200 min-w-0 flex-1">
                    <ShieldCheck className="w-4 h-4 stroke-[1.75] text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{t('sidebar.windows')}</span>
                  </div>
                  <span className="flex items-center gap-1 text-[10.5px] font-medium px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    {t('sidebar.admin')}
                  </span>
                </div>
                <div className="text-emerald-800/80 dark:text-emerald-400/80 text-[11px] leading-snug">
                  {t('sidebar.adminActive')}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleElevateAdmin}
                disabled={isElevating}
                className="w-full overflow-hidden text-left group bg-white hover:bg-neutral-50 dark:bg-[#19191b] dark:hover:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-3 text-xs transition-colors duration-150 cursor-pointer active:scale-[0.98] disabled:opacity-70"
                title="Click to relaunch Driver Hub as Administrator"
              >
                <div className="flex items-center justify-between gap-2 mb-1 min-w-0">
                  <div className="flex items-center gap-1.5 font-medium text-neutral-800 dark:text-[#ededed] min-w-0 flex-1">
                    <ShieldAlert className="w-4 h-4 stroke-[1.75] text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="truncate">{t('sidebar.windows')}</span>
                  </div>
                  <span className="flex items-center gap-1 text-[10.5px] font-medium px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 shrink-0">
                    {isElevating ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        <span>UAC...</span>
                      </>
                    ) : (
                      <span>{t('sidebar.elevate')}</span>
                    )}
                  </span>
                </div>
                <div className="text-neutral-500 dark:text-[#85858b] text-[11px] leading-snug">
                  {isElevating ? t('sidebar.uacPrompt') : t('sidebar.runAsAdmin')}
                </div>
              </button>
            )}
          </div>
          </div>
        </aside>
        <div ref={viewsContainerRef} className="flex-1 h-full min-w-0 flex overflow-hidden relative">
          {/* VIEW 1: Device Monitor */}
          {(visitedTabs.has('Device Monitor') || activeTab === 'Device Monitor') && (
            <ClearGlassScope active={activeTab === 'Device Monitor'}>
              <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Device Monitor' ? "animate-motion-tab-enter" : "hidden")}>
                <Suspense fallback={null}>
                  <DeviceMonitorPage
                    deviceStatus={deviceStatus}
                    onRefresh={stableCallbacks.onRefreshMonitor}
                    onNavigateToDrivers={stableCallbacks.navDrivers}
                    onNavigateToRescue={stableCallbacks.navRescue}
                    onOpenPhoneStorage={stableCallbacks.onOpenPhoneStorage}
                    onRebootBootloader={stableCallbacks.onRebootBootloader}
                    onRebootRecovery={stableCallbacks.onRebootRecovery}
                    onRebootSystem={stableCallbacks.onRebootSystem}
                    onOpenShell={stableCallbacks.onOpenAdbShell}
                    activityLogs={activityLogs}
                    isRefreshing={isScanning}
                    isActive={activeTab === 'Device Monitor'}
                  />
                </Suspense>
              </div>
            </ClearGlassScope>
          )}

        {/* VIEW 2: Drivers */}
        {(visitedTabs.has('Drivers') || activeTab === 'Drivers') && (
          <ClearGlassScope active={activeTab === 'Drivers'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Drivers' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <DriversPage
                  packageStates={packageStates}
                  deviceStatus={deviceStatus}
                  isScanning={isScanning}
                  isInstalling={isInstalling}
                  installingTarget={installingTarget}
                  installProgress={installProgress}
                  driverUpdateMeta={driverUpdateMeta}
                  isCheckingUpdates={isCheckingDriverUpdates}
                  onScan={stableCallbacks.onScan}
                  onCheckDriverUpdates={stableCallbacks.onCheckDriverUpdates}
                  onInstallDrivers={stableCallbacks.onInstallDrivers}
                  onNotifyToast={notifyToast}
                  addLog={addLog}
                  isActive={activeTab === 'Drivers'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 2B: Device Explorer (17,074+ MFDL Offline + Cloud Sync Catalog) */}
        {(visitedTabs.has('Device Explorer') || activeTab === 'Device Explorer') && (
          <ClearGlassScope active={activeTab === 'Device Explorer'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Device Explorer' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <DeviceExplorerPage
                  packageStates={packageStates}
                  isInstalling={isInstalling}
                  onInstallDrivers={stableCallbacks.onInstallDrivers}
                  onNavigateToMonitor={stableCallbacks.navMonitor}
                  onNotifyToast={notifyToast}
                  addLog={addLog}
                  isActive={activeTab === 'Device Explorer'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 2C: Screen Mirror (scrcpy Display & Input Engine) */}
        {(visitedTabs.has('Screen Mirror') || activeTab === 'Screen Mirror') && (
          <ClearGlassScope active={activeTab === 'Screen Mirror'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Screen Mirror' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <ScreenMirrorPage
                  deviceStatus={deviceStatus}
                  isAdmin={isAdmin}
                  onNavigateToMonitor={stableCallbacks.navMonitor}
                  onNotifyToast={notifyToast}
                  addLog={addLog}
                  isActive={activeTab === 'Screen Mirror'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 2C-2: Phone Webcam (Independent Camera2 Studio Engine) */}
        {(visitedTabs.has('Phone Webcam') || activeTab === 'Phone Webcam') && (
          <ClearGlassScope active={activeTab === 'Phone Webcam'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Phone Webcam' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <PhoneWebcamPage
                  deviceStatus={deviceStatus}
                  isAdmin={isAdmin}
                  onNavigateToMonitor={stableCallbacks.navMonitor}
                  onNotifyToast={notifyToast}
                  addLog={addLog}
                  isActive={activeTab === 'Phone Webcam'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 2D: Power Toolbox (Hardware Diagnostics & 1-Click ADB Debloater) */}
        {(visitedTabs.has('Power Toolbox') || activeTab === 'Power Toolbox') && (
          <ClearGlassScope active={activeTab === 'Power Toolbox'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Power Toolbox' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <PowerToolboxPage
                  deviceStatus={deviceStatus}
                  onNavigateToMonitor={stableCallbacks.navMonitor}
                  onNotifyToast={notifyToast}
                  addLog={addLog}
                  isActive={activeTab === 'Power Toolbox'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 2E: Emergency Rescue (Dead-Phone X-Ray, OTG Mouse, Remote Unlock & Media Backup) */}
        {(visitedTabs.has('Emergency Rescue') || activeTab === 'Emergency Rescue') && (
          <ClearGlassScope active={activeTab === 'Emergency Rescue'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Emergency Rescue' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <EmergencyRescuePage
                  deviceStatus={deviceStatus}
                  onNavigateToDrivers={stableCallbacks.navDrivers}
                  onNotifyToast={notifyToast}
                  addLog={addLog}
                  isActive={activeTab === 'Emergency Rescue'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 3: Platform Tools */}
        {(visitedTabs.has('Platform Tools') || activeTab === 'Platform Tools') && (
          <ClearGlassScope active={activeTab === 'Platform Tools'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Platform Tools' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <PlatformToolsPage 
                  deviceStatus={deviceStatus}
                  isInstalling={isInstalling}
                  installingTarget={installingTarget}
                  installProgress={installProgress}
                  onInstallDrivers={stableCallbacks.onInstallDrivers}
                  onScan={stableCallbacks.onScan}
                  onNavigateToDashboard={stableCallbacks.navDashboard}
                  onNavigateToDeviceMonitor={stableCallbacks.navMonitor}
                  addLog={addLog}
                  isActive={activeTab === 'Platform Tools'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 4: Settings */}
        {(visitedTabs.has('Settings') || activeTab === 'Settings') && (
          <ClearGlassScope active={activeTab === 'Settings'}>
            <div className={cn("flex-1 h-full min-w-0 flex flex-col", activeTab === 'Settings' ? "animate-motion-tab-enter" : "hidden")}>
              <Suspense fallback={null}>
                <SettingsPage 
                  theme={theme}
                  onThemeChange={stableCallbacks.onThemeChange}
                  isAdmin={isAdmin}
                  onElevateAdmin={stableCallbacks.onElevateAdmin}
                  addLog={addLog}
                  appBuildInfo={appBuildInfo}
                  updateState={updateState}
                  onCheckForUpdates={stableCallbacks.onCheckForUpdates}
                  onDownloadUpdate={stableCallbacks.onDownloadUpdate}
                  onInstallUpdate={stableCallbacks.onInstallUpdate}
                  navRequest={settingsNavRequest}
                  isActive={activeTab === 'Settings'}
                />
              </Suspense>
            </div>
          </ClearGlassScope>
        )}

        {/* VIEW 5: Dashboard */}
        <ClearGlassScope active={activeTab === 'Dashboard'}>
        <div className={cn("flex-1 h-full min-w-0 flex select-none", activeTab === 'Dashboard' ? "animate-motion-tab-enter" : "hidden")}>
            {/* MAIN CONTENT AREA */}
            <motion.div layoutScroll className="flex-1 flex flex-col h-full bg-transparent relative px-5 pt-5 pb-6 no-drag-region overflow-y-auto min-w-[380px] select-none">
              <div data-scroll-spring className="max-w-4xl w-full mx-auto flex-1 flex flex-col gap-4">
          
          {/* Header Row */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[21px] font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight whitespace-nowrap">
                {t('dashboard.title')}
              </h2>
              <p className="text-neutral-500 dark:text-[#a1a1a6] text-xs mt-1 font-normal">
                {t('dashboard.subtitle')}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0" data-icon-trigger>
              <CleanTooltip content="Scan PC for installed drivers" placement="above">
                <AdaptiveButton
                  variant="secondary"
                  size="sm"
                  disabled={isScanning || isInstalling}
                  onClick={handleScan}
                  label={isScanning ? t('dashboard.scanning') : t('drivers.scanAll')}
                  icon={isScanning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 stroke-[1.75] text-neutral-500 dark:text-[#85858b]" />
                  )}
                  className="h-9 px-3 rounded-lg text-xs text-neutral-700 dark:text-[#ededed] bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325]"
                />
              </CleanTooltip>

              <CleanTooltip content={selectedCount === 0 ? 'Select at least one driver to install' : 'Install selected drivers'} placement="above">
                <AdaptiveButton
                  variant="primary"
                  size="md"
                  disabled={isInstalling || isScanning || selectedCount === 0}
                  onClick={handleInstall}
                  label={isInstalling ? t('dashboard.installing') : t('dashboard.installSelected')}
                  icon={isInstalling ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 stroke-[1.75]" />
                  )}
                  endContent={selectedCount > 0 && !isInstalling ? (
                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 bg-black/15 dark:bg-black/20 rounded-md text-[11px] font-mono font-medium tabular-nums leading-none">
                      {selectedCount}
                    </span>
                  ) : null}
                  className="h-9 px-3.5 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                />
              </CleanTooltip>
            </div>
          </div>

          {/* FLUID STACK: DYNAMIC SMART CARD (0) + DRIVER PACKAGES (1-5) + CONSOLE (6) */}
          <LayoutGroup id="dashboard-fluid-stack">
            <div className="flex flex-col gap-2">
              <AnimatePresence mode="popLayout" initial={false}>
                {deviceStatus.connected && (
                  <motion.div
                    key="device-smart-card"
                    initial={{ opacity: 0, y: -12 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      transition: {
                        opacity: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
                        y: DROPLET_SPRING
                      }
                    }}
                    exit={{ opacity: 0, y: -8, transition: GLASS_EXIT }}
                    className="relative mb-1 z-0"
                  >
                    <div data-icon-trigger className="rounded-xl p-4 relative">
                      <div
                        aria-hidden="true"
                        className={cn(
                          "dh-surface-card pointer-events-none absolute inset-0 rounded-[inherit] transition-colors duration-200",
                          deviceStatus.driverError
                            ? "bg-white dark:bg-[#19191b] border border-amber-500/50 dark:border-amber-500/40 shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                            : "bg-white dark:bg-[#19191b] border border-emerald-600/35 dark:border-emerald-500/35 shadow-[0_1px_2px_rgba(0,0,0,0.05)]"
                        )}
                      />
                      <div className="relative z-10">
                        <AnimatePresence mode="wait" initial={false}>
                          <motion.div
                            key={deviceStatus.driverError ? 'driver-error' : 'device-ready'}
                            initial={{ opacity: 0, y: 4 }}
                            animate={{
                              opacity: 1,
                              y: 0,
                              transition: {
                                opacity: { duration: 0.16, ease: [0.22, 1, 0.36, 1] },
                                y: DROPLET_SPRING
                              }
                            }}
                            exit={{ opacity: 0, y: -3, transition: { duration: 0.12, ease: [0.4, 0, 1, 1] } }}
                          >
                        {deviceStatus.driverError ? (
                          /* ERROR / DRIVER MISSING STATE */
                          <div className="flex flex-col gap-3">
                            <div className="flex items-start justify-between gap-4 flex-wrap sm:flex-nowrap">
                              <div className="flex items-start gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0 mt-0.5 text-amber-600 dark:text-amber-400">
                                  <AlertTriangle className="w-4 h-4 stroke-[1.75]" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap mb-1">
                                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 tabular-nums">
                                      Driver missing · Code {deviceStatus.missingDriverInfo?.errorCode || '28'}
                                    </span>
                                    {(deviceStatus.chipset || deviceStatus.missingDriverInfo?.chipset) && (
                                      <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06] flex items-center gap-1">
                                        <Cpu className="w-3 h-3 text-neutral-500 dark:text-[#85858b]" />
                                        <span>{deviceStatus.chipset || deviceStatus.missingDriverInfo?.chipset}</span>
                                      </span>
                                    )}
                                    {deviceStatus.missingDriverInfo?.problemName && (
                                      <span className="text-[11px] font-mono text-neutral-500 dark:text-[#85858b] truncate max-w-[240px]">
                                        {deviceStatus.missingDriverInfo.problemName}
                                      </span>
                                    )}
                                  </div>
                                  <h4 className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-snug">
                                    {deviceStatus.model || deviceStatus.brand || 'Connected Device'} — Action required
                                  </h4>
                                  <p className="text-xs text-neutral-600 dark:text-[#a1a1a6] mt-1 leading-relaxed">
                                    {deviceStatus.missingDriverInfo?.description || 'Windows detected this device, but cannot communicate with it because the required driver is missing in Device Manager.'}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-col items-end gap-1.5 shrink-0 sm:self-center">
                                <CleanTooltip content="Automatically install missing Windows driver" placement="above">
                                  <AdaptiveActionButton
                                    onAction={() => handleQuickFixDriver(deviceStatus.missingDriverInfo?.target, deviceStatus.missingDriverInfo?.driverKey)}
                                    disabled={isInstalling || isQuickFixing}
                                    isPending={isQuickFixing}
                                    pendingLabel="Fixing driver"
                                    successLabel="Driver fixed"
                                    icon={<Zap className="w-3.5 h-3.5" />}
                                    className="h-9 px-3.5 rounded-lg text-xs bg-amber-600 hover:bg-amber-700 text-white"
                                    clearClassName="!bg-amber-600 text-white !h-9"
                                  >
                                    Fix and install driver
                                  </AdaptiveActionButton>
                                </CleanTooltip>
                                <CleanTooltip content="Open Windows Device Manager (devmgmt.msc)" placement="below">
                                  <button
                                    onClick={() => window.electronAPI?.openDeviceManager?.()}
                                    className="text-[11px] text-neutral-500 dark:text-[#85858b] hover:text-neutral-800 dark:hover:text-[#ededed] underline flex items-center gap-1 transition-colors cursor-pointer"
                                  >
                                    <span>Open Device Manager</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                </CleanTooltip>
                              </div>
                            </div>

                            {/* Quick-fix Progress Bar */}
                            <FluidAccordion isOpen={isQuickFixing} innerClassName="mt-1 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                              <div className="flex items-center justify-between text-[11px] font-medium text-neutral-700 dark:text-[#a1a1a6] mb-1.5">
                                <span className="flex items-center gap-1.5">
                                  <Loader2 className="w-3 h-3 animate-spin text-amber-600 dark:text-amber-400" />
                                  <span>Installing driver into Windows DriverStore</span>
                                </span>
                                <span className="tabular-nums font-mono">Installing</span>
                              </div>
                              <div className="w-full bg-neutral-200 dark:bg-[#232325] rounded-full h-1.5 overflow-hidden">
                                <div className="bg-amber-500 h-1.5 rounded-full transition-[width] duration-300 w-3/4" />
                              </div>
                            </FluidAccordion>
                          </div>
                        ) : (
                          /* HEALTHY / CONNECTED STATE */
                          <div className="flex items-center justify-between gap-4 flex-wrap sm:flex-nowrap">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className={cn(
                                "w-9 h-9 rounded-lg border flex items-center justify-center shrink-0",
                                deviceStatus.adbOffline
                                  ? "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400"
                                  : "bg-emerald-600/10 border-emerald-600/20 text-emerald-600 dark:text-emerald-400"
                              )}>
                                <CheckCircle2 className="w-4 h-4 stroke-[1.75]" />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                  <span className={cn(
                                    "px-2 py-0.5 rounded-md text-[11px] font-medium border flex items-center gap-1.5",
                                    deviceStatus.adbOffline
                                      ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                                      : "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border-emerald-600/20"
                                  )}>
                                    <span className={cn("w-1.5 h-1.5 rounded-full", deviceStatus.adbOffline ? "bg-amber-500" : "bg-emerald-500")} />
                                    <span>{deviceStatus.adbUnauthorized ? 'Authorize USB' : deviceStatus.adbOffline ? 'ADB offline' : 'Device ready'}</span>
                                  </span>
                                  {(deviceStatus.chipset) && (
                                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06] flex items-center gap-1">
                                      <Cpu className="w-3 h-3 text-neutral-500 dark:text-[#85858b]" />
                                      <span>{deviceStatus.chipset}</span>
                                    </span>
                                  )}
                                </div>
                                <h4 className="text-sm font-medium text-neutral-900 dark:text-[#ededed] truncate">
                                  {deviceStatus.model || deviceStatus.brand || 'Android Device'}
                                </h4>
                                <p className="text-xs text-neutral-500 dark:text-[#85858b] mt-0.5 flex items-center gap-2 flex-wrap">
                                  <span className={cn("font-medium", (deviceStatus.adbOffline || deviceStatus.adbUnauthorized) && !deviceStatus.adb ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400")}>{deviceStatus.mode || 'USB Mode'}</span>
                                  <span>·</span>
                                  <span>{deviceStatus.driverName || 'Driver active'}</span>
                                  <span>·</span>
                                  <span className="font-mono text-[11px] tabular-nums">{deviceStatus.usbSpeed || 'USB 2.0'}</span>
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              {missingRecommendedPackageIds.length > 0 && (
                                <CleanTooltip content="Install missing drivers recommended for this phone's chipset" placement="above">
                                  <AdaptiveButton
                                    variant="primary"
                                    size="sm"
                                    disabled={isInstalling}
                                    onClick={() => handleInstallDrivers(missingRecommendedPackageIds)}
                                    label={isInstalling ? 'Installing' : `Install recommended (${missingRecommendedPackageIds.length})`}
                                    icon={<Download className="w-3.5 h-3.5" />}
                                    className="h-8 px-3 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                  />
                                </CleanTooltip>
                              )}
                              <AdaptivePopover from="bottom">
                                <AdaptivePopoverTrigger>
                                  <span>Details</span>
                                </AdaptivePopoverTrigger>
                                <AdaptivePopoverContent over="edge" side="bottom" align="end">
                                  <AdaptivePopoverTitle>
                                    {deviceStatus.model || deviceStatus.brand || 'Connected Device'}
                                  </AdaptivePopoverTitle>
                                  <AdaptivePopoverDescription>
                                    {deviceStatus.chipset || 'Android USB Endpoint'} · {deviceStatus.usbSpeed || 'USB 2.0'}
                                  </AdaptivePopoverDescription>
                                  <div className="rounded-xl bg-black/[0.05] dark:bg-white/[0.08] p-2.5 text-[11.5px] space-y-1 font-mono">
                                    <div className="flex justify-between gap-2">
                                      <span className="opacity-65">Mode</span>
                                      <span className="font-semibold">{deviceStatus.mode || 'USB'}</span>
                                    </div>
                                    <div className="flex justify-between gap-2">
                                      <span className="opacity-65">Driver</span>
                                      <span className="truncate max-w-[160px]">{deviceStatus.driverName || 'Active'}</span>
                                    </div>
                                    {deviceStatus.serial && (
                                      <div className="flex justify-between gap-2">
                                        <span className="opacity-65">Serial</span>
                                        <span className="truncate max-w-[160px]">{deviceStatus.serial}</span>
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex items-center justify-end gap-2 pt-1">
                                    <AdaptivePopoverClose variant="quiet" onClick={() => window.electronAPI?.openDeviceManager?.()}>
                                      Device Manager
                                    </AdaptivePopoverClose>
                                    <AdaptivePopoverClose variant="solid" onClick={() => setActiveTab('Device Monitor')}>
                                      Monitor
                                    </AdaptivePopoverClose>
                                  </div>
                                </AdaptivePopoverContent>
                              </AdaptivePopover>
                              <CleanTooltip content="Inspect live USB telemetry and ADB controls" placement="above">
                                <AdaptiveButton
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => setActiveTab('Device Monitor')}
                                  label="Diagnostics"
                                  endContent={<ChevronRight className="w-3.5 h-3.5 text-neutral-500 dark:text-[#85858b]" />}
                                  className="h-8 px-3 rounded-lg text-xs bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325]"
                                />
                              </CleanTooltip>
                            </div>
                          </div>
                        )}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 1. ADB Card */}
              <FluidSiblingItem index={0} className="relative z-10">
                <DriverCard 
              icon={
                <Terminal
                  className="w-4 h-4 stroke-[1.75]"
                  play={activeTab === 'Dashboard' && (driverStates.adb.scanning || (isInstalling && selectedDrivers.adb))}
                />
              }
              iconBg="bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
              title="ADB Platform-Tools"
              desc="ADB and fastboot in PATH"
              isScanning={driverStates.adb.scanning}
              progress={isInstalling && selectedDrivers.adb ? installProgress.adb?.percent : 0}
              progressMessage={installProgress.adb?.message}
              status={
                driverStates.adb.scanning
                  ? 'Scanning'
                  : isInstalling && selectedDrivers.adb && installProgress.adb?.percent > 0 && installProgress.adb?.percent < 100
                    ? `Installing ${installProgress.adb.percent}%`
                    : driverStates.adb.scanned
                      ? (driverStates.adb.installed ? 'Installed' : 'Not installed')
                      : 'Not scanned'
              }
              statusColor={
                driverStates.adb.scanning || (isInstalling && selectedDrivers.adb)
                  ? 'text-neutral-700 dark:text-[#ededed] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08]'
                  : driverStates.adb.scanned
                    ? (driverStates.adb.installed ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 border border-emerald-600/20' : 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20')
                    : 'text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06]'
              }
              checkboxLabel={driverStates.adb.installed ? 'Reinstall' : 'Select'}
              checked={selectedDrivers.adb}
              isRecommended={recommendedDashboardKeys.has('adb')}
              onToggle={() => setSelectedDrivers(prev => ({ ...prev, adb: !prev.adb }))}
              borderColor={driverStates.adb.installed ? 'border-emerald-600/25 dark:border-emerald-500/25' : 'border-black/[0.08] dark:border-white/[0.08]'}
              onExplore={driverStates.adb.installed && driverStates.adb.path ? () => window.electronAPI.openFolder(driverStates.adb.path) : null}
            />
              </FluidSiblingItem>

            {/* 2. Google USB Card */}
            <FluidSiblingItem index={1} className="relative z-10">
            <DriverCard 
              icon={
                <Download
                  className="w-4 h-4 stroke-[1.75]"
                  play={activeTab === 'Dashboard' && (driverStates.google.scanning || (isInstalling && selectedDrivers.google))}
                />
              }
              iconBg="bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/25 text-amber-600 dark:text-amber-400"
              title="Google USB & Bootloader"
              desc="WinUSB for ADB and Fastboot mode"
              isScanning={driverStates.google.scanning}
              progress={isInstalling && selectedDrivers.google ? installProgress.google?.percent : 0}
              progressMessage={installProgress.google?.message}
              status={
                driverStates.google.scanning
                  ? 'Scanning'
                  : isInstalling && selectedDrivers.google && installProgress.google?.percent > 0 && installProgress.google?.percent < 100
                    ? `Installing ${installProgress.google.percent}%`
                    : driverStates.google.scanned
                      ? (driverStates.google.installed ? 'Installed' : 'Not installed')
                      : 'Not scanned'
              }
              statusColor={
                driverStates.google.scanning || (isInstalling && selectedDrivers.google)
                  ? 'text-neutral-700 dark:text-[#ededed] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08]'
                  : driverStates.google.scanned
                    ? (driverStates.google.installed ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 border border-emerald-600/20' : 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20')
                    : 'text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06]'
              }
              checkboxLabel={driverStates.google.installed ? 'Reinstall' : 'Select'}
              checked={selectedDrivers.google}
              isRecommended={recommendedDashboardKeys.has('google')}
              onToggle={() => setSelectedDrivers(prev => ({ ...prev, google: !prev.google }))}
              borderColor={driverStates.google.installed ? 'border-emerald-600/25 dark:border-emerald-500/25' : 'border-black/[0.08] dark:border-white/[0.08]'}
            />
            </FluidSiblingItem>

            {/* 3. Qualcomm HS-USB QDLoader 9008 Card */}
            <FluidSiblingItem index={2} className="relative z-10">
            <DriverCard 
              icon={
                <Cpu
                  className="w-4 h-4 stroke-[1.75]"
                  play={activeTab === 'Dashboard' && (driverStates.qualcomm.scanning || (isInstalling && selectedDrivers.qualcomm))}
                />
              }
              iconBg="bg-rose-500/12 dark:bg-rose-500/15 border-rose-500/25 text-rose-600 dark:text-rose-400"
              title="Qualcomm HS-USB QDLoader 9008"
              desc="Snapdragon EDL 9008 unbrick port"
              isScanning={driverStates.qualcomm.scanning}
              progress={isInstalling && selectedDrivers.qualcomm ? (installProgress.qualcomm?.percent || installProgress.qualcomm_9008?.percent || 0) : 0}
              progressMessage={installProgress.qualcomm?.message || installProgress.qualcomm_9008?.message}
              status={
                driverStates.qualcomm.scanning
                  ? 'Scanning'
                  : isInstalling && selectedDrivers.qualcomm && (installProgress.qualcomm?.percent || installProgress.qualcomm_9008?.percent || 0) > 0 && (installProgress.qualcomm?.percent || installProgress.qualcomm_9008?.percent || 0) < 100
                    ? `Installing ${installProgress.qualcomm?.percent || installProgress.qualcomm_9008?.percent}%`
                    : driverStates.qualcomm.scanned
                      ? (driverStates.qualcomm.installed ? 'Installed' : 'Not installed')
                      : 'Not scanned'
              }
              statusColor={
                driverStates.qualcomm.scanning || (isInstalling && selectedDrivers.qualcomm)
                  ? 'text-neutral-700 dark:text-[#ededed] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08]'
                  : driverStates.qualcomm.scanned
                    ? (driverStates.qualcomm.installed ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 border border-emerald-600/20' : 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20')
                    : 'text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06]'
              }
              checkboxLabel={driverStates.qualcomm.installed ? 'Reinstall' : 'Select'}
              checked={selectedDrivers.qualcomm}
              isRecommended={recommendedDashboardKeys.has('qualcomm')}
              onToggle={() => setSelectedDrivers(prev => ({ ...prev, qualcomm: !prev.qualcomm }))}
              borderColor={driverStates.qualcomm.installed ? 'border-emerald-600/25 dark:border-emerald-500/25' : 'border-black/[0.08] dark:border-white/[0.08]'}
            />
            </FluidSiblingItem>

            {/* 4. MediaTek MTK Card */}
            <FluidSiblingItem index={3} className="relative z-10">
            <DriverCard 
              icon={
                <Database
                  className="w-4 h-4 stroke-[1.75]"
                  play={activeTab === 'Dashboard' && (driverStates.mtk.scanning || (isInstalling && selectedDrivers.mtk))}
                />
              }
              iconBg="bg-blue-500/12 dark:bg-sky-500/15 border-blue-500/25 dark:border-sky-500/25 text-blue-600 dark:text-sky-400"
              title="MediaTek (MTK) Drivers"
              desc="VCOM, Preloader, and BROM ports"
              isScanning={driverStates.mtk.scanning}
              progress={isInstalling && selectedDrivers.mtk ? (installProgress.mtk?.percent || installProgress.mtk_vcom?.percent || installProgress.mtk_brom?.percent || 0) : 0}
              progressMessage={installProgress.mtk?.message || installProgress.mtk_vcom?.message || installProgress.mtk_brom?.message}
              status={
                driverStates.mtk.scanning
                  ? 'Scanning'
                  : isInstalling && selectedDrivers.mtk && (installProgress.mtk?.percent || installProgress.mtk_vcom?.percent || installProgress.mtk_brom?.percent || 0) > 0 && (installProgress.mtk?.percent || installProgress.mtk_vcom?.percent || installProgress.mtk_brom?.percent || 0) < 100
                    ? `Installing ${installProgress.mtk?.percent || installProgress.mtk_vcom?.percent || installProgress.mtk_brom?.percent}%`
                    : driverStates.mtk.scanned
                      ? (driverStates.mtk.installed ? 'Installed' : 'Not installed')
                      : 'Not scanned'
              }
              statusColor={
                driverStates.mtk.scanning || (isInstalling && selectedDrivers.mtk)
                  ? 'text-neutral-700 dark:text-[#ededed] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08]'
                  : driverStates.mtk.scanned
                    ? (driverStates.mtk.installed ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 border border-emerald-600/20' : 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20')
                    : 'text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06]'
              }
              checkboxLabel={driverStates.mtk.installed ? 'Reinstall' : 'Select'}
              checked={selectedDrivers.mtk}
              isRecommended={recommendedDashboardKeys.has('mtk')}
              onToggle={() => setSelectedDrivers(prev => ({ ...prev, mtk: !prev.mtk }))}
              borderColor={driverStates.mtk.installed ? 'border-emerald-600/25 dark:border-emerald-500/25' : 'border-black/[0.08] dark:border-white/[0.08]'}
            />
            </FluidSiblingItem>

            {/* 5. Unisoc / Spreadtrum (SPD) Card */}
            <FluidSiblingItem index={4} className="relative z-10">
            <DriverCard 
              icon={
                <Radio
                  className="w-4 h-4 stroke-[1.75]"
                  play={activeTab === 'Dashboard' && (driverStates.unisoc.scanning || (isInstalling && selectedDrivers.unisoc))}
                />
              }
              iconBg="bg-cyan-500/12 dark:bg-cyan-500/15 border-cyan-500/25 text-cyan-600 dark:text-cyan-400"
              title="Unisoc / Spreadtrum (SPD)"
              desc="SPRD Diag and Flash USB driver"
              isScanning={driverStates.unisoc.scanning}
              progress={isInstalling && selectedDrivers.unisoc ? (installProgress.unisoc?.percent || installProgress.unisoc_spd?.percent || 0) : 0}
              progressMessage={installProgress.unisoc?.message || installProgress.unisoc_spd?.message}
              status={
                driverStates.unisoc.scanning
                  ? 'Scanning'
                  : isInstalling && selectedDrivers.unisoc && (installProgress.unisoc?.percent || installProgress.unisoc_spd?.percent || 0) > 0 && (installProgress.unisoc?.percent || installProgress.unisoc_spd?.percent || 0) < 100
                    ? `Installing ${installProgress.unisoc?.percent || installProgress.unisoc_spd?.percent}%`
                    : driverStates.unisoc.scanned
                      ? (driverStates.unisoc.installed ? 'Installed' : 'Not installed')
                      : 'Not scanned'
              }
              statusColor={
                driverStates.unisoc.scanning || (isInstalling && selectedDrivers.unisoc)
                  ? 'text-neutral-700 dark:text-[#ededed] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08]'
                  : driverStates.unisoc.scanned
                    ? (driverStates.unisoc.installed ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 border border-emerald-600/20' : 'text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20')
                    : 'text-neutral-500 dark:text-[#85858b] bg-[#f4f4f5] dark:bg-[#232325] border border-black/[0.06] dark:border-white/[0.06]'
              }
              checkboxLabel={driverStates.unisoc.installed ? 'Reinstall' : 'Select'}
              checked={selectedDrivers.unisoc}
              isRecommended={recommendedDashboardKeys.has('unisoc')}
              onToggle={() => setSelectedDrivers(prev => ({ ...prev, unisoc: !prev.unisoc }))}
              borderColor={driverStates.unisoc.installed ? 'border-emerald-600/25 dark:border-emerald-500/25' : 'border-black/[0.08] dark:border-white/[0.08]'}
            />
            </FluidSiblingItem>

          {/* Terminal / Install Log */}
          <FluidSiblingItem index={5} className="mt-2 relative z-10">
          <div className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 h-[156px] shadow-[0_1px_2px_rgba(0,0,0,0.04)] shrink-0 flex flex-col transition-colors">
            <div className="flex items-center justify-between mb-2 shrink-0">
              <h4 className="font-medium text-neutral-900 dark:text-[#ededed] font-sans text-xs">{t('dashboard.terminalLogs')}</h4>
              <div className="flex items-center gap-2">
                <CleanTooltip content="Copy terminal logs to clipboard" placement="above">
                  <button
                    type="button"
                    onClick={copyLogsToClipboard}
                    className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-sans font-normal bg-white hover:bg-[#f4f4f5] dark:bg-[#19191b] dark:hover:bg-[#232325] text-neutral-700 dark:text-[#ededed] transition-colors cursor-pointer border border-black/[0.08] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.03)] active:scale-[0.98]"
                  >
                    {copiedLogs ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-neutral-500 dark:text-[#85858b]" />
                        <span>Copy logs</span>
                      </>
                    )}
                  </button>
                </CleanTooltip>
              </div>
            </div>
            <div
              ref={terminalLogsRef}
              data-preserve-scroll="true"
              className="flex-1 overflow-y-auto flex flex-col gap-1 bg-[#fafafa] dark:bg-[#111113] border border-black/[0.06] dark:border-white/[0.06] rounded-lg px-3 py-2 font-mono text-[11px] font-normal text-neutral-700 dark:text-[#d4d4d8] custom-scrollbar-slim"
            >
              <AnimatePresence initial={false}>
                {logs.map((log, index) => {
                  const statusColor =
                    log.type === 'success'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : log.type === 'pending'
                        ? 'text-sky-700 dark:text-sky-400'
                        : log.type === 'warning'
                          ? 'text-amber-700 dark:text-amber-300'
                          : log.type === 'error'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-neutral-500 dark:text-[#85858b]';

                  const dotColor =
                    log.type === 'success'
                      ? 'bg-emerald-500'
                      : log.type === 'pending'
                        ? 'bg-sky-500'
                        : log.type === 'warning'
                          ? 'bg-amber-500'
                          : log.type === 'error'
                            ? 'bg-rose-500'
                            : 'bg-neutral-400 dark:bg-[#85858b]';

                  const statusLabel =
                    log.type === 'success'
                      ? 'Ok'
                      : log.type === 'pending'
                        ? 'Scan'
                        : log.type === 'warning'
                          ? 'Warn'
                          : log.type === 'error'
                            ? 'Err'
                            : 'Info';

                  return (
                    <motion.div
                      key={log.id ?? index}
                      initial={{ opacity: 0, y: 6, scale: 0.99 }}
                      animate={{
                        opacity: 1,
                        y: 0,
                        scale: 1,
                        transition: {
                          y: DROPLET_SPRING,
                          scale: DROPLET_SPRING,
                          opacity: { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                        }
                      }}
                      className="flex items-start gap-3 leading-[1.45]"
                    >
                      <span className="w-[52px] text-[10.5px] font-mono tabular-nums text-neutral-400 dark:text-[#63636a] shrink-0 select-none">
                        {log.time || '--:--:--'}
                      </span>
                      <span className={cn('w-[46px] inline-flex items-center gap-1.5 text-[10.5px] font-mono shrink-0 select-none', statusColor)}>
                        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotColor)} />
                        <span>{statusLabel}</span>
                      </span>
                      <span className="flex-1 min-w-0 break-words font-mono text-[11px] font-normal">
                        {log.text}
                      </span>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>
          </FluidSiblingItem>
            </div>
          </LayoutGroup>

        </div>
      </motion.div>

      {/* RIGHT FLOATING GLASS SIDEBAR: DEVICE MONITOR */}
      <aside className="py-3 pr-3 pl-0 h-full relative z-10 no-drag-region shrink-0 select-none flex">
        <div className="w-[258px] dh-glass-chrome dh-floating-panel border rounded-2xl p-4 h-full flex flex-col transition-colors overflow-y-auto no-scrollbar">
        <div className="flex items-center justify-between mb-3">
          <h4 className="font-medium text-neutral-800 dark:text-[#ededed] text-[13px]">{t('monitor.title')}</h4>
          <span className="flex h-2 w-2 relative">
            {isAnyDeviceConnected && <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60 bg-emerald-400" />}
            <span className={cn("relative inline-flex rounded-full h-2 w-2 transition-colors duration-200", isAnyDeviceConnected ? "bg-emerald-500" : "bg-neutral-400 dark:bg-[#85858b]")} />
          </span>
        </div>
        
        {/* Vector-Aligned Device Centerpiece */}
        <div className="mb-3">
          <FluidSwitchContent contentKey={isAnyDeviceConnected ? (deviceStatus.driverError ? 'visual-err' : 'visual-ok') : 'visual-idle'}>
            <DeviceMonitorVisual 
              connected={isAnyDeviceConnected}
              mode={deviceStatus.mode}
              brand={deviceStatus.brand}
              model={deviceStatus.model}
              hasError={deviceStatus.driverError}
            />
          </FluidSwitchContent>
        </div>

        {/* Live Device Status Tagline & Name Display */}
        <div className="text-center mb-4 min-h-[48px] flex flex-col items-center justify-center">
          <FluidSwitchContent
            contentKey={isAnyDeviceConnected ? 'connected' : 'disconnected'}
            className="w-full"
          >
            {isAnyDeviceConnected ? (
              <div className="flex flex-col items-center w-full px-1">
                <div className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium border mb-1",
                  deviceStatus.driverError 
                    ? "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                    : "bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border-emerald-600/20"
                )}>
                  <span className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    deviceStatus.driverError ? "bg-amber-500" : "bg-emerald-500"
                  )} />
                  <span>{deviceStatus.driverError ? "Driver missing" : "Connected"}</span>
                </div>
                <h5 className="text-[13px] font-medium text-neutral-900 dark:text-[#ededed] leading-tight truncate max-w-full">
                  {deviceStatus.model || 'Android Phone'}
                </h5>
                {deviceStatus.chipset && (
                  <div className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-white dark:bg-[#19191b] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.08] dark:border-white/[0.08] max-w-full truncate">
                    <Cpu className="w-3 h-3 text-neutral-500 dark:text-[#85858b] shrink-0" />
                    <span className="truncate">{deviceStatus.chipset}</span>
                    {deviceStatus.releaseYear && <span className="opacity-70 text-[10px] font-mono tabular-nums">({deviceStatus.releaseYear})</span>}
                  </div>
                )}
                <p className="text-xs text-neutral-500 dark:text-[#85858b] font-normal mt-0.5 truncate max-w-full">
                  {deviceStatus.rawModel && deviceStatus.model !== deviceStatus.rawModel ? `${deviceStatus.rawModel} · ` : ''}
                  {deviceStatus.mode || 'USB Mode'}
                </p>
              </div>
            ) : (
              <p className="text-xs text-neutral-500 dark:text-[#85858b] leading-relaxed font-normal">
                Connect a phone via USB to inspect active driver modes
              </p>
            )}
          </FluidSwitchContent>
        </div>

        {/* Individual Status Badges */}
        <div className="flex flex-col gap-1.5">
          <MonitorStatus 
            label="MTP File Transfer" 
            connected={deviceStatus.mtp} 
          />
          <MonitorStatus 
            label="ADB Debugging" 
            connected={deviceStatus.adb} 
            hasError={deviceStatus.adbError}
            isUnauthorized={deviceStatus.adbUnauthorized}
            isOffline={deviceStatus.adbOffline}
          />
          <MonitorStatus 
            label="Fastboot Mode" 
            connected={deviceStatus.fastboot} 
            hasError={deviceStatus.fastbootError}
          />
          <MonitorStatus 
            label="MTK Preloader" 
            connected={deviceStatus.mtk} 
            hasError={deviceStatus.mtkError}
          />
          <MonitorStatus 
            label="Qualcomm EDL 9008" 
            connected={deviceStatus.qualcomm} 
            hasError={deviceStatus.qualcommError}
          />
          <MonitorStatus 
            label="Unisoc SPD" 
            connected={deviceStatus.unisoc} 
            hasError={deviceStatus.unisocError}
          />
        </div>
        </div>
      </aside>
    </div>
    </ClearGlassScope>
  </div>
</div>

      {(hasOpenedCommandPalette || isCommandPaletteOpen) && (
        <Suspense fallback={null}>
          <LazyCommandPalette
            isOpen={isCommandPaletteOpen}
            onOpenChange={setIsCommandPaletteOpen}
            searchSource={commandSource}
            onValueChange={handleCommandSelect}
            label="Driver Hub commands"
            width={540}
            maxHeight={420}
            emptySearchText="No matching commands"
            renderItem={(item) => (
              <div className="flex items-center justify-between gap-3 w-full">
                <span className="truncate">{item.label}</span>
                {item.auxiliaryData?.hint && (
                  <span className="text-[11px] font-mono text-neutral-500 dark:text-[#85858b] shrink-0">
                    {item.auxiliaryData.hint}
                  </span>
                )}
              </div>
            )}
          />
        </Suspense>
      )}

      <ToastTray toasts={toasts} onDismiss={dismissToast} onClearAll={() => setToasts([])} activeTab={activeTab} />
</div>
  );
}

function NavItem({ icon: Icon, label, active, badgeCount = 0, onClick }) {
  return (
    <button 
      onClick={() => {
        haptic.tick();
        onClick();
      }}
      className={cn(
        "group relative flex items-center justify-between h-9 px-3 rounded-lg text-[13px] transition-colors duration-150 whitespace-nowrap cursor-pointer border border-transparent text-left active:scale-[0.98]",
        active 
          ? "text-emerald-900 dark:text-emerald-200 font-medium" 
          : "text-neutral-600 dark:text-[#a1a1a6] font-normal hover:bg-black/[0.04] dark:hover:bg-white/[0.04] hover:text-neutral-900 dark:hover:text-[#ededed]"
      )}
    >
      {active && (
        <FluidMorphPill
          layoutId="sidebar-active-pill"
          className="absolute inset-0 rounded-lg dh-glass-pill border pointer-events-none"
        />
      )}
      <span className="relative z-10 flex items-center gap-2.5 min-w-0">
        <span className="w-4 h-4 flex items-center justify-center shrink-0">
          <Icon className={cn("w-4 h-4 stroke-[1.75] transition-colors duration-150", active ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-500 dark:text-[#85858b] group-hover:text-neutral-800 dark:group-hover:text-[#ededed]")} />
        </span>
        <span className="truncate">{label}</span>
      </span>

      <AnimatePresence initial={false}>
        {badgeCount > 0 && (
          <motion.span
            key="nav-badge"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1, transition: DROPLET_SPRING }}
            exit={{ scale: 0.4, opacity: 0, transition: GLASS_EXIT }}
            className={cn(
              "relative z-10 grid place-items-center aspect-square rounded-full bg-rose-500 text-white font-sans font-semibold leading-none shadow-[0_1px_3px_rgba(244,63,94,0.38)] shrink-0 select-none",
              badgeCount > 9 ? "h-5 min-w-5 px-1.5 text-[10.5px]" : "w-5 h-5 text-[11px]"
            )}
          >
            <span className="block -translate-y-[0.5px] leading-none">{badgeCount > 99 ? '99+' : badgeCount}</span>
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

function DriverCard({ 
  icon, 
  iconBg = "bg-[#f4f4f5] dark:bg-[#232325] border-black/[0.06] dark:border-white/[0.06] text-neutral-600 dark:text-[#a1a1a6]",
  title, 
  desc, 
  status, 
  statusColor, 
  checkboxLabel, 
  checked, 
  onToggle, 
  borderColor, 
  onExplore, 
  isScanning,
  isRecommended = false,
  progress = 0,
  progressMessage = ''
}) {
  const showProgress = progress > 0 && progress <= 100;

  return (
      <div
        data-icon-trigger
        className={cn(
          "dh-surface-card group bg-white dark:bg-[#19191b] border rounded-xl px-4 py-3 relative overflow-visible transition-colors duration-150 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-emerald-500/35 dark:hover:border-emerald-500/35",
          isRecommended ? "border-emerald-500/45 dark:border-emerald-500/45" : borderColor
        )}
      >
      <div className="flex items-center gap-3">
        <div className={cn(
          "w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-[1.03]",
          iconBg
        )}>
          {icon}
        </div>
        
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="font-medium text-neutral-900 dark:text-[#ededed] text-[13.5px] leading-snug truncate">{title}</h3>
            {isRecommended && (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20 shrink-0">
                Optimal
              </span>
            )}
          </div>
          <p className="text-neutral-500 dark:text-[#a1a1a6] text-xs mt-0.5 leading-snug truncate">{desc}</p>

          {/* Fluid Spring Progress Accordion */}
          <FluidAccordion isOpen={showProgress} innerClassName="pt-2.5">
            <div className="flex justify-between items-center text-[11px] mb-1">
              <span className="text-neutral-600 dark:text-[#a1a1a6] font-normal truncate max-w-[80%]">
                {progressMessage || 'Installing'}
              </span>
              <span className="text-emerald-700 dark:text-emerald-400 font-mono font-medium tabular-nums text-xs shrink-0">{progress}%</span>
            </div>
            <div className="w-full h-1.5 bg-[#f4f4f5] dark:bg-[#232325] rounded-full overflow-hidden">
              <motion.div
                className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full"
                initial={false}
                animate={{ width: `${progress}%` }}
                transition={DROPLET_SPRING}
              />
            </div>
          </FluidAccordion>
        </div>

        <div className="flex items-center gap-3 shrink-0 ml-2">
          {onExplore && (
            <CleanTooltip content="Open folder in File Explorer" placement="above">
              <button 
                type="button"
                onClick={onExplore}
                className="text-xs font-normal text-neutral-500 dark:text-[#85858b] hover:text-neutral-900 dark:hover:text-[#ededed] transition-colors flex items-center gap-1 cursor-pointer">
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Explore</span>
              </button>
            </CleanTooltip>
          )}
          <div className={cn("px-2 py-0.5 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors duration-150 whitespace-nowrap", statusColor)}>
            {isScanning && <Loader2 className="w-3 h-3 animate-spin" />}
            {status}
          </div>
          
          <label className="flex items-center gap-2 cursor-pointer select-none min-w-[76px] justify-end">
            <AdaptiveCheckbox
              checked={checked}
              onChange={onToggle}
              ariaLabel={`${checkboxLabel} ${title}`}
              size="sm"
            />
            <span className="text-xs font-normal text-neutral-700 dark:text-[#a1a1a6]">{checkboxLabel}</span>
          </label>
        </div>
      </div>
    </div>
  );
}

function MonitorStatus({ label, connected, hasError, isUnauthorized, isOffline }) {
  const isMissingDriver = hasError && !connected;
  const statusText = connected ? 'Active' : isMissingDriver ? 'Missing' : isUnauthorized ? 'Auth Req' : isOffline ? 'Offline' : 'Waiting';

  return (
    <motion.div
      layout="position"
      transition={{ layout: getCoupledDisplacementTransition(0) }}
      className={cn(
        "flex items-center justify-between h-9 px-3 rounded-lg border transition-colors duration-200",
        connected 
          ? "bg-emerald-500/[0.08] dark:bg-emerald-950/35 border-emerald-500/30 dark:border-emerald-500/35 text-emerald-950 dark:text-emerald-200" 
          : (isMissingDriver || isOffline)
            ? "bg-amber-500/[0.08] dark:bg-amber-950/30 border-amber-500/35 dark:border-amber-500/35 text-amber-950 dark:text-amber-200"
            : "bg-white dark:bg-[#19191b] border-black/[0.06] dark:border-white/[0.06] text-neutral-600 dark:text-[#a1a1a6]"
      )}
    >
      <div className="flex items-center gap-2 min-w-0 pr-2">
        <span className={cn(
          "w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-200",
          connected 
            ? "bg-emerald-500 animate-pulse" 
            : (isMissingDriver || isOffline)
              ? "bg-amber-500 animate-pulse" 
              : "bg-neutral-300 dark:bg-[#85858b]/40"
        )} />
        <span className="text-xs font-medium truncate">{label}</span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={statusText}
          initial={{ opacity: 0, y: 4, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: DROPLET_SPRING }}
          exit={{ opacity: 0, y: -4, scale: 0.94, transition: { duration: 0.14 } }}
          className={cn(
            "text-[11px] font-mono shrink-0 transition-colors",
            connected 
              ? "text-emerald-700 dark:text-emerald-400 font-medium" 
              : (isMissingDriver || isOffline)
                ? "text-amber-700 dark:text-amber-400 font-medium"
                : "text-neutral-400 dark:text-[#85858b]"
          )}
        >
          {statusText}
        </motion.span>
      </AnimatePresence>
    </motion.div>
  );
}

function DeviceMonitorVisual({ connected, hasError }) {
  if (!connected) {
    return (
      <div className="rounded-xl aspect-square w-full flex items-center justify-center relative overflow-hidden border border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#19191b]">
        {/* Background Guide Rings (Static SVG - 0 layouts) + Compositor Radar Ring */}
        <svg viewBox="0 0 160 160" className="w-full h-full max-w-[160px] absolute inset-0 m-auto pointer-events-none">
          <circle cx="80" cy="80" r="60" fill="none" stroke="#F4F4F5" className="stroke-neutral-100 dark:stroke-[#232325]" strokeWidth="1.5" />
          <circle cx="80" cy="80" r="44" fill="rgba(16, 185, 129, 0.03)" stroke="#10B981" strokeOpacity="0.25" strokeWidth="1.2" strokeDasharray="3 3" />
          <circle cx="80" cy="80" r="58" fill="none" stroke="#10B981" strokeWidth="0.9" className="dh-svg-radar" />
        </svg>

        {/* Compositor-only floating Phone + Cable SVG wrapper */}
        <svg viewBox="0 0 160 160" className="w-full h-full max-w-[160px] relative z-10 dh-html-float-phone">
          <g>

            {/* Phone Chassis */}
            <rect x="67.5" y="53" width="25" height="44" rx="5.5" fill="#FFFFFF" className="fill-white dark:fill-[#232325]" stroke="#10B981" strokeWidth="1.5" />

            {/* Screen */}
            <rect x="70" y="55.5" width="20" height="39" rx="3.5" fill="#FAFAFA" stroke="#E4E4E7" className="fill-neutral-50 dark:fill-[#141415] stroke-neutral-200 dark:stroke-white/[0.08]" strokeWidth="0.8" />

            {/* Speaker Notch */}
            <rect x="76" y="54.5" width="8" height="1" rx="0.5" fill="#A1A1AA" />

            {/* USB Symbol inside screen with calm pulse */}
            <g className="dh-svg-soft-pulse">
              <line x1="80" y1="65" x2="80" y2="80" stroke="#10B981" strokeWidth="1.2" strokeLinecap="round" />
              <path d="M 78 67.5 L 80 64 L 82 67.5 Z" fill="#10B981" />
              <path d="M 80 73 L 76 70 L 76 67" stroke="#10B981" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <rect x="75" y="66" width="2" height="2" fill="#10B981" rx="0.4" />
              <path d="M 80 75 L 84 72 L 84 69" stroke="#10B981" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <circle cx="84" cy="68" r="1.1" fill="#10B981" />
              <circle cx="80" cy="81" r="1.3" fill="#10B981" />
            </g>

            {/* Gesture Bar */}
            <rect x="76" y="91.5" width="8" height="0.7" rx="0.35" fill="#E4E4E7" className="fill-neutral-200 dark:fill-white/10" />

            {/* USB Port Cutout */}
            <rect x="77" y="96" width="6" height="1" rx="0.5" fill="#E4E4E7" className="fill-neutral-200 dark:fill-white/10" />

            {/* Connecting USB-C Plug */}
            <g>
              <line x1="80" y1="98.5" x2="80" y2="106.5" stroke="#10B981" strokeWidth="1.3" strokeDasharray="1.8 1.8" />
              <rect x="77.5" y="106.5" width="5" height="5.5" rx="1.1" fill="#FFFFFF" className="fill-white dark:fill-[#232325]" stroke="#10B981" strokeWidth="1" />
              <line x1="79" y1="108.5" x2="81" y2="108.5" stroke="#10B981" strokeWidth="0.7" />
              <line x1="80" y1="112" x2="80" y2="117" stroke="#A1A1AA" strokeWidth="1.4" strokeLinecap="round" />
            </g>
          </g>
        </svg>
      </div>
    );
  }

  return (
    <div className={cn(
      "rounded-xl aspect-square w-full flex items-center justify-center relative overflow-hidden transition-colors duration-200",
      hasError 
        ? "bg-amber-50/40 dark:bg-amber-950/20 border border-amber-500/40"
        : "bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-500/35"
    )}>
      {/* Vector Display */}
      <svg viewBox="0 0 160 160" className="w-full h-full max-w-[160px] relative z-10">
        {/* Guide Ring */}
        <circle 
          cx="80" 
          cy="80" 
          r="52" 
          fill="none" 
          stroke={hasError ? "#F59E0B" : "#10B981"} 
          strokeWidth="1" 
          strokeDasharray="3 3" 
          opacity="0.45"
        />
        
        {/* Inner Circle */}
        <circle 
          cx="80" 
          cy="80" 
          r="44" 
          fill={hasError ? "rgba(245, 158, 11, 0.08)" : "rgba(16, 185, 129, 0.08)"} 
          stroke={hasError ? "rgba(245, 158, 11, 0.28)" : "rgba(16, 185, 129, 0.28)"}
          strokeWidth="1" 
        />

        {/* Phone + Cable Group */}
        <g>
          {/* Hardware Side Buttons */}
          <rect x="65.3" y="60" width="1.2" height="8" rx="0.6" fill={hasError ? "#F59E0B" : "#10B981"} />
          <rect x="93.5" y="62" width="1.2" height="5.5" rx="0.6" fill={hasError ? "#F59E0B" : "#10B981"} />

          {/* Phone Chassis */}
          <rect 
            x="66.5" 
            y="53" 
            width="27" 
            height="54" 
            rx="5" 
            fill="#FFFFFF" 
            className="fill-white dark:fill-[#232325]"
            stroke={hasError ? "#F59E0B" : "#10B981"} 
            strokeWidth="1.5" 
          />

          {/* Screen */}
          <rect 
            x="68.8" 
            y="55.3" 
            width="22.4" 
            height="49.4" 
            rx="3.6" 
            fill={hasError ? "#FFFBEB" : "#FAFAFA"} 
            className={hasError ? "fill-amber-50 dark:fill-amber-950/50 stroke-amber-200 dark:stroke-amber-800/60" : "fill-neutral-50 dark:fill-[#141415] stroke-neutral-200 dark:stroke-white/[0.08]"}
            strokeWidth="0.8" 
          />

          {/* Speaker Notch & Front Camera */}
          <rect x="76" y="54.4" width="8" height="0.9" rx="0.45" fill="#A1A1AA" />
          <circle cx="73.8" cy="54.8" r="0.45" fill="#A1A1AA" />

          {/* Screen Center: Verified / Status Badge with Soft Compositor Pulse Aura */}
          <circle 
            cx="80" 
            cy="74" 
            r="10.2" 
            fill={hasError ? "#F59E0B" : "#10B981"} 
            className="dh-svg-badge-aura"
          />

          {/* Badge Body */}
          <circle 
            cx="80" 
            cy="74" 
            r="7.5" 
            fill={hasError ? "#F59E0B" : "#10B981"} 
            stroke={hasError ? "#D97706" : "#059669"} 
            strokeWidth="0.5" 
          />

          {/* Badge Icon */}
          {hasError ? (
            <g>
              <line x1="80" y1="71" x2="80" y2="74.5" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
              <circle cx="80" cy="76.8" r="0.7" fill="#FFFFFF" />
            </g>
          ) : (
            <path 
              d="M 76.8 74 L 79 76.2 L 83.2 72" 
              fill="none" 
              stroke="#FFFFFF" 
              strokeWidth="1.5" 
              strokeLinecap="round" 
              strokeLinejoin="round" 
            />
          )}

          {/* Bottom Gesture Bar */}
          <rect x="75" y="99.5" width="10" height="0.7" rx="0.35" fill="#D4D4D8" className="fill-neutral-300 dark:fill-neutral-700" />

          {/* Phone USB Port Cutout */}
          <rect x="77" y="106.2" width="6" height="1" rx="0.5" fill="#E4E4E7" className="fill-neutral-200 dark:fill-neutral-800" />

          {/* Plugged-in USB-C Connector Assembly */}
          <circle cx="80" cy="107" r="1.1" fill={hasError ? "#FBBF24" : "#34D399"} />

          {/* Plug Shell / Collar */}
          <rect 
            x="77.5" 
            y="107" 
            width="5" 
            height="5.5" 
            rx="1.2" 
            fill="#FFFFFF" 
            className="fill-white dark:fill-[#232325]"
            stroke={hasError ? "#F59E0B" : "#10B981"} 
            strokeWidth="1.1" 
          />
          <line x1="78.8" y1="109.8" x2="81.2" y2="109.8" stroke={hasError ? "#F59E0B" : "#10B981"} strokeWidth="0.7" />

          {/* Strain Relief Boot */}
          <rect x="78.5" y="112.5" width="3" height="1.6" rx="0.5" fill="#E4E4E7" className="fill-neutral-200 dark:fill-neutral-700" stroke="#D4D4D8" strokeWidth="0.5" />

          {/* Connected USB Cable (Stops safely inside circle) */}
          <line 
            x1="80" 
            y1="114.1" 
            x2="80" 
            y2="120" 
            stroke={hasError ? "#F59E0B" : "#10B981"} 
            strokeWidth="1.8" 
            strokeLinecap="round" 
          />

          {/* Live Data Flow Pulses Down Connected Cable */}
          <line 
            x1="80" 
            y1="114.1" 
            x2="80" 
            y2="120" 
            stroke="#FFFFFF" 
            strokeWidth="1" 
            strokeDasharray="1.8 2.5" 
            strokeLinecap="round"
            className="dh-svg-soft-pulse"
          />
        </g>
      </svg>
    </div>
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught UI error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-screen w-screen bg-[#fafafa] dark:bg-[#141415] p-6 text-center select-none font-sans">
          <div className="max-w-md w-full bg-white dark:bg-[#19191b] p-6 rounded-xl border border-neutral-200 dark:border-white/[0.08] shadow-sm flex flex-col items-center">
            <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center font-semibold text-base mb-3">!</div>
            <h2 className="text-base font-semibold text-neutral-900 dark:text-[#ededed] mb-1">Renderer error caught</h2>
            <p className="text-xs text-neutral-500 dark:text-[#a1a1a8] mb-4 font-mono">{this.state.error?.message || 'Unknown render exception'}</p>
            <button
              onClick={() => { this.setState({ hasError: false }); window.location.reload(); }}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium rounded-lg cursor-pointer transition-colors"
            >
              Reload dashboard
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function SafeApp() {
  const [activeTab, setActiveTab] = useState('Dashboard');
  const [rootTheme, setRootTheme] = useState(() => {
    try {
      return localStorage.getItem('driverhub_theme') || 'light';
    } catch {
      return 'light';
    }
  });

  return (
    <ErrorBoundary>
      <FluidMotionProvider>
        <ClearGlassProvider>
          <Theme theme={neutralTheme} mode={rootTheme}>
            <LayerProvider>
              <App
                theme={rootTheme}
                setTheme={setRootTheme}
                activeTab={activeTab}
                setActiveTab={setActiveTab}
              />
            </LayerProvider>
          </Theme>
        </ClearGlassProvider>
      </FluidMotionProvider>
    </ErrorBoundary>
  );
}

