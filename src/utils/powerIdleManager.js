const UNFOCUSED_GRACE_MS = 2200;
const FOCUSED_IDLE_MS = 15000;
const MOVE_THROTTLE_MS = 250;

let activeConsumers = 0;
let cleanupCallbacks = null;
let evalTimer = null;
let currentMode = 'active';
let lastInteractionAt = Date.now();
let lastBlurAt = Date.now();
let lastMoveStamp = 0;

const busyLocks = new Set();

let windowState = {
  visible: typeof document !== 'undefined' ? !document.hidden : true,
  focused: typeof document !== 'undefined' && typeof document.hasFocus === 'function' ? document.hasFocus() : true,
  minimized: false
};

function applyPowerMode(nextMode) {
  if (currentMode === nextMode) return;
  currentMode = nextMode;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.powerMode = nextMode;
  }
}

function clearEvalTimer() {
  if (evalTimer) {
    clearTimeout(evalTimer);
    evalTimer = null;
  }
}

function evaluatePowerMode() {
  clearEvalTimer();

  // Keep active foreground/background locks (Mirroring, Scanning, Installing) awake even when minimized or unfocused
  if (busyLocks.size > 0) {
    applyPowerMode('active');
    return;
  }

  const docHidden = typeof document !== 'undefined' ? Boolean(document.hidden) : false;
  const isHidden = docHidden || windowState.minimized || !windowState.visible;

  if (isHidden) {
    applyPowerMode('eco');
    return;
  }

  const now = Date.now();
  const hasDocFocus = typeof document !== 'undefined' && typeof document.hasFocus === 'function'
    ? document.hasFocus()
    : true;
  const isFocused = Boolean(windowState.focused && hasDocFocus);

  if (!isFocused) {
    const baseline = Math.max(lastBlurAt, lastInteractionAt);
    const remaining = UNFOCUSED_GRACE_MS - (now - baseline);
    if (remaining <= 0) {
      applyPowerMode('eco');
    } else {
      applyPowerMode('active');
      evalTimer = setTimeout(evaluatePowerMode, remaining + 20);
    }
    return;
  }

  const idleRemaining = FOCUSED_IDLE_MS - (now - lastInteractionAt);
  if (idleRemaining <= 0) {
    applyPowerMode('eco');
  } else {
    applyPowerMode('active');
    evalTimer = setTimeout(evaluatePowerMode, idleRemaining + 25);
  }
}

export function isEcoPowerMode() {
  return currentMode === 'eco';
}

export function wakePowerIdle() {
  lastInteractionAt = Date.now();
  if (currentMode !== 'active') {
    evaluatePowerMode();
  } else if (evalTimer) {
    evaluatePowerMode();
  }
}

export function setPowerIdleLock(key, isLocked) {
  if (!key) return;
  const changed = isLocked ? !busyLocks.has(key) : busyLocks.has(key);
  if (isLocked) {
    busyLocks.add(key);
  } else {
    busyLocks.delete(key);
  }
  if (!isLocked && changed) {
    lastInteractionAt = Date.now();
  }
  evaluatePowerMode();
}

export function initPowerIdleManager() {
  activeConsumers += 1;
  if (activeConsumers > 1 && cleanupCallbacks) {
    return () => {
      activeConsumers = Math.max(0, activeConsumers - 1);
      if (activeConsumers === 0 && cleanupCallbacks) {
        cleanupCallbacks();
        cleanupCallbacks = null;
      }
    };
  }

  lastInteractionAt = Date.now();
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.powerMode = currentMode;
  }

  const onImmediateWake = () => {
    lastInteractionAt = Date.now();
    evaluatePowerMode();
  };

  const onPointerMove = () => {
    const now = Date.now();
    if (currentMode === 'eco') {
      lastInteractionAt = now;
      evaluatePowerMode();
      return;
    }
    if (now - lastMoveStamp < MOVE_THROTTLE_MS) return;
    lastMoveStamp = now;
    lastInteractionAt = now;
    evaluatePowerMode();
  };

  const onFocus = () => {
    windowState = { ...windowState, visible: true, focused: true, minimized: false };
    lastInteractionAt = Date.now();
    evaluatePowerMode();
  };

  const onBlur = () => {
    lastBlurAt = Date.now();
    windowState = { ...windowState, focused: false };
    evaluatePowerMode();
  };

  const onVisibilityChange = () => {
    windowState = { ...windowState, visible: !document.hidden };
    if (!document.hidden) {
      lastInteractionAt = Date.now();
    }
    evaluatePowerMode();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onImmediateWake, { capture: true, passive: true });
    window.addEventListener('wheel', onImmediateWake, { capture: true, passive: true });
    window.addEventListener('keydown', onImmediateWake, { capture: true, passive: true });
    window.addEventListener('touchstart', onImmediateWake, { capture: true, passive: true });
    window.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  let removeIpcActivity = null;
  let disposed = false;

  if (typeof window !== 'undefined' && window.electronAPI?.onWindowActivityChanged) {
    removeIpcActivity = window.electronAPI.onWindowActivityChanged((next) => {
      if (!next) return;
      const wasFocused = windowState.focused;
      const wasHidden = !windowState.visible || windowState.minimized;
      windowState = {
        visible: Boolean(next.visible),
        focused: Boolean(next.focused),
        minimized: Boolean(next.minimized)
      };
      const isHiddenNow = !windowState.visible || windowState.minimized;
      if (wasFocused && !windowState.focused) {
        lastBlurAt = Date.now();
      }
      if ((!wasFocused && windowState.focused) || (wasHidden && !isHiddenNow)) {
        lastInteractionAt = Date.now();
      }
      evaluatePowerMode();
    });
  }

  if (typeof window !== 'undefined' && window.electronAPI?.windowGetActivityState) {
    window.electronAPI.windowGetActivityState().then((initial) => {
      if (disposed || !initial) return;
      windowState = {
        visible: Boolean(initial.visible),
        focused: Boolean(initial.focused),
        minimized: Boolean(initial.minimized)
      };
      evaluatePowerMode();
    }).catch(() => {});
  }

  evaluatePowerMode();

  cleanupCallbacks = () => {
    disposed = true;
    clearEvalTimer();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', onImmediateWake, { capture: true });
      window.removeEventListener('wheel', onImmediateWake, { capture: true });
      window.removeEventListener('keydown', onImmediateWake, { capture: true });
      window.removeEventListener('touchstart', onImmediateWake, { capture: true });
      window.removeEventListener('pointermove', onPointerMove, { capture: true });
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof removeIpcActivity === 'function') {
      removeIpcActivity();
    }
  };

  return () => {
    activeConsumers = Math.max(0, activeConsumers - 1);
    if (activeConsumers === 0 && cleanupCallbacks) {
      cleanupCallbacks();
      cleanupCallbacks = null;
    }
  };
}
