import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, ClipboardCheck, MessageSquare } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export interface CrewAssistantFabProps {
  checkInPending: boolean;
  onOpenWellnessCheckin: () => void;
  onOpenMedicalCopilot: () => void;
  aboveBottomBar?: boolean;
}

export const CrewAssistantFab: React.FC<CrewAssistantFabProps> = ({
  checkInPending,
  onOpenWellnessCheckin,
  onOpenMedicalCopilot,
  aboveBottomBar = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleSelectWellness = () => {
    setOpen(false);
    onOpenWellnessCheckin();
  };

  const handleSelectCopilot = () => {
    setOpen(false);
    onOpenMedicalCopilot();
  };

  return (
    <div ref={containerRef} className="no-print">
      <AnimatePresence>
        {open && (
          <>
            {/* Mobile lightweight backdrop */}
            <motion.div
              key="crew-assistant-backdrop"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.14, ease: 'easeOut' }}
              onClick={() => setOpen(false)}
              className="sm:hidden fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px]"
              aria-hidden="true"
            />

            {/* Compact Popover (Desktop/Tablet) & Lightweight Bottom Menu (Mobile) */}
            <motion.div
              key="crew-assistant-menu"
              role="menu"
              aria-label="Crew Assistant"
              initial={reducedMotion ? false : { opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.16, ease: [0.16, 1, 0.3, 1] }}
              className={`fixed z-40 left-[calc(1rem+env(safe-area-inset-left,0px))] right-[calc(1rem+env(safe-area-inset-right,0px))] sm:left-auto sm:right-[calc(1.25rem+env(safe-area-inset-right,0px))] sm:bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] sm:w-[228px] rounded-xl sm:rounded-lg bg-[#0B111E]/96 backdrop-blur-xl border border-slate-800/90 shadow-[0_16px_40px_-12px_rgba(2,6,17,0.9)] overflow-hidden divide-y divide-slate-800/75 ${
                aboveBottomBar
                  ? 'bottom-[calc(9rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))]'
                  : 'bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))]'
              }`}
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleSelectWellness}
                className="group w-full min-h-[48px] sm:min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/50 active:bg-slate-800/70 transition-colors duration-150"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <ClipboardCheck className="w-4 h-4 text-slate-400 group-hover:text-sky-300 shrink-0 transition-colors" />
                  <span className="text-[13px] font-medium text-slate-100 whitespace-nowrap truncate">
                    Wellness Check-In
                  </span>
                </span>
                {checkInPending ? (
                  <span
                    className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-500 text-white text-[10px] font-bold leading-none shrink-0"
                    aria-label="Pending"
                    title="Daily Wellness Check-In pending"
                  >
                    !
                  </span>
                ) : (
                  <Check
                    className="w-3.5 h-3.5 text-emerald-400/85 shrink-0"
                    aria-label="Completed"
                  />
                )}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={handleSelectCopilot}
                className="group w-full min-h-[48px] sm:min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/50 active:bg-slate-800/70 transition-colors duration-150"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <MessageSquare className="w-4 h-4 text-slate-400 group-hover:text-sky-300 shrink-0 transition-colors" />
                  <span className="text-[13px] font-medium text-slate-100 whitespace-nowrap truncate">
                    Notes Assistant
                  </span>
                </span>
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Single Floating Circular Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={
          checkInPending
            ? 'Crew Assistant (Daily Wellness Check-In pending)'
            : 'Crew Assistant'
        }
        className={`fixed z-40 right-[calc(1rem+env(safe-area-inset-right,0px))] sm:right-[calc(1.25rem+env(safe-area-inset-right,0px))] w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md border transition-all duration-150 active:scale-95 shadow-[0_8px_24px_-8px_rgba(2,6,17,0.88)] ${
          aboveBottomBar
            ? 'bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))]'
            : 'bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))]'
        } ${
          open
            ? 'bg-[#101829] border-sky-400/55 text-sky-200'
            : 'bg-[#0B111E]/92 border-slate-700/80 hover:border-sky-400/50 text-slate-200 hover:text-white'
        }`}
      >
        <Bot className="w-[18px] h-[18px]" />
        {checkInPending && (
          <span
            className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-[#060911]"
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
};
