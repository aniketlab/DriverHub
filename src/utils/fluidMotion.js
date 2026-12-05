/**
 * Fluid Motion Design System (iOS Liquid Glass + OriginOS Coupled Physics)
 * ---------------------------------------------------------------------
 * Shared spring constants, GPU FLIP layout transitions, and native WAAPI
 * compositor effects tuned for 60/120 FPS Electron + Chromium UI.
 */

// 1. Calibrated Spring Presets (physics-based mass/stiffness/damping)
export const LIQUID_SPRING = {
  type: 'spring',
  stiffness: 360,
  damping: 28,
  mass: 0.86
};

// Water-droplet emergence for newly inserted cards, banners, and toasts
export const DROPLET_SPRING = {
  type: 'spring',
  stiffness: 390,
  damping: 24,
  mass: 0.80
};

// Snappy shared-element capsule morphing (navigation active pill, filter tabs)
export const MORPHER_SPRING = {
  type: 'spring',
  stiffness: 470,
  damping: 32,
  mass: 0.72
};

// Clean exponential deceleration for exiting glass surfaces
export const GLASS_EXIT = {
  duration: 0.2,
  ease: [0.32, 0, 0.24, 1]
};

/**
 * Coupled mass-wave displacement transition for sibling list elements (1, 2, 3, 4...).
 * Propagates subtle inertial cascade down/up the column when an item (0) inserts or removes,
 * so cards displace organically like connected droplets instead of moving as a rigid block.
 */
export function getCoupledDisplacementTransition(index = 0) {
  const clamped = Math.max(0, Math.min(index, 8));
  return {
    type: 'spring',
    stiffness: 355 - clamped * 8,
    damping: 26 + clamped * 0.4,
    mass: 0.84 + clamped * 0.045,
    delay: clamped * 0.015
  };
}

/**
 * Staggered entrance for initial list items / grids (kept minimal for snappy feel).
 */
export function getStaggeredItemTransition(index = 0) {
  const clamped = Math.max(0, Math.min(index, 8));
  return {
    ...DROPLET_SPRING,
    delay: clamped * 0.025
  };
}

// Variants for a fluid droplet item inserted dynamically at top or inside a list
export const dropletItemVariants = {
  initial: {
    opacity: 0,
    scale: 0.9,
    y: -14,
    filter: 'blur(8px)'
  },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: {
      scale: DROPLET_SPRING,
      y: DROPLET_SPRING,
      opacity: { duration: 0.24, delay: 0.035, ease: [0.22, 1, 0.36, 1] },
      filter: { duration: 0.28, delay: 0.025, ease: [0.22, 1, 0.36, 1] }
    }
  },
  exit: {
    opacity: 0,
    scale: 0.91,
    y: -10,
    filter: 'blur(8px)',
    transition: {
      scale: { duration: 0.2, ease: [0.32, 0, 0.24, 1] },
      y: { duration: 0.2, ease: [0.32, 0, 0.24, 1] },
      opacity: { duration: 0.16, ease: [0.32, 0, 0.24, 1] },
      filter: { duration: 0.18, ease: [0.32, 0, 0.24, 1] }
    }
  }
};

// Variants for smooth state replacement (Monitor hero, Sidebar status, Mode banners)
export const fluidContentVariants = {
  initial: (direction = 0) => ({
    opacity: 0,
    x: direction > 0 ? 18 : direction < 0 ? -18 : 0,
    y: direction === 0 ? 10 : 0,
    scale: 0.975,
    filter: 'blur(5px)'
  }),
  animate: {
    opacity: 1,
    x: 0,
    y: 0,
    scale: 1,
    filter: 'blur(0px)',
    transition: {
      x: DROPLET_SPRING,
      y: DROPLET_SPRING,
      scale: LIQUID_SPRING,
      opacity: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
      filter: { duration: 0.26, ease: [0.22, 1, 0.36, 1] }
    }
  },
  exit: (direction = 0) => ({
    opacity: 0,
    x: direction > 0 ? -14 : direction < 0 ? 14 : 0,
    y: direction === 0 ? -8 : 0,
    scale: 0.975,
    filter: 'blur(4px)',
    transition: GLASS_EXIT
  })
};

/**
 * Checks whether OS reduced-motion preference is active.
 */
export function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Native Web Animations API (WAAPI) specular Liquid Glass sheen pass.
 * Runs purely on the compositor thread (`transform` + `opacity`) without React re-renders.
 */
export function triggerLiquidSheen(element, { delay = 80, duration = 680 } = {}) {
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) {
    return null;
  }
  try {
    return element.animate(
      [
        { transform: 'translate3d(-120%, 0, 0) skewX(-18deg)', opacity: 0 },
        { transform: 'translate3d(-30%, 0, 0) skewX(-18deg)', opacity: 0.55, offset: 0.25 },
        { transform: 'translate3d(130%, 0, 0) skewX(-18deg)', opacity: 0 }
      ],
      {
        duration,
        delay,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'both'
      }
    );
  } catch {
    return null;
  }
}

/**
 * Native WAAPI gentle elastic rebound for newly confirmed/connected surfaces.
 */
export function triggerElasticSettle(element) {
  if (!element || typeof element.animate !== 'function' || prefersReducedMotion()) {
    return null;
  }
  try {
    return element.animate(
      [
        { transform: 'scale3d(0.985, 0.985, 1)' },
        { transform: 'scale3d(1.012, 1.008, 1)', offset: 0.45 },
        { transform: 'scale3d(0.997, 0.998, 1)', offset: 0.78 },
        { transform: 'scale3d(1, 1, 1)' }
      ],
      {
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
      }
    );
  } catch {
    return null;
  }
}
