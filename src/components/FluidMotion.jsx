import React, { useEffect, useRef } from 'react';
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from 'motion/react';
import {
  DROPLET_SPRING,
  LIQUID_SPRING,
  MORPHER_SPRING,
  dropletItemVariants,
  fluidContentVariants,
  getCoupledDisplacementTransition,
  triggerLiquidSheen
} from '../utils/fluidMotion';

/**
 * App-level motion accessibility wrapper.
 * Automatically honors OS `prefers-reduced-motion` while configuring crisp spring defaults.
 */
export function FluidMotionProvider({ children }) {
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
