import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Check, 
  RefreshCw, 
  FolderOpen, 
  ShieldAlert,
  CheckCircle2,
  AlertCircle, 
  ExternalLink, 
  ChevronRight, 
  ChevronDown, 
  FileText, 
  Bug, 
  ArrowLeft, 
  Loader2,
  ArrowDownToLine,
  Sun,
  Moon,
  Monitor,
  Droplets,
  Sparkles,
  Layers,
  BrandGithub
} from 'pulsoicon-react';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { FluidDialog, FluidScrollCard, FluidSwitchContent } from './FluidMotion';
import {
  AdaptiveButton,
  AdaptiveSelect,
  AdaptiveSlider,
  AdaptiveSwitch,
  AdaptiveTabs
} from './clear-glass';
import { resetScrollContainerImmediate } from '../utils/originScrollEngine';
import { DROPLET_SPRING } from '../utils/fluidMotion';
import { parseReleaseNotes, splitReleaseNoteItem, formatReleaseDate } from '../utils/releaseNotes';
import { useLanguage } from '../utils/i18n.jsx';
import { haptic } from '../utils/soundEffects';
import {
  applyLiquidGlass,
  GLASS_PRESET_FROST,
  GLASS_SCENES,
  getGlassSceneMeta,
  normalizeGlassMode,
  normalizeGlassScene,
  clampFrost,
  triggerGlassWaveSweep
} from '../utils/liquidGlass';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

function Switch({ checked, onChange, disabled = false, label = 'Toggle setting' }) {
  return (
    <AdaptiveSwitch
      label={label}
      isLabelHidden
      size="sm"
      checked={Boolean(checked)}
      disabled={disabled}
      onChange={(nextChecked) => {
        if (!disabled) {
          haptic.tick();
          onChange(nextChecked);
        }
      }}
    />
  );
}

function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

const SETTINGS_CACHE_KEY = 'driverhub_settings_cache';

const getDefaultSettings = (currentTheme) => ({
  theme: currentTheme || 'light',
  glassMode: 'frosted',
  glassFrost: 20,
  glassScene: 'emerald',
  language: 'English',
  startWithWindows: false,
  minimizeToTray: true,
  autoDetectDevices: true,
  connectionNotifications: true,
  createRestorePoint: true,
  checkForDriverUpdates: true,
  autoCheckAppUpdates: true,
  autoElevateOnLaunch: true,
  downloadFolder: 'C:\\Android\\drivers',
  isAdmin: false,
  version: '1.0.0',
  platform: 'Windows 10 / 11, 64-bit'
});

const getCachedSettings = (currentTheme) => {
  const defaults = getDefaultSettings(currentTheme);
  try {
    const cached = localStorage.getItem(SETTINGS_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      return {
        ...defaults,
        ...parsed,
        theme: currentTheme || parsed.theme || defaults.theme
      };
    }
  } catch (err) {
    console.warn('Failed to parse cached settings:', err);
  }
  return defaults;
};

export const SettingsPage = React.memo(function SettingsPage({
  theme,
  onThemeChange,
  isAdmin: propIsAdmin,
  onElevateAdmin,
  addLog = () => {},
  appBuildInfo = { isPortable: false, buildType: 'setup', version: '1.0.0' },
  updateState = null,
  onCheckForUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  navRequest = null,
  isActive = true
}) {
  const { language, setLanguage, t, supportedLanguages } = useLanguage();
  const [currentView, setCurrentView] = useState('settings'); // 'settings' | 'about'
  const [viewTransition, setViewTransition] = useState('forward'); // 'forward' | 'backward'
  const [isElevating, setIsElevating] = useState(false);
  const [showChangelogModal, setShowChangelogModal] = useState(false);
  const [releaseHistory, setReleaseHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [selectedReleaseTag, setSelectedReleaseTag] = useState(null);

  const navigateToAbout = () => {
    haptic.tick();
    setViewTransition('forward');
    setCurrentView('about');
  };

  const navigateToSettings = () => {
    haptic.tick();
    setViewTransition('backward');
    setCurrentView('settings');
  };

  // Handle external deep-link navigation (e.g. clicking OTA toast button or Command Palette)
  useEffect(() => {
    if (navRequest?.view === 'about') {
      setViewTransition('forward');
      setCurrentView('about');
    } else if (navRequest?.view === 'settings') {
      setViewTransition('backward');
      setCurrentView('settings');
    }
  }, [navRequest?.nonce, navRequest?.view]);

  // Reset back to main Settings whenever the user switches to another tab
  useEffect(() => {
    resetScrollContainerImmediate(pageContainerRef.current);
    if (!isActive) {
      setViewTransition('backward');
      setCurrentView('settings');
      setShowChangelogModal(false);
    }
  }, [isActive]);

  const effectiveUpdate = updateState || {
    status: 'idle',
    info: null,
    progress: 0,
    speed: 0,
    transferred: 0,
    total: 0,
    downloadedFilePath: null,
    error: null,
    lastCheckedTime: 'Not checked yet'
  };
  const updateStatus = effectiveUpdate.status;
  const updateInfo = effectiveUpdate.info;
  const downloadProgress = effectiveUpdate.progress || 0;
  const downloadSpeed = effectiveUpdate.speed || 0;
  const downloadTransferred = effectiveUpdate.transferred || 0;
  const downloadTotal = effectiveUpdate.total || updateInfo?.assetSize || 0;
  const updateError = effectiveUpdate.error;
  const lastCheckedTime = effectiveUpdate.lastCheckedTime || 'Today, 10:40 AM';
  const checkingUpdate = updateStatus === 'checking';
  const hasPendingUpdate = updateStatus === 'update_available' || updateStatus === 'downloaded' || updateStatus === 'downloading';
  const parsedReleaseNotes = parseReleaseNotes(updateInfo?.releaseNotes);

  const openChangelogModal = useCallback(async (preferredTag = null) => {
    haptic.tick();
    const fallbackTag = preferredTag || updateInfo?.latestVersion || (appBuildInfo.version ? `v${appBuildInfo.version}` : null);
    if (fallbackTag) setSelectedReleaseTag(fallbackTag);
    setShowChangelogModal(true);

    if (releaseHistory.length === 0 && window.electronAPI?.getReleaseHistory) {
      setLoadingHistory(true);
      try {
        const res = await window.electronAPI.getReleaseHistory(false);
        if (res?.success && Array.isArray(res.releases) && res.releases.length > 0) {
          setReleaseHistory(res.releases);
        }
      } catch {}
      finally {
        setLoadingHistory(false);
      }
    }
  }, [appBuildInfo.version, releaseHistory.length, updateInfo?.latestVersion]);

  const modalReleases = (() => {
    const map = new Map();
    const normTag = (t) => String(t || '').replace(/^v/i, '').trim();
    if (updateInfo?.latestVersion) {
      const k = normTag(updateInfo.latestVersion);
      map.set(k, {
        tagName: updateInfo.latestVersion,
        name: updateInfo.releaseName || updateInfo.latestVersion,
        publishedAt: updateInfo.publishedAt || null,
        htmlUrl: updateInfo.htmlUrl || null,
        releaseNotes: updateInfo.releaseNotes || '',
        isUpdate: Boolean(hasPendingUpdate),
        isCurrent: !hasPendingUpdate && normTag(appBuildInfo.version) === k
      });
    }
    for (const rel of releaseHistory) {
      if (!rel?.tagName) continue;
      const k = normTag(rel.tagName);
      if (map.has(k)) {
        const existing = map.get(k);
        if (!existing.releaseNotes && rel.releaseNotes) existing.releaseNotes = rel.releaseNotes;
        if (!existing.publishedAt && rel.publishedAt) existing.publishedAt = rel.publishedAt;
        if (!existing.htmlUrl && rel.htmlUrl) existing.htmlUrl = rel.htmlUrl;
        existing.isCurrent = existing.isCurrent || Boolean(rel.isCurrent);
      } else {
        map.set(k, {
          ...rel,
          isUpdate: false,
          isCurrent: Boolean(rel.isCurrent || normTag(appBuildInfo.version) === k)
        });
      }
    }
    return Array.from(map.values());
  })();

  const activeModalRelease =
    modalReleases.find((r) => selectedReleaseTag && r.tagName?.toLowerCase() === selectedReleaseTag.toLowerCase()) ||
    modalReleases[0] ||
    null;
  const activeModalNotes = parseReleaseNotes(activeModalRelease?.releaseNotes);
  const activeModalHasNotes =
    activeModalNotes.added.length > 0 ||
    activeModalNotes.improved.length > 0 ||
    activeModalNotes.fixed.length > 0 ||
    Boolean(activeModalNotes.summary);

  // Settings State - initialized synchronously from persistent cache to prevent toggle flash/glitch
  const [settings, setSettings] = useState(() => getCachedSettings(theme));

  const handleElevate = async () => {
    if (onElevateAdmin) {
      return onElevateAdmin();
    }
    setIsElevating(true);
    addLog('warning', 'Requesting Administrator permissions via Windows UAC prompt...');
    try {
      if (window.electronAPI?.relaunchAsAdmin) {
        const res = await window.electronAPI.relaunchAsAdmin();
        if (!res?.success) {
          setIsElevating(false);
          addLog('warning', 'Administrator elevation was cancelled or denied by user.');
        }
      }
    } catch (err) {
      setIsElevating(false);
      addLog('error', `Elevation error: ${err.message || 'Unknown error'}`);
    }
  };

  // Load real settings from backend on mount
  const pageContainerRef = useRef(null);

  // Auto-reset scroll to top when switching between settings and about views
  useEffect(() => {
    resetScrollContainerImmediate(pageContainerRef.current);
  }, [currentView]);

  // Load real settings from backend on mount only (prevents switch flipping glitch)
  useEffect(() => {
    let isMounted = true;
    const loadRealSettings = async () => {
      try {
        if (window.electronAPI?.getSettings) {
          const res = await window.electronAPI.getSettings();
          if (res && isMounted) {
            setSettings(prev => {
              const merged = {
                ...prev,
                ...res,
                theme: theme || res.theme || prev.theme || 'light'
              };
              try {
                localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
              } catch {}
              applyLiquidGlass({
                glassMode: merged.glassMode || 'frosted',
                glassFrost: typeof merged.glassFrost === 'number' ? merged.glassFrost : undefined,
                glassScene: merged.glassScene || 'emerald'
              });
              return merged;
            });
          }
        }
      } catch (err) {
        console.warn('Could not load settings:', err);
      }
    };
    loadRealSettings();
    return () => { isMounted = false; };
  }, []);

  // Sync theme changes from parent without re-fetching all settings from backend
  useEffect(() => {
    if (theme) {
      setSettings(prev => prev.theme === theme ? prev : { ...prev, theme });
    }
  }, [theme]);

  // Handle setting toggle or value change with dual persistence (localStorage + Electron file)
  const updateSetting = async (key, val, event = null) => {
    const updated = { ...settings, [key]: val };
    setSettings(updated);
    try {
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(updated));
      if (key === 'createRestorePoint') {
        localStorage.setItem('driverhub_restore_point', String(val));
      }
    } catch {}

    if (key === 'theme' && onThemeChange) {
      onThemeChange(val, event);
    }

    try {
      if (window.electronAPI?.saveSettings) {
        await window.electronAPI.saveSettings({ [key]: val });
      }
    } catch (err) {
      console.error('Failed to save setting:', err);
    }
  };

  const glassSaveTimerRef = useRef(null);

  const updateGlassPreference = (nextMode, nextFrost = null, immediatePersist = true, nextScene = null) => {
    const mode = normalizeGlassMode(nextMode);
    const scene = normalizeGlassScene(nextScene ?? settings.glassScene);
    const applied = applyLiquidGlass({
      glassMode: mode,
      glassFrost: nextFrost === null ? GLASS_PRESET_FROST[mode] : nextFrost,
      glassScene: scene
    });

    setSettings(prev => {
      const updated = {
        ...prev,
        glassMode: applied.glassMode,
        glassFrost: applied.glassFrost,
        glassScene: applied.glassScene
      };
      try {
        localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    const persistPayload = {
      glassMode: applied.glassMode,
      glassFrost: applied.glassFrost,
      glassScene: applied.glassScene
    };
    if (glassSaveTimerRef.current) {
      clearTimeout(glassSaveTimerRef.current);
      glassSaveTimerRef.current = null;
    }

    if (immediatePersist) {
      window.electronAPI?.saveSettings?.(persistPayload)?.catch(() => {});
    } else {
      glassSaveTimerRef.current = setTimeout(() => {
        window.electronAPI?.saveSettings?.(persistPayload)?.catch(() => {});
      }, 180);
    }
  };

  useEffect(() => {
    return () => {
      if (glassSaveTimerRef.current) clearTimeout(glassSaveTimerRef.current);
    };
  }, []);

  // Reset all to defaults
  const handleResetToDefaults = async () => {
    try {
      if (window.electronAPI?.resetSettings) {
        const res = await window.electronAPI.resetSettings();
        setSettings(prev => {
          const merged = { ...prev, ...res };
          try {
            localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
          } catch {}
          applyLiquidGlass({
            glassMode: merged.glassMode || 'frosted',
            glassFrost: typeof merged.glassFrost === 'number' ? merged.glassFrost : 20,
            glassScene: merged.glassScene || 'emerald'
          });
          return merged;
        });
        if (onThemeChange) onThemeChange(res.theme || 'light');
      }
    } catch (err) {
      console.error('Reset settings error:', err);
    }
  };

  // Browse download folder
  const handleChangeDownloadFolder = async () => {
    try {
      if (window.electronAPI?.changeDownloadFolder) {
        const res = await window.electronAPI.changeDownloadFolder();
        if (res && res.success && res.path) {
          setSettings(prev => {
            const merged = { ...prev, downloadFolder: res.path };
            try {
              localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
      }
    } catch (err) {
      console.error('Change folder error:', err);
    }
  };

  // Open logs folder
  const handleOpenLogs = async () => {
    try {
      if (window.electronAPI?.openLogsFolder) {
        await window.electronAPI.openLogsFolder();
      }
    } catch (err) {
      console.error('Open logs error:', err);
    }
  };

  // Open external URL
  const handleOpenUrl = async (url) => {
    try {
      if (window.electronAPI?.openExternalUrl) {
        await window.electronAPI.openExternalUrl(url);
      } else {
        window.open(url, '_blank');
      }
    } catch (err) {
      console.error('Open URL error:', err);
    }
  };

  const handleCheckForUpdates = () => {
    if (onCheckForUpdates) {
      onCheckForUpdates();
    }
  };

  const handleDownloadUpdate = () => {
    if (onDownloadUpdate) {
      onDownloadUpdate();
    }
  };

  const handleInstallUpdate = () => {
    if (onInstallUpdate) {
      onInstallUpdate();
    }
  };

  return (
    <div ref={pageContainerRef} className="flex-1 flex flex-col h-full bg-transparent relative overflow-y-auto overflow-x-hidden no-drag-region p-6 pt-5 select-none min-w-0">
      <div data-scroll-spring className="max-w-5xl w-full mx-auto flex flex-col gap-5 min-w-0">
        
        {/* VIEW SWITCH: SETTINGS <-> ABOUT & UPDATES (FLUID DIRECTIONAL SPRING MORPH) */}
        <FluidSwitchContent
          contentKey={currentView}
          direction={viewTransition === 'forward' ? 1 : -1}
          className="min-w-0"
        >
        {currentView === 'settings' ? (
          <div className="flex flex-col gap-5 min-w-0">
            {/* Header */}
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight">
                {t('settings.title')}
              </h2>
              <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1 font-normal">
                {t('settings.subtitle')}
              </p>
            </div>

            {/* Balanced 2-Column Masonry Grid: zero empty card stretching */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start w-full min-w-0">
              
              {/* LEFT COLUMN: General + Driver Hub & App Updates (Cols 1-6) */}
              <div className="lg:col-span-6 flex flex-col gap-5 min-w-0">

                {/* 1. GENERAL CARD */}
                <FluidScrollCard className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-4 transition-colors">
                  <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b] block">
                    {t('settings.general')}
                  </span>

                  <div className="flex flex-col gap-4">
                    {/* Row 1: Theme Selector */}
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                      <div className="flex flex-col min-w-0">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.theme')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.themeDesc')}
                        </span>
                      </div>

                      <AdaptiveTabs
                        ariaLabel={t('settings.theme')}
                        value={settings.theme}
                        onChange={(nextTheme) => {
                          haptic.tick();
                          updateSetting('theme', nextTheme);
                        }}
                        size="sm"
                        className="shrink-0"
                        options={[
                          {
                            value: 'light',
                            label: t('settings.themeLight'),
                            dataBtn: 'light',
                            icon: <Sun className={cn("w-3.5 h-3.5 stroke-[1.75]", settings.theme === 'light' ? "text-emerald-600 dark:text-emerald-400" : "opacity-70")} />
                          },
                          {
                            value: 'dark',
                            label: t('settings.themeDark'),
                            dataBtn: 'dark',
                            icon: <Moon className={cn("w-3.5 h-3.5 stroke-[1.75]", settings.theme === 'dark' ? "text-emerald-600 dark:text-emerald-400" : "opacity-70")} />
                          },
                          {
                            value: 'system',
                            label: t('settings.themeSystem'),
                            dataBtn: 'system',
                            icon: <Monitor className={cn("w-3.5 h-3.5 stroke-[1.75]", settings.theme === 'system' ? "text-emerald-600 dark:text-emerald-400" : "opacity-70")} />
                          }
                        ]}
                      />
                    </div>

                    {/* Row 2: Apple / Glisse-inspired Liquid Glass Control Bar */}
                    {(() => {
                      const activeGlassMode = normalizeGlassMode(settings.glassMode);
                      const activeGlassScene = normalizeGlassScene(settings.glassScene);
                      const sceneMeta = getGlassSceneMeta(activeGlassScene);
                      const activeFrost = activeGlassMode === 'off'
                        ? 0
                        : clampFrost(
                            typeof settings.glassFrost === 'number'
                              ? settings.glassFrost
                              : GLASS_PRESET_FROST[activeGlassMode],
                            GLASS_PRESET_FROST[activeGlassMode]
                          );
                      const frostPct = Math.round((activeFrost / 28) * 100);

                      return (
                        <div className="dh-clear-subsurface rounded-xl bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.07] dark:border-white/[0.08] p-3.5 flex flex-col gap-3 transition-colors">
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                            <div className="flex flex-col min-w-0">
                              <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                                {t('settings.liquidGlass', 'Liquid Glass')}
                              </span>
                              <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                                {t('settings.liquidGlassDesc', 'Clear see-through or matte frosted surfaces')}
                              </span>
                            </div>

                            <AdaptiveTabs
                              ariaLabel={t('settings.liquidGlass', 'Liquid Glass')}
                              value={activeGlassMode}
                              onChange={(nextMode) => {
                                haptic.tick();
                                if (nextMode === 'clear' || activeGlassMode === 'clear') {
                                  triggerGlassWaveSweep(
                                    () => updateGlassPreference(nextMode, GLASS_PRESET_FROST[nextMode], true),
                                    { sceneId: activeGlassScene }
                                  );
                                } else {
                                  updateGlassPreference(nextMode, GLASS_PRESET_FROST[nextMode], true);
                                }
                              }}
                              size="sm"
                              className="shrink-0"
                              options={[
                                {
                                  value: 'clear',
                                  label: t('settings.glassClear', 'Clear'),
                                  dataBtn: 'clear',
                                  icon: <Droplets className={cn("w-3.5 h-3.5 stroke-[1.75]", activeGlassMode === 'clear' ? "text-emerald-600 dark:text-emerald-400" : "opacity-70")} />
                                },
                                {
                                  value: 'frosted',
                                  label: t('settings.glassFrosted', 'Frosted'),
                                  dataBtn: 'frosted',
                                  icon: <Sparkles className={cn("w-3.5 h-3.5 stroke-[1.75]", activeGlassMode === 'frosted' ? "text-emerald-600 dark:text-emerald-400" : "opacity-70")} />
                                },
                                {
                                  value: 'off',
                                  label: t('settings.glassOff', 'Off'),
                                  dataBtn: 'off',
                                  icon: <Layers className={cn("w-3.5 h-3.5 stroke-[1.75]", activeGlassMode === 'off' ? "text-emerald-600 dark:text-emerald-400" : "opacity-70")} />
                                }
                              ]}
                            />
                          </div>

                          {/* Compact Apple-style Live Glass Bar Preview over selectable refractive scenes */}
                          <div
                            role="button"
                            tabIndex={0}
                            data-glass-preview-stage
                            aria-label={`Liquid Glass backdrop preview (${sceneMeta.label}). Click to switch scene.`}
                            title="Click to cycle Liquid Glass backdrop scene"
                            onClick={() => {
                              haptic.tick();
                              const idx = GLASS_SCENES.findIndex((s) => s.id === activeGlassScene);
                              const nextScene = GLASS_SCENES[(idx + 1) % GLASS_SCENES.length].id;
                              updateGlassPreference(activeGlassMode, activeFrost, true, nextScene);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                haptic.tick();
                                const idx = GLASS_SCENES.findIndex((s) => s.id === activeGlassScene);
                                const nextScene = GLASS_SCENES[(idx + 1) % GLASS_SCENES.length].id;
                                updateGlassPreference(activeGlassMode, activeFrost, true, nextScene);
                              }
                            }}
                            className="relative h-14 rounded-lg overflow-hidden border border-black/[0.07] dark:border-white/[0.08] flex items-center justify-center select-none cursor-pointer transition-[background-image] duration-300 group"
                            style={{
                              backgroundImage: sceneMeta.previewBg
                            }}
                          >
                            <div
                              data-glass-preview-pill
                              className="h-8 px-3.5 rounded-full border flex items-center gap-2.5 text-xs font-medium text-neutral-900 dark:text-[#f4f4f5] transition-[background-color,box-shadow,border-color,transform] duration-150 group-hover:scale-[1.02]"
                              style={{
                                backgroundColor: 'var(--dh-glass-surface)',
                                borderColor: 'var(--dh-glass-border)',
                                backdropFilter: 'blur(var(--dh-glass-blur)) saturate(var(--dh-glass-saturate))',
                                WebkitBackdropFilter: 'blur(var(--dh-glass-blur)) saturate(var(--dh-glass-saturate))',
                                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.16), inset 0 1px 0 var(--dh-glass-edge)'
                              }}
                            >
                              <span className={cn('w-2 h-2 rounded-full transition-colors duration-200', sceneMeta.dotClass)} />
                              <span className="tracking-tight">
                                {activeGlassMode === 'clear'
                                  ? t('settings.glassClear', 'Clear')
                                  : activeGlassMode === 'off'
                                    ? t('settings.glassOff', 'Off')
                                    : t('settings.glassFrosted', 'Frosted')}
                              </span>
                              <span className="text-[10.5px] font-mono tabular-nums opacity-75">
                                {activeFrost}px
                              </span>
                            </div>
                          </div>

                          {/* Scene Backdrop Variety Selector */}
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-medium text-neutral-700 dark:text-[#d4d4d8] shrink-0">
                              {t('settings.glassBackdrop', 'Backdrop')}
                            </span>
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Liquid Glass Backdrop">
                                {GLASS_SCENES.map((scene) => {
                                  const isSceneActive = activeGlassScene === scene.id;
                                  return (
                                    <button
                                      key={scene.id}
                                      type="button"
                                      role="radio"
                                      aria-checked={isSceneActive}
                                      aria-label={scene.label}
                                      title={scene.label}
                                      data-glass-scene-btn={scene.id}
                                      onClick={() => {
                                        haptic.tick();
                                        updateGlassPreference(activeGlassMode, activeFrost, true, scene.id);
                                      }}
                                      className={cn(
                                        'w-5 h-5 rounded-full transition-all duration-150 cursor-pointer border',
                                        isSceneActive
                                          ? 'scale-110 ring-2 ring-offset-1 ring-offset-[#fafafa] dark:ring-offset-[#0f0f10] ring-neutral-900/60 dark:ring-white/80 border-white/60'
                                          : 'opacity-80 hover:opacity-100 hover:scale-105 border-black/15 dark:border-white/15'
                                      )}
                                      style={{ background: scene.previewBg }}
                                    />
                                  );
                                })}
                              </div>
                              <span className="text-[11px] font-medium text-neutral-500 dark:text-[#a1a1a6] w-12 text-right truncate">
                                {sceneMeta.label}
                              </span>
                            </div>
                          </div>

                          {/* Glisse-style Frost Intensity Slider (0 - 28 px) */}
                          <div className="flex items-center gap-3 overflow-visible">
                            <span className="text-xs font-medium text-neutral-700 dark:text-[#d4d4d8] w-10 shrink-0">
                              {t('settings.glassFrost', 'Frost')}
                            </span>
                            <AdaptiveSlider
                              ariaLabel="Liquid Glass Frost intensity"
                              data-glass-frost-slider
                              min={0}
                              max={28}
                              step={1}
                              value={activeFrost}
                              color={sceneMeta.swatch}
                              onChange={(val) => {
                                const clamped = clampFrost(val, 20);
                                const inferredMode = clamped === 0 ? 'off' : (activeGlassMode === 'off' ? (clamped <= 10 ? 'clear' : 'frosted') : activeGlassMode);
                                updateGlassPreference(inferredMode, clamped, false);
                              }}
                              onCommit={(val) => {
                                const clamped = clampFrost(val, 20);
                                const inferredMode = clamped === 0 ? 'off' : (activeGlassMode === 'off' ? (clamped <= 10 ? 'clear' : 'frosted') : activeGlassMode);
                                updateGlassPreference(inferredMode, clamped, true);
                              }}
                              style={{
                                background: `linear-gradient(to right, ${sceneMeta.swatch} 0%, ${sceneMeta.swatch} ${frostPct}%, rgba(120, 120, 128, 0.24) ${frostPct}%, rgba(120, 120, 128, 0.24) 100%)`
                              }}
                            />
                            <span className="text-[11px] font-mono tabular-nums text-neutral-600 dark:text-[#a1a1a6] w-10 text-right shrink-0">
                              {activeFrost} px
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Row 3: Language */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.language')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.languageDesc')}
                        </span>
                      </div>

                      <AdaptiveSelect
                        ariaLabel={t('settings.language')}
                        value={language}
                        onChange={(newLang) => {
                          setLanguage(newLang);
                          updateSetting('language', newLang);
                        }}
                        options={supportedLanguages.map((l) => ({
                          value: l.code,
                          label: `${l.native} (${l.label})`
                        }))}
                      />
                    </div>

                    {/* Row 3: Start with Windows */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.startWithWindows')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.startWithWindowsDesc')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.startWithWindows}
                        onChange={(v) => updateSetting('startWithWindows', v)}
                      />
                    </div>

                    {/* Row 4: Minimize to tray */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.minimizeToTray')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.minimizeToTrayDesc')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.minimizeToTray}
                        onChange={(v) => updateSetting('minimizeToTray', v)}
                      />
                    </div>
                  </div>
                </FluidScrollCard>

                {/* 2. DRIVER HUB APP & OTA UPDATES CARD */}
                <FluidScrollCard className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-3.5 min-w-0 transition-colors">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-black/[0.08] dark:border-white/[0.08] bg-[#fafafa] dark:bg-[#232325] flex items-center justify-center p-1">
                      <img 
                        src="./logo/driverhub_app_icon_squircle.png" 
                        alt="Driver Hub" 
                        className="w-full h-full object-contain"
                        onError={(e) => {
                          e.target.onerror = null;
                          e.target.src = '/logo/driverhub_app_icon_squircle.png';
                        }}
                      />
                    </div>

                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                        <h4 className="text-base font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          Driver Hub
                        </h4>
                        <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06] shrink-0">
                          {appBuildInfo.isPortable ? 'Portable' : 'Setup'}
                        </span>
                      </div>
                      <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-0.5 tabular-nums truncate">
                        v{appBuildInfo.version || '1.0.0'} · {appBuildInfo.isPortable ? 'Standalone portable build' : 'Windows installed build'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3">
                    <div className="flex flex-col min-w-0">
                      <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                        {t('settings.autoAppUpdates')}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                        {t('settings.autoAppUpdatesDesc')}
                      </span>
                    </div>
                    <Switch
                      checked={settings.autoCheckAppUpdates ?? true}
                      onChange={(v) => updateSetting('autoCheckAppUpdates', v)}
                    />
                  </div>

                  <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-1.5 text-xs min-w-0 tabular-nums">
                      {updateStatus === 'update_available' && updateInfo?.latestVersion ? (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                          <span className="text-rose-600 dark:text-rose-400 font-medium truncate">
                            {updateInfo.latestVersion} available
                          </span>
                        </>
                      ) : updateStatus === 'downloading' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 text-emerald-500 animate-spin shrink-0" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium truncate">
                            Downloading {downloadProgress}%
                          </span>
                        </>
                      ) : updateStatus === 'downloaded' ? (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium truncate">
                            {updateInfo?.latestVersion || 'Update'} ready to install
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                          <span className="text-neutral-500 dark:text-[#a1a1a6] truncate">
                            {t('about.upToDate')}
                          </span>
                        </>
                      )}
                    </div>

                    <AdaptiveButton
                      variant={hasPendingUpdate ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={navigateToAbout}
                      label={t('settings.aboutUpdates')}
                      endContent={hasPendingUpdate ? (
                        <span className="grid place-items-center w-5 h-5 aspect-square rounded-full bg-rose-500 text-white text-[11px] font-sans font-semibold leading-none shadow-sm shrink-0">
                          <span className="block -translate-y-[0.5px] leading-none">1</span>
                        </span>
                      ) : null}
                      className="h-8 px-3 rounded-lg text-xs shrink-0 ml-auto bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325]"
                      clearClassName="ml-auto shrink-0"
                    />
                  </div>
                </FluidScrollCard>

              </div>

              {/* RIGHT COLUMN: Installation + Device Detection (Cols 7-12) */}
              <div className="lg:col-span-6 flex flex-col gap-5 min-w-0">

                {/* 3. INSTALLATION CARD */}
                <FluidScrollCard className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-4 transition-colors">
                  <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b] block">
                    {t('settings.installation')}
                  </span>

                  <div className="flex flex-col gap-4">
                    {/* Row 1: Create restore point */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.restorePoint')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.restorePointDesc')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.createRestorePoint}
                        onChange={(v) => updateSetting('createRestorePoint', v)}
                      />
                    </div>

                    {/* Row 2: Check for driver updates */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.checkUpdates')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.checkUpdatesDesc')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.checkForDriverUpdates}
                        onChange={(v) => updateSetting('checkForDriverUpdates', v)}
                      />
                    </div>

                    {/* Row 3: Download folder */}
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-col">
                          <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                            {t('settings.downloadFolder')}
                          </span>
                          <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                            {t('settings.downloadFolderDesc')}
                          </span>
                        </div>
                        <AdaptiveButton
                          variant="secondary"
                          size="sm"
                          onClick={handleChangeDownloadFolder}
                          label={t('settings.change')}
                          className="h-8 px-3 rounded-lg text-xs shrink-0 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325]"
                          clearClassName="shrink-0"
                        />
                      </div>
                      <div 
                        className="w-full bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-neutral-600 dark:text-[#a1a1a6] truncate"
                        title={settings.downloadFolder}
                      >
                        {settings.downloadFolder}
                      </div>
                    </div>

                    {/* Row 4: Auto-elevate on startup + Run as Administrator */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.autoElevateOnLaunch', 'Launch as Administrator')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.autoElevateOnLaunchDesc', 'Request Administrator access automatically on startup (opens in Standard mode if declined)')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.autoElevateOnLaunch !== false}
                        onChange={(v) => updateSetting('autoElevateOnLaunch', v)}
                      />
                    </div>

                    {/* Row 5: Run as Administrator */}
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.runAsAdmin')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.runAsAdminDesc')}
                        </span>
                      </div>
                      {Boolean(propIsAdmin ?? settings.isAdmin) ? (
                        <span className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-emerald-700 dark:text-emerald-400 bg-emerald-600/10 border border-emerald-600/20 rounded-lg shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t('settings.adminElevated')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={handleElevate}
                          disabled={isElevating}
                          className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 rounded-lg transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-60 shrink-0"
                          title="Click to relaunch Driver Hub as Administrator"
                        >
                          {isElevating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Requesting</span>
                            </>
                          ) : (
                            <>
                              <ShieldAlert className="w-3.5 h-3.5" />
                              <span>{t('settings.restartAsAdmin')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </FluidScrollCard>

                {/* 4. DEVICE DETECTION CARD */}
                <FluidScrollCard className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-4 transition-colors">
                  <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b] block">
                    {t('settings.deviceDetection')}
                  </span>

                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.autoDetect')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.autoDetectDesc')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.autoDetectDevices}
                        onChange={(v) => updateSetting('autoDetectDevices', v)}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] leading-tight">
                          {t('settings.notifications')}
                        </span>
                        <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-snug mt-0.5">
                          {t('settings.notificationsDesc')}
                        </span>
                      </div>
                      <Switch
                        checked={settings.connectionNotifications}
                        onChange={(v) => updateSetting('connectionNotifications', v)}
                      />
                    </div>
                  </div>
                </FluidScrollCard>

              </div>

            </div>

            {/* Footer Row */}
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-neutral-400 dark:text-[#85858b]">
                {t('settings.savedAuto')}
              </span>

              <AdaptiveButton
                variant="secondary"
                size="md"
                onClick={handleResetToDefaults}
                label={t('settings.resetDefaults')}
                className="h-8 px-3.5 rounded-lg text-xs bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] hover:bg-neutral-50 dark:hover:bg-[#232325]"
              />
            </div>
          </div>
        ) : (
          /* VIEW 2: ABOUT & UPDATES SUB-PAGE */
          <div className="flex flex-col gap-5 min-w-0">
            {/* Header & Breadcrumb Nav */}
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={navigateToSettings}
                className="group inline-flex items-center gap-2 py-1 text-xs font-medium text-neutral-500 dark:text-[#85858b] hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer w-fit"
              >
                <ArrowLeft className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:-translate-x-0.5" />
                <span>{t('nav.settings')}</span>
                <span className="text-neutral-300 dark:text-neutral-600 font-normal">/</span>
                <span className="text-neutral-800 dark:text-[#ededed] font-medium">{t('settings.aboutUpdates')}</span>
              </button>

              <h2 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-tight mt-1">
                {t('about.title')}
              </h2>
            </div>

            {/* Top 2 Cards: Hero Info + Update Status */}
            <div className="grid grid-cols-12 gap-5 items-stretch w-full min-w-0">
              
              {/* Left Hero Card (Cols 1-8) */}
              <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-8 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex items-center gap-5 transition-colors">
                <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0 border border-black/[0.08] dark:border-white/[0.08] bg-[#fafafa] dark:bg-[#232325] flex items-center justify-center p-1.5">
                  <img 
                    src="./logo/driverhub_app_icon_squircle.png" 
                    alt="Driver Hub" 
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      e.target.onerror = null;
                      e.target.src = '/logo/driverhub_app_icon_squircle.png';
                    }}
                  />
                </div>

                <div className="flex flex-col min-w-0">
                  <h3 className="text-2xl font-semibold text-neutral-900 dark:text-[#ededed] leading-tight tracking-tight">
                    Driver Hub
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1 leading-snug">
                    {t('about.subtitle')}
                  </p>
                  
                  <div className="flex items-center gap-2 mt-3 flex-wrap">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                      Version {appBuildInfo.version || '1.0.0'}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                      {appBuildInfo.isPortable ? 'Portable Edition' : 'Installed (Setup)'}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#f4f4f5] dark:bg-[#232325] text-neutral-700 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                      Windows 10 / 11
                    </span>
                  </div>
                </div>
              </FluidScrollCard>

              {/* Right Update Card (Cols 9-12) */}
              <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-4 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col justify-between gap-4 transition-colors">
                <div>
                  {updateStatus === 'update_available' ? (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0" />
                          <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] truncate">
                            {t('about.updateAvailable')} ({updateInfo?.latestVersion})
                          </span>
                        </div>
                        <span className="grid place-items-center w-5 h-5 aspect-square rounded-full bg-rose-500 text-white text-[11px] font-sans font-semibold leading-none shrink-0">
                          <span className="block -translate-y-[0.5px] leading-none">1</span>
                        </span>
                      </div>
                      <span className="text-[11px] text-neutral-500 dark:text-[#85858b] mt-1.5 block font-mono tabular-nums">
                        {updateInfo?.assetSize ? formatBytes(updateInfo.assetSize) : 'Release'} · {updateInfo?.assetKind === 'portable' ? 'Portable OTA' : 'Setup OTA'}
                      </span>
                      <p className="text-[11px] text-neutral-500 dark:text-[#a1a1a6] mt-1.5 leading-snug">
                        {updateInfo?.assetKind === 'portable'
                          ? 'Downloads & updates this portable .exe automatically.'
                          : 'Downloads & launches the verified Windows Setup installer.'}
                      </p>
                    </div>
                  ) : updateStatus === 'downloading' ? (
                    <div>
                      <div className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 text-emerald-500 animate-spin shrink-0" />
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed]">
                          Downloading {updateInfo?.latestVersion || 'update'}
                        </span>
                      </div>
                      <div className="w-full bg-[#f4f4f5] dark:bg-[#232325] rounded-full h-1.5 mt-3 overflow-hidden">
                        <motion.div
                          className="bg-emerald-600 dark:bg-emerald-500 h-full rounded-full"
                          initial={false}
                          animate={{ width: `${downloadProgress}%` }}
                          transition={DROPLET_SPRING}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-[#85858b] mt-1.5 font-mono tabular-nums">
                        <span>
                          {downloadProgress}%{downloadTotal > 0 ? ` · ${formatBytes(downloadTransferred)} / ${formatBytes(downloadTotal)}` : ''}
                        </span>
                        {downloadSpeed > 0 && <span>{formatBytes(downloadSpeed)}/s</span>}
                      </div>
                    </div>
                  ) : updateStatus === 'downloaded' ? (
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </div>
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed]">
                          {updateInfo?.latestVersion || 'Update'} ready
                        </span>
                      </div>
                      <span className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-1.5 block leading-snug">
                        {appBuildInfo.isPortable
                          ? 'Click below to swap executable & relaunch automatically.'
                          : 'Package verified on disk. Restart to apply update.'}
                      </span>
                    </div>
                  ) : updateStatus === 'error' ? (
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                          <AlertCircle className="w-3 h-3" />
                        </div>
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed]">
                          Check failed
                        </span>
                      </div>
                      <span className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 block truncate" title={updateError}>
                        {updateError || 'Could not connect to GitHub'}
                      </span>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </div>
                        <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed]">
                          {t('about.upToDate')}
                        </span>
                      </div>
                      <span className="text-[11px] text-neutral-400 dark:text-[#85858b] mt-1 block tabular-nums">
                        {t('about.lastChecked')} {lastCheckedTime}
                      </span>
                    </div>
                  )}
                </div>

                {/* Bottom Action Button */}
                {updateStatus === 'update_available' ? (
                  <div className="flex flex-col gap-1.5">
                    <AdaptiveButton
                      variant="primary"
                      size="md"
                      onClick={handleDownloadUpdate}
                      label={t('about.downloadOTA')}
                      icon={<ArrowDownToLine className="w-3.5 h-3.5" />}
                      className="w-full h-9 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      clearClassName="w-full"
                    />
                    <button
                      type="button"
                      onClick={() => { void openChangelogModal(updateInfo?.latestVersion); }}
                      className="w-full py-1 text-neutral-500 dark:text-[#85858b] hover:text-neutral-900 dark:hover:text-[#ededed] text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileText className="w-3 h-3" />
                      <span>{t('about.releaseNotesBtn')}</span>
                    </button>
                  </div>
                ) : updateStatus === 'downloading' ? (
                  <AdaptiveButton
                    variant="secondary"
                    size="md"
                    disabled
                    label="Downloading in progress"
                    className="w-full h-9 rounded-lg text-xs bg-neutral-100 dark:bg-[#232325] border border-black/[0.08] dark:border-white/[0.08]"
                    clearClassName="w-full"
                  />
                ) : updateStatus === 'downloaded' ? (
                  <div className="flex flex-col gap-1.5">
                    <AdaptiveButton
                      variant="primary"
                      size="md"
                      onClick={handleInstallUpdate}
                      label={t('about.restartInstall')}
                      icon={<ArrowDownToLine className="w-3.5 h-3.5" />}
                      className="w-full h-9 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      clearClassName="w-full"
                    />
                    <button
                      type="button"
                      onClick={() => { void openChangelogModal(updateInfo?.latestVersion); }}
                      className="w-full py-1 text-neutral-500 dark:text-[#85858b] hover:text-neutral-900 dark:hover:text-[#ededed] text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileText className="w-3 h-3" />
                      <span>{t('about.releaseNotesBtn')}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <AdaptiveButton
                      variant="primary"
                      size="md"
                      disabled={checkingUpdate}
                      onClick={handleCheckForUpdates}
                      label={checkingUpdate ? t('about.checkingUpdates') : t('about.checkForUpdates')}
                      icon={<RefreshCw className={cn("w-3.5 h-3.5", checkingUpdate && "animate-spin")} />}
                      className="w-full h-9 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                      clearClassName="w-full"
                    />
                    <button
                      type="button"
                      onClick={() => { void openChangelogModal(); }}
                      className="w-full py-1 text-neutral-500 dark:text-[#85858b] hover:text-neutral-900 dark:hover:text-[#ededed] text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      <FileText className="w-3 h-3" />
                      <span>{t('about.releaseNotesBtn')}</span>
                    </button>
                  </div>
                )}
              </FluidScrollCard>

            </div>

            {/* IN-APP COMPACT UPDATE PREVIEW (Only visible when a pending update exists) */}
            {hasPendingUpdate && updateInfo?.latestVersion && (
              <FluidScrollCard className="dh-surface-card bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-4 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-2.5 transition-colors">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-neutral-900 dark:text-[#ededed]">
                      What&apos;s in {updateInfo.latestVersion}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-emerald-600/10 text-emerald-700 dark:text-emerald-300 border border-emerald-600/20">
                      New release
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-neutral-400 dark:text-[#85858b] font-mono tabular-nums">
                    {updateInfo.publishedAt && <span>{formatReleaseDate(updateInfo.publishedAt)}</span>}
                    {updateInfo.assetSize > 0 && <span>· {formatBytes(updateInfo.assetSize)}</span>}
                    <button
                      type="button"
                      onClick={() => { void openChangelogModal(updateInfo.latestVersion); }}
                      className="text-emerald-600 dark:text-emerald-400 hover:underline font-sans font-medium cursor-pointer ml-1"
                    >
                      Full notes
                    </button>
                  </div>
                </div>

                {parsedReleaseNotes.summary && (
                  <p className="text-[11.5px] text-neutral-600 dark:text-[#a1a1a6] leading-relaxed line-clamp-2">
                    {parsedReleaseNotes.summary}
                  </p>
                )}

                {(() => {
                  const previewSections = [
                    {
                      key: 'added',
                      label: 'Added',
                      badgeClass: 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400 border-emerald-600/20',
                      items: parsedReleaseNotes.added
                    },
                    {
                      key: 'improved',
                      label: 'Improved',
                      badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-400 border-sky-500/20',
                      items: parsedReleaseNotes.improved
                    },
                    {
                      key: 'fixed',
                      label: 'Fixed',
                      badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
                      items: parsedReleaseNotes.fixed
                    }
                  ].filter((sec) => sec.items.length > 0);

                  if (previewSections.length === 0) {
                    return (
                      <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] leading-relaxed">
                        {updateInfo.message || 'Open Full notes to view detailed release changes.'}
                      </p>
                    );
                  }

                  return (
                    <div
                      className={cn(
                        'grid grid-cols-1 gap-2.5 text-xs',
                        previewSections.length === 2 && 'md:grid-cols-2',
                        previewSections.length >= 3 && 'md:grid-cols-3'
                      )}
                    >
                      {previewSections.map((sec) => (
                        <div
                          key={sec.key}
                          className="p-2.5 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.06] dark:border-white/[0.06] flex flex-col gap-1.5 min-w-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className={cn('inline-block px-1.5 py-0.5 rounded text-[10px] font-medium border', sec.badgeClass)}>
                              {sec.label}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-neutral-400 dark:text-[#85858b]">
                              {sec.items.length}
                            </span>
                          </div>
                          <ul className="space-y-1 text-[11px] text-neutral-700 dark:text-[#d4d4d8]">
                            {sec.items.slice(0, 3).map((raw, idx) => {
                              const parsedItem = splitReleaseNoteItem(raw);
                              return (
                                <li key={idx} title={parsedItem.detail || parsedItem.title} className="truncate">
                                  · {parsedItem.title}
                                </li>
                              );
                            })}
                          </ul>
                          {sec.items.length > 3 && (
                            <button
                              type="button"
                              onClick={() => { void openChangelogModal(updateInfo.latestVersion); }}
                              className="text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline text-left cursor-pointer w-fit"
                            >
                              +{sec.items.length - 3} more
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </FluidScrollCard>
            )}

            {/* Middle 2 Cards: App Details & Links */}
            <div className="grid grid-cols-12 gap-5 items-stretch w-full min-w-0">
              
              {/* APP DETAILS */}
              <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-6 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-3 transition-colors">
                <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b] block">
                  {t('about.appDetails')}
                </span>

                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                  <div className="flex items-center justify-between py-2.5 text-xs">
                    <span className="text-neutral-500 dark:text-[#a1a1a6]">{t('about.version')}</span>
                    <span className="font-mono font-medium tabular-nums text-neutral-900 dark:text-[#ededed]">{appBuildInfo?.version || '1.0.0'}</span>
                  </div>

                  <div className="flex items-center justify-between py-2.5 text-xs">
                    <span className="text-neutral-500 dark:text-[#a1a1a6]">{t('about.platform')}</span>
                    <span className="font-medium text-neutral-900 dark:text-[#ededed]">Windows 10 / 11, 64-bit</span>
                  </div>

                  <div className="flex items-center justify-between py-2.5 text-xs">
                    <span className="text-neutral-500 dark:text-[#a1a1a6]">{t('about.bundledTools')}</span>
                    <span className="font-medium text-neutral-900 dark:text-[#ededed]">ADB, Fastboot</span>
                  </div>

                  <div className="flex items-center justify-between py-2.5 text-xs">
                    <span className="text-neutral-500 dark:text-[#a1a1a6]">{t('about.driverPacks')}</span>
                    <span className="font-medium text-neutral-900 dark:text-[#ededed]">Google, Samsung, Xiaomi, Qualcomm, MTK, Unisoc</span>
                  </div>
                </div>
              </FluidScrollCard>

              {/* LINKS */}
              <FluidScrollCard className="dh-surface-card col-span-12 lg:col-span-6 bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col gap-3 transition-colors">
                <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b] block">
                  {t('about.links')}
                </span>

                <div className="flex flex-col gap-1">
                  <button
                    onClick={() => setShowChangelogModal(true)}
                    className="w-full h-9 flex items-center justify-between px-2.5 rounded-lg hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-4 h-4 stroke-[1.75] text-neutral-500 dark:text-[#85858b] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                      <span className="text-xs font-medium text-neutral-700 dark:text-[#ededed]">
                        {t('about.changelog')}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 dark:text-[#85858b] group-hover:translate-x-0.5 transition-transform" />
                  </button>

                  <button
                    onClick={() => handleOpenUrl('https://github.com/aniketlab/DriverHub/issues')}
                    className="w-full h-9 flex items-center justify-between px-2.5 rounded-lg hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5">
                      <Bug className="w-4 h-4 stroke-[1.75] text-neutral-500 dark:text-[#85858b] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                      <span className="text-xs font-medium text-neutral-700 dark:text-[#ededed]">
                        {t('about.reportIssue')}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 dark:text-[#85858b] group-hover:translate-x-0.5 transition-transform" />
                  </button>

                  <button
                    onClick={() => handleOpenUrl('https://github.com/aniketlab/DriverHub')}
                    className="w-full h-9 flex items-center justify-between px-2.5 rounded-lg hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5">
                      <BrandGithub className="w-4 h-4 stroke-[1.75] text-neutral-500 dark:text-[#85858b] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                      <span className="text-xs font-medium text-neutral-700 dark:text-[#ededed]">
                        {t('about.github')}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 dark:text-[#85858b] group-hover:translate-x-0.5 transition-transform" />
                  </button>

                  <button
                    onClick={handleOpenLogs}
                    className="w-full h-9 flex items-center justify-between px-2.5 rounded-lg hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors text-left cursor-pointer group"
                  >
                    <div className="flex items-center gap-2.5">
                      <FolderOpen className="w-4 h-4 stroke-[1.75] text-neutral-500 dark:text-[#85858b] group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors" />
                      <span className="text-xs font-medium text-neutral-700 dark:text-[#ededed]">
                        {t('about.logs')}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 dark:text-[#85858b] group-hover:translate-x-0.5 transition-transform" />
                  </button>
                </div>
              </FluidScrollCard>

            </div>

            {/* Bottom Card: Maintainer & Project Ownership */}
            <FluidScrollCard className="bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] rounded-xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-6 transition-colors">
              <div className="flex flex-col min-w-[160px]">
                <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b] block">
                  {t('about.madeBy')}
                </span>
                <span className="text-sm font-medium text-neutral-900 dark:text-[#ededed] mt-1">
                  Aniket Sharma
                </span>
                <button
                  onClick={() => handleOpenUrl('https://github.com/aniketlab')}
                  className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-mono text-left cursor-pointer mt-0.5"
                >
                  github.com/aniketlab
                </button>
              </div>

              <div className="flex flex-col md:max-w-xl">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-neutral-500 dark:text-[#85858b]">
                    {t('about.credits')}
                  </span>
                  <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-[#f4f4f5] dark:bg-[#232325] text-neutral-600 dark:text-[#a1a1a6] border border-black/[0.06] dark:border-white/[0.06]">
                    MIT License
                  </span>
                </div>
                <p className="text-xs text-neutral-600 dark:text-[#a1a1a6] leading-relaxed mt-1.5">
                  {t('about.creditsDesc')}
                </p>
                <div className="flex items-center gap-3 mt-2 text-[11px] text-neutral-400 dark:text-[#85858b]">
                  <button
                    type="button"
                    onClick={() => handleOpenUrl('https://github.com/aniketlab/DriverHub/blob/master/THIRD_PARTY_NOTICES.md')}
                    className="hover:text-neutral-700 dark:hover:text-[#ededed] transition-colors cursor-pointer inline-flex items-center gap-1"
                  >
                    <span>Open-source notices</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                  <span>·</span>
                  <span>© 2026 Aniket Sharma</span>
                </div>
              </div>
            </FluidScrollCard>
          </div>
        )}
        </FluidSwitchContent>

      </div>

      {/* CHANGELOG & VERSION HISTORY MODAL */}
      <FluidDialog
        isOpen={showChangelogModal}
        onOpenChange={setShowChangelogModal}
        width={640}
        title={`${t('changelog.title')} · ${activeModalRelease?.tagName || updateInfo?.latestVersion || `v${appBuildInfo.version || '1.5.0'}`}`}
        subtitle={
          activeModalRelease?.publishedAt
            ? `Released ${formatReleaseDate(activeModalRelease.publishedAt)}${activeModalRelease.isCurrent ? ' · Installed' : activeModalRelease.isUpdate ? ' · Available update' : ''}`
            : `Installed v${appBuildInfo.version || '1.5.0'}`
        }
        closeLabel={t('changelog.close')}
        footer={
          <div className="flex items-center justify-between gap-3 w-full">
            <button
              type="button"
              onClick={() => handleOpenUrl(activeModalRelease?.htmlUrl || updateInfo?.htmlUrl || `https://github.com/aniketlab/DriverHub/releases/tag/v${appBuildInfo.version || '1.5.0'}`)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-[#85858b] hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
            >
              <span>View on GitHub</span>
              <ExternalLink className="w-3 h-3" />
            </button>
            <div className="flex items-center gap-2">
              {updateStatus === 'update_available' && (
                <AdaptiveButton
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setShowChangelogModal(false);
                    handleDownloadUpdate();
                  }}
                  label={t('about.downloadOTA')}
                  className="h-9 px-4 rounded-lg text-xs bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08]"
                />
              )}
              {updateStatus === 'downloaded' && (
                <AdaptiveButton
                  variant="secondary"
                  size="md"
                  onClick={() => {
                    setShowChangelogModal(false);
                    handleInstallUpdate();
                  }}
                  label={t('about.restartInstall')}
                  className="h-9 px-4 rounded-lg text-xs bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08]"
                />
              )}
              <AdaptiveButton
                variant="primary"
                size="md"
                onClick={() => setShowChangelogModal(false)}
                label={t('changelog.close')}
                className="h-9 px-4 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              />
            </div>
          </div>
        }
      >
        <div className="text-xs text-neutral-600 dark:text-[#a1a1a6] space-y-3.5 leading-relaxed">
          {/* Dynamic Version History Switcher */}
          {(modalReleases.length > 0 || loadingHistory) && (
            <div className="flex items-center gap-1.5 flex-wrap pb-2 border-b border-black/[0.06] dark:border-white/[0.06]">
              {modalReleases.map((rel) => {
                const selected = activeModalRelease?.tagName === rel.tagName;
                return (
                  <button
                    key={rel.tagName}
                    type="button"
                    onClick={() => {
                      haptic.tick();
                      setSelectedReleaseTag(rel.tagName);
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-mono tabular-nums inline-flex items-center gap-1.5 border transition-colors cursor-pointer',
                      selected
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-[#fafafa] dark:bg-[#0f0f10] text-neutral-600 dark:text-[#a1a1a6] border-black/[0.08] dark:border-white/[0.08] hover:border-black/[0.18] dark:hover:border-white/[0.18]'
                    )}
                  >
                    <span>{rel.tagName}</span>
                    {rel.isCurrent && (
                      <span className={cn('text-[9.5px] font-sans font-medium px-1 py-0.2 rounded', selected ? 'bg-white/20 text-white' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400')}>
                        Installed
                      </span>
                    )}
                    {rel.isUpdate && !rel.isCurrent && (
                      <span className={cn('text-[9.5px] font-sans font-medium px-1 py-0.2 rounded', selected ? 'bg-white/20 text-white' : 'bg-rose-500/12 text-rose-600 dark:text-rose-400')}>
                        New
                      </span>
                    )}
                  </button>
                );
              })}
              {loadingHistory && (
                <span className="inline-flex items-center gap-1 text-[10.5px] text-neutral-400 dark:text-[#85858b] px-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Loading history</span>
                </span>
              )}
            </div>
          )}

          {activeModalHasNotes ? (
            <div className="space-y-3">
              {activeModalNotes.summary && (
                <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/[0.06] dark:bg-emerald-500/[0.08] border border-emerald-600/20 text-xs text-neutral-800 dark:text-[#ededed] leading-relaxed">
                  {activeModalNotes.summary}
                </div>
              )}

              {[
                {
                  key: 'added',
                  label: 'Added',
                  badgeClass: 'bg-emerald-600/12 text-emerald-700 dark:text-emerald-400 border-emerald-600/20',
                  items: activeModalNotes.added
                },
                {
                  key: 'improved',
                  label: 'Performance & Improved',
                  badgeClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-400 border-sky-500/20',
                  items: activeModalNotes.improved
                },
                {
                  key: 'fixed',
                  label: 'Fixed',
                  badgeClass: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
                  items: activeModalNotes.fixed
                }
              ].filter((sec) => sec.items.length > 0).map((sec) => (
                <div key={sec.key} className="rounded-xl bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-2 bg-black/[0.015] dark:bg-white/[0.02]">
                    <span className={cn('inline-block px-2 py-0.5 rounded text-[10.5px] font-medium border', sec.badgeClass)}>
                      {sec.label}
                    </span>
                    <span className="text-[10.5px] font-mono tabular-nums text-neutral-400 dark:text-[#85858b]">
                      {sec.items.length} {sec.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                  <div className="divide-y divide-black/[0.05] dark:divide-white/[0.05]">
                    {sec.items.map((line, i) => {
                      const item = splitReleaseNoteItem(line);
                      return (
                        <div key={i} className="px-3.5 py-2.5">
                          <div className="text-xs font-medium text-neutral-900 dark:text-[#ededed] leading-snug">
                            {item.title}
                          </div>
                          {item.detail && (
                            <p className="text-[11px] text-neutral-600 dark:text-[#a1a1a6] mt-0.5 leading-relaxed">
                              {item.detail}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (checkingUpdate || loadingHistory) ? (
            <div className="p-4 rounded-xl bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2.5 text-neutral-700 dark:text-[#d4d4d8]">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Fetching release notes from GitHub...</span>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-neutral-900 dark:text-[#ededed]">
                  Driver Hub {activeModalRelease?.tagName || `v${appBuildInfo.version || '1.5.0'}`}
                </span>
                <span className="px-2 py-0.5 rounded text-[10.5px] font-mono bg-black/[0.05] dark:bg-white/[0.06] text-neutral-500 dark:text-[#85858b]">
                  {appBuildInfo.isPortable ? 'Portable' : 'Setup'}
                </span>
              </div>
              <p className="text-neutral-500 dark:text-[#a1a1a6] leading-relaxed">
                {!activeModalRelease && updateStatus === 'error'
                  ? 'Unable to reach GitHub Releases right now. Check for updates online to view changelog notes.'
                  : 'No itemized changelog summary was attached to this release.'}
              </p>
              <button
                type="button"
                onClick={handleCheckForUpdates}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-medium bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#ededed] hover:border-emerald-500/40 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t('about.checkForUpdates')}</span>
              </button>
            </div>
          )}
        </div>
      </FluidDialog>

    </div>
  );
});
