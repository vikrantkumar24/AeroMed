import React, { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  History,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  SkipForward,
  Sparkles,
  Square,
  Wifi,
  WifiOff,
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
  InputMode,
  MetricId,
  NavSection,
  PipelineTelemetryMeta,
  RadiationRecord,
  ReportsAiTab,
  ScenarioId,
  SignalBaseline,
  SimPresetId,
  SimStatus,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import { UI_SCENARIO_PRESETS, type SimScenarioDescriptor } from '../engine/pipeline';
import { analyzeMultiSignalPatterns } from '../engine/patternCorrelator';
import { extractMissionReplayEvents } from '../engine/replayEngine';
import {
  buildAiAnalysisContext,
  generateDeterministicResponse,
  type ReplaySelectionContext,
} from '../engine/deterministicAi';
import {
  buildTwinTelemetrySnapshot,
  type TwinFocusView,
  type TwinMetricKey,
} from '../three/twinModel';
import { TwinSchematic2D } from '../three/TwinSchematic2D';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { QualityText, TierIndicator } from '../components/StatusHelpers';
import {
  HUD_JELLY_SPRING,
  HudStaggerGroup,
  HudStaggerItem,
  JellySegmentedControl,
  MobileAccordion,
} from '../components/HudMotion';

const LazyAstronautTwinCanvas = lazy(() => import('../three/AstronautTwinCanvas'));

class SimulatorWebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; onError: (msg: string) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  componentDidCatch(error: Error): void {
    this.props.onError(error.message || '3D viewport unavailable');
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface MissionSimulatorViewProps {
  profiles: AstronautProfile[];
  profile: AstronautProfile;
  rbacLocked: boolean;
  onSelectAstronaut: (id: string) => void;
  inputMode: InputMode;
  scenario: ScenarioId;
  simStatus: SimStatus;
  simPreset: SimPresetId;
  simIntervalMs: number;
  currentDay: number;
  maxDay: number;
  onChangeDay: (day: number) => void;
  onSelectSimScenario: (presetId: SimPresetId) => void;
  onStartSim: () => void;
  onPauseSim: () => void;
  onResumeSim: () => void;
  onStopSim?: () => void;
  onResetSim: () => void;
  onStepSimDay: () => void;
  onChangeSimInterval: (ms: number) => void;
  onTriggerRedFlag: () => void;
  baselines: Record<MetricId, SignalBaseline>;
  dailyList: DailyEvaluation[];
  currentEval?: DailyEvaluation;
  alerts: AlertRecord[];
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  radiation: RadiationRecord[];
  behavioralDay?: BehavioralDayResult;
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  replaySelection: ReplaySelectionContext;
  pipelineMeta: PipelineTelemetryMeta;
  isOffline: boolean;
  onOpenPacket: (a: AlertRecord) => void;
  onNavigate: (
    section: NavSection,
    opts?: { healthTab?: HealthTab; reportsTab?: ReportsAiTab }
  ) => void;
}

const METRIC_IDS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

function focusViewForScenario(preset: SimPresetId): {
  focus: TwinFocusView;
  metric: TwinMetricKey;
  chart: MetricId;
} {
  if (preset === 'SCENARIO_B') {
    return { focus: 'cardiovascular', metric: 'hrv_rmssd', chart: 'hrv_rmssd' };
  }
  if (preset === 'SCENARIO_C') {
    return { focus: 'immune', metric: 'skin_temp_dev', chart: 'skin_temp_dev' };
  }
  if (preset === 'SCENARIO_W') {
    return { focus: 'cardiovascular', metric: 'resting_hr', chart: 'resting_hr' };
  }
  if (preset === 'SCENARIO_D') {
    return { focus: 'overall', metric: 'resting_hr', chart: 'resting_hr' };
  }
  return { focus: 'overall', metric: 'resting_hr', chart: 'resting_hr' };
}

export const MissionSimulatorView: React.FC<MissionSimulatorViewProps> = ({
  profiles,
  profile,
  rbacLocked,
  onSelectAstronaut,
  inputMode,
  scenario,
  simStatus,
  simPreset,
  simIntervalMs,
  currentDay,
  maxDay,
  onChangeDay,
  onSelectSimScenario,
  onStartSim,
  onPauseSim,
  onResumeSim,
  onStopSim,
  onResetSim,
  onStepSimDay,
  onChangeSimInterval,
  onTriggerRedFlag,
  baselines,
  dailyList,
  currentEval,
  alerts,
  exercise,
  bone,
  immune,
  radiation,
  behavioralDay,
  earthCohort,
  earthStats,
  replaySelection,
  pipelineMeta,
  isOffline,
  onOpenPacket,
  onNavigate,
}) => {
  const coreScenarios: SimScenarioDescriptor[] = useMemo(
    () => UI_SCENARIO_PRESETS,
    []
  );

  const activeDescriptor =
    UI_SCENARIO_PRESETS.find((p) => p.id === simPreset) || coreScenarios[0];

  const [selectedMetric, setSelectedMetric] = useState<TwinMetricKey>(
    () => focusViewForScenario(simPreset).metric
  );
  const [focusView, setFocusView] = useState<TwinFocusView>(
    () => focusViewForScenario(simPreset).focus
  );
  const [chartMetric, setChartMetric] = useState<MetricId>(
    () => focusViewForScenario(simPreset).chart
  );
  const [presentationMode, setPresentationMode] = useState<boolean>(false);
  const [presentationTab, setPresentationTab] = useState<
    'telemetry' | 'patterns' | 'replay' | 'copilot'
  >('telemetry');
  const [force2D, setForce2D] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mapped = focusViewForScenario(simPreset);
    setFocusView(mapped.focus);
    setSelectedMetric(mapped.metric);
    setChartMetric(mapped.chart);
  }, [simPreset]);

  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement) {
        // Keep user control when exiting browser fullscreen via Esc
        setPresentationMode(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && presentationMode && !document.fullscreenElement) {
        setPresentationMode(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKey);
    };
  }, [presentationMode]);

  const togglePresentationMode = async () => {
    if (!presentationMode) {
      setPresentationMode(true);
      try {
        if (stageRef.current?.requestFullscreen) {
          await stageRef.current.requestFullscreen();
        }
      } catch {
        // Fixed full-viewport presentation overlay works inside iframes when requestFullscreen is blocked
      }
    } else {
      setPresentationMode(false);
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // ignore
      }
    }
  };

  // Derive every synchronized panel from the shared App.tsx state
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
    [profile, currentDay, dailyList, currentEval, baselines, exercise, bone, immune, radiation, behavioralDay, alerts]
  );

  const patternAnalysis = useMemo(
    () =>
      analyzeMultiSignalPatterns({
        profile,
        currentDay,
        dailyList,
        baselines,
        exercise,
        windowDays: 10,
      }),
    [profile, currentDay, dailyList, baselines, exercise]
  );

  const replayResult = useMemo(
    () =>
      extractMissionReplayEvents({
        profile,
        dailyList,
        baselines,
        alerts,
        startDay: 1,
        endDay: Math.max(currentDay, 1),
        currentDay,
        signalFilter: 'all',
        riskCategoryFilter: 'all',
      }),
    [profile, dailyList, baselines, alerts, currentDay]
  );

  const copilotBrief = useMemo(() => {
    const ctx = buildAiAnalysisContext(
      profile,
      baselines,
      dailyList,
      currentDay,
      earthCohort,
      earthStats,
      {
        alerts,
        exercise,
        inputMode,
        scenario,
        replaySelection,
      }
    );
    const statusPrompt =
      simPreset === 'SCENARIO_D'
        ? 'Which measurements moved away from baseline?'
        : alerts.some((a) => a.day_id === currentDay)
        ? 'Why was this alert generated?'
        : 'Explain the current health status.';
    return generateDeterministicResponse(statusPrompt, ctx);
  }, [
    profile,
    baselines,
    dailyList,
    currentDay,
    earthCohort,
    earthStats,
    alerts,
    exercise,
    inputMode,
    scenario,
    replaySelection,
    simPreset,
  ]);

  const activeDayAlerts = useMemo(
    () => alerts.filter((a) => a.is_red_flag || a.day_id <= currentDay).slice(-6).reverse(),
    [alerts, currentDay]
  );

  const e4AlertToday = alerts.find((a) => a.rule_id === 'E4');

  const visibleDailyWindow = useMemo(
    () => dailyList.filter((d) => d.day_id <= Math.max(currentDay, 1)),
    [dailyList, currentDay]
  );

  const todayExercise = exercise.find((e) => e.day_id === currentDay);
  const show2D = force2D || Boolean(webglError);
  const isSimMode = inputMode === 'LIVE_SIMULATION';

  const modeBadgeShort = isSimMode
    ? { text: 'SIMULATED', cls: 'text-amber-300' }
    : { text: 'DEVICE', cls: 'text-emerald-300' };

  const modeBadgeBanner = isSimMode
    ? {
        text: 'SIMULATED TELEMETRY STREAM',
        cls: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
      }
    : {
        text: 'AUTHORIZED DEVICE STREAM',
        cls: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
      };

  const effectiveTier = e4AlertToday ? 'Escalate' : snapshot.overallTier;

  const renderTwinViewport = (tall: boolean) => (
    <div
      className={`relative rounded-lg border border-slate-800/85 bg-[#060910] overflow-hidden ${
        tall ? 'min-h-[380px] sm:min-h-[440px] lg:min-h-[540px] h-full' : 'min-h-[380px] lg:min-h-[430px]'
      }`}
    >
      <div className="absolute inset-0">
        {show2D ? (
          <TwinSchematic2D
            snapshot={snapshot}
            selectedMetric={selectedMetric}
            focusView={focusView}
            simpleMode={false}
            onSelectMetric={setSelectedMetric}
            fallbackReason={webglError}
          />
        ) : (
          <SimulatorWebGLErrorBoundary
            onError={(msg) => setWebglError(msg)}
            fallback={
              <TwinSchematic2D
                snapshot={snapshot}
                selectedMetric={selectedMetric}
                focusView={focusView}
                simpleMode={false}
                onSelectMetric={setSelectedMetric}
                fallbackReason="WebGL fallback active"
              />
            }
          >
            <Suspense
              fallback={
                <div className="w-full h-full flex items-center justify-center bg-[#060910]">
                  <span className="text-xs font-mono text-sky-300">
                    Loading 3D Astronaut Twin...
                  </span>
                </div>
              }
            >
              <LazyAstronautTwinCanvas
                snapshot={snapshot}
                selectedMetric={selectedMetric}
                focusView={focusView}
                simpleMode={false}
                resetCameraSignal={0}
                pulsedMetrics={pipelineMeta.lastUpdatedMetrics as TwinMetricKey[] | undefined}
                pulseTimestamp={pipelineMeta.lastSyncAt || pipelineMeta.latestMeasurementTimestamp}
                onSelectMetric={setSelectedMetric}
                onWebGLUnavailable={(reason) =>
                  setWebglError(reason || 'WebGL2 unavailable on current display driver')
                }
              />
            </Suspense>
          </SimulatorWebGLErrorBoundary>
        )}
      </div>

      {/* Stage HUD */}
      <div className="relative z-10 pointer-events-none p-3.5 flex items-start justify-between gap-2">
        <div className="pointer-events-auto px-2.5 py-1 rounded bg-[#090e19]/92 border border-slate-800/90 text-[11px] font-mono text-slate-300">
          <span className={modeBadgeShort.cls}>{modeBadgeShort.text}</span>
          <span className="text-slate-600 mx-1.5">·</span>
          <span>{profile.callsign}</span>
          <span className="text-slate-600 mx-1.5">·</span>
          <span>Day {currentDay}</span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (webglError) setWebglError(null);
            setForce2D((v) => !v);
          }}
          className="twin-stage-btn pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#090e19]/92 border border-slate-800 hover:border-slate-700 text-[11px] font-mono text-slate-300"
        >
          <Layers className="w-3 h-3" />
          <span>{show2D ? '3D View' : '2D View'}</span>
        </button>
      </div>

      {/* Bottom Selected Marker Readout */}
      <div className="absolute bottom-3 left-3 right-3 z-10 pointer-events-none flex justify-between items-end gap-2">
        <div className="pointer-events-auto px-3 py-2 rounded-md bg-[#090e19]/95 border border-slate-800/90 text-xs flex flex-col md:flex-row md:items-center gap-1.5 md:gap-3">
          <div>
            <div className="text-[10px] font-mono text-slate-400">
              {snapshot.indicators[selectedMetric].label}
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-100">
              {snapshot.indicators[selectedMetric].latestDisplay}
              {snapshot.indicators[selectedMetric].unit &&
              snapshot.indicators[selectedMetric].latestDisplay !== 'Unavailable'
                ? ` ${snapshot.indicators[selectedMetric].unit}`
                : ''}
            </div>
          </div>
          <div className="border-t md:border-t-0 md:border-l border-slate-800 pt-1.5 md:pt-0 md:pl-3 font-mono tabular-nums text-[11px] text-slate-300">
            {snapshot.indicators[selectedMetric].deltaDisplay}
          </div>
        </div>
      </div>
    </div>
  );

  const renderLiveTelemetryCards = () => (
    <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {METRIC_IDS.map((m) => {
          const spec = ENGINE_CONFIG.metrics[m];
          const sig = currentEval?.signals[m];
          const base = baselines[m];
          const isMissing = !sig || sig.raw_value === null || !sig.quality.eligible;
          const isSkinTemp = m === 'skin_temp_dev';

          return (
            <button
              key={m}
              type="button"
              onClick={() => {
                setSelectedMetric(m);
                setChartMetric(m);
                setFocusView(
                  m === 'resting_hr' || m === 'hrv_rmssd'
                    ? 'cardiovascular'
                    : m === 'sleep_duration' || m === 'sleep_timing'
                    ? 'sleep'
                    : 'temperature'
                );
              }}
              className={`text-left rounded-md border p-3 transition-colors ${
                chartMetric === m
                  ? 'bg-sky-500/8 border-sky-400/45'
                  : 'bg-[#080C15] border-slate-800/85 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-slate-300 truncate">
                  {isSkinTemp ? 'Skin Temp' : spec.shortLabel}
                </span>
              </div>

              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="font-mono tabular-nums text-xl font-semibold text-slate-100">
                  {sig && sig.raw_value !== null ? sig.raw_value.toFixed(spec.precision) : 'MISSING'}
                  {sig && sig.raw_value !== null && (
                    <span className="text-xs font-normal text-slate-400 ml-1">{spec.unit}</span>
                  )}
                </span>
                {sig && <QualityText confidence={sig.quality.confidence} />}
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                <span className="text-slate-400">
                  Base:{' '}
                  {base?.raw_median_display !== null && base?.raw_median_display !== undefined
                    ? `${base.raw_median_display.toFixed(spec.precision)} ${spec.unit}`
                    : base?.status || 'COLLECTING'}
                </span>
                <span
                  className={
                    isMissing
                      ? 'text-red-300'
                      : sig.concern_c !== null && sig.concern_c >= 1.5
                      ? 'text-amber-300'
                      : 'text-slate-300'
                  }
                >
                  {isMissing
                    ? sig?.no_score_reason || 'Excluded'
                    : sig.raw_diff !== null
                    ? `${sig.raw_diff >= 0 ? '+' : ''}${sig.raw_diff.toFixed(spec.precision)} ${spec.unit}${
                        base?.raw_median_display !== null && base?.raw_median_display !== undefined
                          ? ` vs ${base.raw_median_display.toFixed(spec.precision)} ${spec.unit}`
                          : ''
                      }`
                    : 'Nominal'}
                </span>
              </div>
            </button>
          );
        })}

        {/* Exercise / Activity Card */}
        <button
          type="button"
          onClick={() => {
            setSelectedMetric('activity');
            setFocusView('activity');
          }}
          className={`text-left rounded-md border p-3 transition-colors ${
            selectedMetric === 'activity'
              ? 'bg-sky-500/8 border-sky-400/45'
              : 'bg-[#080C15] border-slate-800/85 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-slate-300">Activity / Countermeasure</span>
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono tabular-nums text-xl font-semibold text-slate-100">
              {todayExercise
                ? `${todayExercise.aerobic_min + todayExercise.resistance_min}`
                : 'MISSING'}
              {todayExercise && <span className="text-xs font-normal text-slate-400 ml-1">min</span>}
            </span>
            <span className="font-mono text-xs text-slate-300">
              {todayExercise?.adherence_status || 'No log'}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] font-mono text-slate-400 truncate">
            {todayExercise
              ? `${todayExercise.equipment} · ${todayExercise.wear_hours.toFixed(1)}h wear`
              : `No Day ${currentDay} activity session`}
          </div>
        </button>
      </div>

      {/* Explicit Scenario Guardrail Callouts */}
      {currentEval?.data_quality_warning && (
        <div className="rounded-md border border-amber-500/35 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <span className="font-medium">Data-Quality Gate Active:</span> Only{' '}
            <span className="font-mono">{currentEval.scored_signal_count}/5</span> wearable signals
            scored on Day {currentDay}. Missing readings remain <span className="font-mono">null</span>{' '}
            (never treated as healthy); automated Act and E1 alerts are paused until ≥3/5 eligible
            signals return.
          </div>
        </div>
      )}

      {simPreset === 'SCENARIO_B' && (
        <div className="rounded-md border border-sky-500/30 bg-sky-500/8 px-3.5 py-2.5 text-xs text-sky-200">
          <span className="font-medium">Scenario B (Slow Stress Drift · CSV):</span> Gradual 25-day
          autonomic shift from Day 15 with skin temperature kept near baseline (<span className="font-mono">c &lt; 1</span>).
          Rule R6 identifies load/stress pattern without fever sign.
        </div>
      )}

      {simPreset === 'SCENARIO_W' && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-200">
          <span className="font-medium">Scenario W (Mild Transient Blip · CSV):</span> Brief Day 21–22
          HR/HRV elevation raises Watch (R1b) on Day 22 and resolves cleanly on Day 23 with zero Act/Escalate alerts.
        </div>
      )}

      {!e4AlertToday && (
        <div className="rounded-md border border-red-500/30 bg-red-500/8 px-3.5 py-2.5 text-xs text-red-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="font-medium">Rule E4 Manual Override:</span> Immediate Red-Flag Escalation works on any day regardless of baseline or sensor state.
          </span>
          <button
            type="button"
            onClick={onTriggerRedFlag}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-red-600 hover:bg-red-700 border border-red-600 text-white text-xs font-medium"
          >
            <AlertOctagon className="w-3.5 h-3.5" />
            <span>Trigger Emergency Escalation (E4)</span>
          </button>
        </div>
      )}

      {e4AlertToday && (
        <div className="rounded-md border border-red-500/50 bg-red-500/12 px-3.5 py-3 text-xs text-red-100 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="font-semibold text-red-200">
              E4 · Contact the crew medical officer now.
            </div>
            <div className="text-red-200/85">
              Immediate Red-Flag Escalation active on Day {currentDay} — bypassed personal baseline
              requirements ({e4AlertToday.observed_change}).
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenPacket(e4AlertToday)}
            className="px-3 py-1.5 rounded bg-red-600/80 hover:bg-red-500 text-white text-xs font-medium whitespace-nowrap"
          >
            Open CMO Packet
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={stageRef}
      className={
        presentationMode
          ? 'fixed inset-0 z-50 bg-[#060911] text-slate-100 overflow-y-auto oc-safe-overlay flex flex-col gap-4'
          : 'space-y-5'
      }
    >
      {/* Top Banner: Title + Mode Status + Presentation Mode Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className={presentationMode ? 'font-display text-xl sm:text-2xl font-semibold text-slate-100' : 'font-display text-2xl font-semibold text-slate-100'}>
              Mission Scenario Simulator
            </h1>
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-amber-300">
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span>{modeBadgeBanner.text}</span>
            </span>
            <TierIndicator tier={effectiveTier} />
          </div>
          <p className="text-sm text-slate-400">
            {activeDescriptor.label} — {activeDescriptor.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onTriggerRedFlag}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md bg-red-600 hover:bg-red-700 border border-red-600 text-white text-xs font-medium hud-btn-danger"
          >
            <AlertOctagon className="w-3.5 h-3.5" />
            <span>Emergency Escalation</span>
          </button>

          <button
            type="button"
            onClick={togglePresentationMode}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-xs font-medium hud-btn-primary ${
              presentationMode
                ? 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                : 'bg-[#0B101B]/80 border-slate-700 text-slate-200'
            }`}
          >
            {presentationMode ? (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Exit Presentation Mode</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Presentation Mode</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Prominent Simulated Mode & Pipeline Status Strip */}
      <div className="oc-surface rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
              {isOffline ? (
                <WifiOff className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>
                {isOffline
                  ? 'Offline Queue'
                  : pipelineMeta.transportStatus === 'CONNECTED_SSE'
                  ? `SSE Live · ${modeBadgeShort.text}`
                  : `HTTP Sync · ${modeBadgeShort.text}`}
              </span>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>
              <strong className="text-slate-100">{profile.callsign}</strong> · {profile.name}{' '}
              <span className="text-slate-400">({getCrewNumberLabel(profile.id)})</span>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>
              Day <strong className="text-sky-300 tabular-nums">{currentDay}/{maxDay}</strong>
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span>
              <strong className="text-slate-100 tabular-nums">{currentEval?.scored_signal_count ?? 0}/5</strong> scored
            </span>
            {!isSimMode && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-amber-300">
                  Select a scenario below to stream
                </span>
              </>
            )}
          </div>

          {pipelineMeta.lastBatchStats && (
            <div className="font-mono text-[11px] text-slate-400">
              Last ingest: <span className="text-emerald-300">+{pipelineMeta.lastBatchStats.accepted} accepted</span>
              {pipelineMeta.lastBatchStats.duplicatesSkipped > 0 && (
                <span className="ml-2 text-amber-300">
                  {pipelineMeta.lastBatchStats.duplicatesSkipped} deduped
                </span>
              )}
            </div>
          )}
        </div>

        {/* Simulation Controls */}
        <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {simStatus === 'IDLE' && (
              <button
                type="button"
                onClick={onStartSim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 text-xs font-medium hud-btn-amber"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start</span>
              </button>
            )}
            {simStatus === 'RUNNING' && (
              <button
                type="button"
                onClick={onPauseSim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-100 text-xs font-medium hud-btn-primary"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
            )}
            {simStatus === 'PAUSED' && (
              <button
                type="button"
                onClick={onResumeSim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-100 text-xs font-medium hud-btn-emerald"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Resume</span>
              </button>
            )}

            <button
              type="button"
              onClick={onStepSimDay}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060910]/80 border border-slate-800 text-slate-200 text-xs font-medium hud-btn-primary"
              title="Advance simulation by +1 mission day through ingestion pipeline"
            >
              <SkipForward className="w-3.5 h-3.5 text-sky-300" />
              <span>Step +1d</span>
            </button>

            {simStatus !== 'IDLE' && onStopSim && (
              <button
                type="button"
                onClick={onStopSim}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060910]/80 border border-slate-800 hover:border-red-400/50 text-slate-300 hover:text-red-200 text-xs hud-btn-danger"
                title="Stop simulation stream"
              >
                <Square className="w-3 h-3" />
                <span>Stop</span>
              </button>
            )}

            <button
              type="button"
              onClick={onResetSim}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060910]/80 border border-slate-800 text-slate-300 text-xs hud-btn-subtle"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <label className="sr-only" htmlFor="simulator-speed">
              Simulation speed
            </label>
            <select
              id="simulator-speed"
              value={simIntervalMs}
              onChange={(e) => onChangeSimInterval(Number(e.target.value))}
              className="bg-[#060910]/80 border border-slate-800 rounded px-2.5 py-1.5 text-xs font-mono text-slate-200"
            >
              <option value={4000}>0.5x (4s/day)</option>
              <option value={2000}>1x (2s/day)</option>
              <option value={1000}>2x (1s/day)</option>
              <option value={500}>4x (0.5s/day)</option>
            </select>

            <JellySegmentedControl
              ariaLabel="Select astronaut crew"
              size="xs"
              value={profile.id}
              disabled={rbacLocked}
              onChange={onSelectAstronaut}
              options={profiles.map((p) => ({
                id: p.id,
                label: `${p.callsign} · ${getCrewNumberLabel(p.id)}`,
                title: rbacLocked ? 'Crew Member role locks view to your profile' : `${getCrewNumberLabel(p.id)} · ${p.callsign} · ${p.name}`,
                disabled: rbacLocked && p.id !== profile.id,
              }))}
            />
          </div>

          {/* Mission Day Selector Slider */}
          <div className="flex items-center gap-2.5 text-xs">
            <label htmlFor="sim-day-slider" className="font-mono text-slate-400 whitespace-nowrap">
              Mission Day
            </label>
            <input
              id="sim-day-slider"
              type="range"
              min={1}
              max={maxDay}
              value={currentDay}
              onChange={(e) => onChangeDay(Number(e.target.value))}
              className="w-32 sm:w-44 accent-sky-400 cursor-pointer"
            />
            <span className="font-mono tabular-nums text-sky-300 w-10 text-right">
              D{currentDay}
            </span>
          </div>
        </div>
      </div>

      {/* Streamlined Scenario Selector Bar (A, B, W) with Jelly Spring */}
      <section aria-label="Mission scenarios A, B, and W" className="oc-surface rounded-lg p-3 space-y-2.5">
        <LayoutGroup id="simulator-scenarios-ag">
          <div className="flex items-center gap-1.5 overflow-x-auto flex-nowrap oc-scroll-tabs pb-0.5">
            {coreScenarios.map((sc) => {
              const active = simPreset === sc.id && isSimMode;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => onSelectSimScenario(sc.id)}
                  title={`${sc.code}: ${sc.description}`}
                  className={`relative px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 border active:scale-[0.97] ${
                    active
                      ? 'border-sky-400/55 text-sky-100'
                      : 'bg-[#080C15]/75 border-slate-800/85 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="sim-scenario-pill"
                      transition={HUD_JELLY_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-md bg-sky-500/20 shadow-[0_0_16px_-4px_rgba(56,189,248,0.48)]"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center">
                    <span className="font-mono text-sky-300 mr-1.5">{sc.code.replace('Scenario ', '')}</span>
                    <span>{sc.shortTitle}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>

        {!presentationMode && (
          <div className="pt-2 border-t border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-300">
              <span className="font-mono text-sky-300 mr-2">{activeDescriptor.code}:</span>
              {activeDescriptor.description}
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              Expected: <span className="text-slate-200">{activeDescriptor.expectedOutcome}</span>
            </span>
          </div>
        )}
      </section>

      {/* Main Synchronized Workspace */}
      {presentationMode ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div className="lg:col-span-6 min-h-[420px]">{renderTwinViewport(true)}</div>

          <div className="lg:col-span-6 flex flex-col gap-3 rounded-lg oc-surface p-4 overflow-y-auto">
            {/* Expected Outcome Header */}
            <div className="rounded-md bg-[#0B101B]/80 border border-slate-800/80 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-300">
                <span className="font-mono text-sky-300 mr-2">{activeDescriptor.code}:</span>
                <span>{activeDescriptor.expectedOutcome}</span>
              </div>
              <JellySegmentedControl
                ariaLabel="Presentation inspection tab"
                size="xs"
                value={presentationTab}
                onChange={setPresentationTab}
                options={[
                  { id: 'telemetry', label: 'Live Telemetry' },
                  { id: 'patterns', label: 'Multi-Signal' },
                  { id: 'replay', label: 'Events' },
                  { id: 'copilot', label: 'Notes Assistant' },
                ]}
              />
            </div>

            {presentationTab === 'telemetry' && (
              <div className="space-y-3">
                {renderLiveTelemetryCards()}
                <div className="rounded-md border border-slate-800/80 bg-[#060910] p-3">
                  <div className="flex items-center justify-between text-xs mb-2">
                    <span className="font-medium text-slate-200">
                      {ENGINE_CONFIG.metrics[chartMetric].label} (Through Day {currentDay})
                    </span>
                    <span className={`font-mono text-[11px] ${modeBadgeShort.cls}`}>{modeBadgeShort.text}</span>
                  </div>
                  <TelemetryChart
                    metricId={chartMetric}
                    daily={visibleDailyWindow}
                    baseline={baselines[chartMetric]}
                    selectedDay={currentDay}
                    onSelectDay={onChangeDay}
                    height={190}
                  />
                </div>
              </div>
            )}

            {presentationTab === 'patterns' && (
              <div className="space-y-3 text-xs">
                <div className="rounded-md border border-slate-800/80 bg-[#060910] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">
                      {patternAnalysis.detectedPattern.title}
                    </span>
                    <span className="font-mono text-[11px] text-sky-300">
                      {patternAnalysis.detectedPattern.strengthLabel}
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">
                    {patternAnalysis.detectedPattern.explanation}
                  </p>
                  {patternAnalysis.detectedPattern.additionalTempNote && (
                    <p className="text-sky-300/90 text-[11px]">
                      {patternAnalysis.detectedPattern.additionalTempNote}
                    </p>
                  )}
                </div>

                <div className="divide-y divide-slate-800/75 border border-slate-800/80 rounded-md bg-[#060910]">
                  {patternAnalysis.signals.map((sig) => (
                    <div
                      key={sig.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <span className="text-slate-200 font-medium">{sig.shortLabel}</span>
                      <span className="font-mono tabular-nums text-slate-300">
                        {sig.currentValueText} · {sig.deltaText}
                      </span>
                      <QualityText confidence={sig.quality} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {presentationTab === 'replay' && (
              <div className="space-y-2.5 text-xs">
                {replayResult.filteredEvents.length === 0 ? (
                  <div className="p-4 rounded-md border border-slate-800/80 bg-[#060910] text-slate-400">
                    No tier or quality transitions recorded through Day {currentDay}.
                  </div>
                ) : (
                  replayResult.filteredEvents.slice(-8).reverse().map((evt) => (
                    <div
                      key={evt.id}
                      className="rounded-md border border-slate-800/80 bg-[#060910] p-3 flex items-start justify-between gap-3"
                    >
                      <div>
                        <div className="font-medium text-slate-100">{evt.title}</div>
                        <div className="text-slate-400 mt-0.5">{evt.detail}</div>
                      </div>
                      <span className="font-mono text-[11px] text-sky-300 shrink-0">
                        D{evt.day_id} · {evt.tier}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}

            {presentationTab === 'copilot' && (
              <div className="rounded-md border border-slate-800/80 bg-[#060910] p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-medium text-sky-200">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Notes Assistant · Grounded Brief</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    Day {currentDay}
                  </span>
                </div>
                <p className="text-[11px] text-sky-200/90">
                  Summaries only. Alerts come from fixed rules, never from AI.
                </p>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-200 leading-relaxed">
                  {copilotBrief.answer}
                </pre>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column (5 cols): Live Synchronized 3D Twin */}
          <div className="lg:col-span-5 lg:sticky lg:top-20">
            {renderTwinViewport(false)}
          </div>

          {/* Right Column (7 cols): Live Telemetry, Chart, Multi-Signal, Replay, Alerts, Copilot */}
          <HudStaggerGroup className="lg:col-span-7 space-y-4">
            {/* Live Telemetry & Guardrails */}
            <HudStaggerItem>
            <section className="oc-surface rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-sky-300" />
                  <h2 className="text-sm font-semibold text-slate-100">
                    Live Telemetry &amp; Risk Engine Output
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  Day {currentDay} · Baseline: {baselines[chartMetric]?.status || 'COLLECTING'}
                </span>
              </div>
              {renderLiveTelemetryCards()}
            </section>
            </HudStaggerItem>

            {/* Trend Chart */}
            <HudStaggerItem>
            <MobileAccordion
              title={`${ENGINE_CONFIG.metrics[chartMetric].label} Trend (D1–D${currentDay})`}
              subtitle="Tap to expand live telemetry chart"
            >
            <section className="oc-surface rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-100">
                  {ENGINE_CONFIG.metrics[chartMetric].label} Trend (D1–D{currentDay})
                </h2>
                <JellySegmentedControl
                  ariaLabel="Simulator chart signal"
                  size="xs"
                  value={chartMetric}
                  onChange={setChartMetric}
                  className="w-full md:w-auto"
                  options={METRIC_IDS.map((m) => ({
                    id: m,
                    label: ENGINE_CONFIG.metrics[m].shortLabel,
                  }))}
                />
              </div>
              <TelemetryChart
                metricId={chartMetric}
                daily={visibleDailyWindow}
                baseline={baselines[chartMetric]}
                selectedDay={currentDay}
                onSelectDay={onChangeDay}
                height={200}
              />
            </section>
            </MobileAccordion>
            </HudStaggerItem>

            {/* Multi-Signal Intelligence & Alerts Split */}
            <HudStaggerItem>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <MobileAccordion
                title="Multi-Signal Intelligence"
                badge={`${patternAnalysis.coreChangingCount}/5 shifting`}
              >
              <section className="oc-surface rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Multi-Signal Intelligence
                  </h2>
                  <span className="font-mono text-[11px] text-sky-300">
                    {patternAnalysis.coreChangingCount}/5 shifting
                  </span>
                </div>
                <div className="text-xs font-medium text-slate-200">
                  {patternAnalysis.detectedPattern.title}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {patternAnalysis.detectedPattern.explanation}
                </p>
                {patternAnalysis.detectedPattern.additionalTempNote && (
                  <p className="text-[11px] text-sky-300/90 leading-relaxed">
                    {patternAnalysis.detectedPattern.additionalTempNote}
                  </p>
                )}
              </section>
              </MobileAccordion>

              <MobileAccordion
                title="Alert & Replay Events"
                badge={`${activeDayAlerts.length} active`}
              >
              <section className="oc-surface rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-100">
                    Alert &amp; Replay Events
                  </h2>
                  <History className="w-4 h-4 text-slate-400" />
                </div>
                {activeDayAlerts.length === 0 && replayResult.filteredEvents.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    No active Watch/Act/Escalate alerts or milestone events through Day {currentDay}.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800/70 max-h-44 overflow-y-auto pr-1">
                    {activeDayAlerts.map((a) => (
                      <div
                        key={a.id}
                        className="py-2 first:pt-0 last:pb-0 text-xs flex items-start justify-between gap-2"
                      >
                        <div>
                          <div className="font-medium text-slate-200">
                            D{a.day_id} · {a.rule_id} ({a.tier})
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">{a.title}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenPacket(a)}
                          className="font-mono text-[11px] text-sky-300 hover:text-sky-200 shrink-0"
                        >
                          Packet
                        </button>
                      </div>
                    ))}
                    {replayResult.filteredEvents.slice(-4).reverse().map((evt) => (
                      <div
                        key={evt.id}
                        className="py-2 first:pt-0 last:pb-0 text-[11px] flex items-center justify-between gap-2"
                      >
                        <span className="text-slate-300 truncate">{evt.title}</span>
                        <span className="font-mono text-slate-500 shrink-0">D{evt.day_id}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              </MobileAccordion>
            </div>
            </HudStaggerItem>

            {/* Notes Assistant Grounded Summary */}
            <HudStaggerItem>
            <MobileAccordion
              title="Notes Assistant Context"
              badge={`Day ${currentDay}`}
            >
            <section className="oc-surface rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-100">
                  <Sparkles className="w-4 h-4 text-sky-300" />
                  <span>Notes Assistant Context</span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('intelligence', { reportsTab: 'ai' })}
                  className="text-xs font-mono text-sky-300 hover:text-sky-200"
                >
                  Open Notes Assistant →
                </button>
              </div>
              <p className="text-[11px] text-sky-200/90">
                Summaries only. Alerts come from fixed rules, never from AI.
              </p>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 leading-relaxed pt-2 border-t border-slate-800/70 max-h-48 overflow-y-auto">
                {copilotBrief.answer}
              </pre>
            </section>
            </MobileAccordion>
            </HudStaggerItem>
          </HudStaggerGroup>
        </div>
      )}
    </div>
  );
};
