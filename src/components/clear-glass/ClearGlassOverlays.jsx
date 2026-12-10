import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, Search, X } from 'pulsoicon-react';
import { GlassSelect } from '../liquid-glass/glass-select';
import {
  GlassDropdownMenu,
  GlassDropdownMenuTrigger,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuSeparator
} from '../liquid-glass/glass-dropdown-menu';
import {
  GlassPopover,
  GlassPopoverTrigger,
  GlassPopoverContent,
  GlassPopoverTitle,
  GlassPopoverDescription,
  GlassPopoverClose
} from '../liquid-glass/glass-popover';
import {
  GlassMenu,
  GlassMenuTrigger,
  GlassMenuContent,
  GlassMenuItem,
  GlassMenuCheckboxItem,
  GlassMenuSeparator
} from '../liquid-glass/glass-menu';
import { GlassInput } from '../liquid-glass/glass-input';
import { GlassSearch } from '../liquid-glass/glass-search';
import {
  GlassAccordion,
  GlassAccordionItem,
  GlassAccordionTrigger,
  GlassAccordionContent
} from '../liquid-glass/glass-accordion';
import { useLiquidGlass } from '../../utils/liquidGlass';
import { DROPLET_SPRING, GLASS_EXIT } from '../../utils/fluidMotion';
import { cn } from './ClearGlassCore';

const FallbackMenuCtx = createContext(null);

function useOutsideEscapeClose(open, setOpen, containerRef) {
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, setOpen, containerRef]);
}

/**
 * Mode-aware Select: neck-stretching GlassSelect in Clear mode; standard themed <select> otherwise.
 */
export function AdaptiveSelect({
  label = '',
  ariaLabel,
  options = [],
  value,
  onChange,
  placeholder,
  disabled = false,
  className = '',
  clearClassName = ''
}) {
  const { isClearWebGL } = useLiquidGlass();

  if (isClearWebGL) {
    return (
      <GlassSelect
        label={label}
        aria-label={ariaLabel || label || 'Select option'}
        options={options}
        value={value}
        onValueChange={(next) => next !== null && onChange?.(next)}
        placeholder={placeholder}
        disabled={disabled}
        tempo="quick"
        className={cn(
          '!w-44 [&>label:empty]:hidden [&_button]:!h-10 [&_button]:!text-[13px] [&_button]:!px-3.5',
          clearClassName
        )}
      />
    );
  }

  return (
    <div className={cn('relative inline-flex items-center', className)}>
      <select
        aria-label={ariaLabel || label || 'Select option'}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange?.(e.target.value)}
        className="appearance-none bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.1] rounded-lg px-3 py-1.5 pr-8 text-xs font-medium text-neutral-800 dark:text-[#ededed] focus:outline-none focus:border-emerald-500/60 transition-colors cursor-pointer disabled:opacity-50"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      <ChevronDown className="w-3.5 h-3.5 text-neutral-400 pointer-events-none absolute right-2.5" />
    </div>
  );
}

/**
 * Mode-aware Dropdown Menu (action list pouring from trigger on neck or unfolding over card).
 */
export function AdaptiveDropdownMenu({ children, over, from = 'top', tempo = 'quick' }) {
  const { isClearWebGL } = useLiquidGlass();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useOutsideEscapeClose(open && !isClearWebGL, setOpen, rootRef);

  if (isClearWebGL) {
    return (
      <GlassDropdownMenu over={over} from={from} tempo={tempo}>
        {children}
      </GlassDropdownMenu>
    );
  }

  return (
    <FallbackMenuCtx.Provider value={{ open, setOpen }}>
      <div ref={rootRef} className="relative inline-flex">
        {children}
      </div>
    </FallbackMenuCtx.Provider>
  );
}

export function AdaptiveDropdownMenuTrigger({ children, className = '', clearClassName = '', asChild = false, ...rest }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassDropdownMenuTrigger asChild={asChild} className={clearClassName} {...rest}>
        {children}
      </GlassDropdownMenuTrigger>
    );
  }

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(children, {
      onClick: (e) => {
        children.props.onClick?.(e);
        ctx?.setOpen((v) => !v);
      },
      'aria-expanded': ctx?.open
    });
  }

  return (
    <button
      type="button"
      aria-expanded={ctx?.open}
      onClick={() => ctx?.setOpen((v) => !v)}
      className={cn(
        'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed] hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors cursor-pointer active:scale-[0.98]',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function AdaptiveDropdownMenuContent({ children, className = '', align = 'end' }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassDropdownMenuContent align={align} className={className}>
        {children}
      </GlassDropdownMenuContent>
    );
  }

  return (
    <AnimatePresence>
      {ctx?.open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: DROPLET_SPRING }}
          exit={{ opacity: 0, scale: 0.96, y: -4, transition: GLASS_EXIT }}
          className={cn(
            'absolute top-full mt-1.5 z-50 min-w-[180px] p-1 rounded-xl dh-glass-popover border',
            align === 'end' ? 'right-0' : 'left-0',
            className
          )}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function AdaptiveDropdownMenuItem({ children, onSelect, destructive = false, disabled = false, className = '' }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassDropdownMenuItem destructive={destructive} disabled={disabled} onSelect={onSelect} className={className}>
        {children}
      </GlassDropdownMenuItem>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onSelect?.();
        ctx?.setOpen(false);
      }}
      className={cn(
        'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer disabled:opacity-40',
        destructive
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
          : 'text-neutral-700 dark:text-[#ededed] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]',
        className
      )}
    >
      {children}
    </button>
  );
}

export function AdaptiveDropdownMenuSeparator() {
  const { isClearWebGL } = useLiquidGlass();
  if (isClearWebGL) return <GlassDropdownMenuSeparator />;
  return <div className="my-1 h-px bg-black/[0.06] dark:bg-white/[0.06]" />;
}

/**
 * Mode-aware Unfolding Popover: button morphs into [26px] glass card in Clear mode;
 * clean dh-glass-popover panel in Frosted/Off.
 */
export function AdaptivePopover({ children, from = 'bottom', tempo = 'quick' }) {
  const { isClearWebGL } = useLiquidGlass();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useOutsideEscapeClose(open && !isClearWebGL, setOpen, rootRef);

  if (isClearWebGL) {
    return (
      <GlassPopover from={from} tempo={tempo}>
        {children}
      </GlassPopover>
    );
  }

  return (
    <FallbackMenuCtx.Provider value={{ open, setOpen }}>
      <div ref={rootRef} className="relative inline-flex">
        {children}
      </div>
    </FallbackMenuCtx.Provider>
  );
}

export function AdaptivePopoverTrigger({ children, className = '', clearClassName = '', ...rest }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassPopoverTrigger className={cn('!h-8 !px-3.5 !text-xs', clearClassName)} {...rest}>
        {children}
      </GlassPopoverTrigger>
    );
  }

  return (
    <button
      type="button"
      aria-expanded={ctx?.open}
      onClick={() => ctx?.setOpen((v) => !v)}
      className={cn(
        'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed] hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors cursor-pointer active:scale-[0.98]',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function AdaptivePopoverContent({ children, over = 'edge', side = 'bottom', align = 'end', className = '' }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassPopoverContent over={over} side={side} align={align} className={cn('!w-80', className)}>
        {children}
      </GlassPopoverContent>
    );
  }

  return (
    <AnimatePresence>
      {ctx?.open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: DROPLET_SPRING }}
          exit={{ opacity: 0, scale: 0.96, y: -4, transition: GLASS_EXIT }}
          className={cn(
            'absolute z-50 w-72 p-3.5 rounded-2xl dh-glass-popover border flex flex-col gap-2.5',
            side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2',
            align === 'end' ? 'right-0' : align === 'start' ? 'left-0' : 'left-1/2 -translate-x-1/2',
            className
          )}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function AdaptivePopoverTitle({ children, className = '' }) {
  const { isClearWebGL } = useLiquidGlass();
  if (isClearWebGL) return <GlassPopoverTitle className={className}>{children}</GlassPopoverTitle>;
  return <h4 className={cn('text-sm font-semibold text-neutral-900 dark:text-[#ededed]', className)}>{children}</h4>;
}

export function AdaptivePopoverDescription({ children, className = '' }) {
  const { isClearWebGL } = useLiquidGlass();
  if (isClearWebGL) return <GlassPopoverDescription className={className}>{children}</GlassPopoverDescription>;
  return <p className={cn('text-xs text-neutral-500 dark:text-[#a1a1a6] leading-relaxed', className)}>{children}</p>;
}

export function AdaptivePopoverClose({ children, variant = 'quiet', onClick, className = '' }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassPopoverClose variant={variant} onClick={onClick} className={cn('!h-9 !text-xs', className)}>
        {children}
      </GlassPopoverClose>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        onClick?.(e);
        ctx?.setOpen(false);
      }}
      className={cn(
        'inline-flex items-center justify-center h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer',
        variant === 'solid'
          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
          : 'bg-black/[0.05] dark:bg-white/[0.08] text-neutral-700 dark:text-[#ededed] hover:bg-black/[0.09]',
        className
      )}
    >
      {children}
    </button>
  );
}

/**
 * Mode-aware directional GlassMenu (checkbox items, groups, alignment) pouring out of trigger.
 */
export function AdaptiveMenu({ children, tempo = 'quick' }) {
  const { isClearWebGL } = useLiquidGlass();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  useOutsideEscapeClose(open && !isClearWebGL, setOpen, rootRef);

  if (isClearWebGL) {
    return <GlassMenu tempo={tempo}>{children}</GlassMenu>;
  }

  return (
    <FallbackMenuCtx.Provider value={{ open, setOpen }}>
      <div ref={rootRef} className="relative inline-flex">
        {children}
      </div>
    </FallbackMenuCtx.Provider>
  );
}

export function AdaptiveMenuTrigger({ children, className = '', clearClassName = '', asChild = false, ...rest }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassMenuTrigger asChild={asChild} className={cn('!h-8 !px-3.5 !text-xs', clearClassName)} {...rest}>
        {children}
      </GlassMenuTrigger>
    );
  }

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(children, {
      onClick: (e) => {
        children.props.onClick?.(e);
        ctx?.setOpen((v) => !v);
      },
      'aria-expanded': ctx?.open
    });
  }

  return (
    <button
      type="button"
      aria-expanded={ctx?.open}
      onClick={() => ctx?.setOpen((v) => !v)}
      className={cn(
        'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white dark:bg-[#19191b] border border-black/[0.08] dark:border-white/[0.08] text-xs font-medium text-neutral-700 dark:text-[#ededed] hover:bg-neutral-50 dark:hover:bg-[#232325] transition-colors cursor-pointer active:scale-[0.98]',
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function AdaptiveMenuContent({ children, side = 'bottom', align = 'end', className = '' }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassMenuContent side={side} align={align} className={className}>
        {children}
      </GlassMenuContent>
    );
  }

  return (
    <AnimatePresence>
      {ctx?.open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0, transition: DROPLET_SPRING }}
          exit={{ opacity: 0, scale: 0.96, y: -4, transition: GLASS_EXIT }}
          className={cn(
            'absolute z-50 min-w-[200px] p-1 rounded-xl dh-glass-popover border',
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            align === 'end' ? 'right-0' : 'left-0',
            className
          )}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function AdaptiveMenuItem({ children, onSelect, destructive = false, disabled = false }) {
  const { isClearWebGL } = useLiquidGlass();
  const ctx = useContext(FallbackMenuCtx);

  if (isClearWebGL) {
    return (
      <GlassMenuItem destructive={destructive} disabled={disabled} onSelect={onSelect}>
        {children}
      </GlassMenuItem>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        onSelect?.();
        ctx?.setOpen(false);
      }}
      className={cn(
        'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer disabled:opacity-40',
        destructive
          ? 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
          : 'text-neutral-700 dark:text-[#ededed] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
      )}
    >
      {children}
    </button>
  );
}

export function AdaptiveMenuCheckboxItem({ children, checked, onCheckedChange }) {
  const { isClearWebGL } = useLiquidGlass();

  if (isClearWebGL) {
    return (
      <GlassMenuCheckboxItem checked={checked} onCheckedChange={onCheckedChange}>
        {children}
      </GlassMenuCheckboxItem>
    );
  }

  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={() => onCheckedChange?.(!checked)}
      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-700 dark:text-[#ededed] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
    >
      <span>{children}</span>
      <span className={cn('w-2 h-2 rounded-full', checked ? 'bg-emerald-500' : 'bg-neutral-300 dark:bg-neutral-700')} />
    </button>
  );
}

export function AdaptiveMenuSeparator() {
  const { isClearWebGL } = useLiquidGlass();
  if (isClearWebGL) return <GlassMenuSeparator />;
  return <div className="my-1 h-px bg-black/[0.06] dark:bg-white/[0.06]" />;
}

/**
 * Mode-aware Input: frosted glass with pinching clear-droplet in Clear mode; standard search/text input otherwise.
 */
export function AdaptiveInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  start,
  size = 'sm',
  clearable = true,
  className = '',
  clearClassName = ''
}) {
  const { isClearWebGL } = useLiquidGlass();

  if (isClearWebGL) {
    return (
      <GlassInput
        aria-label={ariaLabel || placeholder || 'Text input'}
        placeholder={placeholder}
        value={value}
        onValueChange={(next) => onChange?.(next)}
        start={start || <Search className="w-3.5 h-3.5 opacity-60" />}
        size={size === 'sm' ? 'md' : size}
        clearable={clearable}
        className={cn('!w-full', clearClassName)}
      />
    );
  }

  return (
    <div className={cn('relative flex items-center', className)}>
      <span className="absolute left-3 text-neutral-400 pointer-events-none flex items-center">
        {start || <Search className="w-3.5 h-3.5" />}
      </span>
      <input
        type="text"
        aria-label={ariaLabel || placeholder}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={placeholder}
        className="w-full h-9 pl-9 pr-8 rounded-lg bg-[#fafafa] dark:bg-[#0f0f10] border border-black/[0.08] dark:border-white/[0.08] text-xs text-neutral-900 dark:text-[#ededed] placeholder:text-neutral-400 focus:outline-none focus:border-emerald-500/60 transition-colors"
      />
      {clearable && Boolean(value) && (
        <button
          type="button"
          aria-label="Clear"
          onClick={() => onChange?.('')}
          className="absolute right-2.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-[#ededed] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Layered Search with auto-budding filter droplets when Clear mode is active.
 */
export function AdaptiveSearch({
  label = 'Search',
  placeholder,
  value,
  onQueryChange,
  layers = [],
  onAction,
  defaultLayer = null,
  onLayerChange,
  className = ''
}) {
  const { isClearWebGL } = useLiquidGlass();

  if (isClearWebGL && layers.length > 0) {
    return (
      <GlassSearch
        label={label}
        placeholder={placeholder}
        layers={layers}
        defaultLayer={defaultLayer}
        onLayerChange={onLayerChange}
        onQueryChange={onQueryChange}
        onAction={onAction}
        layersAfter={900}
        className={cn('!w-full', className)}
      />
    );
  }

  return (
    <AdaptiveInput
      ariaLabel={label}
      placeholder={placeholder}
      value={value}
      onChange={onQueryChange}
      className={className}
    />
  );
}

/**
 * Interactive multi-section Accordion (`tiles` parting glass blocks in Clear mode).
 */
export function AdaptiveAccordion({
  items = [],
  defaultValue = [],
  multiple = false,
  className = ''
}) {
  const { isClearWebGL } = useLiquidGlass();
  const [openIds, setOpenIds] = useState(defaultValue);

  if (isClearWebGL) {
    return (
      <GlassAccordion variant="tiles" tempo="quick" multiple={multiple} defaultValue={defaultValue} className={className}>
        {items.map((item) => (
          <GlassAccordionItem key={item.value} value={item.value}>
            <GlassAccordionTrigger>{item.trigger}</GlassAccordionTrigger>
            <GlassAccordionContent>{item.content}</GlassAccordionContent>
          </GlassAccordionItem>
        ))}
      </GlassAccordion>
    );
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {items.map((item) => {
        const isOpen = openIds.includes(item.value);
        return (
          <div key={item.value} className="rounded-xl border border-black/[0.07] dark:border-white/[0.08] bg-white dark:bg-[#19191b] overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenIds((prev) => (isOpen ? prev.filter((x) => x !== item.value) : multiple ? [...prev, item.value] : [item.value]))}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-neutral-900 dark:text-[#ededed] cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
            >
              <span>{item.trigger}</span>
              <ChevronDown className={cn('w-3.5 h-3.5 transition-transform duration-200', isOpen ? 'rotate-180' : '')} />
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1, transition: DROPLET_SPRING }}
                  exit={{ height: 0, opacity: 0, transition: GLASS_EXIT }}
                  className="overflow-hidden"
                >
                  <div className="px-3.5 pb-3 pt-0.5 text-xs text-neutral-600 dark:text-[#a1a1a6] leading-relaxed">
                    {item.content}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
