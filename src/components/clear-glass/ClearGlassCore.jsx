import React, { createContext, useContext, useEffect } from 'react';
import clsx from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Check, Loader2 } from 'pulsoicon-react';
import { Switch as AstryxSwitch } from '@astryxdesign/core/Switch';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import {
  GlassButton,
  GlassActionButton,
  GlassTabs,
  GlassBadge,
  GlassSlideToConfirm,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassStyles,
  setGlassTempo
} from '../liquid-glass';
import { Switch as WebGLSwitch } from '../liquid-glass/controls/Switch';
import { RangeSlider as WebGLSlider } from '../liquid-glass/controls/RangeSlider';
import { useLiquidGlass } from '../../utils/liquidGlass';
import './clearGlassOverrides.css';

const GlassScopeContext = createContext(true);

/**
 * Limits active WebGL2 Liquid Glass canvases to only visible views/tabs so background
 * hidden tabs do not keep dozens of extra WebGL2/DOM-snapshot buffers allocated.
 */
export function ClearGlassScope({ active = true, children }) {
  const parentActive = useContext(GlassScopeContext);
  return (
    <GlassScopeContext.Provider value={Boolean(parentActive && active)}>
      {children}
    </GlassScopeContext.Provider>
  );
}

/**
 * Scoped Clear Glass state: `isClearWebGL` is true ONLY when Clear WebGL2 is enabled AND this tab/view is active.
 */
export function useAdaptiveGlass() {
  const glass = useLiquidGlass();
  const scopeActive = useContext(GlassScopeContext);
  return {
    ...glass,
    isClearWebGL: glass.isClearWebGL && scopeActive,
    isClearTheme: glass.glassMode === 'clear'
  };
}

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Mounts WebGL2 Liquid Glass global styles and 'quick' tempo ONLY while
 * Clear mode with hardware WebGL2 acceleration is active.
 */
export function ClearGlassProvider({ children }) {
  const { isClearWebGL } = useLiquidGlass();

  useEffect(() => {
    if (!isClearWebGL) return undefined;
    setGlassTempo('quick');
    return undefined;
  }, [isClearWebGL]);

  return (
    <>
      {isClearWebGL && <GlassStyles />}
      {children}
    </>
  );
}

/**
 * Mode-aware button: WebGL2 GlassButton in Clear mode; standard Tailwind button in Frosted/Off.
 */
export function AdaptiveButton({
  children,
  label,
  endContent,
  variant = 'secondary',
  size = 'md',
  icon,
  iconPosition = 'start',
  pull = true,
  tint,
  className = '',
  clearClassName = '',
  disabled = false,
  onClick,
  title,
  type = 'button',
  ...rest
}) {
  const { isClearWebGL, sceneMeta } = useAdaptiveGlass();
  const contentLabel = children ?? label;

  if (isClearWebGL) {
    const isPrimary = variant === 'primary';
    const isDanger = variant === 'danger';
    const material = isPrimary || isDanger ? 'tinted' : 'clear';
    const matClasses = isDanger
      ? 'bg-rose-600 text-white'
      : isPrimary
        ? sceneMeta.accentBgClass
        : '';
    const compactClasses = {
      xs: '!h-7 !px-2.5 !text-[11.5px] !gap-1 [&_svg]:!size-3',
      sm: '!h-7 !px-2.5 !text-xs !gap-1.5 [&_svg]:!size-3.5',
      md: '!h-8 !px-3.5 !text-xs !gap-1.5 [&_svg]:!size-3.5',
      lg: '!h-9 !px-4 !text-xs !gap-2 [&_svg]:!size-3.5'
    }[size] || '!h-8 !px-3.5 !text-xs !gap-1.5 [&_svg]:!size-3.5';

    return (
      <GlassButton
        type={type}
        material={material}
        size="sm"
        icon={icon}
        iconPosition={iconPosition}
        pull={isPrimary || isDanger ? pull : false}
        tint={tint}
        disabled={disabled}
        onClick={onClick}
        title={title}
        className={cn(
          'focus-visible:!ring-[var(--dh-scene-accent,#10b981)]',
          compactClasses,
          matClasses,
          clearClassName
        )}
        {...rest}
      >
        {contentLabel}
        {endContent}
      </GlassButton>
    );
  }

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      title={title}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-medium transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed',
        className
      )}
      {...rest}
    >
      {icon && iconPosition === 'start' && icon}
      {contentLabel}
      {icon && iconPosition === 'end' && icon}
      {endContent}
    </button>
  );
}

/**
 * Mode-aware async hero CTA: droplet merges into GlassActionButton in Clear mode;
 * falls back cleanly to standard button with pending spinner in Frosted/Off.
 */
export function AdaptiveActionButton({
  children,
  pendingLabel,
  successLabel,
  errorLabel,
  onAction,
  isPending = false,
  icon,
  material = 'tinted',
  size = 'md',
  resetAfter = 2200,
  resetKey,
  className = '',
  clearClassName = '',
  disabled = false,
  ...rest
}) {
  const { isClearWebGL, sceneMeta } = useAdaptiveGlass();

  if (isClearWebGL && typeof onAction === 'function') {
    const tintClasses = material === 'tinted' ? sceneMeta.accentBgClass : '';
    return (
      <GlassActionButton
        material={material}
        size="sm"
        pendingLabel={pendingLabel}
        successLabel={successLabel}
        errorLabel={errorLabel}
        onAction={onAction}
        resetAfter={resetAfter}
        resetKey={resetKey}
        icon={icon}
        disabled={disabled}
        className={cn('!h-8 !px-3.5 !text-xs [&_svg]:!size-3.5', tintClasses, clearClassName)}
        {...rest}
      >
        {children}
      </GlassActionButton>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || isPending}
      onClick={() => onAction?.()}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 font-medium transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed',
        className
      )}
      {...rest}
    >
      {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : icon}
      <span>{isPending && pendingLabel ? pendingLabel : children}</span>
    </button>
  );
}

/**
 * Mode-aware segmented tab switcher: magnifying GlassTabs lens in Clear mode;
 * Astryx SegmentedControl in Frosted/Off modes.
 */
export function AdaptiveTabs({
  options = [],
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  className = '',
  clearClassName = ''
}) {
  const { isClearWebGL } = useAdaptiveGlass();

  if (isClearWebGL) {
    return (
      <GlassTabs
        aria-label={ariaLabel || 'Options'}
        value={value}
        onValueChange={(next) => next != null && onChange?.(next)}
        size="sm"
        highlightClassName="bg-white dark:bg-[#2a3330] shadow-sm"
        className={cn(
          '!bg-black/[0.06] dark:!bg-[#141a18]/90 w-fit !p-0.5 [&_button]:!h-7 [&_button]:!px-2.5 [&_button]:!text-[11.5px] [&_button_svg]:!size-3.5 [&_button]:focus-visible:!ring-[var(--dh-scene-accent,#10b981)]',
          clearClassName
        )}
        options={options.map((opt) => ({
          value: opt.value,
          label: opt.label,
          icon: opt.icon,
          'aria-label': typeof opt.label === 'string' ? opt.label : opt.ariaLabel
        }))}
      />
    );
  }

  return (
    <SegmentedControl
      label={ariaLabel}
      value={value}
      onChange={onChange}
      size={size}
      className={className}
    >
      {options.map((opt) => (
        <SegmentedControlItem
          key={opt.value}
          value={opt.value}
          label={typeof opt.label === 'string' ? opt.label : String(opt.value)}
          icon={opt.icon}
          data-glass-btn={opt.dataBtn}
        />
      ))}
    </SegmentedControl>
  );
}

/**
 * Grouped toolbar actions: continuous Clear GlassButtonGroup in Clear mode;
 * crisp horizontal strip with 8px spacing compatibility in Frosted/Off.
 */
export function AdaptiveButtonGroup({
  children,
  ariaLabel,
  size = 'sm',
  material = 'clear',
  className = '',
  clearClassName = '',
  disabled = false
}) {
  const { isClearWebGL } = useAdaptiveGlass();

  if (isClearWebGL) {
    return (
      <GlassButtonGroup
        aria-label={ariaLabel}
        size="sm"
        material={material}
        swell={false}
        disabled={disabled}
        className={cn(
          '!p-0.5 [&_button]:!h-7 [&_button]:!min-w-7 [&_button]:!px-2 [&_button]:!text-xs [&_svg]:!size-3.5',
          clearClassName
        )}
      >
        {children}
      </GlassButtonGroup>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label={ariaLabel}
      className={cn('inline-flex items-center gap-1.5 flex-wrap', className)}
    >
      {children}
    </div>
  );
}

export function AdaptiveButtonGroupItem({
  children,
  reveal,
  onClick,
  disabled = false,
  className = '',
  clearClassName = '',
  ariaLabel,
  title,
  active = false,
  ...rest
}) {
  const { isClearWebGL } = useAdaptiveGlass();

  if (isClearWebGL) {
    return (
      <GlassButtonGroupItem
        reveal={reveal}
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel || reveal || title}
        title={title}
        className={cn('focus-visible:!ring-[var(--dh-scene-accent,#10b981)]', active ? 'bg-black/[0.08] dark:bg-white/[0.16]' : '', clearClassName)}
        {...rest}
      >
        {children}
      </GlassButtonGroupItem>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel || reveal}
      title={title || reveal}
      className={cn(
        'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed',
        active
          ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
          : 'bg-white dark:bg-[#19191b] border-black/[0.08] dark:border-white/[0.08] text-neutral-700 dark:text-[#d4d4d8] hover:bg-neutral-50 dark:hover:bg-[#232325]',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function AdaptiveButtonGroupSeparator() {
  const { isClearWebGL } = useAdaptiveGlass();
  if (isClearWebGL) return <GlassButtonGroupSeparator />;
  return <span className="h-4 w-px bg-black/10 dark:bg-white/10 mx-0.5 shrink-0" aria-hidden="true" />;
}

/**
 * Mode-aware Switch: WebGL2 magnifying glass knob in Clear mode; Astryx Switch in Frosted/Off.
 */
export function AdaptiveSwitch({
  checked,
  value,
  onChange,
  label,
  isLabelHidden = true,
  size = 'sm',
  disabled = false,
  color
}) {
  const { isClearWebGL, sceneMeta } = useAdaptiveGlass();
  const isChecked = typeof checked === 'boolean' ? checked : Boolean(value);

  if (isClearWebGL) {
    return (
      <span className="inline-flex items-center overflow-visible" aria-label={label}>
        <WebGLSwitch
          checked={isChecked}
          onChange={onChange}
          label=""
          color={color || sceneMeta.swatch}
          size={size}
          disabled={disabled}
        />
      </span>
    );
  }

  return (
    <AstryxSwitch
      label={label || 'Toggle'}
      isLabelHidden={isLabelHidden}
      size={size}
      value={isChecked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

/**
 * Mode-aware RangeSlider: WebGL2 expanding clear lens in Clear mode; native gradient range slider otherwise.
 */
export function AdaptiveSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  onCommit,
  label,
  ariaLabel,
  color,
  className = '',
  style
}) {
  const { isClearWebGL, sceneMeta } = useAdaptiveGlass();

  if (isClearWebGL) {
    return (
      <div className={cn('flex-1 min-w-0 overflow-visible', className)}>
        <WebGLSlider
          value={value}
          min={min}
          max={max}
          step={step}
          label=""
          showValue={false}
          color={color || sceneMeta.swatch}
          size="sm"
          onChange={(next) => {
            onChange?.(next);
            onCommit?.(next);
          }}
        />
      </div>
    );
  }

  return (
    <input
      type="range"
      aria-label={ariaLabel || label || 'Slider'}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange?.(Number(e.target.value))}
      onMouseUp={(e) => onCommit?.(Number(e.currentTarget.value))}
      onTouchEnd={(e) => onCommit?.(Number(e.currentTarget.value))}
      style={style}
      className={cn('dh-frost-slider flex-1', className)}
    />
  );
}

/**
 * Mode-aware Checkbox: WebGL2 glass cap in Clear mode; clean Tailwind checkbox button otherwise.
 */
export function AdaptiveCheckbox({
  checked = false,
  onChange,
  ariaLabel,
  disabled = false,
  size = 'sm',
  color
}) {
  const { isClearTheme } = useAdaptiveGlass();

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange?.(!checked);
      }}
      style={checked && color ? { backgroundColor: color, borderColor: color } : undefined}
      className={cn(
        'rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-40 active:scale-[0.94]',
        size === 'md' ? 'w-[18px] h-[18px]' : 'w-4 h-4',
        checked
          ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
          : isClearTheme
            ? 'bg-white/60 dark:bg-white/[0.08] border-black/20 dark:border-white/25 hover:border-emerald-500/70'
            : 'bg-white dark:bg-[#19191b] border-black/20 dark:border-white/25 hover:border-emerald-500/60'
      )}
    >
      {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
    </button>
  );
}

/**
 * Mode-aware Badge: GlassBadge flowing lens for short single-word status in Clear mode.
 */
export function AdaptiveBadge({ children, className = '' }) {
  const { isClearWebGL } = useAdaptiveGlass();
  const label = typeof children === 'string' ? children : '';

  if (isClearWebGL && label.length > 0 && label.length <= 8 && !label.includes(' ')) {
    return <GlassBadge className={className}>{label}</GlassBadge>;
  }

  return (
    <span className={cn('inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border dh-glass-pill', className)}>
      {children}
    </span>
  );
}

/**
 * High-stakes safety confirmation slider (e.g., removing caution/system bloatware).
 * Uses WebGL2 GlassSlideToConfirm in Clear mode; accessible confirm button otherwise.
 */
export function AdaptiveSlideToConfirm({
  children,
  onConfirm,
  pendingLabel = 'Working...',
  successLabel = 'Done',
  className = '',
  disabled = false
}) {
  const { isClearWebGL, sceneMeta } = useAdaptiveGlass();

  if (isClearWebGL) {
    return (
      <GlassSlideToConfirm
        size="sm"
        fillClassName={sceneMeta.accentBgClass}
        pendingLabel={pendingLabel}
        successLabel={successLabel}
        onConfirm={onConfirm}
        disabled={disabled}
        mirror
        shimmer
        className={className}
      >
        {String(children)}
      </GlassSlideToConfirm>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onConfirm}
      className={cn(
        'h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer transition-colors active:scale-[0.98] disabled:opacity-50',
        className
      )}
    >
      {children}
    </button>
  );
}
