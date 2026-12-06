export const GLASS_MODES = ['clear', 'frosted', 'off'];

export const GLASS_PRESET_FROST = {
  clear: 4,
  frosted: 20,
  off: 0
};

export function clampFrost(value, fallback = 20) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(28, Math.round(num)));
}

export function normalizeGlassMode(mode) {
  return GLASS_MODES.includes(mode) ? mode : 'frosted';
}

/**
 * Applies Liquid Glass preset & dynamic frost blur globally to :root CSS custom properties
 * and persists synchronously for flicker-free desktop launches.
 */
export function applyLiquidGlass({ glassMode = 'frosted', glassFrost = null } = {}) {
  const mode = normalizeGlassMode(glassMode);
  const frost = mode === 'off'
    ? 0
    : clampFrost(glassFrost === null || glassFrost === undefined ? GLASS_PRESET_FROST[mode] : glassFrost, GLASS_PRESET_FROST[mode]);

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.glassMode = mode;
    root.style.setProperty('--dh-glass-blur', `${frost}px`);
  }

  try {
    localStorage.setItem('driverhub_glass', JSON.stringify({ glassMode: mode, glassFrost: frost }));
  } catch {}

  return { glassMode: mode, glassFrost: frost };
}

export function initLiquidGlassFromCache() {
  try {
    const rawGlass = localStorage.getItem('driverhub_glass');
    if (rawGlass) {
      const parsed = JSON.parse(rawGlass);
      return applyLiquidGlass({
        glassMode: parsed.glassMode,
        glassFrost: parsed.glassFrost
      });
    }
    const rawSettings = localStorage.getItem('driverhub_settings_cache');
    if (rawSettings) {
      const s = JSON.parse(rawSettings);
      if (s.glassMode || typeof s.glassFrost === 'number') {
        return applyLiquidGlass({
          glassMode: s.glassMode || 'frosted',
          glassFrost: s.glassFrost
        });
      }
    }
  } catch {}
  return applyLiquidGlass({ glassMode: 'frosted', glassFrost: 20 });
}
