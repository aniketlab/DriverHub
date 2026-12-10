import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import { X } from 'pulsoicon-react';
import {
  DROPLET_SPRING,
  GLASS_EXIT,
  LIQUID_SPRING,
  MORPHER_SPRING,
  dropletItemVariants,
  fluidContentVariants,
  getCoupledDisplacementTransition,
  prefersReducedMotion,
  triggerLiquidSheen
} from '../utils/fluidMotion';
import { useLiquidGlass } from '../utils/liquidGlass';
import { ClearGlassScope } from './clear-glass';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
  GlassDialogDescription
} from './liquid-glass/glass-dialog';
import {
  consumeScrollRevealDelay,
  findNearestOverflowYBox,
  getContainerScrollDirection,
  haltBackgroundScrolls,
  installOriginScrollEngine,
  isContainerActivelyScrolling
} from '../utils/originScrollEngine';

/**
 * App-level motion accessibility wrapper.
 * Automatically honors OS `prefers-reduced-motion`, configures crisp spring defaults,
 * and initializes the 60/120 FPS OriginOS inertial scroll & rubber-band engine.
 */
export function FluidMotionProvider({ children }) {
  useEffect(() => {
    return installOriginScrollEngine();
  }, []);

  return (
    <MotionConfig reducedMotion="user" transition={LIQUID_SPRING}>
      {children}
    </MotionConfig>
  );
}

/**
 * Coordinates GPU FLIP layout transitions across dynamic lists so inserting or removing
 * an item at any index (0, middle, end) smoothly displaces all siblings in concert.
 */
export function FluidList({ id, children, className }) {
  return (
    <LayoutGroup id={id}>
      <div className={className}>
        <AnimatePresence mode="popLayout" initial={false}>
          {children}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  );
}

/**
 * Dynamic water-drop entrance/exit card (item `0` entering `[1,2,3,4]` or live feed item).
 * Uses `layout="position"` + GPU transforms + optional WAAPI specular glass sheen sweep.
 */
export function FluidDropletItem({
  children,
  className = '',
  sheen = true,
  index = 0,
  style,
  ...rest
}) {
  const sheenRef = useRef(null);
  const hostRef = useRef(null);

  useEffect(() => {
    if (sheen && sheenRef.current) {
      const anim = triggerLiquidSheen(sheenRef.current, { delay: 90, duration: 720 });
      return () => anim?.cancel?.();
    }
    return undefined;
  }, [sheen]);

  return (
    <motion.div
      ref={hostRef}
      layout="position"
      variants={dropletItemVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{
        layout: getCoupledDisplacementTransition(index)
      }}
      onAnimationStart={() => {
        if (hostRef.current) hostRef.current.style.willChange = 'transform, opacity';
      }}
      onAnimationComplete={() => {
        if (hostRef.current) hostRef.current.style.willChange = 'auto';
      }}
      style={{
        transformOrigin: '50% 0%',
        ...style
      }}
      className={sheen ? `relative ${className}` : className}
      {...rest}
    >
      {sheen && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl z-20"
        >
          <span
            ref={sheenRef}
            className="block h-full w-1/3 opacity-0 bg-gradient-to-r from-transparent via-white/35 dark:via-emerald-300/15 to-transparent"
          />
        </span>
      )}
      {children}
    </motion.div>
  );
}

/**
 * Existing list sibling (items `1, 2, 3, 4...`) that glides seamlessly down/up via GPU FLIP
 * `transform: translateY` using coupled mass-wave timing so cards feel connected like water.
 */
export function FluidSiblingItem({
  children,
  index = 0,
  animateMount = false,
  className = '',
  style,
  ...rest
}) {
  const displacementTransition = getCoupledDisplacementTransition(index);
  const itemRef = useRef(null);

  return (
    <motion.div
      ref={itemRef}
      layout="position"
      initial={
        animateMount
          ? { opacity: 0, scale: 0.95, y: 10 }
          : false
      }
      animate={{
        opacity: 1,
        scale: 1,
        y: 0
      }}
      exit={{
        opacity: 0,
        scale: 0.95,
        y: -8,
        transition: { duration: 0.16, ease: [0.32, 0, 0.24, 1] }
      }}
      transition={{
        opacity: { duration: 0.2, ease: [0.22, 1, 0.36, 1] },
        scale: DROPLET_SPRING,
        y: DROPLET_SPRING,
        layout: displacementTransition
      }}
      onAnimationStart={() => {
        if (itemRef.current) itemRef.current.style.willChange = 'transform';
      }}
      onAnimationComplete={() => {
        if (itemRef.current) itemRef.current.style.willChange = 'auto';
      }}
      style={style}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

/**
 * Shared-element fluid capsule that glides between active navigation items or filter tabs
 * using Motion's compositor FLIP `layoutId` morphing.
 */
export function FluidMorphPill({ layoutId, className = '', style }) {
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={{
        layout: MORPHER_SPRING
      }}
      style={{ willChange: 'transform', ...style }}
      className={className}
    />
  );
}

/**
 * Fluid state switch container (vertical morph or horizontal directional glide).
 */
export function FluidSwitchContent({
  contentKey,
  direction = 0,
  children,
  className = ''
}) {
  const contentRef = useRef(null);

  return (
    <AnimatePresence mode="wait" initial={false} custom={direction}>
      <motion.div
        ref={contentRef}
        key={contentKey}
        custom={direction}
        variants={fluidContentVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        onAnimationStart={() => {
          if (contentRef.current) contentRef.current.style.willChange = 'transform, opacity';
        }}
        onAnimationComplete={() => {
          if (contentRef.current) contentRef.current.style.willChange = 'auto';
        }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * Smooth spring-physics expand/collapse container for inline progress bars, banners, and details.
 */
export function FluidAccordion({ isOpen, children, className = '', innerClassName = '' }) {
  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div
          initial={{ height: 0, opacity: 0, y: -4 }}
          animate={{
            height: 'auto',
            opacity: 1,
            y: 0,
            transition: {
              height: LIQUID_SPRING,
              opacity: { duration: 0.22, delay: 0.04, ease: [0.22, 1, 0.36, 1] },
              y: DROPLET_SPRING
            }
          }}
          exit={{
            height: 0,
            opacity: 0,
            y: -4,
            transition: {
              height: { duration: 0.2, ease: [0.32, 0, 0.24, 1] },
              opacity: { duration: 0.14, ease: [0.32, 0, 0.24, 1] },
              y: { duration: 0.16, ease: [0.32, 0, 0.24, 1] }
            }
          }}
          style={{ overflow: 'hidden', willChange: 'height, opacity, transform' }}
          className={className}
        >
          <div className={innerClassName}>{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const sharedScrollObservers = new WeakMap();

function getSharedScrollObserver(scrollRoot) {
  const key = scrollRoot || document.documentElement;
  let pool = sharedScrollObservers.get(key);
  if (!pool) {
    const callbacks = new Map();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const handler = callbacks.get(entry.target);
          if (handler) handler(entry);
        }
      },
      {
        root: scrollRoot || null,
        rootMargin: '0px 0px -10px 0px',
        threshold: 0.08
      }
    );
    pool = { io, callbacks };
    sharedScrollObservers.set(key, pool);
  }
  return pool;
}

/**
 * High-performance OriginOS scroll-into-view card reveal wrapper (zero React re-renders).
 * Shares one IntersectionObserver per scroll container and animates pure compositor
 * transform + opacity via WAAPI without blur render-target allocations.
 */
export function FluidScrollCard({
  as: Component = 'div',
  dense = false,
  children,
  className = '',
  style,
  ...rest
}) {
  const elRef = useRef(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el || typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) {
      return undefined;
    }

    const scrollRoot = findNearestOverflowYBox(el.parentElement);
    const { io, callbacks } = getSharedScrollObserver(scrollRoot);
    let hasSeenVisibleRoot = false;
    let wasOutOfView = false;
    let activeAnim = null;
    let lastAnimTime = -Infinity;
    let lastAnimScrollTop = -1;

    const handleEntry = (entry) => {
      const now = performance.now();
      const currentTop = scrollRoot ? scrollRoot.scrollTop : 0;
      const rootVisible = !scrollRoot || Boolean(entry.rootBounds && entry.rootBounds.height > 0);
      if (!rootVisible) {
        hasSeenVisibleRoot = false;
        wasOutOfView = false;
        lastAnimTime = -Infinity;
        lastAnimScrollTop = -1;
        return;
      }
      if (!hasSeenVisibleRoot) {
        hasSeenVisibleRoot = true;
        if (!entry.isIntersecting) {
          wasOutOfView = true;
          return;
        }
        if (!isContainerActivelyScrolling(scrollRoot, 550)) {
          wasOutOfView = false;
          return;
        }
        wasOutOfView = false;
      } else {
        if (!entry.isIntersecting) {
          const deltaSinceAnim =
            lastAnimScrollTop >= 0 ? Math.abs(currentTop - lastAnimScrollTop) : Infinity;
          const animSelfTriggered =
            lastAnimTime > 0 && (deltaSinceAnim < 32 || now - lastAnimTime < 560);
          if (!animSelfTriggered || deltaSinceAnim >= 56) {
            wasOutOfView = true;
            lastAnimScrollTop = -1;
          }
          return;
        }
        if (!wasOutOfView) {
          return;
        }
        wasOutOfView = false;
      }

      // Never re-animate the same resting scroll position or outside active scrolling
      if (!isContainerActivelyScrolling(scrollRoot, 550)) {
        return;
      }
      if (
        lastAnimTime > 0 &&
        (now - lastAnimTime < 380 ||
          (lastAnimScrollTop >= 0 && Math.abs(currentTop - lastAnimScrollTop) < 28))
      ) {
        return;
      }

      lastAnimTime = now;
      lastAnimScrollTop = currentTop;

      const rootTop = entry.rootBounds ? entry.rootBounds.top : 0;
      const dir = getContainerScrollDirection(scrollRoot);
      const fromTopEdge = entry.boundingClientRect.top < rootTop + 56 || dir < 0;
      const startY = dense ? (fromTopEdge ? -8 : 10) : (fromTopEdge ? -12 : 16);
      const delay = dense ? Math.min(consumeScrollRevealDelay(scrollRoot), 40) : consumeScrollRevealDelay(scrollRoot);

      try {
        activeAnim?.cancel?.();
        activeAnim = el.animate(
          [
            {
              transform: dense
                ? `translate3d(0, ${startY}px, 0)`
                : `translate3d(0, ${startY}px, 0) scale3d(0.975, 0.975, 1)`,
              opacity: dense ? 0.72 : 0.5
            },
            {
              transform: dense ? 'translate3d(0, 0, 0)' : 'translate3d(0, 0, 0) scale3d(1, 1, 1)',
              opacity: 1
            }
          ],
          {
            duration: dense ? 200 : 280,
            delay,
            easing: dense ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'cubic-bezier(0.18, 1.15, 0.32, 1)'
          }
        );
      } catch {}
    };

    callbacks.set(el, handleEntry);
    io.observe(el);
    return () => {
      callbacks.delete(el);
      io.unobserve(el);
      activeAnim?.cancel?.();
    };
  }, []);

  return (
    <Component ref={elRef} className={className} style={style} {...rest}>
      {children}
    </Component>
  );
}

/**
 * OriginOS Liquid Glass modal dialog with true spring open/close transitions and
 * strict background scroll containment while open.
 */
export function FluidDialog({
  isOpen,
  onOpenChange,
  title,
  subtitle,
  startContent = null,
  closeLabel = 'Close',
  width = 480,
  footer = null,
  children
}) {
  const { isClearWebGL } = useLiquidGlass();

  useEffect(() => {
    if (!isOpen) return undefined;
    haltBackgroundScrolls();
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onOpenChange?.(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onOpenChange]);

  if (typeof document === 'undefined') return null;

  if (isClearWebGL) {
    return (
      <GlassDialog open={Boolean(isOpen)} onOpenChange={(nextOpen) => onOpenChange?.(Boolean(nextOpen))}>
        <GlassDialogContent
          dim={0.42}
          tint={0.8}
          blur={12}
          data-fluid-modal="true"
          style={{ maxWidth: width }}
          className="!w-[calc(100%-2rem)] !p-0 !gap-0 !rounded-[28px] max-h-[82vh] flex flex-col overflow-hidden text-neutral-900 dark:text-[#ededed] z-[120]"
        >
          <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 border-b border-black/[0.08] dark:border-white/[0.10] shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {startContent}
              <div className="min-w-0">
                <GlassDialogTitle className="!text-[15px] tracking-tight leading-snug">
                  {title}
                </GlassDialogTitle>
                {subtitle && (
                  <GlassDialogDescription className="!mt-0.5 !text-xs leading-snug">
                    {subtitle}
                  </GlassDialogDescription>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenChange?.(false)}
              aria-label={closeLabel}
              className="w-8 h-8 rounded-full flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-black/[0.08] dark:hover:bg-white/[0.12] transition-colors cursor-pointer active:scale-95 shrink-0"
            >
              <X className="w-4 h-4 stroke-[1.75]" />
            </button>
          </div>

          <ClearGlassScope active={false}>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar-slim px-5 py-4">
              <div data-scroll-spring className="min-w-0">
                {children}
              </div>
            </div>

            {footer && (
              <div className="px-5 py-3.5 border-t border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.04] shrink-0">
                {footer}
              </div>
            )}
          </ClearGlassScope>
        </GlassDialogContent>
      </GlassDialog>
    );
  }

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="fluid-dialog-backdrop"
          data-fluid-backdrop="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] } }}
          exit={{ opacity: 0, transition: { duration: 0.17, ease: [0.32, 0, 0.24, 1] } }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange?.(false);
          }}
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/35 dark:bg-black/55 backdrop-blur-[7px] no-drag-region select-none"
        >
          <motion.div
            key="fluid-dialog-panel"
            role="dialog"
            aria-modal="true"
            data-fluid-modal="true"
            aria-label={typeof title === 'string' ? title : 'Dialog'}
            initial={{ opacity: 0, scale: 0.92, y: 18 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: {
                ...DROPLET_SPRING,
                opacity: { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
              }
            }}
            exit={{
              opacity: 0,
              scale: 0.94,
              y: 12,
              transition: GLASS_EXIT
            }}
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: width }}
            className="w-full max-h-[82vh] rounded-2xl bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.10] shadow-[0_24px_64px_rgba(0,0,0,0.22)] dark:shadow-[0_28px_72px_rgba(0,0,0,0.62)] flex flex-col overflow-hidden text-neutral-900 dark:text-[#ededed]"
          >
            <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 border-b border-black/[0.06] dark:border-white/[0.06] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                {startContent}
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold tracking-tight text-neutral-900 dark:text-[#ededed] leading-snug">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="text-xs text-neutral-500 dark:text-[#a1a1a6] mt-0.5 leading-snug">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange?.(false)}
                aria-label={closeLabel}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:text-[#85858b] dark:hover:text-[#ededed] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors cursor-pointer active:scale-95 shrink-0"
              >
                <X className="w-4 h-4 stroke-[1.75]" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar-slim px-5 py-4">
              <div data-scroll-spring className="min-w-0">
                {children}
              </div>
            </div>

            {footer && (
              <div className="px-5 py-3.5 border-t border-black/[0.06] dark:border-white/[0.06] bg-[#fafafa]/70 dark:bg-[#141416]/70 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
