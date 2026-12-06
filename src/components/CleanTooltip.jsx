import React, { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Viewport-aware hover/focus tooltip positioned via getBoundingClientRect().
 * Replaces CSS anchor positioning tooltips that fail in Chromium 124 (Electron 30).
 */
export function CleanTooltip({
  children,
  content,
  placement = 'above',
  delay = 180,
  className = ''
}) {
  const triggerRef = useRef(null);
  const tipRef = useRef(null);
  const timerRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState({ top: -9999, left: -9999, ready: false });

  const clearPending = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleOpen = (e) => {
    if (!content || e?.pointerType === 'touch') return;
    if (isOpen || timerRef.current) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setIsOpen(true);
    }, delay);
  };

  const handleClose = () => {
    clearPending();
    setIsOpen(false);
    setCoords({ top: -9999, left: -9999, ready: false });
  };

  useEffect(() => () => clearPending(), []);

  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current || !tipRef.current) return;

    const updatePosition = () => {
      if (!triggerRef.current || !tipRef.current) return;
      const anchor = triggerRef.current.getBoundingClientRect();
      const tip = tipRef.current.getBoundingClientRect();
      if (anchor.width === 0 && anchor.height === 0) return;

      const margin = 8;
      const gap = 6;
      let resolvedPlacement = placement;

      if (resolvedPlacement === 'above' && anchor.top - tip.height - gap < margin) {
        resolvedPlacement = 'below';
      } else if (
        resolvedPlacement === 'below' &&
        anchor.bottom + tip.height + gap > window.innerHeight - margin
      ) {
        resolvedPlacement = 'above';
      }

      const top =
        resolvedPlacement === 'below'
          ? Math.min(window.innerHeight - tip.height - margin, anchor.bottom + gap)
          : Math.max(margin, anchor.top - tip.height - gap);

      const centeredLeft = anchor.left + anchor.width / 2 - tip.width / 2;
      const left = Math.max(margin, Math.min(window.innerWidth - tip.width - margin, centeredLeft));

      setCoords({ top: Math.round(top), left: Math.round(left), ready: true });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, placement, content]);

  return (
    <span
      ref={triggerRef}
      onPointerEnter={handleOpen}
      onMouseEnter={handleOpen}
      onPointerLeave={handleClose}
      onMouseLeave={handleClose}
      onMouseDown={handleClose}
      onBlur={handleClose}
      className={cn('inline-flex items-center', className)}
    >
      {children}
      {isOpen && content && typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            role="tooltip"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              opacity: coords.ready ? 1 : 0
            }}
            className="fixed z-[9999] pointer-events-none px-2.5 py-1 rounded-md text-[11px] font-normal leading-snug tracking-normal whitespace-nowrap bg-neutral-900/84 dark:bg-[#232325]/84 [backdrop-filter:blur(calc(var(--dh-glass-blur,12px)*0.6))_saturate(var(--dh-glass-saturate,150%))] text-white dark:text-[#ededed] border border-black/15 dark:border-white/[0.14] shadow-[0_6px_16px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.12)] transition-opacity duration-150"
          >
            {content}
          </div>,
          document.body
        )}
    </span>
  );
}
