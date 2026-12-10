import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, AlertTriangle, Info, ArrowDownToLine } from 'pulsoicon-react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { DROPLET_SPRING, GLASS_EXIT, getCoupledDisplacementTransition } from '../utils/fluidMotion';
import { useLiquidGlass } from '../utils/liquidGlass';
import { GlassCard } from './liquid-glass/glass-card';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

function ToastCard({ toast, onDismiss, isClearWebGL }) {
  const timerRef = useRef(null);
  const remainingRef = useRef(toast.autoHideDuration ?? 3500);
  const startedAtRef = useRef(null);

  const startTimer = () => {
    clearTimer();
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => {
      onDismiss(toast.id);
    }, remainingRef.current);
  };

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    remainingRef.current = toast.autoHideDuration ?? 3500;
    startTimer();
    return () => clearTimer();
  }, [toast.id, toast.updatedAt, toast.autoHideDuration]);

  const handleMouseEnter = () => {
    if (startedAtRef.current != null) {
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(800, remainingRef.current - elapsed);
    }
    clearTimer();
  };

  const handleMouseLeave = () => {
    startTimer();
  };

  const isError = toast.type === 'error';
  const isWarning = toast.type === 'warning';
  const isUpdate = toast.type === 'update';

  const inner = (
    <div className="flex items-start justify-between gap-2.5">
      <div className="flex items-start gap-2 min-w-0 flex-1">
        <span
          className={cn(
            'w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 border',
            isError
              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
              : isUpdate
                ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/25'
                : isWarning
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
          )}
        >
          {isError || isWarning ? (
            <AlertTriangle className="w-3 h-3 stroke-[1.75]" />
          ) : isUpdate ? (
            <ArrowDownToLine className="w-3 h-3 stroke-[1.75]" />
          ) : toast.type === 'success' ? (
            <CheckCircle2 className="w-3 h-3 stroke-[1.75]" />
          ) : (
            <Info className="w-3 h-3 stroke-[1.75]" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-normal text-neutral-800 dark:text-[#ededed] leading-snug break-words">
            {toast.body}
          </p>
          {toast.actionLabel && typeof toast.onAction === 'function' && (
            <button
              type="button"
              onClick={() => {
                toast.onAction();
                onDismiss(toast.id);
              }}
              className="mt-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="w-5 h-5 rounded-md flex items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-[#ededed] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0 leading-none text-sm"
      >
        ×
      </button>
    </div>
  );

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 18, scale: 0.94 }}
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        transition: {
          y: DROPLET_SPRING,
          scale: DROPLET_SPRING,
          opacity: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
          layout: getCoupledDisplacementTransition(0)
        }
      }}
      exit={{
        opacity: 0,
        y: 10,
        scale: 0.94,
        transition: GLASS_EXIT
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      role="status"
      aria-live="polite"
      className={cn(
        'pointer-events-auto w-full select-none',
        isClearWebGL ? '' : 'rounded-xl dh-glass-popover border px-3 py-2.5'
      )}
    >
      {isClearWebGL ? (
        <GlassCard
          tint={0.64}
          blur={10}
          className="!rounded-[20px] px-3 py-2.5 w-full"
        >
          {inner}
        </GlassCard>
      ) : (
        inner
      )}
    </motion.div>
  );
}

/**
 * Pixel-aligned bottom-right notification tray using Apple-style spring slide physics.
 * Renders refracting WebGL2 Liquid Glass cards in Clear mode while leaving Frosted/Off unchanged.
 */
export function ToastTray({ toasts, onDismiss, onClearAll, activeTab }) {
  const { isClearWebGL } = useLiquidGlass();
  const positionClass =
    activeTab === 'Dashboard'
      ? 'bottom-5 right-5 w-[234px]'
      : activeTab === 'Drivers'
        ? 'bottom-[84px] right-6 w-[272px]'
        : 'bottom-5 right-6 w-[272px]';

  return (
    <div
      className={cn(
        'fixed z-50 flex flex-col gap-2 pointer-events-none',
        positionClass
      )}
    >
      {isClearWebGL && toasts.length >= 2 && typeof onClearAll === 'function' && (
        <div className="flex justify-end pointer-events-auto">
          <button
            type="button"
            onClick={onClearAll}
            className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/75 dark:bg-white/[0.14] text-neutral-800 dark:text-[#ededed] border border-black/10 dark:border-white/15 backdrop-blur-md shadow-sm hover:scale-[1.03] active:scale-95 transition-transform cursor-pointer"
          >
            Clear all ({toasts.length})
          </button>
        </div>
      )}
      <AnimatePresence mode="popLayout" initial={false}>
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={onDismiss} isClearWebGL={isClearWebGL} />
        ))}
      </AnimatePresence>
    </div>
  );
}
