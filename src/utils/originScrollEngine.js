/**
 * OriginOS Inertial Scroll & Edge Rubber-Band Motion Engine
 * ---------------------------------------------------------
 * Replaces Chromium's discrete stepped mouse-wheel jumps with delta-time-invariant
 * exponential glide, precision trackpad inertia, and compositor-only edge rubber-band
 * bounce (`translate3d`) inside scrollable containers.
 */

import { prefersReducedMotion } from './fluidMotion';

const containerStates = new WeakMap();
const activeContainers = new Set();
const staggerQueues = new WeakMap();

let rafId = null;
let lastTickMs = 0;
let installed = false;

function isScrollableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.scrollHeight <= el.clientHeight + 2) return false;
  const style = window.getComputedStyle(el);
  const oy = style.overflowY;
  return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
}

export function findNearestOverflowYBox(target) {
  let node = target;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.nodeType === 1) {
      if (node.dataset?.nativeWheel === 'true') return null;
      const oy = window.getComputedStyle(node).overflowY;
      if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return node;
    }
    node = node.parentElement;
  }
  return null;
}

export function findNearestScrollContainer(target) {
  let node = target;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.dataset?.nativeWheel === 'true') return null;
    if (isScrollableElement(node)) return node;
    node = node.parentElement;
  }
  return null;
}

function getSpringContentEl(scrollEl) {
  if (!scrollEl) return null;
  const first = scrollEl.firstElementChild;
  if (first && first.hasAttribute('data-scroll-spring')) return first;
  return scrollEl.querySelector(':scope > [data-scroll-spring]');
}

function getOrCreateState(el) {
  let state = containerStates.get(el);
  if (!state) {
    state = {
      current: el.scrollTop,
      target: el.scrollTop,
      isPrecision: false,
      lastWheelMs: 0,
      lastUserScrollMs: 0,
      lastResetMs: 0,
      overscrollImpulse: 0,
      overscrollY: 0,
      overscrollVel: 0,
      lastWriteMs: 0,
      lastWrittenTop: el.scrollTop,
      cachedMaxScroll: Math.max(0, el.scrollHeight - el.clientHeight),
      lastSizeReadMs: performance.now(),
      sizeDirty: false,
      expectingEngineScroll: false,
      pointerActive: false,
      direction: 0,
      onScrollSync: null
    };
    if (typeof ResizeObserver !== 'undefined') {
      try {
        const ro = new ResizeObserver(() => {
          state.sizeDirty = true;
        });
        ro.observe(el);
        const springChild = getSpringContentEl(el);
        if (springChild) ro.observe(springChild);
      } catch {}
    }
    el.addEventListener('pointerdown', () => {
      state.pointerActive = true;
      state.expectingEngineScroll = false;
      window.addEventListener('pointerup', () => {
        state.pointerActive = false;
      }, { once: true, passive: true });
    }, { passive: true });
    state.onScrollSync = () => {
      const now = performance.now();
      if (!state.pointerActive && now - state.lastWriteMs < 110) {
        state.expectingEngineScroll = false;
        return;
      }
      const top = el.scrollTop;
      if (now - state.lastResetMs >= 140) {
        state.lastUserScrollMs = now;
      }
      // Keep physics synchronized if user drags native scrollbar thumb or triggers key jump
      state.current = top;
      state.target = top;
      state.overscrollImpulse = 0;
    };
    el.addEventListener('scroll', state.onScrollSync, { passive: true });
    containerStates.set(el, state);
  }
  return state;
}

function startTicker() {
  if (rafId !== null) return;
  lastTickMs = performance.now();
  rafId = requestAnimationFrame(tick);
}

function tick(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTickMs) / 1000));
  lastTickMs = now;

  // Phase 1: Batch geometry reads before any scrollTop / transform mutations
  const snapshots = [];
  for (const el of Array.from(activeContainers)) {
    if (!el.isConnected) {
      activeContainers.delete(el);
      continue;
    }

    const state = containerStates.get(el);
    if (!state) {
      activeContainers.delete(el);
      continue;
    }

    let maxScroll = state.cachedMaxScroll ?? 0;
    if (state.sizeDirty || state.lastSizeReadMs === 0 || now - state.lastSizeReadMs > 1500) {
      maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      state.cachedMaxScroll = maxScroll;
      state.lastSizeReadMs = now;
      state.sizeDirty = false;
    }

    snapshots.push({
      el,
      state,
      maxScroll,
      springEl: getSpringContentEl(el)
    });
  }

  // Phase 2: Compute physics & commit DOM writes cleanly without read-after-write thrash
  for (const { el, state, maxScroll, springEl } of snapshots) {
    if (state.target > maxScroll) state.target = maxScroll;
    if (state.target < 0) state.target = 0;

    // 1. Exponential inertial glide toward target scroll offset
    const diff = state.target - state.current;
    const rate = state.isPrecision ? 21 : 10.6;
    let scrollSettled = false;

    if (Math.abs(diff) > 0.35) {
      const alpha = 1 - Math.exp(-rate * dt);
      state.current += diff * alpha;
      state.direction = diff > 0 ? 1 : -1;
      state.lastUserScrollMs = now;
    } else {
      state.current = state.target;
      scrollSettled = true;
    }

    const nextTop = Math.max(0, Math.min(maxScroll, state.current));
    if (Math.abs(nextTop - state.lastWrittenTop) > 0.05 || !scrollSettled) {
      state.lastWriteMs = now;
      state.expectingEngineScroll = true;
      el.scrollTop = nextTop;
      state.lastWrittenTop = nextTop;
    }

    // 2. OriginOS edge rubber-band + mid-scroll inertial spring lag
    let bounceSettled = true;

    if (springEl) {
      const idleMs = now - state.lastWheelMs;
      if (idleMs > 75) {
        state.overscrollImpulse *= Math.exp(-19 * dt);
        if (Math.abs(state.overscrollImpulse) < 0.5) state.overscrollImpulse = 0;
      } else {
        state.overscrollImpulse *= Math.exp(-5 * dt);
      }

      const maxBounce = 24;
      const edgeBounce =
        state.overscrollImpulse === 0
          ? 0
          : Math.sign(state.overscrollImpulse) * maxBounce * Math.tanh(Math.abs(state.overscrollImpulse) / 135);
      // Subtle velocity-coupled atomic inertia lag mid-list (capped smoothly at ±7px)
      const midScrollLag = Math.max(-7, Math.min(7, -diff * 0.026));
      const bounceTarget = edgeBounce !== 0 ? edgeBounce : midScrollLag;

      // Spring-damper toward bounceTarget (snappy settle back to 0 within ~450ms)
      const stiffness = 285;
      const damping = 32;
      const force = (bounceTarget - state.overscrollY) * stiffness - state.overscrollVel * damping;
      state.overscrollVel += force * dt;
      state.overscrollY += state.overscrollVel * dt;

      if (Math.abs(state.overscrollY) > 0.35 || Math.abs(state.overscrollVel) > 6.0 || Math.abs(bounceTarget) > 0.35) {
        bounceSettled = false;
        springEl.style.transform = `translate3d(0, ${state.overscrollY.toFixed(2)}px, 0)`;
        if (springEl.style.willChange !== 'transform') {
          springEl.style.willChange = 'transform';
        }
      } else {
        state.overscrollY = 0;
        state.overscrollVel = 0;
        if (springEl.style.transform) {
          springEl.style.transform = '';
        }
        // Hold compositor promotion briefly between rapid wheel notches to avoid layer churn,
        // releasing cleanly once settled so text stays native ClearType sharp.
        if (now - state.lastWheelMs > 220 && springEl.style.willChange) {
          springEl.style.willChange = '';
        } else if (now - state.lastWheelMs <= 220) {
          bounceSettled = false;
        }
      }
    }

    if (scrollSettled && bounceSettled) {
      activeContainers.delete(el);
    }
  }

  if (activeContainers.size > 0) {
    rafId = requestAnimationFrame(tick);
  } else {
    rafId = null;
  }
}

function normalizeWheelDelta(event, container) {
  let dy = event.deltaY;
  if (event.deltaMode === 1) dy *= 38;
  else if (event.deltaMode === 2) dy *= Math.max(240, container.clientHeight * 0.85);
  return dy;
}

function findTopActiveModal() {
  const modalSelector = '[data-fluid-modal="true"], dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  if (!document.querySelector(modalSelector)) {
    return null;
  }
  const candidates = document.querySelectorAll(modalSelector);
  let top = null;
  for (const node of candidates) {
    if (node.nodeType !== 1) continue;
    if (node.tagName === 'DIALOG' && !node.hasAttribute('open')) continue;
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const r = node.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      top = node;
    }
  }
  return top;
}

function findScrollContainerBounded(target, boundaryEl) {
  let node = target;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node.dataset?.nativeWheel === 'true') return null;
    if (isScrollableElement(node)) return node;
    if (boundaryEl && node === boundaryEl) return null;
    node = node.parentElement;
  }
  return null;
}

/**
 * Stops any in-flight background page inertia without altering scrollTop when a modal opens.
 */
export function haltBackgroundScrolls() {
  for (const el of Array.from(activeContainers)) {
    if (el.closest('[data-fluid-modal="true"], dialog[open], [aria-modal="true"]')) continue;
    const state = containerStates.get(el);
    if (state) {
      state.target = el.scrollTop;
      state.current = el.scrollTop;
      state.overscrollImpulse = 0;
      state.overscrollY = 0;
      state.overscrollVel = 0;
    }
    const springEl = getSpringContentEl(el);
    if (springEl?.style.transform) {
      springEl.style.transform = '';
      springEl.style.willChange = '';
    }
    activeContainers.delete(el);
  }
}

function handleGlobalWheel(event) {
  if (event.defaultPrevented || event.ctrlKey || prefersReducedMotion()) return;

  // Preserve pure horizontal wheel scrolling (sliders / timelines)
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.35 && Math.abs(event.deltaY) < 4) {
    return;
  }

  const targetEl = event.target instanceof Element ? event.target : null;
  if (!targetEl) return;
  if (targetEl.closest('[data-native-wheel="true"], textarea, select')) return;

  const activeModal = findTopActiveModal();
  let container = null;
  if (activeModal) {
    container = activeModal.contains(targetEl)
      ? findScrollContainerBounded(targetEl, activeModal)
      : null;
    if (!container) {
      // Lock background completely whenever any modal dialog / palette is active
      event.preventDefault();
      return;
    }
  } else {
    container = findNearestScrollContainer(targetEl);
    if (!container) return;
  }

  const rawDelta = normalizeWheelDelta(event, container);
  if (Math.abs(rawDelta) < 0.1) return;

  event.preventDefault();

  const state = getOrCreateState(container);
  if (!activeContainers.has(container)) {
    state.current = container.scrollTop;
    state.target = container.scrollTop;
  }

  const absDelta = Math.abs(rawDelta);
  const isNotchedWheel = event.deltaMode !== 0 || (absDelta >= 50 && (absDelta % 100 === 0 || absDelta % 120 === 0));
  const isPrecision = !isNotchedWheel && absDelta < 75;
  state.isPrecision = isPrecision;
  state.lastWheelMs = performance.now();
  state.lastUserScrollMs = state.lastWheelMs;

  // Gentle travel multiplier for lush OriginOS discrete mouse wheel glide
  const step = isPrecision ? rawDelta * 1.04 : rawDelta * 1.24;
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  state.cachedMaxScroll = maxScroll;
  state.lastSizeReadMs = state.lastWheelMs;
  state.sizeDirty = false;
  const nextTarget = state.target + step;

  if (nextTarget < 0) {
    const excess = -nextTarget;
    state.target = 0;
    state.overscrollImpulse = Math.min(280, Math.max(0, state.overscrollImpulse) + excess * 0.65);
  } else if (nextTarget > maxScroll) {
    const excess = nextTarget - maxScroll;
    state.target = maxScroll;
    state.overscrollImpulse = Math.max(-280, Math.min(0, state.overscrollImpulse) - excess * 0.65);
  } else {
    state.target = nextTarget;
    if (state.overscrollImpulse !== 0) {
      state.overscrollImpulse *= 0.35;
    }
  }

  state.direction = step > 0 ? 1 : -1;
  activeContainers.add(container);
  startTicker();
}

/**
 * Resets a scroll container's offset and spring physics immediately (e.g., on tab switch).
 */
export function resetScrollContainerImmediate(el) {
  if (!el) return;
  const state = containerStates.get(el);
  if (state) {
    const now = performance.now();
    state.lastWriteMs = now;
    state.lastResetMs = now;
    state.lastUserScrollMs = 0;
    el.scrollTop = 0;
    state.lastWrittenTop = 0;
    state.current = 0;
    state.target = 0;
    state.overscrollImpulse = 0;
    state.overscrollY = 0;
    state.overscrollVel = 0;
    activeContainers.delete(el);
  } else {
    el.scrollTop = 0;
  }
  const springEl = getSpringContentEl(el);
  if (springEl?.style.transform) {
    springEl.style.transform = '';
    springEl.style.willChange = '';
  }
}

/**
 * Returns true while user/engine scroll activity is live or just finished on this container.
 */
export function isContainerActivelyScrolling(scrollRoot, withinMs = 900) {
  if (!scrollRoot) return false;
  const state = containerStates.get(scrollRoot);
  if (!state) return false;
  if (activeContainers.has(scrollRoot)) return true;
  return performance.now() - state.lastUserScrollMs < withinMs;
}

/**
 * Queries current scroll direction (`1` = down, `-1` = up, `0` = idle) for reveal animations.
 */
export function getContainerScrollDirection(scrollRoot) {
  if (!scrollRoot) return 1;
  return containerStates.get(scrollRoot)?.direction || 1;
}

/**
 * Returns per-frame staggered delay (0ms, 20ms, 40ms... capped at 100ms) for rows entering together.
 */
export function consumeScrollRevealDelay(scrollRoot) {
  const key = scrollRoot || document.documentElement;
  const now = performance.now();
  let bucket = staggerQueues.get(key);
  if (!bucket || now - bucket.ts > 34) {
    bucket = { ts: now, count: 0 };
    staggerQueues.set(key, bucket);
  } else {
    bucket.count += 1;
  }
  return Math.min(bucket.count * 20, 100);
}

function handleGlobalScrollCapture(event) {
  const target = event.target;
  if (!target || target.nodeType !== 1) return;
  if (target === document || target === document.documentElement || target === document.body) return;
  // Already tracked per-container via state.onScrollSync; only handle uncached native scrolls
  if (containerStates.has(target)) return;
  const now = performance.now();
  const state = getOrCreateState(target);
  state.lastUserScrollMs = now;
}

/**
 * Installs the global OriginOS scroll engine listener once. Returns cleanup function.
 */
export function installOriginScrollEngine() {
  if (typeof window === 'undefined' || installed) return () => {};
  installed = true;
  window.addEventListener('wheel', handleGlobalWheel, { passive: false, capture: true });
  window.addEventListener('scroll', handleGlobalScrollCapture, { passive: true, capture: true });
  return () => {
    window.removeEventListener('wheel', handleGlobalWheel, { capture: true });
    window.removeEventListener('scroll', handleGlobalScrollCapture, { capture: true });
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    activeContainers.clear();
    installed = false;
  };
}
