import React, { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  Layers,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Users,
  Zap,
} from 'lucide-react';
import type {
  AlertRecord,
  AstronautProfile,
  BehavioralDayResult,
  BehavioralEvaluationResult,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  EarthCohortConfig,
  EarthMetricStats,
  ExerciseRecord,
  HealthTab,
  ImmuneRecord,
  InputMode,
  MetricId,
  NavSection,
  OtherHealthSubTab,
  PipelineTelemetryMeta,
  RadiationRecord,
  ReportsAiTab,
  RuleId,
  SignalBaseline,
  SimPresetId,
  TierLevel,
  UserRole,
} from '../types/aeromed';
import type { AstronautEvaluationResult } from '../engine/detection';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import { UI_SCENARIO_PRESETS } from '../engine/pipeline';
import { evaluateRadiationExposure } from '../engine/behavioralAndRadiation';
import type { LiveSyncControlsProps } from '../components/LiveSyncStrip';
import { SIGNAL_PLAIN_ENGLISH_TOOLTIPS } from '../components/StatusHelpers';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { JellySegmentedControl, MinimalOrbitalLoader } from '../components/HudMotion';
import {
  TWIN_METRIC_ORDER,
  buildTwinTelemetrySnapshot,
  type TwinCategoryId,
  type TwinFocusView,
  type TwinMetricKey,
} from '../three/twinModel';
import type { TwinSignalStatus } from '../three/twinModel';
import { TwinSchematic2D } from '../three/TwinSchematic2D';

const LazyAstronautTwinCanvas = lazy(() => import('../three/AstronautTwinCanvas'));
const LazyCrewAstronautCardCanvas = lazy(() => import('../three/CrewAstronautCardCanvas'));

class OverviewWebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; onError: (msg: string) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    this.props.onError(error.message || '3D viewport error');
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

const TermInfoTooltip: React.FC<{
  term: string;
  description: string;
}> = ({ term, description }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number; placement: 'above' | 'below' }>({
    left: 12,
    top: 12,
    placement: 'above',
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const updatePosition = () => {
    const el = btnRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const width = 256;
    const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
    const placeAbove = rect.top > 136;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
    setCoords({ left, top, placement: placeAbove ? 'above' : 'below' });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleOutside = (e: PointerEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScroll = () => setOpen(false);
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open]);

  return (
    <span className="relative inline-flex items-center align-middle shrink-0">
      <button
        ref={btnRef}
        type="button"
        aria-label={`Explain ${term}`}
        aria-expanded={open}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseEnter={() => {
          updatePosition();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          updatePosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          updatePosition();
          setOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            updatePosition();
            setOpen((prev) => !prev);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setOpen(false);
          }
        }}
        className="no-touch-expand inline-flex items-center justify-center p-1 -m-0.5 rounded text-slate-400 hover:text-sky-300 focus-visible:text-sky-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 transition-colors"
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <span
          role="tooltip"
          style={{
            left: coords.left,
            top: coords.top,
            transform: coords.placement === 'above' ? 'translateY(-100%)' : undefined,
          }}
          className="fixed z-50 w-64 rounded-lg border border-sky-400/35 bg-[#0A101D] px-3 py-2 text-left shadow-xl pointer-events-none"
        >
          <span className="block text-[11px] font-semibold text-sky-200 mb-0.5">
            {term}
          </span>
          <span className="block font-sans text-xs font-normal leading-relaxed text-slate-200">
            {description}
          </span>
        </span>
      )}
    </span>
  );
};

export interface MissionOverviewViewProps {
  profile: AstronautProfile;
  profiles?: AstronautProfile[];
  evaluationsByCrew?: Record<string, AstronautEvaluationResult>;
  redFlagAlerts?: AlertRecord[];
  crewTiers?: Record<string, TierLevel>;
  userRole?: UserRole;
  onSelectAstronaut?: (id: string) => void;
  dayCycleMinutes?: number;
  currentDay: number;
  maxDay: number;
  onChangeDay: (day: number) => void;
  baselines: Record<MetricId, SignalBaseline>;
  dailyList: DailyEvaluation[];
  currentEval?: DailyEvaluation;
  alerts: AlertRecord[];
  exercise: ExerciseRecord[];
  exerciseByCrew?: Record<string, ExerciseRecord[]>;
  bone?: BoneMusculoskeletalRecord[];
  immune?: ImmuneRecord[];
  radiation?: RadiationRecord[];
  radiationByCrew?: Record<string, RadiationRecord[]>;
  behavioralDay?: BehavioralDayResult;
  behavioralByCrew?: Record<string, BehavioralEvaluationResult>;
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  lastSyncAt: string | null;
  pendingSyncCount: number;
  pipelineMeta: PipelineTelemetryMeta;
  isOffline: boolean;
  inputMode?: InputMode;
  rebaselineDay?: number;
  onTriggerRebaseline?: () => void;
  onTriggerRedFlag?: () => void;
  liveSync: LiveSyncControlsProps;
  onNavigate: (
    s: NavSection,
    opts?: { healthTab?: HealthTab; otherSubTab?: OtherHealthSubTab; reportsTab?: ReportsAiTab; focusAlertHistory?: boolean }
  ) => void;
  onOpenPacket: (a: AlertRecord) => void;
  onOpenTwinCategory?: (cat: TwinCategoryId) => void;
  focusAlertHistory?: boolean;
  onConsumeFocusAlertHistory?: () => void;
}

const SCORED_SIGNAL_IDS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

type CrewRuleEvalStatus = 'Triggered' | 'Not triggered' | 'Insufficient data';

type RuleGroupId = 'physiological_manual' | 'crew_pair' | 'behavioral';

interface RuleCatalogEntry {
  id: RuleId;
  group: RuleGroupId;
  ruleName: string;
  triggerCondition: string;
  thresholdsSummary: string;
  alertLevel: TierLevel;
  levelNote?: string;
  categoryAndSignals: string;
  scopeNote: string;
  actionProtocol: string;
}

const RULE_GROUPS: Array<{ id: RuleGroupId; title: string; countLabel: string }> = [
  {
    id: 'physiological_manual',
    title: 'Physiological / Manual Rules',
    countLabel: '9 physiological/manual rules',
  },
  {
    id: 'crew_pair',
    title: 'Crew-Level Pair Rule',
    countLabel: '1 crew-level pair rule',
  },
  {
    id: 'behavioral',
    title: 'Behavioral Wellness Check-In Rules',
    countLabel: '4 behavioral wellness check-in rules',
  },
];

const { thresholds: T, behavioral: BH, evaluation: EV, baseline: BL, ruleMeta: RM } = ENGINE_CONFIG;

const ALL_RULES_CATALOG: RuleCatalogEntry[] = [
  {
    id: 'R1',
    group: 'physiological_manual',
    ruleName: RM.R1.message,
    triggerCondition: `Any single scored physiological signal has concern_c >= ${T.R1.maxC.toFixed(1)} for ${T.R1.streak} consecutive days (Day 15+ post-baseline).`,
    thresholdsSummary: `concern_c >= ${T.R1.maxC.toFixed(1)}; Streak: ${T.R1.streak} consecutive days; Evaluation window: Day ${BL.windowDays + 1}+`,
    alertLevel: RM.R1.tier,
    categoryAndSignals: `${RM.R1.category} · Any scored signal (Resting HR, HRV, Sleep Duration, Sleep Timing, Skin Temp)`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R1.action,
  },
  {
    id: 'R1b',
    group: 'physiological_manual',
    ruleName: RM.R1b.message,
    triggerCondition: `>= ${T.R1b.minSignals} scored physiological signals simultaneously have concern_c >= ${T.R1b.cThreshold.toFixed(1)} for ${T.R1b.streak} consecutive days (Day 15+ post-baseline).`,
    thresholdsSummary: `>= ${T.R1b.minSignals} signals with concern_c >= ${T.R1b.cThreshold.toFixed(1)}; Streak: ${T.R1b.streak} consecutive days; Day ${BL.windowDays + 1}+`,
    alertLevel: RM.R1b.tier,
    categoryAndSignals: `${RM.R1b.category} · Any ${T.R1b.minSignals}+ scored signals (Resting HR, HRV, Sleep Duration, Sleep Timing, Skin Temp)`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R1b.action,
  },
  {
    id: 'R5',
    group: 'physiological_manual',
    ruleName: RM.R5.message,
    triggerCondition: `Sleep Timing drift concern_c >= ${T.R5.sleepTimingC.toFixed(1)} (unplanned) for ${T.R5.streak} consecutive days (Day 15+ post-baseline).`,
    thresholdsSummary: `sleep_timing concern_c >= ${T.R5.sleepTimingC.toFixed(1)} (unplanned); Streak: ${T.R5.streak} consecutive days; Day ${BL.windowDays + 1}+`,
    alertLevel: RM.R5.tier,
    categoryAndSignals: `${RM.R5.category} · Sleep Timing (sleep_timing)`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R5.action,
  },
  {
    id: 'R2',
    group: 'physiological_manual',
    ruleName: RM.R2.message,
    triggerCondition: `Resting HR >= ${T.R2.hrC}, HRV >= ${T.R2.hrvC}, and Skin Temp >= ${T.R2.tempC} (concern_c) for ${T.R2.streak} consecutive days (Day 15+; requires >= ${EV.minScoredSignalsForAct}/5 scored signals).`,
    thresholdsSummary: `resting_hr >= ${T.R2.hrC}, hrv_rmssd >= ${T.R2.hrvC}, skin_temp_dev >= ${T.R2.tempC}; Streak: ${T.R2.streak} days; Min scored: ${EV.minScoredSignalsForAct}/5`,
    alertLevel: RM.R2.tier,
    categoryAndSignals: `${RM.R2.category} · resting_hr, hrv_rmssd, skin_temp_dev`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R2.action,
  },
  {
    id: 'R4',
    group: 'physiological_manual',
    ruleName: RM.R4.message,
    triggerCondition: `Sleep Duration >= ${T.R4.sleepDurC} and HRV >= ${T.R4.hrvC} (concern_c) for ${T.R4.streak} consecutive days (Day 15+; requires >= ${EV.minScoredSignalsForAct}/5 scored signals).`,
    thresholdsSummary: `sleep_duration >= ${T.R4.sleepDurC}, hrv_rmssd >= ${T.R4.hrvC}; Streak: ${T.R4.streak} days; Min scored: ${EV.minScoredSignalsForAct}/5`,
    alertLevel: RM.R4.tier,
    categoryAndSignals: `${RM.R4.category} · sleep_duration, hrv_rmssd`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R4.action,
  },
  {
    id: 'R5b',
    group: 'physiological_manual',
    ruleName: RM.R5b.message,
    triggerCondition: `Sleep Timing >= ${T.R5b.sleepTimingC.toFixed(1)} (unplanned) and Sleep Duration >= ${T.R5b.sleepDurC} (concern_c) for ${T.R5b.streak} consecutive days (Day 15+; requires >= ${EV.minScoredSignalsForAct}/5 scored signals).`,
    thresholdsSummary: `sleep_timing >= ${T.R5b.sleepTimingC.toFixed(1)} (unplanned), sleep_duration >= ${T.R5b.sleepDurC}; Streak: ${T.R5b.streak} days; Min scored: ${EV.minScoredSignalsForAct}/5`,
    alertLevel: RM.R5b.tier,
    categoryAndSignals: `${RM.R5b.category} · sleep_timing, sleep_duration`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R5b.action,
  },
  {
    id: 'R6',
    group: 'physiological_manual',
    ruleName: RM.R6.message,
    triggerCondition: `Resting HR >= ${T.R6.hrC.toFixed(1)}, HRV >= ${T.R6.hrvC.toFixed(1)}, and Skin Temp < ${T.R6.tempCMax.toFixed(1)} (concern_c) for ${T.R6.streak} consecutive days (Day 15+; requires >= ${EV.minScoredSignalsForAct}/5 scored signals).`,
    thresholdsSummary: `resting_hr >= ${T.R6.hrC.toFixed(1)}, hrv_rmssd >= ${T.R6.hrvC.toFixed(1)}, skin_temp_dev < ${T.R6.tempCMax.toFixed(1)}; Streak: ${T.R6.streak} days; Min scored: ${EV.minScoredSignalsForAct}/5`,
    alertLevel: RM.R6.tier,
    categoryAndSignals: `${RM.R6.category} · resting_hr, hrv_rmssd, skin_temp_dev`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.R6.action,
  },
  {
    id: 'E1',
    group: 'physiological_manual',
    ruleName: RM.E1.message,
    triggerCondition: `Any Act-tier rule (R2, R4, R5b, or R6) remains active for ${T.E1.streak} consecutive days (Day 15+; requires >= ${EV.minScoredSignalsForAct}/5 scored signals).`,
    thresholdsSummary: `Active Act-tier streak >= ${T.E1.streak} consecutive days; Min scored: ${EV.minScoredSignalsForAct}/5`,
    alertLevel: RM.E1.tier,
    categoryAndSignals: `${RM.E1.category} · Sustained Act-tier signals`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.E1.action,
  },
  {
    id: 'E4',
    group: 'physiological_manual',
    ruleName: RM.E4.message,
    triggerCondition: 'Manual Red-Flag button activated and confirmed (chest discomfort, fainting/syncope, severe breathlessness, or significant dizziness); works with no baseline or scored signals.',
    thresholdsSummary: 'Not defined (manual Red-Flag trigger; bypasses baseline and numeric cutoffs)',
    alertLevel: RM.E4.tier,
    levelNote: 'At once',
    categoryAndSignals: `${RM.E4.category} · Unconditional manual escalation trigger`,
    scopeNote: 'Per crew member (always armed)',
    actionProtocol: RM.E4.action,
  },
  {
    id: 'R7',
    group: 'crew_pair',
    ruleName: RM.R7.message,
    triggerCondition: `Two crew members each become R2-active within ${EV.r7CrewWindowDays} days of each other (|dayA - dayB| <= ${EV.r7CrewWindowDays}).`,
    thresholdsSummary: `Cross-crew R2 co-occurrence window: |dayA - dayB| <= ${EV.r7CrewWindowDays} days`,
    alertLevel: RM.R7.tier,
    levelNote: 'Crew banner',
    categoryAndSignals: `${RM.R7.category} · Cross-crew R2 co-occurrence (resting_hr, hrv_rmssd, skin_temp_dev)`,
    scopeNote: 'Crew-wide pair rule (all 4 crew)',
    actionProtocol: RM.R7.action,
  },
  {
    id: 'BH_WATCH',
    group: 'behavioral',
    ruleName: RM.BH_WATCH.message,
    triggerCondition: `Mood >= ${BH.thresholds.moodDropPoints.toFixed(1)} pt below Days 1–14 baseline median OR voluntary 10+ min conversations >= ${Math.round(BH.thresholds.socialDropFraction * 100)}% below baseline mean for ${BH.thresholds.watchDays} consecutive days (Day 15+; planned events excluded; ${BH.thresholds.missingSuppressionStreak}+ missing days reset streaks).`,
    thresholdsSummary: `Mood drop >= ${BH.thresholds.moodDropPoints.toFixed(1)} pt OR conversations drop >= ${Math.round(BH.thresholds.socialDropFraction * 100)}%; Streak: ${BH.thresholds.watchDays} days; Missing reset: ${BH.thresholds.missingSuppressionStreak} days`,
    alertLevel: RM.BH_WATCH.tier,
    categoryAndSignals: `${RM.BH_WATCH.category} · Wellness Check-In Q1 Mood, Q3 Voluntary Conversations`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.BH_WATCH.action,
  },
  {
    id: 'BH_ACT',
    group: 'behavioral',
    ruleName: RM.BH_ACT.message,
    triggerCondition: `Mood >= ${BH.thresholds.moodDropPoints.toFixed(1)} pt below baseline for ${BH.thresholds.actDays} days + >= 1 cross-signal off baseline (sleep duration >= 1.5, sleep timing >= 1.5, or Missed/Partial exercise); OR conversations >= ${Math.round(BH.thresholds.socialDropFraction * 100)}% below baseline for ${BH.thresholds.actDays} days + (mood drop >= ${BH.thresholds.watchDays}d or sleep timing >= 1.5).`,
    thresholdsSummary: `Mood drop >= ${BH.thresholds.moodDropPoints.toFixed(1)} pt or conversations drop >= ${Math.round(BH.thresholds.socialDropFraction * 100)}%; Streak: ${BH.thresholds.actDays} days + >= 1 cross-signal drift`,
    alertLevel: RM.BH_ACT.tier,
    categoryAndSignals: `${RM.BH_ACT.category} · Q1 Mood, Q3 Conversations + Sleep / Exercise cross-signals`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.BH_ACT.action,
  },
  {
    id: 'BH_ESCALATE',
    group: 'behavioral',
    ruleName: RM.BH_ESCALATE.message,
    triggerCondition: `Mood >= ${BH.thresholds.moodDropPoints.toFixed(1)} pt below baseline for ${BH.thresholds.escalateDays} days + >= 2 signals in Act (R4/R5b/sleep duration >= 2.0, R2/R6/Missed exercise); OR conversations >= ${Math.round(BH.thresholds.socialDropFraction * 100)}% below baseline for ${BH.thresholds.escalateDays} days + low mood today + disrupted sleep.`,
    thresholdsSummary: `Mood drop >= ${BH.thresholds.moodDropPoints.toFixed(1)} pt or conversations drop >= ${Math.round(BH.thresholds.socialDropFraction * 100)}%; Streak: ${BH.thresholds.escalateDays} days + >= 2 Act signals or disrupted sleep`,
    alertLevel: RM.BH_ESCALATE.tier,
    categoryAndSignals: `${RM.BH_ESCALATE.category} · Q1 Mood, Q3 Conversations + Act-tier Sleep / Recovery signals`,
    scopeNote: 'Per crew member',
    actionProtocol: RM.BH_ESCALATE.action,
  },
  {
    id: 'BH_SAFETY',
    group: 'behavioral',
    ruleName: RM.BH_SAFETY.message,
    triggerCondition: 'Daily safety wellness check-in item ("Did you feel hopeless or unable to cope today?") answered Yes; fires immediately even during baseline collection or planned events.',
    thresholdsSummary: 'Not defined (binary Q2 "Yes" response triggers immediately; requires clinician sign-off)',
    alertLevel: RM.BH_SAFETY.tier,
    levelNote: 'Immediate',
    categoryAndSignals: `${RM.BH_SAFETY.category} · Daily Wellness Check-In Q2 Safety Item`,
    scopeNote: 'Per crew member (no baseline wait)',
    actionProtocol: RM.BH_SAFETY.action,
  },
];

const HOW_TO_READ_ITEMS: Array<{
  id: string;
  heading: string;
  summary: string;
  fullExplanation: React.ReactNode;
}> = [
  {
    id: 'core-signals',
    heading: 'Core Signals & Supplementary Temp',
    summary:
      'Resting HR, HRV, sleep duration, sleep timing, and exercise adherence; peripheral Skin Temp is supplementary context only.',
    fullExplanation: (
      <>
        Panels show Resting Heart Rate, HRV (autonomic recovery), Sleep Duration, Sleep Timing (shift vs. schedule), and Exercise adherence. Skin Temp is a peripheral wrist sensor shown as supplementary context only — never internal fever temperature.
      </>
    ),
  },
  {
    id: 'personal-baseline',
    heading: 'Personal Baseline & Deviation (c)',
    summary:
      'Evaluated against each astronaut’s own 14-day flight baseline using standardized deviation (c) — never a medical diagnosis.',
    fullExplanation: (
      <>
        Each astronaut is compared against their own 14-day flight baseline rather than a generic cohort. Standardized deviations (<span className="font-mono text-slate-300">c</span>) show how far today sits from their personal reference — never a medical diagnosis.
      </>
    ),
  },
  {
    id: 'watch-act-escalate',
    heading: 'Watch, Act & Escalate',
    summary:
      'Nominal (personal normal) · Watch (early drift) · Act (multi-day/signal countermeasures) · Escalate (E1 / E4 CMO contact).',
    fullExplanation: (
      <>
        <strong className="text-emerald-300 font-medium">Nominal</strong>: within personal normal.{' '}
        <strong className="text-amber-300 font-medium">Watch</strong>: early persistent drift.{' '}
        <strong className="text-orange-300 font-medium">Act</strong>: multi-signal or 3-day pattern requiring countermeasures.{' '}
        <strong className="text-red-300 font-medium">Escalate</strong>: 2 days in Act (<span className="font-mono">E1</span>) or Red-Flag (<span className="font-mono">E4</span>) requiring CMO contact.
      </>
    ),
  },
  {
    id: 'missing-data',
    heading: 'Missing or Insufficient Data',
    summary:
      'Unavailable sensors are never guessed; < 3 of 5 scored signals pauses automated Act and E1 while E4 stays active.',
    fullExplanation: (
      <>
        Unavailable sensors display <span className="font-mono text-slate-300">Unavailable</span> and are never guessed. When fewer than 3 of 5 core signals pass quality checks, automated Act and E1 alerts pause while manual E4 escalation stays active.
      </>
    ),
  },
  {
    id: 'isolated-readings',
    heading: 'Isolated Single-Day Readings',
    summary:
      'A single abnormal reading does not escalate alone; alert rules require multi-day persistence or multi-signal agreement.',
    fullExplanation: (
      <>
        A single abnormal reading (such as motion artifact or planned EVA schedule shift) does not indicate a medical emergency. AeroMed alert rules require multi-day persistence or multi-signal agreement before escalating.
      </>
    ),
  },
];

function evaluateRuleStatusForCrew(opts: {
  ruleId: RuleId;
  crewId: string;
  currentDay: number;
  dayEval?: DailyEvaluation;
  baselines?: Record<MetricId, SignalBaseline>;
  bhEval?: BehavioralEvaluationResult;
  redFlagAlerts: AlertRecord[];
  inputMode: InputMode;
}): CrewRuleEvalStatus {
  const { ruleId, crewId, currentDay, dayEval, baselines, bhEval, redFlagAlerts, inputMode } = opts;

  if (ruleId === 'E4') {
    const fired = redFlagAlerts.some(
      (f) =>
        f.astronaut_id === crewId &&
        (!f.context_mode || f.context_mode === inputMode)
    );
    return fired ? 'Triggered' : 'Not triggered';
  }

  const bhDay = bhEval?.daily.find((d) => d.day_id === currentDay);
  const bhAlertsToday = bhEval?.behavioral_alerts.filter((a) => a.day_id === currentDay) || [];

  if (ruleId === 'BH_SAFETY') {
    if (bhAlertsToday.some((a) => a.rule_id === 'BH_SAFETY') || bhDay?.safety_flag_yes) {
      return 'Triggered';
    }
    if (!bhDay || bhDay.status_label === 'Check-in Missing') {
      return 'Insufficient data';
    }
    return 'Not triggered';
  }

  if (ruleId === 'BH_WATCH' || ruleId === 'BH_ACT' || ruleId === 'BH_ESCALATE') {
    if (bhAlertsToday.some((a) => a.rule_id === ruleId)) {
      return 'Triggered';
    }
    if (
      !bhEval ||
      !bhEval.baseline_ready ||
      !bhDay ||
      bhDay.status_label === 'Baseline Collecting' ||
      bhDay.status_label === 'Check-in Missing' ||
      bhDay.confidence === 'Insufficient'
    ) {
      return 'Insufficient data';
    }
    return 'Not triggered';
  }

  if (ruleId === 'R7') {
    if (dayEval?.crew_banner_r7) return 'Triggered';
    if (
      !dayEval ||
      currentDay <= ENGINE_CONFIG.baseline.windowDays ||
      dayEval.scored_signal_count < ENGINE_CONFIG.evaluation.minScoredSignalsForAct ||
      baselines?.resting_hr?.status !== 'READY' ||
      baselines?.hrv_rmssd?.status !== 'READY' ||
      baselines?.skin_temp_dev?.status !== 'READY'
    ) {
      return 'Insufficient data';
    }
    return 'Not triggered';
  }

  // Physiological wearable rules (R1, R1b, R5, R2, R4, R5b, R6, E1)
  if (dayEval?.active_rules.some((r) => r.rule_id === ruleId)) {
    return 'Triggered';
  }

  if (!dayEval || currentDay <= ENGINE_CONFIG.baseline.windowDays) {
    return 'Insufficient data';
  }

  const sig = dayEval.signals;
  const hasC = (m: MetricId) => sig[m]?.concern_c !== null && sig[m]?.concern_c !== undefined;

  if (ruleId === 'R1') {
    return dayEval.scored_signal_count >= 1 ? 'Not triggered' : 'Insufficient data';
  }
  if (ruleId === 'R1b') {
    return dayEval.scored_signal_count >= ENGINE_CONFIG.thresholds.R1b.minSignals
      ? 'Not triggered'
      : 'Insufficient data';
  }
  if (ruleId === 'R5') {
    return hasC('sleep_timing') ? 'Not triggered' : 'Insufficient data';
  }

  // Act & E1 require >= 3/5 scored signals today
  if (dayEval.scored_signal_count < ENGINE_CONFIG.evaluation.minScoredSignalsForAct) {
    return 'Insufficient data';
  }
  if (ruleId === 'R2' || ruleId === 'R6') {
    return hasC('resting_hr') && hasC('hrv_rmssd') && hasC('skin_temp_dev')
      ? 'Not triggered'
      : 'Insufficient data';
  }
  if (ruleId === 'R4') {
    return hasC('sleep_duration') && hasC('hrv_rmssd') ? 'Not triggered' : 'Insufficient data';
  }
  if (ruleId === 'R5b') {
    return hasC('sleep_timing') && hasC('sleep_duration') ? 'Not triggered' : 'Insufficient data';
  }
  if (ruleId === 'E1') {
    return 'Not triggered';
  }

  return 'Not triggered';
}

function twinCategoryForMetric(metric: TwinMetricKey): TwinCategoryId {
  if (metric === 'resting_hr' || metric === 'hrv_rmssd') return 'cardiovascular';
  if (metric === 'sleep_duration' || metric === 'sleep_timing') return 'sleep';
  if (metric === 'activity') return 'bone';
  return 'immune';
}

function formatTierPill(tier: TierLevel) {
  if (tier === 'Escalate') {
    return {
      label: 'ESCALATE',
      pillCls: 'bg-red-500 text-white border-red-400/60',
      softCls: 'bg-red-500/15 text-red-200 border-red-500/40',
      borderLeft: 'border-l-red-500',
    };
  }
  if (tier === 'Act') {
    return {
      label: 'ACT',
      pillCls: 'bg-orange-500 text-slate-950 border-orange-400/60',
      softCls: 'bg-orange-500/15 text-orange-200 border-orange-500/40',
      borderLeft: 'border-l-orange-500',
    };
  }
  if (tier === 'Watch') {
    return {
      label: 'WATCH',
      pillCls: 'bg-amber-400 text-slate-950 border-amber-300/60',
      softCls: 'bg-amber-500/15 text-amber-200 border-amber-500/40',
      borderLeft: 'border-l-amber-400',
    };
  }
  return {
    label: 'Nominal',
    pillCls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    softCls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30',
    borderLeft: 'border-l-emerald-500/80',
  };
}

function tierToTwinStatus(tier: TierLevel): TwinSignalStatus {
  if (tier === 'Escalate' || tier === 'Act') return 'elevated';
  if (tier === 'Watch') return 'watch';
  return 'nominal';
}

function tierStatusIndicator(tier: TierLevel): {
  label: string;
  dotCls: string;
  textCls: string;
  badgeCls: string;
} {
  if (tier === 'Escalate') {
    return {
      label: 'Escalate',
      dotCls: 'bg-red-400',
      textCls: 'text-red-200',
      badgeCls: 'bg-red-500/20 border-red-400/50 text-red-100',
    };
  }
  if (tier === 'Act') {
    return {
      label: 'Act',
      dotCls: 'bg-orange-400',
      textCls: 'text-orange-200',
      badgeCls: 'bg-orange-500/20 border-orange-400/50 text-orange-100',
    };
  }
  if (tier === 'Watch') {
    return {
      label: 'Watch',
      dotCls: 'bg-amber-400',
      textCls: 'text-amber-200',
      badgeCls: 'bg-amber-500/20 border-amber-400/50 text-amber-100',
    };
  }
  return {
    label: 'Nominal',
    dotCls: 'bg-emerald-400',
    textCls: 'text-emerald-200',
    badgeCls: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-100',
  };
}

function formatCoreSignalReading(
  dayEval: DailyEvaluation | undefined,
  metricId: MetricId
): { valueText: string; concernC: number | null; isMissing: boolean } {
  const spec = ENGINE_CONFIG.metrics[metricId];
  const sig = dayEval?.signals[metricId];
  if (
    !sig ||
    sig.raw_value === null ||
    sig.raw_value === undefined ||
    !sig.quality.eligible ||
    !Number.isFinite(sig.raw_value)
  ) {
    return { valueText: 'Unavailable', concernC: null, isMissing: true };
  }
  const valueText =
    metricId === 'sleep_timing'
      ? `${sig.raw_value >= 0 ? '+' : ''}${sig.raw_value.toFixed(0)} ${spec.unit}`
      : `${sig.raw_value.toFixed(spec.precision)} ${spec.unit}`;
  return {
    valueText,
    concernC: sig.concern_c ?? null,
    isMissing: false,
  };
}

function formatBaselineReadinessLabel(
  base: SignalBaseline | undefined,
  currentDay: number
): string {
  if (!base) return `Collecting (${Math.min(currentDay, 14)}/14 d)`;
  if (base.status === 'READY') return 'Baseline Ready';
  if (base.status === 'COLLECTING') {
    return `Collecting (${base.collecting_day ?? currentDay}/14 d)`;
  }
  if (base.status === 'INSUFFICIENT_DATA') return 'Insufficient Data';
  return 'Scale Unavailable';
}

function getActionDomainForRule(ruleId: RuleId | undefined): string {
  if (ruleId === 'R2') return 'Immune / possible illness';
  if (ruleId === 'R4' || ruleId === 'R5' || ruleId === 'R5b') return 'Sleep and circadian';
  return 'Cardiovascular';
}

function ruleFiresExplanation(ruleId: RuleId | undefined, scoredCount: number): string {
  switch (ruleId) {
    case 'R1':
      return 'one signal significantly off personal normal (c ≥ 3) for 3 consecutive days.';
    case 'R1b':
      return 'two signals off normal (c ≥ 2) for 2 days.';
    case 'R5':
      return 'sleep timing drifted (c ≥ 2) for 3 consecutive unplanned nights.';
    case 'R2':
      return 'resting HR, HRV, and skin temperature all shifted (c ≥ 1.5) for 2 days.';
    case 'R4':
      return 'short sleep and suppressed HRV (c ≥ 1.5) persisted for 3 days.';
    case 'R5b':
      return 'sleep timing drift and shortened sleep duration persisted for 3 days.';
    case 'R6':
      return 'resting HR and HRV shifted (c ≥ 2) with skin temp c < 1 for 3 days.';
    case 'E1':
      return 'Act-tier condition persisted 2 consecutive days; CMO / ground contact advised.';
    case 'E4':
      return 'crew member activated immediate Red-Flag Escalation (bypassed baseline wait).';
    default:
      return scoredCount < 3
        ? `only ${scoredCount} of 5 signals scored today — automated Act/E1 alerts paused until ≥ 3 signals pass quality checks.`
        : 'all scored physiological signals remain within this crew member’s personal baseline envelope.';
  }
}

export const MissionOverviewView: React.FC<MissionOverviewViewProps> = ({
  profile,
  profiles = [],
  evaluationsByCrew = {},
  redFlagAlerts = [],
  crewTiers = {},
  userRole = 'CREW_MEDICAL_OFFICER',
  onSelectAstronaut,
  dayCycleMinutes = 1440,
  currentDay,
  maxDay,
  onChangeDay,
  baselines,
  dailyList,
  currentEval,
  alerts,
  exercise,
  exerciseByCrew = {},
  bone = [],
  immune = [],
  radiation = [],
  radiationByCrew = {},
  behavioralDay,
  behavioralByCrew = {},
  earthStats,
  pipelineMeta,
  inputMode = 'LIVE_SIMULATION',
  rebaselineDay,
  onTriggerRebaseline,
  onTriggerRedFlag,
  liveSync,
  onNavigate,
  onOpenPacket,
  onOpenTwinCategory,
  focusAlertHistory = false,
  onConsumeFocusAlertHistory,
}) => {
  // Initial state is 4-astronaut Mission Health Command grid (null). Selecting a crew panel opens focused detailed view.
  const [focusedCrewId, setFocusedCrewId] = useState<string | null>(null);
  const [alertScrollTick, setAlertScrollTick] = useState(0);
  const alertHistoryRef = useRef<HTMLElement | null>(null);
  const [guideExpanded, setGuideExpanded] = useState<boolean>(false);
  const [expandedGuideItems, setExpandedGuideItems] = useState<Record<string, boolean>>({});
  const [rulesExpanded, setRulesExpanded] = useState<boolean>(false);
  const [expandedRuleGroups, setExpandedRuleGroups] = useState<Record<RuleGroupId, boolean>>({
    physiological_manual: false,
    crew_pair: false,
    behavioral: false,
  });
  const [expandedRuleIds, setExpandedRuleIds] = useState<Record<string, boolean>>({});
  const [technicalNotesExpanded, setTechnicalNotesExpanded] = useState<boolean>(false);
  const [selectedMetric, setSelectedMetric] = useState<TwinMetricKey>('resting_hr');
  const [focusView, setFocusView] = useState<TwinFocusView>('overall');
  const [visualizationMode, setVisualizationMode] = useState<'mission' | 'anatomy'>('mission');
  const [visorOpen, setVisorOpen] = useState<boolean>(true);
  const [force2D, setForce2D] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [crewCardWebglError, setCrewCardWebglError] = useState<string | null>(null);
  const [resetCameraSignal, setResetCameraSignal] = useState<number>(0);
  const [timelinePlaying, setTimelinePlaying] = useState<boolean>(false);

  const reducedMotion = useReducedMotion();
  const rbacLocked = userRole === 'CREW_MEMBER';

  const currentDayRef = useRef<number>(currentDay);
  currentDayRef.current = currentDay;
  const onChangeDayRef = useRef(onChangeDay);
  onChangeDayRef.current = onChangeDay;

  useEffect(() => {
    if (liveSync.simStatus === 'RUNNING' && timelinePlaying) {
      setTimelinePlaying(false);
    }
  }, [liveSync.simStatus, timelinePlaying]);

  useEffect(() => {
    if (!timelinePlaying) return;
    const timer = window.setInterval(() => {
      const prev = currentDayRef.current;
      const next = prev >= maxDay ? 1 : prev + 1;
      currentDayRef.current = next;
      onChangeDayRef.current(next);
    }, 950);
    return () => window.clearInterval(timer);
  }, [timelinePlaying, maxDay]);

  const snapshot = useMemo(
    () =>
      buildTwinTelemetrySnapshot({
        profile,
        currentDay,
        dailyList,
        currentEval,
        baselines,
        exercise,
        bone,
        immune,
        radiation,
        behavioralDay,
        alerts,
      }),
    [
      profile,
      currentDay,
      dailyList,
      currentEval,
      baselines,
      exercise,
      bone,
      immune,
      radiation,
      behavioralDay,
      alerts,
    ]
  );

  const focusedRadExposure = useMemo(
    () => evaluateRadiationExposure(radiation || [], currentDay),
    [radiation, currentDay]
  );

  const visibleAlerts = useMemo(
    () => alerts.filter((a) => a.is_red_flag || a.day_id <= currentDay).slice().reverse(),
    [alerts, currentDay]
  );

  const activeIndicator = snapshot.indicators[selectedMetric];
  const show2D = force2D || Boolean(webglError);

  const pulsedMetrics = useMemo<TwinMetricKey[] | undefined>(() => {
    const raw = pipelineMeta.lastUpdatedMetrics;
    if (!raw || raw.length === 0) return undefined;
    return raw.filter((m): m is TwinMetricKey =>
      (TWIN_METRIC_ORDER as string[]).includes(m)
    );
  }, [pipelineMeta.lastUpdatedMetrics]);

  const handleSelectMetric = (metric: TwinMetricKey, nextFocus?: TwinFocusView) => {
    setSelectedMetric(metric);
    if (nextFocus) {
      setFocusView(nextFocus);
    }
  };

  const handleResetCamera = () => {
    setFocusView('overall');
    setResetCameraSignal((n) => n + 1);
  };

  const handleFocusCrew = (crewId: string) => {
    if (rbacLocked && crewId !== profile.id) return;
    onSelectAstronaut?.(crewId);
    setFocusedCrewId(crewId);
  };

  const isFocused = focusedCrewId !== null;

  useEffect(() => {
    if (!focusAlertHistory) return;
    setFocusedCrewId(profile.id);
    setAlertScrollTick((t) => t + 1);
    onConsumeFocusAlertHistory?.();
  }, [focusAlertHistory, profile.id, onConsumeFocusAlertHistory]);

  useEffect(() => {
    if (alertScrollTick === 0 || !isFocused) return;
    const timer = window.setTimeout(() => {
      alertHistoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [alertScrollTick, isFocused]);

  // Derived active crew details for Right Panel
  const effectiveTier: TierLevel = crewTiers[profile.id] ?? currentEval?.shown_tier ?? 'None';
  const tierStyle = formatTierPill(effectiveTier);

  const selectedCrewRadiation = radiationByCrew[profile.id] || radiation;
  const selectedRadExposure = useMemo(
    () => evaluateRadiationExposure(selectedCrewRadiation, currentDay),
    [selectedCrewRadiation, currentDay]
  );

  const e4Today = alerts.find((a) => a.rule_id === 'E4');
  const bhAlertsTodayForFocused = alerts.filter(
    (a) =>
      a.day_id === currentDay &&
      (a.rule_id === 'BH_WATCH' ||
        a.rule_id === 'BH_ACT' ||
        a.rule_id === 'BH_ESCALATE' ||
        a.rule_id === 'BH_SAFETY')
  );
  const activeRuleIdsToday = new Set<string>([
    ...(currentEval?.active_rules || []).map((r) => r.rule_id),
    ...bhAlertsTodayForFocused.map((a) => a.rule_id),
  ]);
  if (e4Today) activeRuleIdsToday.add('E4');
  if (currentEval?.crew_banner_r7) activeRuleIdsToday.add('R7');

  const primaryActiveRule = currentEval?.active_rules?.[0];
  const primaryRuleId: RuleId | undefined = e4Today
    ? 'E4'
    : primaryActiveRule?.rule_id;

  const headlineText = e4Today
    ? ENGINE_CONFIG.ruleMeta.E4.message
    : primaryActiveRule
    ? primaryActiveRule.message
    : currentEval?.data_quality_warning
    ? `Low signal quality (${currentEval.scored_signal_count}/5 valid)`
    : 'All core readings within personal normal';

  const whyText = ruleFiresExplanation(primaryRuleId, currentEval?.scored_signal_count ?? 0);

  const triggeredSignalsText = useMemo(() => {
    const elevated = SCORED_SIGNAL_IDS.map((id) => {
      const sig = currentEval?.signals[id];
      const c = sig?.concern_c;
      if (c === null || c === undefined || c < 1.5) return null;
      return {
        label:
          id === 'resting_hr'
            ? 'Heart rate'
            : id === 'hrv_rmssd'
            ? 'HRV'
            : id === 'sleep_duration'
            ? 'Sleep length'
            : id === 'sleep_timing'
            ? 'Sleep timing'
            : 'Skin temp',
        c,
      };
    })
      .filter((x): x is { label: string; c: number } => x !== null)
      .sort((a, b) => b.c - a.c);

    if (elevated.length === 0) {
      return 'No scored signal above c 1.5 today';
    }
    return elevated.map((e) => `${e.label} c ${e.c.toFixed(1)}`).join(' · ');
  }, [currentEval]);

  const activeDomain = getActionDomainForRule(primaryRuleId);
  const domainSteps = useMemo(
    () => ENGINE_CONFIG.actionLibrary.filter((a) => a.category === activeDomain),
    [activeDomain]
  );
  const currentActions = useMemo(
    () => domainSteps.filter((item) => item.tier === effectiveTier),
    [domainSteps, effectiveTier]
  );

  const visibleDaily = useMemo(
    () => dailyList.filter((d) => d.day_id <= currentDay),
    [dailyList, currentDay]
  );
  const todayEx = exercise.find((e) => e.day_id === currentDay);
  const primaryEscalateAlert = visibleAlerts.find((a) => a.tier === 'Escalate');

  const baselineStatusText = useMemo(() => {
    const b = baselines.resting_hr;
    if (!b) return 'Collecting (day 1/14)';
    if (b.status === 'READY') {
      return rebaselineDay && currentDay >= rebaselineDay
        ? `Old anchor kept (rebaselining from day ${rebaselineDay})`
        : 'Baseline ready (frozen at day 14)';
    }
    if (b.status === 'COLLECTING') {
      return `Collecting (day ${b.collecting_day ?? currentDay}/14)`;
    }
    return b.status.replace(/_/g, ' ');
  }, [baselines, rebaselineDay, currentDay]);

  const showRebaselineBtn = false;

  const twinStageNode = (
    <section
      aria-label="Astronaut Digital Twin"
      className={`relative rounded-xl border border-slate-800/85 bg-[#070B14] overflow-hidden flex flex-col ${
        isFocused ? 'min-h-[420px] lg:min-h-[490px]' : 'min-h-[380px] sm:min-h-[430px]'
      }`}
    >
      {/* Deep space halo spotlight behind twin */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 44%, rgba(28, 72, 130, 0.36) 0%, rgba(12, 24, 48, 0.18) 44%, rgba(7, 11, 20, 0) 74%)',
        }}
        aria-hidden="true"
      />

      {/* Top Floating Controls */}
      <div className="relative z-10 p-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2">
          <JellySegmentedControl
            ariaLabel="Digital Twin Suit Mode"
            size="xs"
            value={visualizationMode}
            onChange={setVisualizationMode}
            options={[
              { id: 'mission', label: 'EVA Suit' },
              { id: 'anatomy', label: 'Cabin' },
            ]}
          />
          {visualizationMode === 'mission' && (
            <button
              type="button"
              onClick={() => setVisorOpen((v) => !v)}
              className="twin-stage-btn px-2.5 py-1 rounded-md border border-slate-700/75 bg-[#0A101D]/85 text-[11px] font-medium text-slate-300 hover:text-white whitespace-nowrap min-h-[36px] md:min-h-0"
            >
              {visorOpen ? 'Visor Clear' : 'Visor Tinted'}
            </button>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleResetCamera}
            className="twin-stage-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-800 bg-[#0A101D]/85 text-[11px] font-medium text-slate-300 hover:text-white whitespace-nowrap min-h-[36px] md:min-h-0"
            title="Reset 3D camera"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (webglError) setWebglError(null);
              setForce2D((v) => !v);
            }}
            className="twin-stage-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-800 bg-[#0A101D]/85 text-[11px] font-mono text-slate-300 hover:text-white whitespace-nowrap min-h-[36px] md:min-h-0"
            title="Switch 3D / 2D view"
          >
            <Layers className="w-3 h-3" />
            <span>{show2D ? '3D' : '2D'}</span>
          </button>
        </div>
      </div>

      {/* Interactive 3D / 2D Canvas */}
      <div className={`relative flex-1 ${isFocused ? 'min-h-[340px]' : 'min-h-[310px]'}`}>
        {show2D ? (
          <div className="w-full h-full flex items-center justify-center p-4">
            <div className="w-full max-w-lg">
              <TwinSchematic2D
                snapshot={snapshot}
                selectedMetric={selectedMetric}
                focusView={focusView}
                simpleMode={false}
                onSelectMetric={(m) => handleSelectMetric(m)}
                fallbackReason={webglError}
              />
            </div>
          </div>
        ) : (
          <OverviewWebGLErrorBoundary
            onError={(msg) => setWebglError(msg)}
            fallback={
              <div className="w-full h-full flex items-center justify-center p-4">
                <div className="w-full max-w-lg">
                  <TwinSchematic2D
                    snapshot={snapshot}
                    selectedMetric={selectedMetric}
                    focusView={focusView}
                    simpleMode={false}
                    onSelectMetric={(m) => handleSelectMetric(m)}
                    fallbackReason="WebGL context unavailable — schematic fallback active."
                  />
                </div>
              </div>
            }
          >
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center">
                  <MinimalOrbitalLoader label="Loading 3D Twin…" size="sm" />
                </div>
              }
            >
              <LazyAstronautTwinCanvas
                snapshot={snapshot}
                selectedMetric={selectedMetric}
                focusView={focusView}
                visualizationMode={visualizationMode}
                visorOpen={visorOpen}
                simpleMode={false}
                showMarkers={true}
                safeInsets={{ left: 20, right: 20, top: 12, bottom: 32 }}
                variant="hero"
                resetCameraSignal={resetCameraSignal}
                pulsedMetrics={pulsedMetrics}
                pulseTimestamp={pipelineMeta.lastSyncAt || pipelineMeta.latestMeasurementTimestamp}
                onSelectMetric={(m) => handleSelectMetric(m)}
                onWebGLUnavailable={(reason) => setWebglError(reason || 'WebGL unavailable')}
              />
            </Suspense>
          </OverviewWebGLErrorBoundary>
        )}
      </div>

      {/* Bottom Legend & Identity Strip */}
      <div className="relative z-10 px-4 py-2.5 border-t border-slate-800/70 bg-[#070B14]/92 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-slate-400">
          <span className="font-semibold text-slate-200">{profile.name}</span>
          <span className="font-mono text-[10px] text-slate-400">{getCrewNumberLabel(profile.id)}</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-400 inline-block" />
            <span>normal</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
            <span>c ≥ 1.5</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-400 inline-block" />
            <span>c ≥ 2</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-slate-500 inline-block" />
            <span>no score</span>
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-slate-400 hidden sm:inline">
            {activeIndicator.label}: {activeIndicator.latestDisplay} {activeIndicator.unit}
          </span>
          {onOpenTwinCategory && (
            <button
              type="button"
              onClick={() => onOpenTwinCategory(twinCategoryForMetric(selectedMetric))}
              className="inline-flex items-center gap-1 font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              <span>Inspect Twin</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      <div className="px-4 py-2.5 border-t border-slate-800/75 bg-[#080C15] flex items-center justify-between text-sm">
        <span className="inline-flex items-center gap-2 text-slate-300">
          <span className="text-sky-300" aria-hidden="true">☢</span>
          <span>Radiation dose so far</span>
        </span>
        <span className="font-mono font-semibold text-slate-100">
          {focusedRadExposure.cumulativeMsv.toFixed(1)} mSv <span className="text-slate-400 font-normal">(approx.)</span>
        </span>
      </div>
    </section>
  );

  const crewRuleEvaluationRows = useMemo(() => {
    const crewRoster = profiles.length > 0 ? profiles : [profile];
    return ALL_RULES_CATALOG.map((rule) => {
      const triggeredCrew: string[] = [];
      const insufficientCrew: string[] = [];
      const notTriggeredCrew: string[] = [];

      for (const prof of crewRoster) {
        const crewEvalRes = evaluationsByCrew[prof.id];
        const dayEv = crewEvalRes?.daily.find((d) => d.day_id === currentDay);
        const status = evaluateRuleStatusForCrew({
          ruleId: rule.id,
          crewId: prof.id,
          currentDay,
          dayEval: dayEv,
          baselines: crewEvalRes?.baselines,
          bhEval: behavioralByCrew[prof.id],
          redFlagAlerts,
          inputMode,
        });
        if (status === 'Triggered') triggeredCrew.push(prof.name);
        else if (status === 'Insufficient data') insufficientCrew.push(prof.name);
        else notTriggeredCrew.push(prof.name);
      }

      return {
        rule,
        triggeredCrew,
        insufficientCrew,
        notTriggeredCrew,
        isActiveToday: triggeredCrew.length > 0,
      };
    });
  }, [profiles, profile, evaluationsByCrew, behavioralByCrew, redFlagAlerts, currentDay, inputMode]);

  const activeRuleCountToday = useMemo(
    () => crewRuleEvaluationRows.filter((row) => row.isActiveToday).length,
    [crewRuleEvaluationRows]
  );

  return (
    <div className="w-full flex-1 flex flex-col justify-between bg-[#060911]">
      <div className="max-w-[1440px] w-full mx-auto flex-1 px-2 md:px-4 pt-3 md:pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-5 flex flex-col gap-4">
        {/* Top Context Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/75 pb-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
            <AnimatePresence mode="wait" initial={false}>
              {isFocused ? (
                <motion.div
                  key={`header-focused-${profile.id}`}
                  initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={
                    reducedMotion
                      ? { duration: 0.01 }
                      : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }
                  }
                  className="flex flex-wrap items-center gap-3 min-w-0"
                >
                  <button
                    type="button"
                    onClick={() => setFocusedCrewId(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/80 bg-[#0B101B] hover:border-sky-400/50 text-xs font-medium text-slate-200 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5 text-sky-300" />
                    <span>Back to Crew Overview</span>
                  </button>
                  <div className="min-w-0 flex flex-wrap items-center gap-2.5">
                    <h1 className="font-display text-lg md:text-xl font-semibold text-slate-100 truncate">
                      {profile.name}
                    </h1>
                    <span className="font-mono text-[11px] text-slate-400">
                      {getCrewNumberLabel(profile.id)}
                    </span>
                    <span className="font-mono text-xs text-sky-300/90">{profile.callsign}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded border text-xs font-bold tracking-wide ${tierStyle.pillCls}`}
                    >
                      {tierStyle.label}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700/80 bg-[#0B101B] text-xs font-mono text-slate-200 cursor-default select-none">
                      <span className="text-sky-400 text-[11px] leading-none" aria-hidden="true">
                        ☢
                      </span>
                      <span>
                        Dose (approx.): {selectedRadExposure.cumulativeMsv.toFixed(1)} mSv
                      </span>
                    </span>
                    <span className="text-xs font-mono text-slate-400">
                      {baselineStatusText}
                    </span>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="header-overview"
                  initial={reducedMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={
                    reducedMotion
                      ? { duration: 0.01 }
                      : { duration: 0.16, ease: [0.16, 1, 0.3, 1] }
                  }
                >
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h1 className="font-display text-xl md:text-2xl font-bold tracking-tight text-slate-100">
                      CREW HEALTH OVERVIEW
                    </h1>
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                      <span className="text-sky-300">
                        Day {currentDay}/{maxDay} · Earth UTC
                      </span>
                    </div>
                  </div>
                  <p className="text-[13px] font-normal text-slate-300/85 mt-0.5">
                    Real-time crew health monitoring and mission physiological overview.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Rebaseline Trigger if Scenario D */}
          <div className="flex flex-wrap items-center gap-2">
            {showRebaselineBtn && (
              <button
                type="button"
                onClick={onTriggerRebaseline}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-sky-400/45 bg-sky-500/15 hover:bg-sky-500/25 text-xs font-medium text-sky-200"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Approve Medical Rebaseline (14d)</span>
              </button>
            )}
          </div>
        </div>

        {/* Cross-Crew Rule R7 Banner at top of Crew Overview */}
        {(() => {
          const r7Crew = profiles.filter((p) =>
            evaluationsByCrew[p.id]?.daily.find((d) => d.day_id === currentDay)?.crew_banner_r7
          );
          if (r7Crew.length === 0 && !currentEval?.crew_banner_r7) return null;
          return (
            <div
              role="alert"
              className="rounded-xl border border-orange-500/45 bg-orange-500/12 px-4 py-3 text-xs md:text-sm text-orange-100 flex items-start gap-2.5 shadow-[0_8px_24px_-16px_rgba(249,115,22,0.45)]"
            >
              <Users className="w-4 h-4 text-orange-300 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-orange-100">
                  2 crew members showing similar changes. Possible shared cause. Check the crew environment.
                </div>
                <div className="text-xs text-orange-200/85 font-mono">
                  Rule R7 active on Day {currentDay}
                  {r7Crew.length > 0
                    ? ` · ${r7Crew.map((p) => `${p.name} (${getCrewNumberLabel(p.id)})`).join(', ')}`
                    : ''}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Smooth Animated Stage Switch: Main Crew Overview <-> Left Twin + Right Detail View */}
        <AnimatePresence mode="wait" initial={false}>
          {isFocused ? (
            <motion.div
              key="overview-focused-stage"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0 }}
              transition={
                reducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }
              }
            >
              <div className="flex flex-col lg:flex-row items-start gap-5">
                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, x: 40 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reducedMotion ? undefined : { opacity: 0, x: 24 }}
                  transition={
                    reducedMotion
                      ? { duration: 0.01 }
                      : { duration: 0.34, ease: [0.16, 1, 0.3, 1] }
                  }
                  className="w-full lg:w-[42%] lg:sticky lg:top-[4.5rem] shrink-0"
                >
                  {twinStageNode}
                </motion.div>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.aside
                    key={`detail-${profile.id}`}
                    aria-label={`${profile.name} Detailed Health Overview`}
                    initial={reducedMotion ? false : { opacity: 0, x: 26 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, x: 18 }}
                    transition={
                      reducedMotion
                        ? { duration: 0.01 }
                        : { duration: 0.32, ease: [0.16, 1, 0.3, 1] }
                    }
                    className="w-full lg:w-[58%] flex flex-col gap-4 min-w-0"
                  >
                  {/* 1. Status Summary + "What to do now" Card */}
                  <section
                    className={`rounded-xl border border-slate-800/85 border-l-4 ${tierStyle.borderLeft} bg-[#080C15] p-4 md:p-5 space-y-4`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-bold tracking-wide ${tierStyle.pillCls}`}
                        >
                          {tierStyle.label}
                        </span>
                        <span className="font-mono text-xs text-slate-300">
                          {primaryRuleId ? `${primaryRuleId} · Day ${currentDay}` : `Day ${currentDay}`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {primaryEscalateAlert && (
                          <button
                            type="button"
                            onClick={() => onOpenPacket(primaryEscalateAlert)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-red-600 hover:bg-red-500 text-xs font-semibold text-white"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>CMO Escalation Packet</span>
                          </button>
                        )}
                        {onTriggerRedFlag && effectiveTier !== 'Escalate' && (
                          <button
                            type="button"
                            onClick={onTriggerRedFlag}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-red-600 bg-red-600 hover:bg-red-700 text-[11px] font-medium text-white"
                          >
                            Red-Flag (E4)
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-lg md:text-xl font-semibold text-slate-100">
                        {headlineText}
                      </h2>
                      <dl className="space-y-1 text-xs md:text-[13px] text-slate-300">
                        <div className="flex flex-wrap gap-1.5">
                          <dt className="text-slate-400">Why:</dt>
                          <dd className="text-slate-200">{whyText}</dd>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <dt className="font-semibold text-slate-200">Triggered by:</dt>
                          <dd className="font-mono text-slate-200">{triggeredSignalsText}</dd>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <dt className="font-semibold text-slate-200">Rules active:</dt>
                          <dd className="font-mono text-slate-200">
                            {activeRuleIdsToday.size > 0
                              ? Array.from(activeRuleIdsToday).join(', ')
                              : 'None'}
                          </dd>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <dt className="font-semibold text-slate-200">Data quality &amp; confidence:</dt>
                          <dd className="font-mono tabular-nums text-slate-300">
                            {currentEval?.overall_confidence ?? 'High'} confidence ·{' '}
                            {currentEval?.scored_signal_count ?? 0} of 5 signals valid today
                            {pipelineMeta.isStale ? ' · Stale feed' : ''}
                            {currentEval?.data_quality_warning ? ' (<3 signals: Act/E1 paused)' : ''}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {currentEval?.crew_banner_r7 && (
                      <div className="rounded-lg border border-orange-500/35 bg-orange-500/10 px-3.5 py-2.5 text-xs text-orange-200 flex items-center gap-2">
                        <Users className="w-4 h-4 text-orange-300 shrink-0" />
                        <span>
                          <strong className="font-semibold">Rule R7:</strong> 2 crew members showing similar changes. Possible shared cause. Check the crew environment.
                        </span>
                      </div>
                    )}

                    {/* Distinct "What to do now" Section */}
                    <div className="rounded-lg border border-slate-800/90 bg-[#0C1220] p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-slate-100">What to do now</h3>

                      {effectiveTier === 'None' ? (
                        <p className="text-xs md:text-[13px] text-slate-300 leading-relaxed">
                          All signals in this area are within your normal. No action needed.
                        </p>
                      ) : (
                        <div
                          className={`rounded-lg border p-3.5 space-y-2 ${
                            effectiveTier === 'Escalate'
                              ? 'bg-red-500/12 border-red-400/50'
                              : effectiveTier === 'Act'
                              ? 'bg-orange-500/12 border-orange-400/50'
                              : 'bg-yellow-500/12 border-yellow-400/50'
                          }`}
                        >
                          <div
                            className={`font-display text-lg font-bold tracking-wider uppercase ${
                              effectiveTier === 'Escalate'
                                ? 'text-red-400'
                                : effectiveTier === 'Act'
                                ? 'text-orange-400'
                                : 'text-yellow-300'
                            }`}
                          >
                            {effectiveTier === 'Escalate'
                              ? 'ESCALATE'
                              : effectiveTier === 'Act'
                              ? 'ACT'
                              : 'WATCH'}
                          </div>

                          {currentActions.length > 0 ? (
                            <div className="space-y-1.5">
                              {currentActions.map((item, idx) => (
                                <p key={idx} className="text-xs md:text-[13px] text-slate-100 leading-relaxed">
                                  {item.action}
                                </p>
                              ))}
                            </div>
                          ) : effectiveTier === 'Escalate' ? (
                            <p className="text-xs md:text-[13px] text-slate-100 leading-relaxed">
                              {e4Today ? ENGINE_CONFIG.ruleMeta.E4.action : ENGINE_CONFIG.ruleMeta.E1.action}
                            </p>
                          ) : (
                            <p className="text-xs md:text-[13px] text-slate-100 leading-relaxed">
                              Keep an eye on this area. No specific action for it yet.
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Standardized deviations (c) represent differences relative to {profile.name}&apos;s own baseline reference, not a medical diagnosis. Mission medical procedures always take precedence.
                    </p>
                  </section>

                  {/* 2. All Signals with Graphs & Explicit Baselines */}
                  <section className="rounded-xl border border-slate-800/85 bg-[#080C15] p-4 md:p-5 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">Signals</h3>
                      <p className="text-xs text-slate-400">
                        Line = daily reading. Shaded band = this astronaut&apos;s normal. Dot = today (Day {currentDay}).
                      </p>
                    </div>

                    <div className="divide-y divide-slate-800/75">
                      {SCORED_SIGNAL_IDS.map((metricId) => {
                        const spec = ENGINE_CONFIG.metrics[metricId];
                        const sig = currentEval?.signals[metricId];
                        const base = baselines[metricId];
                        const val = sig?.raw_value;
                        const diff = sig?.raw_diff;
                        const cVal = sig?.concern_c;

                        const valStr =
                          val !== null && val !== undefined && sig?.quality.eligible
                            ? metricId === 'sleep_timing'
                              ? `${val >= 0 ? '+' : ''}${val.toFixed(0)} ${spec.unit}`
                              : `${val.toFixed(spec.precision)} ${spec.unit}`
                            : 'MISSING';

                        const baseNumStr =
                          base?.raw_median_display !== null && base?.raw_median_display !== undefined
                            ? metricId === 'sleep_timing'
                              ? `${base.raw_median_display >= 0 ? '+' : ''}${base.raw_median_display.toFixed(0)} ${spec.unit}`
                              : `${base.raw_median_display.toFixed(spec.precision)} ${spec.unit}`
                            : base?.status === 'COLLECTING'
                            ? `Collecting (${base.collecting_day ?? currentDay}/14)`
                            : base?.status || 'Unavailable';

                        const varianceStr =
                          diff !== null &&
                          diff !== undefined &&
                          base?.raw_median_display !== null &&
                          base?.raw_median_display !== undefined
                            ? `${diff >= 0 ? '+' : ''}${
                                metricId === 'sleep_timing' ? diff.toFixed(0) : diff.toFixed(spec.precision)
                              } ${spec.unit} vs ${baseNumStr} base`
                            : `Base ${baseNumStr}`;

                        const concernColor =
                          cVal === null || cVal === undefined
                            ? 'text-slate-500'
                            : cVal >= 2.0
                            ? 'text-red-300'
                            : cVal >= 1.5
                            ? 'text-amber-300'
                            : 'text-slate-400';

                        return (
                          <div
                            key={metricId}
                            className="py-3 first:pt-1 last:pb-1 grid grid-cols-1 md:grid-cols-[220px_1fr] gap-3 items-center"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="inline-flex items-center gap-1 text-xs font-medium text-slate-300">
                                <span>{spec.label}</span>
                                <TermInfoTooltip
                                  term={spec.label}
                                  description={SIGNAL_PLAIN_ENGLISH_TOOLTIPS[metricId]}
                                />
                              </div>
                              <div className="font-mono tabular-nums text-lg font-semibold text-slate-100 leading-tight">
                                {valStr}
                              </div>
                              <div className="font-mono tabular-nums text-[11px] text-slate-400">
                                {varianceStr}
                              </div>
                              <div className={`font-mono tabular-nums text-xs font-medium ${concernColor}`}>
                                Score vs. normal: {cVal !== null && cVal !== undefined ? cVal.toFixed(1) : 'None'}
                                {sig?.no_score_reason ? ` · ${sig.no_score_reason}` : ''}
                              </div>
                            </div>

                            <div className="min-w-0">
                              <TelemetryChart
                                metricId={metricId}
                                daily={visibleDaily}
                                baseline={base}
                                earthStats={earthStats[metricId]}
                                showEarthBand={false}
                                showRolling28d={false}
                                selectedDay={currentDay}
                                onSelectDay={onChangeDay}
                                height={116}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Exercise: logged only context */}
                    <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400">
                        <strong className="text-slate-200 font-medium">Exercise:</strong>{' '}
                        <span className="font-mono text-slate-300">logged only</span> (tracked for context, never triggers physiological alerts)
                      </span>
                      <span className="font-mono tabular-nums text-slate-300">
                        {todayEx
                          ? `${todayEx.aerobic_min + todayEx.resistance_min} min (${todayEx.equipment} · ${todayEx.adherence_status})`
                          : `No Day ${currentDay} session`}
                      </span>
                    </div>
                  </section>

                  {/* 2B. Relevant Health Categories Quick Links */}
                  <section className="rounded-xl border border-slate-800/85 bg-[#080C15] p-4 md:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100">
                          Relevant Health Categories
                        </h3>
                        <p className="text-xs text-slate-400">
                          Open a Crew Health Systems domain for {profile.name} ({profile.callsign})
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('replay')}
                        className="text-xs font-mono text-sky-300 hover:text-sky-200"
                      >
                        Mission History ({currentDay}d) →
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                      {[
                        {
                          label: 'Cardiovascular',
                          detail: `${
                            snapshot.indicators.resting_hr.latestDisplay === 'Unavailable'
                              ? 'HR Unavailable'
                              : `HR ${snapshot.indicators.resting_hr.latestDisplay} bpm`
                          } · ${
                            snapshot.indicators.hrv_rmssd.latestDisplay === 'Unavailable'
                              ? 'HRV Unavailable'
                              : `HRV ${snapshot.indicators.hrv_rmssd.latestDisplay} ms`
                          }`,
                          status:
                            snapshot.indicators.resting_hr.status === 'elevated' ||
                            snapshot.indicators.hrv_rmssd.status === 'elevated'
                              ? 'elevated'
                              : snapshot.indicators.resting_hr.status === 'watch' ||
                                snapshot.indicators.hrv_rmssd.status === 'watch'
                              ? 'watch'
                              : 'nominal',
                          onClick: () => onNavigate('health', { healthTab: 'cardiovascular' }),
                        },
                        {
                          label: 'Sleep & Circadian',
                          detail: `${
                            snapshot.indicators.sleep_duration.latestDisplay === 'Unavailable'
                              ? 'Sleep Unavailable'
                              : `${snapshot.indicators.sleep_duration.latestDisplay} h`
                          } · ${
                            snapshot.indicators.sleep_timing.latestDisplay === 'Unavailable'
                              ? 'Shift Unavailable'
                              : `shift ${snapshot.indicators.sleep_timing.latestDisplay} min`
                          }`,
                          status:
                            snapshot.indicators.sleep_duration.status === 'elevated' ||
                            snapshot.indicators.sleep_timing.status === 'elevated'
                              ? 'elevated'
                              : snapshot.indicators.sleep_duration.status === 'watch' ||
                                snapshot.indicators.sleep_timing.status === 'watch'
                              ? 'watch'
                              : 'nominal',
                          onClick: () => onNavigate('health', { healthTab: 'sleep' }),
                        },
                        {
                          label: 'Bone & Musculoskeletal',
                          detail: `${
                            bone.filter((b) => b.day_id <= currentDay).slice(-1)[0]
                              ? `${bone.filter((b) => b.day_id <= currentDay).slice(-1)[0].region} ${
                                  bone.filter((b) => b.day_id <= currentDay).slice(-1)[0].discomfort_score
                                }/10`
                              : 'No discomfort log'
                          } · ${
                            todayEx ? `${todayEx.aerobic_min + todayEx.resistance_min}m ${todayEx.equipment}` : 'no exercise today'
                          }`,
                          status: snapshot.indicators.activity.status,
                          onClick: () =>
                            onNavigate('health', { healthTab: 'other', otherSubTab: 'bone' }),
                        },
                        {
                          label: 'Immune & Wellness',
                          detail: `${
                            snapshot.indicators.skin_temp_dev.latestDisplay === 'Unavailable'
                              ? 'Temp (suppl.) Unavailable'
                              : `Temp (suppl.) ${snapshot.indicators.skin_temp_dev.latestDisplay}°C`
                          } · ${
                            immune.filter((im) => im.day_id <= currentDay).slice(-1)[0]?.severity ?? 'Nominal'
                          }${
                            behavioralDay && behavioralDay.mood !== null
                              ? ` · Mood ${behavioralDay.mood}/5`
                              : ''
                          }`,
                          status: snapshot.indicators.skin_temp_dev.status,
                          onClick: () =>
                            onNavigate('health', { healthTab: 'other', otherSubTab: 'immune' }),
                        },
                      ].map((cat) => {
                        const dotCls =
                          cat.status === 'elevated'
                            ? 'bg-red-400'
                            : cat.status === 'watch'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400';
                        return (
                          <button
                            key={cat.label}
                            type="button"
                            onClick={cat.onClick}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0B101B] hover:border-sky-400/45 px-3 py-2 text-left transition-colors group"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 font-medium text-slate-200 group-hover:text-sky-200 truncate">
                                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`} />
                                <span className="truncate">{cat.label}</span>
                              </div>
                              <div className="font-mono tabular-nums text-[11px] text-slate-400 truncate mt-0.5">
                                {cat.detail}
                              </div>
                            </div>
                            <ArrowRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-sky-300 shrink-0" />
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  {/* 3. Alert History for this Crew Member */}
                  <section
                    id="overview-alert-history"
                    ref={alertHistoryRef}
                    className="rounded-xl border border-slate-800/85 bg-[#080C15] p-4 md:p-5 space-y-3 scroll-mt-20"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-100">Alert history</h3>
                    </div>

                    {visibleAlerts.length === 0 ? (
                      <div className="text-xs text-slate-400 flex items-center gap-2 py-1">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>No Watch, Act, or Escalate alerts recorded through Day {currentDay}.</span>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                        {visibleAlerts.map((al) => {
                          const alStyle = formatTierPill(al.tier);
                          return (
                            <div
                              key={al.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#0B101B] px-3 py-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                                <span className="font-mono text-slate-300 font-medium shrink-0">
                                  Day {al.day_id}
                                </span>
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-wide shrink-0 ${alStyle.pillCls}`}
                                >
                                  {alStyle.label}
                                </span>
                                <span className="text-slate-200 truncate">
                                  <strong className="font-mono">{al.rule_id}</strong>: {al.observed_change}
                                </span>
                              </div>
                              {al.tier === 'Escalate' && (
                                <button
                                  type="button"
                                  onClick={() => onOpenPacket(al)}
                                  className="px-2.5 py-1 rounded bg-red-600/20 hover:bg-red-600/35 border border-red-500/40 text-[11px] font-medium text-red-200 shrink-0"
                                >
                                  CMO Packet
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* 4. Rules Reference & Active Today Table */}
                  <section className="rounded-xl border border-slate-800/85 bg-[#080C15] p-4 md:p-5 space-y-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        Mission Rules &amp; Protocols for {profile.name}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        All {ALL_RULES_CATALOG.length} existing rules evaluated on Day {currentDay}. c = standardized personal deviation (higher is further from baseline).
                      </p>
                    </div>

                    <div className="overflow-x-auto border border-slate-800/80 rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#0B101B] text-slate-400 border-b border-slate-800/80">
                          <tr>
                            <th className="py-2 px-3 font-medium">Rule ID</th>
                            <th className="py-2 px-3 font-medium">Rule Name &amp; Trigger Condition</th>
                            <th className="py-2 px-3 font-medium">Level</th>
                            <th className="py-2 px-3 text-right font-medium">Status (Day {currentDay})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {ALL_RULES_CATALOG.map((rule) => {
                            const status = evaluateRuleStatusForCrew({
                              ruleId: rule.id,
                              crewId: profile.id,
                              currentDay,
                              dayEval: currentEval,
                              baselines,
                              bhEval: behavioralByCrew[profile.id],
                              redFlagAlerts,
                              inputMode,
                            });
                            const active = status === 'Triggered' || activeRuleIdsToday.has(rule.id);
                            const badgeCls =
                              rule.alertLevel === 'Watch'
                                ? 'bg-amber-400 text-slate-950'
                                : rule.alertLevel === 'Act'
                                ? 'bg-orange-500 text-slate-950'
                                : 'bg-red-500 text-white';
                            return (
                              <tr
                                key={rule.id}
                                className={
                                  active
                                    ? 'bg-sky-500/12 text-slate-100'
                                    : 'text-slate-300 hover:bg-slate-800/20'
                                }
                              >
                                <td className="py-2 px-3 font-mono font-semibold text-slate-100 whitespace-nowrap align-top">
                                  {rule.id}
                                </td>
                                <td className="py-2 px-3 leading-snug">
                                  <div className="font-medium text-slate-100">{rule.ruleName}</div>
                                  <div className="text-[11px] text-slate-400 mt-0.5">{rule.triggerCondition}</div>
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap align-top">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase ${badgeCls}`}
                                  >
                                    {rule.alertLevel}
                                  </span>
                                  {rule.levelNote && (
                                    <div className="text-[10px] font-mono text-slate-400 mt-1">
                                      {rule.levelNote}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-mono whitespace-nowrap align-top">
                                  {active ? (
                                    <span className="text-sky-300 font-bold">Active today · Triggered</span>
                                  ) : status === 'Insufficient data' ? (
                                    <span className="text-amber-300/90">Inactive · Insufficient data</span>
                                  ) : (
                                    <span className="text-slate-400">Inactive · Not triggered</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  </motion.aside>
                </AnimatePresence>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="overview-crew-grid-stage"
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
              transition={
                reducedMotion
                  ? { duration: 0.01 }
                  : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }
              }
              className="space-y-4"
            >
              <section aria-label="Crew Physiological Overview" className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 items-stretch">
                {profiles.map((prof) => {
                  const crewEvalRes = evaluationsByCrew[prof.id];
                  const dayEv = crewEvalRes?.daily.find((d) => d.day_id === currentDay);
                  const crewBases = crewEvalRes?.baselines;
                  const crewExercises =
                    exerciseByCrew[prof.id] || (prof.id === profile.id ? exercise : []);
                  const crewTodayEx = crewExercises.find((e) => e.day_id === currentDay);
                  const crewRadiation =
                    radiationByCrew[prof.id] || (prof.id === profile.id ? radiation : []);
                  const crewRadExposure = evaluateRadiationExposure(crewRadiation, currentDay);
                  const hasRedFlagToday = redFlagAlerts.some(
                    (f) =>
                      f.astronaut_id === prof.id &&
                      (!f.context_mode || f.context_mode === inputMode)
                  );
                  const tier: TierLevel = hasRedFlagToday
                    ? 'Escalate'
                    : crewTiers[prof.id] ?? dayEv?.shown_tier ?? 'None';
                  const statusInfo = tierStatusIndicator(tier);
                  const cardTwinStatus = tierToTwinStatus(tier);
                  const isLockedOther = rbacLocked && prof.id !== profile.id;
                  const isSelectedProfile = prof.id === profile.id;
                  const use2DFallback = show2D || Boolean(crewCardWebglError);

                  const baselineLabel = formatBaselineReadinessLabel(
                    crewBases?.resting_hr,
                    currentDay
                  );
                  const scoredCount = dayEv?.scored_signal_count ?? 0;

                  const hrRead = formatCoreSignalReading(dayEv, 'resting_hr');
                  const hrvRead = formatCoreSignalReading(dayEv, 'hrv_rmssd');
                  const sleepDurRead = formatCoreSignalReading(dayEv, 'sleep_duration');
                  const sleepTimeRead = formatCoreSignalReading(dayEv, 'sleep_timing');
                  const skinTempRead = formatCoreSignalReading(dayEv, 'skin_temp_dev');

                  const exerciseText = crewTodayEx
                    ? `${crewTodayEx.aerobic_min + crewTodayEx.resistance_min} min · ${crewTodayEx.equipment}`
                    : 'Unavailable';

                  const changedSignalIds = Array.from(
                    new Set<MetricId>([
                      ...(dayEv?.active_rules || []).flatMap((r) => r.triggering_signals || []),
                      ...SCORED_SIGNAL_IDS.filter((id) => {
                        const c = dayEv?.signals[id]?.concern_c;
                        return c !== null && c !== undefined && c >= 1.5;
                      }),
                    ])
                  );

                  const isNonNominalTier = tier !== 'None';

                  const fallbackSnapshot = use2DFallback
                    ? buildTwinTelemetrySnapshot({
                        profile: prof,
                        currentDay,
                        dailyList: crewEvalRes?.daily || [],
                        currentEval: dayEv,
                        baselines: crewBases || baselines,
                        exercise: crewExercises,
                        alerts: crewEvalRes?.alerts || [],
                      })
                    : null;

                  const measurementRows: Array<{
                    metricKey?: MetricId;
                    label: string;
                    value: string;
                    isMissing: boolean;
                    concernC: number | null;
                    tooltip: { term: string; description: string };
                    isAredExercise?: boolean;
                  }> = [
                    {
                      metricKey: 'resting_hr',
                      label: 'Resting Heart Rate',
                      value: hrRead.valueText,
                      isMissing: hrRead.isMissing,
                      concernC: hrRead.concernC,
                      tooltip: {
                        term: 'Resting Heart Rate',
                        description: SIGNAL_PLAIN_ENGLISH_TOOLTIPS.resting_hr,
                      },
                    },
                    {
                      metricKey: 'hrv_rmssd',
                      label: 'HRV (RMSSD)',
                      value: hrvRead.valueText,
                      isMissing: hrvRead.isMissing,
                      concernC: hrvRead.concernC,
                      tooltip: {
                        term: 'HRV (RMSSD)',
                        description: SIGNAL_PLAIN_ENGLISH_TOOLTIPS.hrv_rmssd,
                      },
                    },
                    {
                      metricKey: 'sleep_duration',
                      label: 'Sleep Duration',
                      value: sleepDurRead.valueText,
                      isMissing: sleepDurRead.isMissing,
                      concernC: sleepDurRead.concernC,
                      tooltip: {
                        term: 'Sleep Duration',
                        description: SIGNAL_PLAIN_ENGLISH_TOOLTIPS.sleep_duration,
                      },
                    },
                    {
                      metricKey: 'sleep_timing',
                      label: 'Sleep Timing',
                      value: sleepTimeRead.valueText,
                      isMissing: sleepTimeRead.isMissing,
                      concernC: sleepTimeRead.concernC,
                      tooltip: {
                        term: 'Sleep Timing',
                        description: SIGNAL_PLAIN_ENGLISH_TOOLTIPS.sleep_timing,
                      },
                    },
                    {
                      label: 'Exercise / Activity',
                      value: exerciseText,
                      isMissing: !crewTodayEx,
                      concernC: null,
                      tooltip: {
                        term: 'Exercise / Activity',
                        description:
                          'Daily aerobic and resistance training logged for context only; never triggers physiological alerts.',
                      },
                      isAredExercise: crewTodayEx?.equipment === 'ARED',
                    },
                    {
                      metricKey: 'skin_temp_dev',
                      label: 'Skin Temp (Suppl.)',
                      value: skinTempRead.valueText,
                      isMissing: skinTempRead.isMissing,
                      concernC: skinTempRead.concernC,
                      tooltip: {
                        term: 'Skin Temperature',
                        description: SIGNAL_PLAIN_ENGLISH_TOOLTIPS.skin_temp_dev,
                      },
                    },
                  ];

                  const isBaselineReady = baselineLabel === 'Baseline Ready';
                  const baselineTooltipTitle = isBaselineReady
                    ? 'Baseline Ready'
                    : baselineLabel.startsWith('Collecting')
                    ? 'Collecting Baseline'
                    : 'Baseline Readiness';
                  const baselineTooltipDesc = isBaselineReady
                    ? '14-day personal flight reference locked from valid mission days; daily deviations and alerts compare against this personal baseline.'
                    : 'Collecting valid days 1–14 to lock this astronaut’s personal baseline; automated physiological alerts begin once 14 valid days are recorded.';

                  return (
                    <div
                      key={prof.id}
                      role={isLockedOther ? undefined : 'button'}
                      tabIndex={isLockedOther ? -1 : 0}
                      aria-disabled={isLockedOther || undefined}
                      aria-label={`${prof.name} (${prof.callsign}) — ${statusInfo.label}. Select to inspect detailed health profile.`}
                      onClick={() => {
                        if (!isLockedOther) handleFocusCrew(prof.id);
                      }}
                      onKeyDown={(e) => {
                        if (!isLockedOther && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          handleFocusCrew(prof.id);
                        }
                      }}
                      className={`group rounded-xl border bg-[#080C15] overflow-hidden flex flex-col transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                        isSelectedProfile
                          ? 'border-sky-400/55 shadow-[0_0_24px_-14px_rgba(56,189,248,0.4)]'
                          : 'border-slate-800/85 hover:border-sky-400/45 hover:bg-[#0A101D]'
                      } ${isLockedOther ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                    >
                      {/* 1. Crew Member Name & ID + 2. Prominent Health Status */}
                      <div className="px-3.5 pt-3 pb-2.5 border-b border-slate-800/75 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <h2 className="text-[15px] font-semibold leading-snug text-slate-100 group-hover:text-sky-200 transition-colors truncate">
                                {prof.name}
                              </h2>
                              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                                {getCrewNumberLabel(prof.id)}
                              </span>
                            </div>
                            <div className="font-mono text-xs text-slate-400">
                              {prof.callsign}
                            </div>
                          </div>

                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold shrink-0 ${statusInfo.badgeCls}`}
                            aria-label={`Health status: ${statusInfo.label}`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${statusInfo.dotCls}`}
                              aria-hidden="true"
                            />
                            <span>{statusInfo.label}</span>
                          </span>
                        </div>

                        {/* 3. Baseline Readiness & Signal Coverage */}
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1 font-medium text-slate-200">
                            <span>{baselineLabel}</span>
                            <TermInfoTooltip
                              term={baselineTooltipTitle}
                              description={baselineTooltipDesc}
                            />
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                              scoredCount < 3 ? 'text-amber-300 font-medium' : 'text-slate-300'
                            }`}
                          >
                            <span>{scoredCount} of 5 signals valid today</span>
                            <TermInfoTooltip
                              term="Signals Valid Today"
                              description="Count of the 5 core physiological signals passing daily quality checks; automated Act and E1 alerts pause when fewer than 3 pass."
                            />
                          </span>
                        </div>

                        {scoredCount < 3 && !hasRedFlagToday && (
                          <div className="text-[11px] font-normal text-amber-300/90">
                            Automated Act/E1 paused (&lt;3 core signals)
                          </div>
                        )}
                      </div>

                      {/* 4. Health Measurements (inline variant parameter highlighting) */}
                      <div className="px-3.5 py-2 border-b border-slate-800/75 bg-[#090E18]/65">
                        <dl className="divide-y divide-slate-800/55 text-xs">
                          {measurementRows.map((row) => {
                            const hasHighDrift =
                              row.concernC !== null && row.concernC >= 1.5;
                            const isVariantSignal =
                              Boolean(row.metricKey && changedSignalIds.includes(row.metricKey)) ||
                              hasHighDrift;
                            const isSevere =
                              (row.concernC !== null && row.concernC >= 2.0) ||
                              (isVariantSignal && tier === 'Escalate');
                            const isActVariant = isVariantSignal && !isSevere && tier === 'Act';
                            const showRowScore =
                              row.concernC !== null && (isVariantSignal || isNonNominalTier);

                            const rowHighlightCls = isVariantSignal
                              ? isSevere
                                ? 'bg-red-500/12 ring-1 ring-inset ring-red-400/40 shadow-[0_0_12px_-3px_rgba(248,113,113,0.42)]'
                                : isActVariant
                                ? 'bg-orange-500/12 ring-1 ring-inset ring-orange-400/40 shadow-[0_0_12px_-3px_rgba(251,146,60,0.38)]'
                                : 'bg-amber-500/12 ring-1 ring-inset ring-amber-400/40 shadow-[0_0_12px_-3px_rgba(251,191,36,0.35)]'
                              : '';

                            const labelHighlightCls = isVariantSignal
                              ? isSevere
                                ? 'text-red-200 font-medium'
                                : isActVariant
                                ? 'text-orange-200 font-medium'
                                : 'text-amber-200 font-medium'
                              : 'text-slate-300 font-normal';

                            const valueHighlightCls = row.isMissing
                              ? 'font-normal text-slate-500'
                              : isVariantSignal
                              ? isSevere
                                ? 'font-semibold text-red-100'
                                : isActVariant
                                ? 'font-semibold text-orange-100'
                                : 'font-semibold text-amber-100'
                              : 'font-semibold text-slate-100';

                            const driftCls = isSevere
                              ? 'text-red-200 bg-red-500/20 border-red-400/45 font-semibold'
                              : isActVariant
                              ? 'text-orange-200 bg-orange-500/20 border-orange-400/45 font-semibold'
                              : hasHighDrift || isVariantSignal
                              ? 'text-amber-200 bg-amber-500/20 border-amber-400/45 font-semibold'
                              : 'text-slate-400 bg-transparent border-transparent';

                            return (
                              <div
                                key={row.label}
                                className={`-mx-1.5 px-1.5 py-1.5 first:pt-1 last:pb-1 rounded-md flex items-center justify-between gap-2 transition-colors ${rowHighlightCls}`}
                              >
                                <dt className={`inline-flex items-center gap-1 font-sans min-w-0 ${labelHighlightCls}`}>
                                  <span className="truncate">{row.label}</span>
                                  <TermInfoTooltip
                                    term={row.tooltip.term}
                                    description={row.tooltip.description}
                                  />
                                </dt>
                                <dd className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                                  {showRowScore && row.concernC !== null && (
                                    <span
                                      className={`px-1 py-0.5 rounded border text-[10px] leading-none ${driftCls}`}
                                      title="Standardized deviation (c) vs. this astronaut's personal baseline"
                                    >
                                      c {row.concernC.toFixed(1)}
                                    </span>
                                  )}
                                  <span className={valueHighlightCls}>
                                    {row.value}
                                  </span>
                                  {row.isAredExercise && (
                                    <TermInfoTooltip
                                      term="ARED"
                                      description="Advanced Resistive Exercise Device used aboard spacecraft for resistance training and bone/muscle countermeasures."
                                    />
                                  )}
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      </div>

                      {/* 5. Large 3D Astronaut Model */}
                      <div
                        className="relative flex-1 bg-[#060910] flex flex-col justify-between"
                        onClick={use2DFallback ? undefined : (e) => e.stopPropagation()}
                      >
                        {use2DFallback && fallbackSnapshot ? (
                          <div className="h-[240px] sm:h-[256px] xl:h-[264px] flex items-center justify-center p-2">
                            <TwinSchematic2D
                              snapshot={fallbackSnapshot}
                              selectedMetric="resting_hr"
                              focusView="overall"
                              simpleMode={true}
                              onSelectMetric={() => {
                                if (!isLockedOther) handleFocusCrew(prof.id);
                              }}
                              fallbackReason={crewCardWebglError || webglError}
                            />
                          </div>
                        ) : (
                          <OverviewWebGLErrorBoundary
                            onError={(msg) => setCrewCardWebglError((prev) => prev || msg)}
                            fallback={
                              <div className="h-[240px] sm:h-[256px] xl:h-[264px] flex items-center justify-center p-2">
                                <TwinSchematic2D
                                  snapshot={
                                    fallbackSnapshot ||
                                    buildTwinTelemetrySnapshot({
                                      profile: prof,
                                      currentDay,
                                      dailyList: crewEvalRes?.daily || [],
                                      currentEval: dayEv,
                                      baselines: crewBases || baselines,
                                      exercise: crewExercises,
                                      alerts: crewEvalRes?.alerts || [],
                                    })
                                  }
                                  selectedMetric="resting_hr"
                                  focusView="overall"
                                  simpleMode={true}
                                  onSelectMetric={() => {
                                    if (!isLockedOther) handleFocusCrew(prof.id);
                                  }}
                                  fallbackReason="WebGL unavailable — 2D schematic active."
                                />
                              </div>
                            }
                          >
                            <Suspense
                              fallback={
                                <div className="h-[240px] sm:h-[256px] xl:h-[264px] flex items-center justify-center bg-[#060910]">
                                  <MinimalOrbitalLoader label="Loading 3D…" size="sm" />
                                </div>
                              }
                            >
                              <LazyCrewAstronautCardCanvas
                                astronautId={prof.id}
                                astronautName={prof.name}
                                status={cardTwinStatus}
                                isSelected={isSelectedProfile}
                                disabled={isLockedOther}
                                onSelect={() => handleFocusCrew(prof.id)}
                                onWebGLUnavailable={(reason) =>
                                  setCrewCardWebglError((prev) => prev || reason || 'WebGL unavailable')
                                }
                              />
                            </Suspense>
                          </OverviewWebGLErrorBoundary>
                        )}
                      </div>

                      {/* Radiation summary line (non-clickable) */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="px-3.5 py-1.5 border-t border-slate-800/75 bg-[#080C15] font-mono text-sm text-slate-200 cursor-default flex items-center gap-1.5"
                      >
                        <span className="text-sky-400 text-xs leading-none shrink-0" aria-hidden="true">
                          ☢
                        </span>
                        <span>
                          Radiation:{' '}
                          <strong className="font-bold text-slate-100">
                            {crewRadExposure.cumulativeMsv.toFixed(1)}
                          </strong>{' '}
                          mSv so far (approx.)
                        </span>
                      </div>

                      {/* Footer Interaction Cue */}
                      <div className="px-3.5 py-2 border-t border-slate-800/75 bg-[#080C15] group-hover:bg-[#0B111E] flex items-center justify-between text-xs font-medium text-sky-300/90 group-hover:text-sky-200 transition-colors">
                        <span>{isLockedOther ? 'Locked to your profile' : 'Inspect Crew Member'}</span>
                        {!isLockedOther && (
                          <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* HOW TO READ CREW HEALTH DATA — Collapsed by Default, 5 Independently Expandable Topics */}
            <section
              aria-labelledby="how-to-read-heading"
              className="rounded-xl border border-slate-800/85 bg-[#080C15] overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={guideExpanded}
                onClick={() => setGuideExpanded((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#0B111E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Info className="w-4 h-4 text-sky-300 shrink-0" />
                  <h2
                    id="how-to-read-heading"
                    className="font-display text-xs md:text-sm font-semibold tracking-[0.06em] uppercase text-slate-100"
                  >
                    HOW TO READ CREW HEALTH DATA
                  </h2>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                    guideExpanded ? 'rotate-180 text-sky-300' : ''
                  }`}
                />
              </button>

              {guideExpanded && (
                <div className="border-t border-slate-800/70 divide-y divide-slate-800/60">
                  {HOW_TO_READ_ITEMS.map((item) => {
                    const isOpen = Boolean(expandedGuideItems[item.id]);
                    return (
                      <div key={item.id}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedGuideItems((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }))
                          }
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#0B111E]/75 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400/60"
                        >
                          <span className="text-xs font-medium text-slate-200">
                            {item.heading}
                          </span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-sky-300' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="px-4 pb-3 pt-1 text-xs text-slate-300 leading-relaxed bg-[#0B101B]/55 border-t border-slate-800/40">
                            {item.fullExplanation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* MISSION RULES & PROTOCOLS — Collapsed by Default, Grouped Progressive Disclosure */}
            <section
              aria-labelledby="rules-protocols-heading"
              className="rounded-xl border border-slate-800/85 bg-[#080C15] overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={rulesExpanded}
                onClick={() => setRulesExpanded((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#0B111E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
                  <h2
                    id="rules-protocols-heading"
                    className="font-display text-xs md:text-sm font-semibold tracking-[0.06em] uppercase text-slate-100"
                  >
                    MISSION RULES &amp; PROTOCOLS
                  </h2>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {ALL_RULES_CATALOG.length} existing rules · {activeRuleCountToday} triggered · Day {currentDay}
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                    rulesExpanded ? 'rotate-180 text-sky-300' : ''
                  }`}
                />
              </button>

              {rulesExpanded && (
                <div className="border-t border-slate-800/70 divide-y divide-slate-800/70">
                  {RULE_GROUPS.map((group) => {
                    const groupRows = crewRuleEvaluationRows.filter(
                      (r) => r.rule.group === group.id
                    );
                    const groupTriggeredCount = groupRows.filter((r) => r.isActiveToday).length;
                    const groupOpen = expandedRuleGroups[group.id];
                    const groupCountText = `${groupRows.length} ${groupRows.length === 1 ? 'rule' : 'rules'}`;

                    return (
                      <div key={group.id}>
                        <button
                          type="button"
                          aria-expanded={groupOpen}
                          onClick={() =>
                            setExpandedRuleGroups((prev) => ({
                              ...prev,
                              [group.id]: !prev[group.id],
                            }))
                          }
                          className="w-full px-4 py-2.5 bg-[#0A0F1A] hover:bg-[#0E1524] flex items-center justify-between gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400/60"
                        >
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                            <span className="text-xs font-semibold text-slate-200">
                              {group.title}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {groupCountText} ·{' '}
                              <span
                                className={
                                  groupTriggeredCount > 0 ? 'text-sky-300 font-semibold' : undefined
                                }
                              >
                                {groupTriggeredCount} triggered
                              </span>
                            </span>
                          </div>
                          <ChevronDown
                            className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                              groupOpen ? 'rotate-180 text-sky-300' : ''
                            }`}
                          />
                        </button>

                        {groupOpen && (
                          <div className="divide-y divide-slate-800/55 border-t border-slate-800/60">
                            {groupRows.map(
                              ({
                                rule,
                                triggeredCrew,
                                insufficientCrew,
                                notTriggeredCrew,
                                isActiveToday,
                              }) => {
                                const isRuleOpen = Boolean(expandedRuleIds[rule.id]);
                                const badgeCls =
                                  rule.alertLevel === 'Watch'
                                    ? 'bg-amber-400 text-slate-950'
                                    : rule.alertLevel === 'Act'
                                    ? 'bg-orange-500 text-slate-950'
                                    : 'bg-red-500 text-white';

                                const allInsufficient =
                                  !isActiveToday &&
                                  notTriggeredCrew.length === 0 &&
                                  insufficientCrew.length > 0;

                                const compactStatusText = isActiveToday
                                  ? 'Active · Triggered'
                                  : allInsufficient
                                  ? 'Inactive · Insufficient data'
                                  : 'Inactive · Not triggered';

                                const compactStatusCls = isActiveToday
                                  ? 'text-sky-300 font-semibold'
                                  : allInsufficient
                                  ? 'text-amber-300'
                                  : 'text-slate-400';

                                const fullStatusText = isActiveToday
                                  ? 'Active today · Triggered'
                                  : allInsufficient
                                  ? 'Inactive today · Insufficient data'
                                  : 'Inactive today · Not triggered';

                                const crewSummaryParts: string[] = [];
                                if (triggeredCrew.length > 0) {
                                  crewSummaryParts.push(`Triggered: ${triggeredCrew.join(', ')}`);
                                }
                                if (notTriggeredCrew.length > 0) {
                                  crewSummaryParts.push(`Not triggered: ${notTriggeredCrew.join(', ')}`);
                                }
                                if (insufficientCrew.length > 0) {
                                  crewSummaryParts.push(
                                    `Insufficient data: ${insufficientCrew.join(', ')}`
                                  );
                                }

                                return (
                                  <div
                                    key={rule.id}
                                    className={isActiveToday ? 'bg-sky-500/[0.06]' : undefined}
                                  >
                                    <button
                                      type="button"
                                      aria-expanded={isRuleOpen}
                                      onClick={() =>
                                        setExpandedRuleIds((prev) => ({
                                          ...prev,
                                          [rule.id]: !prev[rule.id],
                                        }))
                                      }
                                      className="w-full px-4 py-2.5 text-left hover:bg-[#0B111E]/75 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400/60"
                                    >
                                      <div className="flex flex-col gap-1.5 md:grid md:grid-cols-[112px_minmax(0,1fr)_88px_196px_24px] md:items-center md:gap-3">
                                        <div className="flex items-center justify-between gap-2 md:contents">
                                          <div className="flex items-center gap-2.5 min-w-0 md:contents">
                                            <span className="font-mono text-xs font-semibold text-slate-100 whitespace-nowrap">
                                              {rule.id}
                                            </span>
                                            <span className="hidden md:block text-xs text-slate-200 truncate">
                                              {rule.ruleName}
                                            </span>
                                            <span className="md:justify-self-start">
                                              <span
                                                className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold tracking-wide uppercase whitespace-nowrap ${badgeCls}`}
                                              >
                                                {rule.alertLevel}
                                              </span>
                                            </span>
                                          </div>
                                          <ChevronDown
                                            className={`md:hidden w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                                              isRuleOpen ? 'rotate-180 text-sky-300' : ''
                                            }`}
                                          />
                                        </div>

                                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 md:contents">
                                          <span className="md:hidden text-xs text-slate-200 leading-snug">
                                            {rule.ruleName}
                                          </span>
                                          <span
                                            className={`font-mono text-[11px] whitespace-nowrap ${compactStatusCls}`}
                                          >
                                            {compactStatusText}
                                          </span>
                                        </div>

                                        <ChevronDown
                                          className={`hidden md:block w-3.5 h-3.5 text-slate-400 justify-self-end transition-transform duration-200 ${
                                            isRuleOpen ? 'rotate-180 text-sky-300' : ''
                                          }`}
                                        />
                                      </div>
                                    </button>

                                    {isRuleOpen && (
                                      <div className="px-4 py-3.5 bg-[#0B101B]/70 border-t border-slate-800/55 grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                                        <div>
                                          <div className="text-[11px] font-medium text-slate-400">
                                            Trigger Condition
                                          </div>
                                          <div className="text-slate-300 mt-0.5 leading-relaxed">
                                            {rule.triggerCondition}
                                          </div>
                                        </div>

                                        <div>
                                          <div className="text-[11px] font-medium text-slate-400">
                                            Thresholds
                                          </div>
                                          <div className="font-mono text-[11px] text-slate-200 mt-0.5 leading-relaxed">
                                            {rule.thresholdsSummary}
                                          </div>
                                        </div>

                                        <div>
                                          <div className="text-[11px] font-medium text-slate-400">
                                            Applicable Signals or Category
                                          </div>
                                          <div className="text-slate-200 mt-0.5 leading-relaxed">
                                            {rule.categoryAndSignals}
                                            {rule.levelNote && (
                                              <span className="font-mono text-[11px] text-slate-400">
                                                {' '}
                                                ({rule.levelNote})
                                              </span>
                                            )}
                                          </div>
                                        </div>

                                        <div>
                                          <div className="text-[11px] font-medium text-slate-400">
                                            Evaluation Result &amp; Crew Members (Day {currentDay})
                                          </div>
                                          <div className="mt-0.5 space-y-0.5">
                                            <div className={`font-mono text-[11px] ${compactStatusCls}`}>
                                              {fullStatusText} ({rule.scopeNote})
                                            </div>
                                            <div className="text-slate-300 leading-relaxed">
                                              {crewSummaryParts.join(' · ')}
                                            </div>
                                          </div>
                                        </div>

                                        <div className="md:col-span-2">
                                          <div className="text-[11px] font-medium text-slate-400">
                                            Action / Protocol
                                          </div>
                                          <div className="text-slate-300 mt-0.5 leading-relaxed">
                                            {rule.actionProtocol}
                                          </div>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              }
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* TECHNICAL RULE NOTES — Separate Expandable Section (Collapsed by Default) */}
            <section
              aria-labelledby="technical-rule-notes-heading"
              className="rounded-xl border border-slate-800/85 bg-[#080C15] overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={technicalNotesExpanded}
                onClick={() => setTechnicalNotesExpanded((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#0B111E] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
              >
                <h2
                  id="technical-rule-notes-heading"
                  className="font-display text-xs md:text-sm font-semibold tracking-[0.06em] uppercase text-slate-100"
                >
                  TECHNICAL RULE NOTES
                </h2>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                    technicalNotesExpanded ? 'rotate-180 text-sky-300' : ''
                  }`}
                />
              </button>

              {technicalNotesExpanded && (
                <div className="border-t border-slate-800/70 px-4 py-3.5 text-xs text-slate-400 leading-relaxed space-y-2.5 bg-[#090D17]/60">
                  <div>
                    <span className="font-semibold text-slate-200">
                      Tier De-escalation &amp; Signal Gating (existing engine behavior):
                    </span>{' '}
                    Physiological tiers step down only after{' '}
                    <span className="font-mono text-slate-300">
                      {ENGINE_CONFIG.evaluation.hysteresisDropDays} consecutive days
                    </span>{' '}
                    at a lower raw tier. Fewer than{' '}
                    <span className="font-mono text-slate-300">
                      {ENGINE_CONFIG.evaluation.minScoredSignalsForAct}/5
                    </span>{' '}
                    scored physiological signals pauses automated{' '}
                    <span className="font-mono text-slate-300">Act</span> rules and{' '}
                    <span className="font-mono text-slate-300">E1</span> while{' '}
                    <span className="font-mono text-slate-300">E4</span> and{' '}
                    <span className="font-mono text-slate-300">BH_SAFETY</span> remain armed.
                  </div>
                  <div>
                    <span className="font-semibold text-slate-200">
                      Eligibility Gates &amp; Documented Spec Placeholders:
                    </span>{' '}
                    Data-Quality gates (<span className="font-mono text-slate-300">G1–G11</span>) validate sample eligibility only; approximate cumulative radiation logs provide informational context only (never trigger alerts); and <span className="font-mono text-slate-300">EX-4 / EX-5</span> (exercise log rule / day counter) and reserved IDs <span className="font-mono text-slate-300">E2 / E3</span> remain inactive per the specification.
                  </div>
                </div>
              )}
            </section>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Mission Day Scrubber Bar */}
      <footer
        aria-label="Mission Day Scrubber and Scenario Controls"
        className="fixed bottom-0 left-0 right-0 z-30 md:static border-t border-slate-800/80 bg-[#060911]/95 backdrop-blur-xl pl-[calc(1rem+env(safe-area-inset-left,0px))] pr-[calc(1rem+env(safe-area-inset-right,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-2.5 md:pl-4 md:pr-16 md:py-2.5 md:pb-2.5 shadow-[0_-8px_24px_-12px_rgba(2,6,17,0.9)] md:shadow-none"
      >
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
          <div className="hidden md:flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Simulated Scenario Preset"
                value={liveSync.simPreset}
                onChange={(e) => liveSync.onChangeSimPreset(e.target.value as SimPresetId)}
                className="bg-[#080C15] border border-slate-800 rounded-md px-2 py-1 text-[11px] text-slate-200 max-w-[200px]"
              >
                {UI_SCENARIO_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              {liveSync.simStatus === 'RUNNING' ? (
                <button
                  type="button"
                  onClick={liveSync.onPauseSim}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 bg-[#0B101B] text-[11px] font-medium text-slate-200"
                >
                  <Pause className="w-3 h-3 text-sky-300" />
                  <span>Pause Sim</span>
                </button>
              ) : liveSync.simStatus === 'PAUSED' ? (
                <button
                  type="button"
                  onClick={liveSync.onResumeSim}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/20 border border-emerald-400/45 text-[11px] font-medium text-emerald-100"
                >
                  <Play className="w-3 h-3" />
                  <span>Resume Sim</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={liveSync.onStartSim}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500/20 border border-amber-400/45 text-[11px] font-medium text-amber-100"
                >
                  <Play className="w-3 h-3" />
                  <span>Start Sim</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 md:gap-2 flex-1 min-w-0 md:max-w-xl">
            <button
              type="button"
              onClick={() => {
                setTimelinePlaying(false);
                onChangeDay(Math.max(1, currentDay - 1));
              }}
              className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center p-1 rounded border border-slate-800 bg-[#080C15] hover:border-slate-700 text-slate-300 shrink-0"
              aria-label="Previous mission day"
            >
              <ChevronLeft className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setTimelinePlaying((v) => !v)}
              className="min-h-[44px] md:min-h-0 inline-flex items-center justify-center gap-1 px-3 md:px-2.5 py-1 rounded border border-slate-800 bg-[#080C15] hover:border-sky-400/40 text-xs md:text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0"
            >
              {timelinePlaying ? (
                <Pause className="w-3.5 h-3.5 md:w-3 md:h-3 text-sky-300" />
              ) : (
                <Play className="w-3.5 h-3.5 md:w-3 md:h-3 text-sky-300" />
              )}
              <span>{timelinePlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setTimelinePlaying(false);
                onChangeDay(Math.min(maxDay, currentDay + 1));
              }}
              className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center p-1 rounded border border-slate-800 bg-[#080C15] hover:border-slate-700 text-slate-300 shrink-0"
              aria-label="Next mission day"
            >
              <ChevronRight className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </button>

            <label htmlFor="overview-day-scrubber" className="sr-only">
              Mission Timeline Day
            </label>
            <input
              id="overview-day-scrubber"
              type="range"
              min={1}
              max={maxDay}
              value={currentDay}
              onChange={(e) => {
                setTimelinePlaying(false);
                onChangeDay(Number(e.target.value));
              }}
              className="flex-1 min-w-[100px] accent-sky-400 cursor-pointer"
            />

            <span className="font-mono tabular-nums text-xs text-sky-300 whitespace-nowrap shrink-0">
              D{currentDay}/{maxDay}
            </span>
          </div>

          <div
            className="w-full md:hidden flex items-center justify-center gap-1.5 pt-1 border-t border-slate-800/60 text-[10px] font-mono text-slate-400"
            title="Approximate one-way communication latency to ground control"
          >
            <Radio className="w-3 h-3 text-sky-400/85 shrink-0" />
            <span>Message to ground: ~161 s delay</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
