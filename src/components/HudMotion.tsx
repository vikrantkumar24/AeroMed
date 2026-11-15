import React, { useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';

export function useIsMobile(breakpointPx = 767): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(`(max-width: ${breakpointPx}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(`(max-width: ${breakpointPx}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [breakpointPx]);

  return isMobile;
}

export const HUD_JELLY_SPRING = {
  type: 'spring' as const,
  stiffness: 400,
  damping: 34,
  mass: 0.85,
};

export const hudStaggerContainerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.045,
      delayChildren: 0.015,
    },
  },
};

export const hudStaggerItemVariants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.28,
      ease: [0.16, 1, 0.3, 1] as const,
    },
  },
};

export const HudStaggerGroup: React.FC<{
  children: React.ReactNode;
  className?: string;
  id?: string;
}> = ({ children, className, id }) => {
  const reduced = useReducedMotion();
  return (
    <motion.div
      id={id}
      variants={hudStaggerContainerVariants}
      initial={reduced ? false : 'hidden'}
      animate="visible"
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const HudStaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => {
  const reduced = useReducedMotion();
  return (
    <motion.div
      variants={reduced ? undefined : hudStaggerItemVariants}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const MobileAccordion: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  defaultOpenMobile?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({
  title,
  subtitle,
  badge,
  defaultOpenMobile = false,
  className = '',
  children,
}) => {
  const isMobile = useIsMobile();
  const [openMobile, setOpenMobile] = useState(defaultOpenMobile);
  const reduced = useReducedMotion();

  if (!isMobile) {
    return <>{children}</>;
  }

  return (
    <div className={`oc-surface rounded-lg overflow-hidden ${className}`}>
      <button
        type="button"
        onClick={() => setOpenMobile((v) => !v)}
        aria-expanded={openMobile}
        className="w-full min-h-[44px] px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/25 active:bg-slate-800/40 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-slate-100 truncate">{title}</div>
          {subtitle && (
            <div className="text-[11px] text-slate-400 truncate mt-0.5">{subtitle}</div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {badge && (
            <span className="font-mono text-[11px] text-sky-300 tabular-nums">{badge}</span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
              openMobile ? 'rotate-180 text-sky-300' : ''
            }`}
          />
        </div>
      </button>

      <AnimatePresence initial={false}>
        {openMobile && (
          <motion.div
            initial={reduced ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduced ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: reduced ? 0.01 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-slate-800/70"
          >
            <div className="p-2.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export interface JellyOption<T extends string> {
  id: T;
  label: React.ReactNode;
  title?: string;
  tone?: 'cyan' | 'amber' | 'indigo';
  disabled?: boolean;
}

const PILL_TONE_CLASSES: Record<'cyan' | 'amber' | 'indigo', string> = {
  cyan: 'bg-sky-400/20 border border-sky-400/45 shadow-[0_0_16px_-4px_rgba(56,189,248,0.48)]',
  amber: 'bg-amber-500/22 border border-amber-400/50 shadow-[0_0_16px_-4px_rgba(245,158,11,0.48)]',
  indigo: 'bg-indigo-500/22 border border-indigo-400/50 shadow-[0_0_16px_-4px_rgba(99,102,241,0.48)]',
};

const TEXT_TONE_CLASSES: Record<'cyan' | 'amber' | 'indigo', string> = {
  cyan: 'text-sky-100',
  amber: 'text-amber-100',
  indigo: 'text-indigo-100',
};

export function JellySegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = 'sm',
  tone = 'cyan',
  fullWidth = false,
  disabled = false,
  className = '',
  buttonClassName = '',
  ariaLabel,
}: {
  options: ReadonlyArray<JellyOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  size?: 'xs' | 'sm';
  tone?: 'cyan' | 'amber' | 'indigo';
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  ariaLabel?: string;
}) {
  const autoId = useId();
  const groupId = layoutId || `hud-jelly-${autoId}`;
  const pillLayoutId = `${groupId}-pill`;
  const reduced = useReducedMotion();

  const sizeCls =
    size === 'xs'
      ? 'px-2.5 py-1.5 min-h-[44px] md:min-h-0 md:py-1 text-[11px]'
      : 'px-3 py-2 min-h-[44px] md:min-h-0 md:py-1.5 text-xs';

  const sanitizedClassName = className.replace(/\bflex-wrap\b/g, 'md:flex-wrap');

  return (
    <LayoutGroup id={groupId}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`relative inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#080C15]/80 backdrop-blur-md border border-slate-700/60 overflow-x-auto flex-nowrap max-w-full oc-scroll-tabs ${
          fullWidth ? 'w-full' : 'w-fit'
        } ${sanitizedClassName}`}
      >
        {options.map((opt) => {
          const isActive = value === opt.id;
          const activeTone = opt.tone || tone;
          const isDisabled = disabled || opt.disabled;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              disabled={isDisabled}
              title={opt.title}
              onClick={() => onChange(opt.id)}
              className={`relative z-10 inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors duration-150 active:scale-[0.97] disabled:opacity-55 disabled:cursor-not-allowed ${
                fullWidth ? 'flex-1' : 'shrink-0'
              } ${sizeCls} ${
                isActive
                  ? TEXT_TONE_CLASSES[activeTone]
                  : 'text-slate-400 hover:text-slate-100'
              } ${buttonClassName}`}
            >
              {isActive && (
                <motion.span
                  layoutId={pillLayoutId}
                  transition={reduced ? { duration: 0.01 } : HUD_JELLY_SPRING}
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-md -z-10 ${PILL_TONE_CLASSES[activeTone]}`}
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

export const MinimalOrbitalLoader: React.FC<{
  label?: string;
  size?: 'sm' | 'md';
  className?: string;
}> = ({ label = 'Loading…', size = 'md', className = '' }) => {
  const reduced = useReducedMotion();
  const dim = size === 'sm' ? 'w-6 h-6' : 'w-9 h-9';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-3 select-none ${className}`}
    >
      <div className={`relative ${dim} flex items-center justify-center`} aria-hidden="true">
        <span className="absolute inset-0 rounded-full border border-sky-400/20" />
        <motion.span
          className="absolute inset-0 rounded-full border-2 border-transparent border-t-sky-400 border-r-sky-400/40"
          animate={reduced ? undefined : { rotate: 360 }}
          transition={reduced ? undefined : { duration: 0.9, repeat: Infinity, ease: 'linear' }}
        />
        <span className="w-1.5 h-1.5 rounded-full bg-sky-300/80" />
      </div>
      {label && (
        <span className="text-xs font-medium tracking-wide text-slate-400">{label}</span>
      )}
    </div>
  );
};
