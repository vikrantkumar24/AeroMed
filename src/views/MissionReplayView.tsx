import React, { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type {
  AlertRecord,
  AstronautProfile,
  BehavioralDayResult,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  EarthCohortConfig,
  EarthMetricStats,
  ExerciseRecord,
  HealthTab,
  ImmuneRecord,
  MetricId,
  NavSection,
  RadiationRecord,
  ReportsAiTab,
  SignalBaseline,
  UserRole,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import { analyzeMultiSignalPatterns } from '../engine/patternCorrelator';
import {
  buildAiAnalysisContext,
  generateDeterministicResponse,
  type ReplaySelectionContext,
} from '../engine/deterministicAi';
import {
  extractMissionReplayEvents,
  REPLAY_PERIOD_PRESETS,
  type ReplayEvent,
  type ReplayPeriodPreset,
  type ReplayRiskCategoryFilter,
} from '../engine/replayEngine';
import { buildTwinTelemetrySnapshot, type TwinFocusView, type TwinMetricKey } from '../three/twinModel';
import { TwinSchematic2D } from '../three/TwinSchematic2D';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { QualityText, TierIndicator } from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

const LazyAstronautTwinCanvas = lazy(() => import('../three/AstronautTwinCanvas'));

class ReplayWebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; onError: (msg: string) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(err: Error): void {
    this.props.onError(err.message || '3D viewport error');
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface MissionReplayViewProps {
  profiles: AstronautProfile[];
  profile: AstronautProfile;
  userRole: UserRole;
  onSelectAstronaut: (id: string) => void;
  currentDay: number;
  maxDay: number;
  onChangeDay: (day: number) => void;
  dailyList: DailyEvaluation[];
  currentEval?: DailyEvaluation;
  baselines: Record<MetricId, SignalBaseline>;
  alerts: AlertRecord[];
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  radiation: RadiationRecord[];
  behavioralDay?: BehavioralDayResult;
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  onNavigate: (
    s: NavSection,
    opts?: { healthTab?: HealthTab; reportsTab?: ReportsAiTab; focusAlertHistory?: boolean }
  ) => void;
  onOpenPacket: (a: AlertRecord) => void;
  onPauseLiveSim?: () => void;
  simRunning?: boolean;
  onReplaySelectionChange?: (sel: ReplaySelectionContext) => void;
  initialSignalFilter?: MetricId | 'all' | null;
  initialRiskCategoryFilter?: ReplayRiskCategoryFilter | null;
  onConsumeInitialFilters?: () => void;
}

const SPEED_OPTIONS: Array<{ label: string; ms: number }> = [
  { label: '0.5x', ms: 1800 },
  { label: '1x', ms: 1000 },
  { label: '2x', ms: 500 },
  { label: '4x', ms: 250 },
];

const METRIC_TO_TWIN_VIEW: Record<MetricId, TwinFocusView> = {
  resting_hr: 'cardiovascular',
  hrv_rmssd: 'cardiovascular',
  sleep_duration: 'sleep',
  sleep_timing: 'sleep',
  skin_temp_dev: 'temperature',
};

function eventDotColor(kind: ReplayEvent['kind']): string {
  if (kind === 'e1_escalated' || kind === 'e4_red_flag') return 'bg-red-400';
  if (kind === 'act_activated') return 'bg-orange-400';
  if (kind === 'watch_activated' || kind === 'first_deviation' || kind === 'quality_change') {
    return 'bg-amber-400';
  }
  if (kind === 'recovery' || kind === 'baseline_formed') return 'bg-emerald-400';
  return 'bg-sky-400';
}

export const MissionReplayView: React.FC<MissionReplayViewProps> = ({
  profiles,
  profile,
  userRole,
  onSelectAstronaut,
  currentDay,
  maxDay,
  onChangeDay,
  dailyList,
  currentEval,
  baselines,
  alerts,
  exercise,
  bone,
  immune,
  radiation,
  behavioralDay,
  earthCohort,
  earthStats,
  onNavigate,
  onOpenPacket,
  onPauseLiveSim,
  simRunning = false,
  onReplaySelectionChange,
  initialSignalFilter = null,
  initialRiskCategoryFilter = null,
  onConsumeInitialFilters,
}) => {
  const [periodPreset, setPeriodPreset] = useState<ReplayPeriodPreset>('full');
  const [startDay, setStartDay] = useState<number>(1);
  const [endDay, setEndDay] = useState<number>(maxDay);
  const [signalFilter, setSignalFilter] = useState<MetricId | 'all'>(initialSignalFilter || 'all');
  const [chartMetric, setChartMetric] = useState<MetricId>(
    initialSignalFilter && initialSignalFilter !== 'all' ? initialSignalFilter : 'resting_hr'
  );
  const [riskCategoryFilter, setRiskCategoryFilter] = useState<ReplayRiskCategoryFilter>(
    initialRiskCategoryFilter || 'all'
  );

  useEffect(() => {
    if (initialSignalFilter || initialRiskCategoryFilter) {
      if (initialSignalFilter) {
        setSignalFilter(initialSignalFilter);
        if (initialSignalFilter !== 'all') setChartMetric(initialSignalFilter);
      }
      if (initialRiskCategoryFilter) {
        setRiskCategoryFilter(initialRiskCategoryFilter);
      }
      onConsumeInitialFilters?.();
    }
  }, [initialSignalFilter, initialRiskCategoryFilter, onConsumeInitialFilters]);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(1000);
  const [isPresentationMode, setIsPresentationMode] = useState<boolean>(false);
  const [visualizationMode, setVisualizationMode] = useState<'mission' | 'anatomy'>('mission');
  const [force2D, setForce2D] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [resetCamSignal, setResetCamSignal] = useState<number>(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const dayRef = useRef<number>(currentDay);
  dayRef.current = currentDay;

  const rbacLocked = userRole === 'CREW_MEMBER';

  // Propagate Replay selection context to Notes Assistant
  useEffect(() => {
    onReplaySelectionChange?.({
      periodPreset,
      startDay,
      endDay,
      signalFilter,
      riskCategoryFilter,
    });
  }, [periodPreset, startDay, endDay, signalFilter, riskCategoryFilter, onReplaySelectionChange]);

  // Clamp endDay/startDay cleanly when maxDay changes
  useEffect(() => {
    setEndDay((prev) => Math.max(1, Math.min(maxDay, prev)));
    setStartDay((prev) => Math.max(1, Math.min(maxDay, prev)));
  }, [maxDay]);

  // Stop replay playback cleanly if profile switches or live simulation starts
  useEffect(() => {
    setIsPlaying(false);
  }, [profile.id]);

  useEffect(() => {
    if (simRunning) {
      setIsPlaying(false);
    }
  }, [simRunning]);

  // Clamp currentDay cleanly whenever start/end range changes
  useEffect(() => {
    if (currentDay < startDay) onChangeDay(startDay);
    else if (currentDay > endDay) onChangeDay(endDay);
  }, [startDay, endDay, currentDay, onChangeDay]);

  // Playback timer strictly iterating stored mission days inside [startDay..endDay]
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      const cur = dayRef.current;
      if (cur >= endDay) {
        setIsPlaying(false);
        return;
      }
      onChangeDay(Math.min(endDay, cur + 1));
    }, speedMs);
    return () => clearInterval(timer);
  }, [isPlaying, speedMs, endDay, onChangeDay]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsPresentationMode(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleSelectPreset = (presetId: ReplayPeriodPreset) => {
    setPeriodPreset(presetId);
    const found = REPLAY_PERIOD_PRESETS.find((p) => p.id === presetId);
    if (found) {
      const nextEnd = Math.min(maxDay, found.endDay);
      setStartDay(found.startDay);
      setEndDay(nextEnd);
      if (currentDay < found.startDay || currentDay > nextEnd) {
        onChangeDay(found.startDay);
      }
    }
  };

  const handleTogglePlay = () => {
    if (!isPlaying) {
      onPauseLiveSim?.();
      if (currentDay >= endDay) {
        onChangeDay(startDay);
      }
      setIsPlaying(true);
    } else {
      setIsPlaying(false);
    }
  };

  const handleStep = (delta: number) => {
    setIsPlaying(false);
    const next = Math.max(startDay, Math.min(endDay, currentDay + delta));
    onChangeDay(next);
  };

  const handleJumpDay = (day: number) => {
    setIsPlaying(false);
    const clamped = Math.max(startDay, Math.min(endDay, day));
    onChangeDay(clamped);
  };

  const handleTogglePresentation = async () => {
    const el = stageRef.current;
    try {
      if (!isPresentationMode && el?.requestFullscreen) {
        await el.requestFullscreen();
        setIsPresentationMode(true);
        return;
      }
      if (isPresentationMode && document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
        setIsPresentationMode(false);
        return;
      }
    } catch {
      // fallback for sandboxed iframe environments
    }
    setIsPresentationMode((v) => !v);
  };

  const replay = useMemo(
    () =>
      extractMissionReplayEvents({
        profile,
        dailyList,
        baselines,
        alerts,
        startDay,
        endDay,
        currentDay,
        signalFilter,
        riskCategoryFilter,
      }),
    [
      profile,
      dailyList,
      baselines,
      alerts,
      startDay,
      endDay,
      currentDay,
      signalFilter,
      riskCategoryFilter,
    ]
  );

  // Sync chart metric when user filters a specific signal
  useEffect(() => {
    if (signalFilter !== 'all') {
      setChartMetric(signalFilter);
    }
  }, [signalFilter]);

  const twinSnapshot = useMemo(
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

  const activeTwinMetric: TwinMetricKey =
    signalFilter !== 'all' ? signalFilter : chartMetric;
  const activeTwinFocus: TwinFocusView =
    signalFilter !== 'all' ? METRIC_TO_TWIN_VIEW[signalFilter] : 'overall';

  const multiSignalOnDay = useMemo(
    () =>
      analyzeMultiSignalPatterns({
        profile,
        currentDay,
        dailyList,
        baselines,
        exercise,
        windowDays: 7,
      }),
    [profile, currentDay, dailyList, baselines, exercise]
  );

  // Consistent grounded AI summary synced strictly to currentDay & selected period
  const replayAiSummary = useMemo(() => {
    const ctx = buildAiAnalysisContext(
      profile,
      baselines,
      replay.windowDaily,
      currentDay,
      earthCohort,
      earthStats,
      { alerts, exercise }
    );
    return generateDeterministicResponse(
      `Summarize health trends and risk tiers through Mission Day ${currentDay}.`,
      ctx
    );
  }, [profile, baselines, replay.windowDaily, currentDay, earthCohort, earthStats, alerts, exercise]);

  const spanDays = Math.max(1, endDay - startDay);
  const progressPct = ((currentDay - startDay) / spanDays) * 100;
  const show2D = force2D || Boolean(webglError);

  return (
    <HudStaggerGroup
      id="mission-replay-stage"
      className={
        isPresentationMode
          ? 'fixed inset-0 z-50 bg-[#060911] oc-safe-overlay overflow-y-auto space-y-5'
          : 'space-y-5'
      }
    >
      <div ref={stageRef} className="space-y-5">
      {/* Top Header + Presentation Toggle */}
      <HudStaggerItem>
      <div className="border-b border-slate-800/75 pb-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-100">Mission Replay</h1>
          <p className="text-sm text-slate-400 mt-1">
            {getCrewNumberLabel(profile.id)} · {profile.name} ({profile.callsign}) · Historical playback across Twin, charts, and alerts
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TierIndicator tier={currentEval?.shown_tier || 'None'} />

          <button
            type="button"
            onClick={() => {
              if (webglError) setWebglError(null);
              setForce2D((v) => !v);
            }}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0B101B]/80 backdrop-blur-md text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{show2D ? '3D Twin' : '2D Twin'}</span>
          </button>

          <button
            type="button"
            onClick={handleTogglePresentation}
            className={`hud-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap backdrop-blur-md ${
              isPresentationMode
                ? 'border-sky-400/55 bg-sky-500/20 text-sky-100 shadow-[0_0_16px_-4px_rgba(56,189,248,0.45)]'
                : 'border-slate-700/70 bg-[#0B101B]/80 text-slate-200'
            }`}
          >
            {isPresentationMode ? (
              <Minimize2 className="w-3.5 h-3.5 text-sky-300" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 text-sky-300" />
            )}
            <span>{isPresentationMode ? 'Exit Presentation' : 'Presentation Mode'}</span>
          </button>
        </div>
      </div>
      </HudStaggerItem>

      {/* Interactive Filter & Scrubber Deck */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg p-4 space-y-3.5">
        {/* Selectors: Astronaut, Period Preset, Start Day, End Day, Health Signal, Risk Category */}
        <MobileAccordion
          title="Filters & Replay Window"
          subtitle={`D${startDay}–D${endDay} · ${signalFilter === 'all' ? 'All Signals' : ENGINE_CONFIG.metrics[signalFilter].shortLabel}`}
        >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Astronaut</span>
            <select
              value={profile.id}
              disabled={rbacLocked}
              onChange={(e) => {
                setIsPlaying(false);
                onSelectAstronaut(e.target.value);
              }}
              className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-200 disabled:opacity-60"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {getCrewNumberLabel(p.id)} · {p.callsign} · {p.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Mission Period</span>
            <select
              value={periodPreset}
              onChange={(e) => handleSelectPreset(e.target.value as ReplayPeriodPreset)}
              className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-200"
            >
              {REPLAY_PERIOD_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom Window</option>
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Start Day</span>
            <input
              type="number"
              min={1}
              max={endDay}
              value={startDay}
              onChange={(e) => {
                const v = Math.max(1, Math.min(endDay, Number(e.target.value) || 1));
                setPeriodPreset('custom');
                setStartDay(v);
              }}
              className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 font-mono tabular-nums text-slate-200"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">End Day</span>
            <input
              type="number"
              min={startDay}
              max={maxDay}
              value={endDay}
              onChange={(e) => {
                const v = Math.max(startDay, Math.min(maxDay, Number(e.target.value) || maxDay));
                setPeriodPreset('custom');
                setEndDay(v);
              }}
              className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 font-mono tabular-nums text-slate-200"
            />
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Health Signal</span>
            <select
              value={signalFilter}
              onChange={(e) => setSignalFilter(e.target.value as MetricId | 'all')}
              className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-200"
            >
              <option value="all">All Monitored Signals</option>
              {(Object.keys(ENGINE_CONFIG.metrics) as MetricId[]).map((m) => (
                <option key={m} value={m}>
                  {ENGINE_CONFIG.metrics[m].label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs">
            <span className="text-slate-400 block">Risk Category</span>
            <select
              value={riskCategoryFilter}
              onChange={(e) => setRiskCategoryFilter(e.target.value as ReplayRiskCategoryFilter)}
              className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-200"
            >
              <option value="all">All Categories</option>
              <option value="Cardiovascular">Cardiovascular</option>
              <option value="Sleep and circadian">Sleep and circadian</option>
              <option value="Immune / possible illness">Immune / possible illness</option>
              <option value="Cross-signal">Cross-signal</option>
              <option value="Manual Red Flag">Manual Red Flag (E4)</option>
            </select>
          </label>
        </div>
        </MobileAccordion>

        {/* Interactive Scrubber with Bookmarked Historical Events */}
        <div className="pt-3 border-t border-slate-800/75 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <span className="text-slate-300">
              Replay Frame:{' '}
              <span className="text-sky-300 font-semibold">
                Day {currentDay} / {endDay}
              </span>{' '}
              <span className="text-slate-500">({currentEval?.date_label || '—'})</span>
            </span>
            <span className="text-slate-400">
              Scored {currentEval?.scored_signal_count ?? 0}/5 · Confidence{' '}
              <QualityText confidence={currentEval?.overall_confidence || 'Insufficient'} />
            </span>
          </div>

          <div className="relative pt-1 pb-3">
            <input
              aria-label="Mission replay day timeline slider"
              type="range"
              min={startDay}
              max={endDay}
              value={currentDay}
              onChange={(e) => handleJumpDay(Number(e.target.value))}
              className="w-full accent-sky-400 cursor-pointer relative z-10"
            />
            {/* Event Bookmark Track */}
            <div className="relative h-3 mt-0.5 pointer-events-none">
              <div
                className="absolute top-0 left-0 h-0.5 bg-sky-500/40 rounded-full"
                style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
              />
              {replay.filteredEvents.map((evt) => {
                const leftPct = ((evt.day_id - startDay) / spanDays) * 100;
                return (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => handleJumpDay(evt.day_id)}
                    title={`Day ${evt.day_id}: ${evt.title}`}
                    style={{ left: `${leftPct}%` }}
                    className="no-touch-expand pointer-events-auto absolute top-0.5 -translate-x-1/2 p-1 group"
                  >
                    <span
                      className={`block w-2 h-2 rounded-full ${eventDotColor(evt.kind)} ring-1 ring-[#060910] group-hover:scale-125 transition-transform`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Transport Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleJumpDay(startDay)}
                className="hud-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15]/80 text-xs text-slate-300 hover:text-white"
                title="Jump to period start"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>D{startDay}</span>
              </button>

              <button
                type="button"
                onClick={() => handleStep(-1)}
                disabled={currentDay <= startDay}
                className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15]/80 disabled:opacity-40 text-xs text-slate-200"
                title="Step backward 1 day"
              >
                <SkipBack className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                className="hud-btn-primary inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-xs font-medium text-sky-100"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause Replay' : 'Play Replay'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleStep(1)}
                disabled={currentDay >= endDay}
                className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15]/80 disabled:opacity-40 text-xs text-slate-200"
                title="Step forward 1 day"
              >
                <span>Forward</span>
                <SkipForward className="w-3.5 h-3.5" />
              </button>

              <JellySegmentedControl
                layoutId="replay-speed"
                ariaLabel="Replay playback speed"
                size="xs"
                value={String(speedMs)}
                onChange={(v) => setSpeedMs(Number(v))}
                options={SPEED_OPTIONS.map((sp) => ({
                  id: String(sp.ms),
                  label: <span className="font-mono">{sp.label}</span>,
                }))}
                className="ml-1"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400 tabular-nums">
              <span>Watch {replay.periodSummary.watchDays}d</span>
              <span>Act {replay.periodSummary.actDays}d</span>
              <span>Escalate {replay.periodSummary.escalateDays}d</span>
              <span>Reduced/Insuff {replay.periodSummary.reducedOrInsufficientDays}d</span>
            </div>
          </div>
        </div>
      </section>
      </HudStaggerItem>

      {/* Main Split Deck: Synchronized Digital Twin + Trend Chart & Active Day Brief */}
      <HudStaggerItem>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Synchronized 3D / 2D Digital Twin (5 cols) */}
        <section className="xl:col-span-5 oc-surface rounded-lg relative overflow-hidden min-h-[380px] sm:min-h-[430px] flex flex-col justify-between bg-[#060910]">
          <div className="absolute inset-0">
            {show2D ? (
              <TwinSchematic2D
                snapshot={twinSnapshot}
                selectedMetric={activeTwinMetric}
                focusView={activeTwinFocus}
                simpleMode={false}
                onSelectMetric={(m) => {
                  if (m !== 'activity') setChartMetric(m);
                }}
                fallbackReason={webglError}
              />
            ) : (
              <ReplayWebGLErrorBoundary
                onError={(msg) => setWebglError(msg)}
                fallback={
                  <TwinSchematic2D
                    snapshot={twinSnapshot}
                    selectedMetric={activeTwinMetric}
                    focusView={activeTwinFocus}
                    simpleMode={false}
                    onSelectMetric={(m) => {
                      if (m !== 'activity') setChartMetric(m);
                    }}
                    fallbackReason="WebGL context unavailable"
                  />
                }
              >
                <Suspense
                  fallback={
                    <div className="w-full h-full flex items-center justify-center text-xs font-mono text-slate-500">
                      Synchronizing Digital Twin...
                    </div>
                  }
                >
                  <LazyAstronautTwinCanvas
                    snapshot={twinSnapshot}
                    selectedMetric={activeTwinMetric}
                    focusView={activeTwinFocus}
                    visualizationMode={visualizationMode}
                    visorOpen={true}
                    simpleMode={false}
                    resetCameraSignal={resetCamSignal}
                    onSelectMetric={(m) => {
                      if (m !== 'activity') setChartMetric(m);
                    }}
                    onWebGLUnavailable={(reason?: string) => setWebglError(reason || 'WebGL unavailable')}
                  />
                </Suspense>
              </ReplayWebGLErrorBoundary>
            )}
          </div>

          <div className="relative z-10 p-4 flex items-start justify-between gap-2 pointer-events-none">
            <div className="bg-[#090D16]/75 backdrop-blur-md border border-slate-700/70 rounded-md px-3 py-1.5 text-xs pointer-events-auto">
              <span className="font-mono text-sky-300">D{currentDay}</span>
              <span className="text-slate-600 mx-1.5">·</span>
              <span className="text-slate-200">{profile.callsign} Twin</span>
            </div>
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVisualizationMode((m) => (m === 'mission' ? 'anatomy' : 'mission'))}
                className="twin-stage-btn hud-btn-subtle px-2.5 py-1 rounded border border-slate-700/70 bg-[#090D16]/75 backdrop-blur-md text-xs text-sky-200 whitespace-nowrap"
              >
                {visualizationMode === 'mission' ? 'Anatomy View' : 'Suit View'}
              </button>
              <button
                type="button"
                onClick={() => setResetCamSignal((n) => n + 1)}
                className="twin-stage-btn hud-btn-subtle px-2.5 py-1 rounded border border-slate-700/70 bg-[#090D16]/75 backdrop-blur-md text-xs text-slate-300 hover:text-white whitespace-nowrap"
              >
                Reset View
              </button>
            </div>
          </div>

          <div className="relative z-10 p-4 pointer-events-none">
            <div className="pointer-events-auto bg-[#090D16]/80 backdrop-blur-md border border-slate-700/70 rounded-md px-3.5 py-2.5 grid grid-cols-1 md:grid-cols-3 gap-1.5 md:gap-2 text-xs font-mono tabular-nums">
              {(['resting_hr', 'hrv_rmssd', 'sleep_duration'] as MetricId[]).map((m) => {
                const s = currentEval?.signals[m];
                const spec = ENGINE_CONFIG.metrics[m];
                return (
                  <div key={m} className="flex items-center justify-between md:block">
                    <div className="text-[11px] font-sans text-slate-400">{spec.shortLabel}</div>
                    <div className="text-slate-100 font-medium">
                      {s?.raw_value !== null && s?.raw_value !== undefined
                        ? `${s.raw_value.toFixed(spec.precision)} ${spec.unit}`
                        : 'MISSING'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Synchronized Trend Chart + Day Alerts + Grounded AI Brief (7 cols) */}
        <section className="xl:col-span-7 oc-surface rounded-lg p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {ENGINE_CONFIG.metrics[chartMetric].label} (Day {startDay}–{endDay})
              </h2>
              <p className="text-xs text-slate-400">
                Click any plotted point to jump replay to that mission day.
              </p>
            </div>

            <JellySegmentedControl
              layoutId="replay-chart-metric"
              ariaLabel="Replay trend chart signal"
              size="xs"
              value={chartMetric}
              onChange={(m) => setChartMetric(m)}
              options={(Object.keys(ENGINE_CONFIG.metrics) as MetricId[]).map((m) => ({
                id: m,
                label: ENGINE_CONFIG.metrics[m].shortLabel,
              }))}
              className="w-full md:w-auto"
            />
          </div>

          <TelemetryChart
            metricId={chartMetric}
            daily={replay.windowDaily}
            baseline={baselines[chartMetric]}
            earthStats={earthStats[chartMetric]}
            showEarthBand={false}
            showRolling28d={false}
            selectedDay={currentDay}
            onSelectDay={handleJumpDay}
            height={216}
          />

          {/* Day Data-Quality & Multi-Signal Context */}
          {currentEval?.data_quality_warning && (
            <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/8 border border-amber-500/25 rounded-md px-3 py-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                Day {currentDay}: Fewer than 3/5 signals met quality — Watch cap applied, automated Act/E1 paused.
              </span>
            </div>
          )}

          {/* Synchronized Active Alerts & Grounded AI / Pattern Brief */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800/70">
            <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Day {currentDay} Alerts ({replay.activeDayAlerts.length})
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('overview', { focusAlertHistory: true })}
                  className="text-xs text-sky-300 hover:text-sky-200 inline-flex items-center gap-0.5"
                >
                  <span>History</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {replay.activeDayAlerts.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No matching alerts triggered on Day {currentDay}.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {replay.activeDayAlerts.slice(0, 3).map((al) => (
                    <div key={al.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-200 truncate">{al.title}</span>
                      {al.tier === 'Escalate' && (
                        <button
                          type="button"
                          onClick={() => onOpenPacket(al)}
                          className="text-red-300 hover:text-red-200 font-mono shrink-0"
                        >
                          Packet
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Sparkles className="w-3.5 h-3.5 text-sky-300" />
                  <span>Grounded Explanation (D{currentDay})</span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('intelligence', { reportsTab: 'ai' })}
                  className="text-xs text-sky-300 hover:text-sky-200 inline-flex items-center gap-0.5"
                >
                  <span>Notes Assistant</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">
                {multiSignalOnDay.detectedPattern.explanation}
              </p>
              <p className="text-[11px] text-slate-500 line-clamp-2">
                {replayAiSummary.answer}
              </p>
            </div>
          </div>
        </section>
      </div>
      </HudStaggerItem>

      {/* Sequence of Stored Historical Mission Events */}
      <HudStaggerItem>
      <MobileAccordion
        title={`Historical Event Sequence (Day ${startDay}–${endDay})`}
        subtitle="Tap any event to jump replay to that day"
        badge={`${replay.filteredEvents.length} events`}
      >
      <section className="oc-surface rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Historical Event Sequence (Day {startDay}–{endDay})
            </h2>
            <p className="text-xs text-slate-400">
              Click any event to jump replay, Digital Twin, charts, and alert state to that day.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {replay.filteredEvents.length} verified event(s)
          </span>
        </div>

        {replay.filteredEvents.length === 0 ? (
          <div className="px-5 py-4 text-xs text-slate-400">
            No historical events match the current period, signal, or risk category filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/65 max-h-[300px] overflow-y-auto">
            {replay.filteredEvents.map((evt) => {
              const isActive = evt.day_id === currentDay;
              return (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => handleJumpDay(evt.day_id)}
                  className={`w-full text-left px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2 transition-colors ${
                    isActive ? 'bg-sky-400/10' : 'hover:bg-slate-800/25'
                  }`}
                >
                  <div className="flex items-start md:items-center gap-3 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 mt-1.5 md:mt-0 ${eventDotColor(evt.kind)}`} />
                    <span className="font-mono tabular-nums text-xs font-semibold text-sky-300 whitespace-nowrap">
                      Day {evt.day_id}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100">{evt.title}</div>
                      <div className="text-xs text-slate-400 truncate">{evt.detail}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <QualityText confidence={evt.quality} />
                    <TierIndicator tier={evt.tier} compact />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
      </MobileAccordion>
      </HudStaggerItem>
      </div>
    </HudStaggerGroup>
  );
};
