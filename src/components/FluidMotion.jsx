import React, { useEffect, useRef } from 'react';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import {
  DROPLET_SPRING,
  LIQUID_SPRING,
  MORPHER_SPRING,
  dropletItemVariants,
  fluidContentVariants,
  getCoupledDisplacementTransition,
  prefersReducedMotion,
  triggerLiquidSheen
} from '../utils/fluidMotion';
import {
  consumeScrollRevealDelay,
  findNearestOverflowYBox,
  getContainerScrollDirection,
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

  useEffect(() => {
    if (sheen && sheenRef.current) {
      const anim = triggerLiquidSheen(sheenRef.current, { delay: 90, duration: 720 });
      return () => anim?.cancel?.();
    }
    return undefined;
  }, [sheen]);

  return (
    <motion.div
      layout="position"
      variants={dropletItemVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{
        layout: getCoupledDisplacementTransition(index)
      }}
      style={{
        transformOrigin: '50% 0%',
        willChange: 'transform, opacity',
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

  return (
    <motion.div
      layout="position"
      initial={
        animateMount
          ? { opacity: 0, scale: 0.94, y: 12, filter: 'blur(5px)' }
          : false
      }
      animate={{
        opacity: 1,
        scale: 1,
        y: 0,
        filter: 'blur(0px)'
      }}
      exit={{
        opacity: 0,
        scale: 0.94,
        y: -8,
        filter: 'blur(5px)',
        transition: { duration: 0.18, ease: [0.32, 0, 0.24, 1] }
      }}
      transition={{
        opacity: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
        scale: DROPLET_SPRING,
        y: DROPLET_SPRING,
        filter: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
        layout: displacementTransition
      }}
      style={{
        willChange: 'transform',
        ...style
      }}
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
  return (
    <AnimatePresence mode="wait" initial={false} custom={direction}>
      <motion.div
        key={contentKey}
        custom={direction}
        variants={fluidContentVariants}
        initial="initial"
        animate="animate"
        exit="exit"
        style={{ willChange: 'transform, opacity' }}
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

/**
 * High-performance OriginOS scroll-into-view card reveal wrapper (zero React re-renders).
 * Runs purely on the GPU compositor thread via IntersectionObserver + WAAPI when items
 * glide into the viewport during scrolling, staying solid on initial mount.
 */
export function FluidScrollCard({
  as: Component = 'div',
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
    let hasSeenVisibleRoot = false;
    let wasOutOfView = false;
    let activeAnim = null;
    let lastAnimTime = -Infinity;
    let lastAnimScrollTop = -1;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const now = performance.now();
          const currentTop = scrollRoot ? scrollRoot.scrollTop : 0;
          const rootVisible = !scrollRoot || Boolean(entry.rootBounds && entry.rootBounds.height > 0);
          if (!rootVisible) {
            hasSeenVisibleRoot = false;
            wasOutOfView = false;
            lastAnimTime = -Infinity;
            lastAnimScrollTop = -1;
            continue;
          }
          if (!hasSeenVisibleRoot) {
            hasSeenVisibleRoot = true;
            if (!entry.isIntersecting) {
              wasOutOfView = true;
              continue;
            }
            if (!isContainerActivelyScrolling(scrollRoot, 550)) {
              wasOutOfView = false;
              continue;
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
              continue;
            }
            if (!wasOutOfView) {
              continue;
            }
            wasOutOfView = false;
          }

          // Never re-animate the same resting scroll position or outside active scrolling
          if (!isContainerActivelyScrolling(scrollRoot, 550)) {
            continue;
          }
          if (
            lastAnimTime > 0 &&
            (now - lastAnimTime < 380 ||
              (lastAnimScrollTop >= 0 && Math.abs(currentTop - lastAnimScrollTop) < 28))
          ) {
            continue;
          }

          lastAnimTime = now;
          lastAnimScrollTop = currentTop;

          const rootTop = scrollRoot ? scrollRoot.getBoundingClientRect().top : 0;
          const dir = getContainerScrollDirection(scrollRoot);
          const fromTopEdge = entry.boundingClientRect.top < rootTop + 56 || dir < 0;
          const startY = fromTopEdge ? -14 : 18;
          const delay = consumeScrollRevealDelay(scrollRoot);

          try {
            activeAnim?.cancel?.();
            activeAnim = el.animate(
              [
                {
                  transform: `translate3d(0, ${startY}px, 0) scale3d(0.97, 0.97, 1)`,
                  opacity: 0.45,
                  filter: 'blur(1.5px)'
                },
                {
                  transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)',
                  opacity: 1,
                  filter: 'blur(0px)'
                }
              ],
              {
                duration: 300,
                delay,
                easing: 'cubic-bezier(0.18, 1.15, 0.32, 1)'
              }
            );
          } catch {}
        }
      },
      {
        root: scrollRoot || null,
        rootMargin: '0px 0px -10px 0px',
        threshold: 0.08
      }
    );

    io.observe(el);
    return () => {
      io.disconnect();
      activeAnim?.cancel?.();
    };
  }, []);

  return (
    <Component ref={elRef} className={className} style={style} {...rest}>
      {children}
    </Component>
  );
}
