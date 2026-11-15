import React, { useEffect, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { HUD_JELLY_SPRING } from './HudMotion';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FlaskConical,
  HeartPulse,
  LayoutDashboard,
  Play,
  PlayCircle,
  Radiation,
  RefreshCw,
  RotateCcw,
  Settings,
  Sliders,
  Square,
  X,
} from 'lucide-react';
import type {
  AstronautProfile,
  ConnectionTransportStatus,
  DeviceAdapterStatus,
  HealthTab,
  InputMode,
  IntelligenceTab,
  NavSection,
  OtherHealthSubTab,
  ReportsAiTab,
  ReportsSectionTab,
  ScenarioId,
  SimPresetId,
  TierLevel,
  UserRole,
} from '../types/aeromed';
import { UI_SCENARIO_PRESETS } from '../engine/pipeline';

export interface NavShellProps {
  activeSection: NavSection;
  healthTab: HealthTab;
  otherSubTab: OtherHealthSubTab;
  intelligenceTab: IntelligenceTab;
  reportsSectionTab: ReportsSectionTab;
  onSelectSection: (
    s: NavSection,
    opts?: { healthTab?: HealthTab; otherSubTab?: OtherHealthSubTab; reportsTab?: ReportsAiTab }
  ) => void;
  alertCount: number;
  profiles: AstronautProfile[];
  selectedAstronautId: string;
  onSelectAstronaut: (id: string) => void;
  simPreset: SimPresetId;
  onChangeSimPreset: (preset: SimPresetId) => void;
  scenario: ScenarioId;
  onChangeScenario: (s: ScenarioId) => void;
  userRole: UserRole;
  inputMode: InputMode;
  onChangeInputMode: (mode: InputMode) => void;
  transportStatus: ConnectionTransportStatus;
  deviceStatus: DeviceAdapterStatus;
  currentDay: number;
  maxDay: number;
  demoMode: boolean;
  isOffline: boolean;
  onToggleOffline: () => void;
  pendingSyncCount: number;
  lastSyncAt: string | null;
  onSyncNow: () => void;
  simRunning: boolean;
  onToggleSim: () => void;
  onResetSim: () => void;
  demoPlaying: boolean;
  onPlayDemo: () => void;
  onResetDemo: () => void;
  shownTier: TierLevel;
  onTriggerRedFlag: () => void;
  mobileOpen: boolean;
  onToggleMobile: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
}

const PRIMARY_NAV: Array<{
  key: string;
  section: NavSection;
  healthTab?: HealthTab;
  reportsTab?: ReportsAiTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  showBadge?: boolean;
}> = [
  { key: 'overview', section: 'overview', label: 'Crew Overview', icon: LayoutDashboard, showBadge: true },
  { key: 'checkin', section: 'checkin', label: 'Wellness Check-In', icon: ClipboardCheck },
  { key: 'health', section: 'health', label: 'Astronaut Detail', icon: HeartPulse },
];

const SECONDARY_NAV: Array<{
  key: string;
  section: NavSection;
  reportsTab?: ReportsAiTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'digital-twin', section: 'digital-twin', label: 'Digital Twin', icon: Box },
  { key: 'replay', section: 'replay', label: 'Mission Replay', icon: PlayCircle },
  { key: 'simulator', section: 'simulator', label: 'Scenario Simulator', icon: Sliders },
  { key: 'earth-lab', section: 'earth-lab', label: 'Earth Reference Lab', icon: FlaskConical },
  { key: 'radiation', section: 'radiation', label: 'Radiation', icon: Radiation },
  { key: 'intelligence', section: 'intelligence', reportsTab: 'ai', label: 'Notes Assistant', icon: Activity },
  { key: 'reports', section: 'reports', reportsTab: 'history', label: 'Reports & Alert Log', icon: BarChart3 },
  { key: 'settings', section: 'settings', label: 'Mission Setup', icon: Settings },
];

const SECTION_TITLES: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Crew Overview',
    subtitle: 'In-Flight Astronaut Physiological & Dosimetry Telemetry',
  },
  checkin: {
    title: 'Wellness Check-In',
    subtitle: 'Daily behavioral questions',
  },
  health: {
    title: 'Astronaut Detail',
    subtitle: 'Cardiovascular, Sleep, Bone & Immune Telemetry',
  },
  radiation: {
    title: 'Space Radiation Dosimetry',
    subtitle: 'Approximate Cumulative Dose (Transit & Deep-Space Habitat, Earth Days)',
  },
  'digital-twin': {
    title: 'Digital Twin',
    subtitle: 'Anatomical Sensor Inspection & Category Drill-Down',
  },
  replay: {
    title: 'Mission Replay',
    subtitle: 'Chronological Baseline Formation, Alerts & Recovery Scrubbing',
  },
  simulator: {
    title: 'Scenario Simulator',
    subtitle: 'Stress-Test Drift, Illness Onset & Sensor Dropout Protocols',
  },
  'earth-lab': {
    title: 'Earth Reference Lab',
    subtitle: 'Non-Diagnostic Terrestrial Cohort Context vs. Personal Baseline',
  },
  intelligence: {
    title: 'Notes Assistant',
    subtitle: 'Summaries only. Alerts come from fixed rules, never from AI.',
  },
  reports: {
    title: 'Alert Log',
    subtitle: 'Crew Alert Review, Wellness Check-In Journal & Flight Surgeon Reports',
  },
  settings: {
    title: 'Mission Setup',
    subtitle: 'Data Modes, Wearable Hardware Adapters, UTC Schedule & Sync Queue',
  },
};

function getTransportState(
  isOffline: boolean,
  inputMode: InputMode,
  deviceStatus: DeviceAdapterStatus,
  transportStatus: ConnectionTransportStatus
) {
  if (isOffline) return { label: 'Comms Blackout · Queued', tone: 'text-amber-300', dot: 'bg-amber-400', live: false };
  if (inputMode === 'DEVICE_INTEGRATION' && deviceStatus !== 'CONNECTED_AUTHORIZED') {
    return {
      label: deviceStatus === 'AWAITING_DEVICE_PUSH' ? 'Awaiting Wearable Push' : 'Wearable Unpaired',
      tone: 'text-amber-300',
      dot: 'bg-amber-400',
      live: false,
    };
  }
  if (transportStatus === 'CONNECTED_SSE') {
    return { label: 'Telemetry Link Live', tone: 'text-emerald-300', dot: 'bg-emerald-400', live: true };
  }
  if (transportStatus === 'POLLING_FALLBACK') {
    return { label: 'Polling Ground Link', tone: 'text-amber-300', dot: 'bg-amber-400', live: false };
  }
  if (transportStatus === 'ERROR') {
    return { label: 'Link Interrupted', tone: 'text-red-300', dot: 'bg-red-400', live: false };
  }
  return { label: 'Link Standby', tone: 'text-slate-400', dot: 'bg-slate-500', live: false };
}

export const SidebarNav: React.FC<
  Pick<
    NavShellProps,
    | 'activeSection'
    | 'healthTab'
    | 'otherSubTab'
    | 'intelligenceTab'
    | 'reportsSectionTab'
    | 'onSelectSection'
    | 'alertCount'
    | 'mobileOpen'
    | 'onToggleMobile'
    | 'sidebarCollapsed'
    | 'onToggleSidebarCollapse'
    | 'isOffline'
    | 'inputMode'
    | 'deviceStatus'
    | 'transportStatus'
    | 'demoMode'
  >
> = ({
  activeSection,
  onSelectSection,
  alertCount,
  mobileOpen,
  onToggleMobile,
  sidebarCollapsed,
  onToggleSidebarCollapse,
  isOffline,
  inputMode,
  deviceStatus,
  transportStatus,
}) => {
  const transport = getTransportState(isOffline, inputMode, deviceStatus, transportStatus);
  const [moreExpanded, setMoreExpanded] = useState(false);
  const isHealthActive = activeSection === 'health';
  const isSecondaryActive = SECONDARY_NAV.some((item) => item.section === activeSection);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onToggleMobile]);

  const reduced = useReducedMotion();
  const [collapsedTooltip, setCollapsedTooltip] = useState<{ label: string; top: number } | null>(null);

  useEffect(() => {
    if (!sidebarCollapsed) {
      setCollapsedTooltip(null);
    }
  }, [sidebarCollapsed]);

  const showCollapsedTip = (e: React.SyntheticEvent<HTMLElement>, label: string, compact: boolean) => {
    if (!compact) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setCollapsedTooltip({ label, top: rect.top + rect.height / 2 });
  };

  const hideCollapsedTip = () => {
    setCollapsedTooltip(null);
  };

  const renderNavBody = (compact: boolean, closeOnClick: boolean) => (
    <div className="flex flex-col h-full rounded-xl overflow-hidden bg-[#090D16]/85 backdrop-blur-md border-r border-sky-400/12 select-none">
      {/* Brand Lockup */}
      <div className={`h-14 border-b border-slate-800/75 flex items-center ${compact ? 'justify-center px-2' : 'justify-between px-4'}`}>
        <button
          type="button"
          onClick={() => {
            onSelectSection('overview');
            if (closeOnClick) onToggleMobile();
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 group"
          title="AeroMed — Astronaut Health Monitoring"
        >
          <span className="w-7 h-7 rounded-md bg-[#0C1322] border border-slate-800 flex items-center justify-center text-sky-300 group-hover:border-sky-400/45 transition-colors shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="8.5" />
              <ellipse cx="12" cy="12" rx="10.5" ry="3.8" transform="rotate(-24 12 12)" />
              <circle cx="12" cy="12" r="1.9" fill="currentColor" />
            </svg>
          </span>
          {!compact && (
            <div className="leading-tight">
              <span className="font-display font-semibold text-[15px] tracking-tight text-slate-100 block">
                AeroMed
              </span>
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-sky-300/80 block">
                Crew Health Ops
              </span>
            </div>
          )}
        </button>

        {!closeOnClick && !compact && (
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-slate-800/50 transition-colors"
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        {closeOnClick && (
          <button
            type="button"
            onClick={onToggleMobile}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/60"
            aria-label="Close navigation drawer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Expand button when collapsed on desktop */}
      {!closeOnClick && compact && (
        <div className="px-2 pt-3 flex justify-center">
          <button
            type="button"
            onClick={onToggleSidebarCollapse}
            onMouseEnter={(e) => showCollapsedTip(e, 'Expand navigation sidebar', compact)}
            onMouseLeave={hideCollapsedTip}
            onFocus={(e) => showCollapsedTip(e, 'Expand navigation sidebar', compact)}
            onBlur={hideCollapsedTip}
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-slate-800/50 transition-colors"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Groups */}
      <LayoutGroup id={closeOnClick ? 'sidebar-nav-mobile' : 'sidebar-nav-desktop'}>
        <nav className="flex-1 flex flex-col overflow-y-auto px-2.5 py-4" aria-label="Primary sections">
          <div className="space-y-1">
            {!compact && (
              <div className="px-2.5 pb-1.5 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-500">
                Flight Surgeon Console
              </div>
            )}
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active =
                item.section === 'health'
                  ? isHealthActive
                  : activeSection === item.section;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onSelectSection(item.section, item.healthTab ? { healthTab: item.healthTab } : item.reportsTab ? { reportsTab: item.reportsTab } : undefined);
                    if (closeOnClick) onToggleMobile();
                  }}
                  onMouseEnter={(e) => showCollapsedTip(e, item.label, compact)}
                  onMouseLeave={hideCollapsedTip}
                  onFocus={(e) => showCollapsedTip(e, item.label, compact)}
                  onBlur={hideCollapsedTip}
                  aria-label={compact ? item.label : undefined}
                  title={compact ? item.label : undefined}
                  className={`relative w-full flex items-center ${
                    compact ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2'
                  } rounded-md text-[13px] font-medium transition-colors whitespace-nowrap active:scale-[0.97] ${
                    active
                      ? 'text-sky-100'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/35'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={closeOnClick ? 'sidebar-pill-mobile' : 'sidebar-pill-desktop'}
                      transition={reduced ? { duration: 0.01 } : HUD_JELLY_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-md bg-sky-400/16 border border-sky-400/35 shadow-[0_0_14px_-4px_rgba(56,189,248,0.45)]"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-300' : 'text-slate-500'}`} />
                    {!compact && <span className="truncate">{item.label}</span>}
                  </span>
                  {!compact && item.showBadge && alertCount > 0 && (
                    <span className="relative z-10 font-mono tabular-nums text-[11px] text-amber-300">
                      {alertCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bottom-Pinned Collapsible "More" Menu */}
          <div className="mt-auto pt-3 border-t border-slate-800/60">
            {compact ? (
              <button
                type="button"
                onClick={() => {
                  onToggleSidebarCollapse();
                  setMoreExpanded(true);
                }}
                onMouseEnter={(e) => showCollapsedTip(e, 'More (Twin, Replay, Simulator, Lab, Radiation, Notes, Reports, Setup)', compact)}
                onMouseLeave={hideCollapsedTip}
                onFocus={(e) => showCollapsedTip(e, 'More (Twin, Replay, Simulator, Lab, Radiation, Notes, Reports, Setup)', compact)}
                onBlur={hideCollapsedTip}
                title="Expand More menu"
                aria-label="Expand More menu"
                className={`w-full flex items-center justify-center px-2 py-2 rounded-md text-xs transition-colors ${
                  isSecondaryActive
                    ? 'text-sky-300 bg-sky-400/10'
                    : 'text-slate-500 hover:text-slate-200 hover:bg-slate-800/35'
                }`}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setMoreExpanded((v) => !v)}
                  aria-expanded={moreExpanded}
                  className="w-full px-2.5 py-2 rounded-md flex items-center justify-between text-left hover:bg-slate-800/30 transition-colors group"
                >
                  <span className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.11em] text-slate-500 group-hover:text-slate-300 transition-colors">
                    <span>More</span>
                    {!moreExpanded && isSecondaryActive && (
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400" aria-hidden="true" />
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        moreExpanded ? 'rotate-180 text-sky-300' : 'text-slate-600 group-hover:text-slate-300'
                      }`}
                    />
                  </span>
                </button>

                <AnimatePresence initial={false}>
                  {moreExpanded && (
                    <motion.div
                      initial={reduced ? false : { height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={reduced ? undefined : { height: 0, opacity: 0 }}
                      transition={{ duration: reduced ? 0.01 : 0.24, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="pt-1 space-y-0.5">
                        {SECONDARY_NAV.map((item) => {
                          const Icon = item.icon;
                          const active = activeSection === item.section;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => {
                                onSelectSection(
                                  item.section,
                                  item.reportsTab ? { reportsTab: item.reportsTab } : undefined
                                );
                                if (closeOnClick) onToggleMobile();
                              }}
                              className={`relative w-full flex items-center justify-between px-3 py-1.5 rounded-md text-[12.5px] font-medium transition-colors whitespace-nowrap active:scale-[0.97] ${
                                active
                                  ? 'text-sky-100'
                                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/35'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId={closeOnClick ? 'sidebar-pill-mobile' : 'sidebar-pill-desktop'}
                                  transition={reduced ? { duration: 0.01 } : HUD_JELLY_SPRING}
                                  aria-hidden="true"
                                  className="absolute inset-0 rounded-md bg-sky-400/16 border border-sky-400/35 shadow-[0_0_14px_-4px_rgba(56,189,248,0.45)]"
                                />
                              )}
                              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-sky-300' : 'text-slate-500'}`} />
                                <span className="truncate">{item.label}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}
          </div>
        </nav>
      </LayoutGroup>

      {/* Quiet Footer Telemetry Status */}
      <div className={`border-t border-slate-800/75 px-3 py-3 text-[11px] ${compact ? 'flex justify-center' : ''}`}>
        <div className="flex items-center gap-2 font-mono text-slate-400 whitespace-nowrap" title={transport.label}>
          <span className={`w-1.5 h-1.5 rounded-full ${transport.dot} shrink-0`} />
          {!compact && <span className={`${transport.tone} truncate`}>{transport.label}</span>}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 sticky top-[calc(1rem+env(safe-area-inset-top,0px))] h-[calc(100dvh-2rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] rounded-xl overflow-visible border border-slate-800/80 z-40 transition-[width] duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] no-print ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[260px]'
        }`}
      >
        {renderNavBody(sidebarCollapsed, false)}
        {sidebarCollapsed && collapsedTooltip && (
          <div
            role="tooltip"
            style={{ top: collapsedTooltip.top }}
            className="pointer-events-none fixed left-[84px] -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-md border border-sky-400/35 bg-[#0A101D] text-xs font-medium text-slate-100 whitespace-nowrap shadow-lg"
          >
            {collapsedTooltip.label}
          </div>
        )}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div
            className="fixed inset-0 z-50 flex lg:hidden no-print oc-safe-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <motion.div
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reduced ? undefined : { opacity: 0 }}
              transition={{ duration: reduced ? 0.01 : 0.22, ease: 'easeOut' }}
              className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
              onClick={onToggleMobile}
            />
            <motion.div
              initial={reduced ? false : { x: '-100%' }}
              animate={{ x: 0 }}
              exit={reduced ? undefined : { x: '-100%' }}
              transition={
                reduced
                  ? { duration: 0.01 }
                  : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
              }
              className="relative z-10 w-72 max-w-[85vw] h-full rounded-xl overflow-hidden border border-slate-800/80 shadow-[16px_0_40px_-12px_rgba(0,0,0,0.85)]"
            >
              {renderNavBody(false, true)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};

export const TopBar: React.FC<NavShellProps> = ({
  activeSection,
  healthTab,
  intelligenceTab,
  onSelectSection,
  simPreset,
  onChangeSimPreset,
  pendingSyncCount,
  onSyncNow,
  currentDay,
  demoPlaying,
  onPlayDemo,
  onResetDemo,
  onTriggerRedFlag,
  mobileOpen,
  onToggleMobile,
}) => {
  const sectionMeta =
    activeSection === 'intelligence' && intelligenceTab === 'ai'
      ? {
          title: 'Notes Assistant',
          subtitle: 'Summaries only. Alerts come from fixed rules, never from AI.',
        }
      : activeSection === 'health' && healthTab === 'radiation'
      ? SECTION_TITLES.radiation
      : SECTION_TITLES[activeSection];

  return (
    <>
      {/* Mobile-First Header (< 768px): Always-visible Yellow Demo Banner + Centered AeroMed Title Bar + Sleek Sticky Sub-Header */}
      <div className="sticky top-[calc(0.5rem+env(safe-area-inset-top,0px))] z-40 md:hidden no-print rounded-xl overflow-hidden border border-slate-800/80 shadow-[0_8px_24px_-16px_rgba(2,6,17,0.92)]">
        <div
          role="status"
          className="bg-amber-400 text-slate-950 px-3 py-1 text-[11px] font-semibold tracking-wide flex items-center justify-center gap-1.5 text-center border-b border-amber-500/40"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>DEMO MODE: synthetic data, not a medical device</span>
        </div>
        <header className="h-12 bg-[#060911]/95 backdrop-blur-xl border-b border-slate-800/80 px-3 grid grid-cols-[44px_1fr_auto] items-center gap-2">
          <button
            type="button"
            onClick={onToggleMobile}
            className="w-11 h-11 flex items-center justify-center rounded-md border border-slate-800 bg-[#0B101B] text-slate-300 hover:text-white hover:border-slate-700 active:scale-95 transition-all duration-150"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
          >
            <span className="relative flex flex-col items-center justify-center w-4 h-4" aria-hidden="true">
              <span
                className={`block w-3.5 h-[1.5px] bg-current rounded-full transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  mobileOpen ? 'translate-y-[1.5px] rotate-45' : '-translate-y-1'
                }`}
              />
              <span
                className={`block w-3.5 h-[1.5px] bg-current rounded-full transition-all duration-150 ${
                  mobileOpen ? 'opacity-0 scale-x-50' : 'opacity-100'
                }`}
              />
              <span
                className={`block w-3.5 h-[1.5px] bg-current rounded-full transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  mobileOpen ? '-translate-y-[1.5px] -rotate-45' : 'translate-y-1'
                }`}
              />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('overview')}
            className="justify-self-center inline-flex items-center justify-center gap-2 px-2 py-1 rounded-md text-slate-100 hover:text-sky-200 transition-colors min-h-[44px]"
            aria-label="AeroMed Crew Overview"
          >
            <span className="w-6 h-6 rounded-md bg-[#0C1322] border border-slate-800 flex items-center justify-center text-sky-300 shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="w-3.5 h-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="8.5" />
                <ellipse cx="12" cy="12" rx="10.5" ry="3.8" transform="rotate(-24 12 12)" />
                <circle cx="12" cy="12" r="1.9" fill="currentColor" />
              </svg>
            </span>
            <span className="font-display text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap">
              AeroMed
            </span>
          </button>

          <button
            type="button"
            onClick={onTriggerRedFlag}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-md bg-red-600 hover:bg-red-700 border border-red-600 text-white text-xs font-semibold whitespace-nowrap shrink-0 hud-btn-danger"
            title="Manual Emergency Medical Escalation (Rule E4)"
            aria-label="SOS Emergency Escalation"
          >
            <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
            <span>SOS</span>
          </button>
        </header>

        {/* Sleek Sticky Sub-Header: Scenario Dropdown */}
        <div
          role="region"
          aria-label="Scenario Controls"
          className="bg-[#080C15]/95 backdrop-blur-xl border-b border-slate-800/80 px-3 py-1.5 grid grid-cols-1 gap-2 items-center"
        >
          <div className="min-w-0">
            <label htmlFor="mobile-scenario-select" className="sr-only">
              Select Scenario
            </label>
            <select
              id="mobile-scenario-select"
              value={simPreset}
              onChange={(e) => onChangeSimPreset(e.target.value as SimPresetId)}
              className="w-full min-h-[44px] bg-[#0B101B] border border-slate-800/90 hover:border-slate-700 rounded-md px-2.5 py-1.5 text-xs font-medium text-sky-200 truncate transition-colors"
              title="Switch spaceflight scenario"
            >
              {UI_SCENARIO_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.shortTitle}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPlayDemo}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                  demoPlaying
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                    : 'border-slate-700/80 bg-[#0B101B] text-slate-200 hover:border-sky-400/40'
                }`}
              >
                {demoPlaying ? (
                  <Square className="w-3 h-3 text-sky-300" />
                ) : (
                  <Play className="w-3 h-3 text-emerald-400" />
                )}
                <span>{demoPlaying ? `Stop (D${currentDay}/25)` : 'Play demo'}</span>
              </button>
              <button
                type="button"
                onClick={onResetDemo}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700/80 bg-[#0B101B] text-[11px] font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3 text-slate-400" />
                <span>Reset demo</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop & Tablet Header (>= 768px) */}
      <div className="hidden md:block sticky top-[calc(0.75rem+env(safe-area-inset-top,0px))] z-40 md:mx-3 no-print rounded-xl overflow-hidden border border-slate-800/80 shadow-[0_8px_24px_-16px_rgba(2,6,17,0.92)]">
        <div
          role="status"
          className="bg-amber-400 text-slate-950 px-4 py-1 text-xs font-semibold tracking-wide flex items-center justify-center gap-2 text-center border-b border-amber-500/40"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>DEMO MODE: synthetic data, not a medical device</span>
        </div>
        <header className="h-14 bg-[#060911]/92 backdrop-blur-xl px-4 sm:px-5 flex items-center justify-between gap-4">
          {/* Left Zone: Tablet Hamburger + Clear Mission Section Header */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onToggleMobile}
              className="lg:hidden p-2 -ml-1 rounded-md border border-slate-800 bg-[#0B101B] text-slate-300 hover:text-white hover:border-slate-700 active:scale-95 transition-all duration-150"
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
            >
              <span className="relative flex flex-col items-center justify-center w-4 h-4" aria-hidden="true">
                <span
                  className={`block w-3.5 h-[1.5px] bg-current rounded-full transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    mobileOpen ? 'translate-y-[1.5px] rotate-45' : '-translate-y-1'
                  }`}
                />
                <span
                  className={`block w-3.5 h-[1.5px] bg-current rounded-full transition-all duration-150 ${
                    mobileOpen ? 'opacity-0 scale-x-50' : 'opacity-100'
                  }`}
                />
                <span
                  className={`block w-3.5 h-[1.5px] bg-current rounded-full transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    mobileOpen ? '-translate-y-[1.5px] -rotate-45' : 'translate-y-1'
                  }`}
                />
              </span>
            </button>

            <div className="min-w-0 leading-tight">
              <span className="font-display text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate block">
                {sectionMeta.title}
              </span>
              <span className="hidden xl:block text-[11px] text-slate-400 truncate">
                {sectionMeta.subtitle}
              </span>
            </div>
          </div>

          {/* Right Zone: Demo Playback & Emergency Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPlayDemo}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap transition-colors ${
                demoPlaying
                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                  : 'border-slate-800/90 bg-[#0B101B]/90 hover:border-sky-400/45 text-slate-200'
              }`}
              title="Step Day 20 to Day 25 every 3 seconds"
            >
              {demoPlaying ? (
                <Square className="w-3 h-3 text-sky-300 shrink-0" />
              ) : (
                <Play className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <span>{demoPlaying ? `Stop demo (D${currentDay}/25)` : 'Play demo'}</span>
            </button>

            <button
              type="button"
              onClick={onResetDemo}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-800/90 bg-[#0B101B]/90 hover:border-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors"
              title="Return to Day 20, clear red flags, and select Scenario A"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Reset demo</span>
            </button>

            {pendingSyncCount > 0 && (
              <button
                type="button"
                onClick={onSyncNow}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-sky-400/35 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-mono tabular-nums text-sky-200 whitespace-nowrap hud-btn-primary"
                title={`Flush ${pendingSyncCount} queued sync item(s)`}
              >
                <RefreshCw className="w-3 h-3 text-sky-300" />
                <span>Sync ({pendingSyncCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={onTriggerRedFlag}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-700 border border-red-600 text-white text-xs font-medium whitespace-nowrap shrink-0 hud-btn-danger"
              title="Manual Emergency Medical Escalation (Rule E4)"
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              <span>Emergency Escalation</span>
            </button>
          </div>
        </header>
      </div>
    </>
  );
};

