export const GLASS_MODES = ['clear', 'frosted', 'off'];

export const GLASS_PRESET_FROST = {
  clear: 4,
  frosted: 20,
  off: 0
};

export const GLASS_SCENES = [
  {
    id: 'emerald',
    label: 'Emerald',
    swatch: '#10b981',
    dotClass: 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.85)]',
    ambientA: 'rgba(16, 185, 129, 0.14)',
    ambientB: 'rgba(14, 165, 233, 0.095)',
    previewBg:
      'repeating-linear-gradient(120deg, rgba(255,255,255,0.14) 0px, rgba(255,255,255,0.14) 2px, transparent 2px, transparent 18px), radial-gradient(circle at 18% 35%, rgba(16, 185, 129, 0.85), transparent 52%), radial-gradient(circle at 55% 65%, rgba(14, 165, 233, 0.65), transparent 50%), radial-gradient(circle at 86% 30%, rgba(52, 211, 153, 0.72), transparent 48%), linear-gradient(125deg, #065f46 0%, #0f172a 55%, #064e3b 100%)'
  },
  {
    id: 'ocean',
    label: 'Ocean',
    swatch: '#0ea5e9',
    dotClass: 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]',
    ambientA: 'rgba(14, 165, 233, 0.15)',
    ambientB: 'rgba(99, 102, 241, 0.11)',
    previewBg:
      'repeating-linear-gradient(135deg, rgba(255,255,255,0.16) 0px, rgba(255,255,255,0.16) 2px, transparent 2px, transparent 16px), radial-gradient(circle at 20% 30%, rgba(56, 189, 248, 0.88), transparent 50%), radial-gradient(circle at 60% 70%, rgba(99, 102, 241, 0.78), transparent 52%), radial-gradient(circle at 88% 25%, rgba(34, 211, 238, 0.75), transparent 46%), linear-gradient(125deg, #0c4a6e 0%, #1e1b4b 55%, #0369a1 100%)'
  },
  {
    id: 'sunset',
    label: 'Sunset',
    swatch: '#f97316',
    dotClass: 'bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.85)]',
    ambientA: 'rgba(249, 115, 22, 0.13)',
    ambientB: 'rgba(244, 63, 94, 0.10)',
    previewBg:
      'repeating-linear-gradient(115deg, rgba(255,255,255,0.15) 0px, rgba(255,255,255,0.15) 2px, transparent 2px, transparent 17px), radial-gradient(circle at 18% 35%, rgba(251, 146, 60, 0.90), transparent 50%), radial-gradient(circle at 55% 65%, rgba(244, 63, 94, 0.82), transparent 52%), radial-gradient(circle at 86% 30%, rgba(250, 204, 21, 0.72), transparent 46%), linear-gradient(125deg, #7c2d12 0%, #3b0764 55%, #881337 100%)'
  },
  {
    id: 'prism',
    label: 'Prism',
    swatch: '#a855f7',
    dotClass: 'bg-purple-400 shadow-[0_0_8px_rgba(192,132,252,0.85)]',
    ambientA: 'rgba(168, 85, 247, 0.14)',
    ambientB: 'rgba(236, 72, 153, 0.10)',
    previewBg:
      'repeating-linear-gradient(125deg, rgba(255,255,255,0.18) 0px, rgba(255,255,255,0.18) 2px, transparent 2px, transparent 14px), radial-gradient(circle at 20% 35%, rgba(168, 85, 247, 0.92), transparent 50%), radial-gradient(circle at 55% 65%, rgba(236, 72, 153, 0.82), transparent 50%), radial-gradient(circle at 86% 30%, rgba(34, 211, 238, 0.82), transparent 48%), linear-gradient(125deg, #3b0764 0%, #0f172a 55%, #500724 100%)'
  },
  {
    id: 'graphite',
    label: 'Mono',
    swatch: '#94a3b8',
    dotClass: 'bg-neutral-200 shadow-[0_0_8px_rgba(255,255,255,0.8)]',
    ambientA: 'rgba(148, 163, 184, 0.14)',
    ambientB: 'rgba(100, 116, 139, 0.09)',
    previewBg:
      'repeating-linear-gradient(130deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 2px, transparent 2px, transparent 15px), radial-gradient(circle at 22% 35%, rgba(226, 232, 240, 0.65), transparent 52%), radial-gradient(circle at 60% 65%, rgba(148, 163, 184, 0.55), transparent 52%), linear-gradient(125deg, #18181b 0%, #3f3f46 55%, #09090b 100%)'
  }
];

export function clampFrost(value, fallback = 20) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(28, Math.round(num)));
}

export function normalizeGlassMode(mode) {
  return GLASS_MODES.includes(mode) ? mode : 'frosted';
}

export function normalizeGlassScene(sceneId) {
  return GLASS_SCENES.some((s) => s.id === sceneId) ? sceneId : 'emerald';
}

export function getGlassSceneMeta(sceneId) {
  const id = normalizeGlassScene(sceneId);
  return GLASS_SCENES.find((s) => s.id === id) || GLASS_SCENES[0];
}

let cachedSoftwareRasterizer = null;

function isSoftwareRasterizer() {
  if (cachedSoftwareRasterizer !== null) return cachedSoftwareRasterizer;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    cachedSoftwareRasterizer = false;
    return false;
  }
  try {
    if (window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches) {
      cachedSoftwareRasterizer = true;
      return true;
    }
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) {
      cachedSoftwareRasterizer = true;
      return true;
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    cachedSoftwareRasterizer = /swiftshader|basic render driver|llvmpipe|software/i.test(renderer);
    return cachedSoftwareRasterizer;
  } catch {
    cachedSoftwareRasterizer = false;
    return false;
  }
}

/**
 * Applies Liquid Glass preset, dynamic frost blur & ambient scene globally to :root CSS custom properties
 * and persists synchronously for flicker-free desktop launches.
 */
export function applyLiquidGlass({ glassMode = 'frosted', glassFrost = null, glassScene = null } = {}) {
  const mode = normalizeGlassMode(glassMode);
  const frost = mode === 'off'
    ? 0
    : clampFrost(glassFrost === null || glassFrost === undefined ? GLASS_PRESET_FROST[mode] : glassFrost, GLASS_PRESET_FROST[mode]);
  const effectiveFrost = mode === 'off' ? 0 : (isSoftwareRasterizer() ? Math.min(frost, 6) : frost);
  const fallbackScene = typeof document !== 'undefined' ? document.documentElement?.dataset?.glassScene : null;
  const scene = getGlassSceneMeta(glassScene ?? fallbackScene ?? 'emerald');

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.glassMode = mode;
    root.dataset.glassScene = scene.id;
    root.style.setProperty('--dh-glass-blur', `${effectiveFrost}px`);
    root.style.setProperty('--dh-ambient-a', scene.ambientA);
    root.style.setProperty('--dh-ambient-b', scene.ambientB);
  }

  try {
    localStorage.setItem('driverhub_glass', JSON.stringify({ glassMode: mode, glassFrost: frost, glassScene: scene.id }));
  } catch {}

  return { glassMode: mode, glassFrost: frost, glassScene: scene.id };
}

export function initLiquidGlassFromCache() {
  try {
    const rawGlass = localStorage.getItem('driverhub_glass');
    if (rawGlass) {
      const parsed = JSON.parse(rawGlass);
      return applyLiquidGlass({
        glassMode: parsed.glassMode,
        glassFrost: parsed.glassFrost,
        glassScene: parsed.glassScene
      });
    }
    const rawSettings = localStorage.getItem('driverhub_settings_cache');
    if (rawSettings) {
      const s = JSON.parse(rawSettings);
      if (s.glassMode || typeof s.glassFrost === 'number' || s.glassScene) {
        return applyLiquidGlass({
          glassMode: s.glassMode || 'frosted',
          glassFrost: s.glassFrost,
          glassScene: s.glassScene
        });
      }
    }
  } catch {}
  return applyLiquidGlass({ glassMode: 'frosted', glassFrost: 20, glassScene: 'emerald' });
}
