import React, { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import type {
  AlertRecord,
  AstronautProfile,
  BehavioralDayResult,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  EarthMetricStats,
  ExerciseRecord,
  HealthTab,
  ImmuneRecord,
  MetricId,
  NavSection,
  OtherHealthSubTab,
  RadiationRecord,
  RiskCategory,
  SignalBaseline,
} from '../types/aeromed';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { QualityText, SourceModeText, TierIndicator } from '../components/StatusHelpers';
import { LiveSyncStrip, type LiveSyncControlsProps } from '../components/LiveSyncStrip';
import { TwinCategoryDrilldown } from '../components/TwinCategoryDrilldown';
import {
  HUD_JELLY_SPRING,
  JellySegmentedControl,
  MinimalOrbitalLoader,
  MobileAccordion,
} from '../components/HudMotion';
import {
  TWIN_CATEGORIES,
  TWIN_METRIC_ORDER,
  TWIN_VIEW_MODES,
  buildTwinTelemetrySnapshot,
  type TwinCategoryId,
  type TwinFocusView,
  type TwinMetricKey,
} from '../three/twinModel';
import { TwinSchematic2D } from '../three/TwinSchematic2D';
import { getCrewNumberLabel } from '../engine/config';

const LazyAstronautTwinCanvas = lazy(() => import('../three/AstronautTwinCanvas'));

class TwinWebGLErrorBoundary extends Component<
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

export interface DigitalTwinViewProps {
  profile: AstronautProfile;
  currentDay: number;
  onChangeDay: (day: number) => void;
  dailyList: DailyEvaluation[];
  currentEval?: DailyEvaluation;
  baselines: Record<MetricId, SignalBaseline>;
  earthStats: Record<MetricId, EarthMetricStats>;
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  radiation: RadiationRecord[];
  behavioralDay?: BehavioralDayResult;
  alerts: AlertRecord[];
  liveSync: LiveSyncControlsProps;
  initialCategory?: TwinCategoryId | null;
  onConsumeInitialCategory?: () => void;
  onTriggerRedFlag: () => void;
  onOpenPacket?: (alert: AlertRecord) => void;
  onViewCategoryHistory: (category: RiskCategory, primarySignal: MetricId | 'all') => void;
  onNavigate: (
    section: NavSection,
    opts?: { healthTab?: HealthTab; otherSubTab?: OtherHealthSubTab }
  ) => void;
}

export const DigitalTwinView: React.FC<DigitalTwinViewProps> = ({
  profile,
  currentDay,
  onChangeDay,
  dailyList,
  currentEval,
  baselines,
  earthStats,
  exercise,
  bone,
  immune,
  radiation,
  behavioralDay,
  alerts,
  liveSync,
  initialCategory = null,
  onConsumeInitialCategory,
  onTriggerRedFlag,
  onOpenPacket,
  onViewCategoryHistory,
  onNavigate,
}) => {
  const [activeCategory, setActiveCategory] = useState<TwinCategoryId | null>(initialCategory);
  const [hotspotMode, setHotspotMode] = useState<'categories' | 'metrics'>('categories');
  const [visualizationMode, setVisualizationMode] = useState<'mission' | 'anatomy'>('mission');
  const [visorOpen, setVisorOpen] = useState<boolean>(true);
  const [focusView, setFocusView] = useState<TwinFocusView>('overall');
  const [selectedMetric, setSelectedMetric] = useState<TwinMetricKey>('resting_hr');
  const [simpleMode, setSimpleMode] = useState<boolean>(false);
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [force2D, setForce2D] = useState<boolean>(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [resetCameraSignal, setResetCameraSignal] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const reducedMotion = useReducedMotion();

  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialCategory) {
      setActiveCategory(initialCategory);
      const catMeta = TWIN_CATEGORIES.find((c) => c.id === initialCategory);
      if (catMeta) {
        setFocusView(catMeta.focusView);
        setSelectedMetric(catMeta.defaultMetric);
      }
      onConsumeInitialCategory?.();
    }
  }, [initialCategory, onConsumeInitialCategory]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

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

  const activeIndicator = snapshot.indicators[selectedMetric];
  const activeViewMeta = TWIN_VIEW_MODES.find((v) => v.id === focusView) || TWIN_VIEW_MODES[0];
  const show2D = force2D || Boolean(webglError);

  const handleSelectCategory = (catId: TwinCategoryId) => {
    setActiveCategory(catId);
    const meta = TWIN_CATEGORIES.find((c) => c.id === catId);
    if (meta) {
      setFocusView(meta.focusView);
      setSelectedMetric(meta.defaultMetric);
    }
  };

  const handleBackToOverview = () => {
    setActiveCategory(null);
    setFocusView('overall');
    setResetCameraSignal((n) => n + 1);
  };

  const handleSelectView = (nextView: TwinFocusView) => {
    setFocusView(nextView);
    const meta = TWIN_VIEW_MODES.find((v) => v.id === nextView);
    if (meta && nextView !== 'overall') {
      setSelectedMetric(meta.primaryMetric);
    }
  };

  const handleResetCamera = () => {
    if (!activeCategory) setFocusView('overall');
    setResetCameraSignal((n) => n + 1);
  };

  const handleToggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
          setIsFullscreen(true);
          return;
        }
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
        setIsFullscreen(false);
        return;
      }
    } catch {
      // Fallback for iframe environments restricting native fullscreen
    }
    setIsFullscreen((prev) => !prev);
  };

  const statusTextClass = (status: typeof activeIndicator.status) => {
    if (status === 'elevated') return 'text-red-300';
    if (status === 'watch') return 'text-amber-300';
    if (status === 'missing') return 'text-slate-400';
    return 'text-sky-300';
  };

  const statusDotClass = (status: typeof activeIndicator.status) => {
    if (status === 'elevated') return 'bg-red-400';
    if (status === 'watch') return 'bg-amber-400';
    if (status === 'missing') return 'bg-slate-500';
    return 'bg-sky-400';
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800/75 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-100">Astronaut Digital Twin</h1>
          <p className="text-sm text-slate-400 mt-1">
            {getCrewNumberLabel(profile.id)} · {profile.name} ({profile.callsign}) · Mission Day {currentDay}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TierIndicator tier={snapshot.overallTier} />

          <JellySegmentedControl
            layoutId="twin-viz-mode"
            size="xs"
            ariaLabel="Digital Twin Visualization Mode"
            value={visualizationMode}
            onChange={setVisualizationMode}
            options={[
              { id: 'mission', label: 'Suit' },
              { id: 'anatomy', label: 'Anatomy' },
            ]}
          />

          {visualizationMode === 'mission' && (
            <button
              type="button"
              onClick={() => setVisorOpen((v) => !v)}
              className={`hud-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap ${
                visorOpen
                  ? 'bg-sky-500/18 border-sky-400/45 text-sky-100'
                  : 'bg-[#0b101b]/80 border-slate-700/70 text-slate-300'
              }`}
              title={visorOpen ? 'Lower EVA sun-visor' : 'Raise visor to inspect human face'}
            >
              <span>{visorOpen ? 'Visor Clear' : 'Visor Tinted'}</span>
            </button>
          )}

          <JellySegmentedControl
            layoutId="twin-hotspot-mode"
            size="xs"
            ariaLabel="Digital Twin Hotspot Mode"
            value={hotspotMode}
            onChange={setHotspotMode}
            options={[
              { id: 'categories', label: 'Regions' },
              { id: 'metrics', label: 'Sensors' },
            ]}
          />

          <button
            type="button"
            onClick={() => setSimpleMode((v) => !v)}
            className={`hud-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap ${
              simpleMode
                ? 'bg-sky-500/18 border-sky-400/45 text-sky-100'
                : 'bg-[#0b101b]/80 border-slate-700/70 text-slate-300'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{simpleMode ? 'Markers Off' : 'Markers'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (webglError) setWebglError(null);
              setForce2D((v) => !v);
            }}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#0b101b]/80 text-xs font-medium text-slate-200"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{show2D ? '3D' : '2D'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetCamera}
            disabled={show2D}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#0b101b]/80 disabled:opacity-40 text-xs font-medium text-slate-200"
            title="Reset 3D camera"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Unified Live Telemetry & Simulation Strip */}
      <LiveSyncStrip {...liveSync} compact />

      {/* Clean Single-Row Category Segmented Selector */}
      <LayoutGroup id="twin-category-selector">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090e19]/75 backdrop-blur-md border border-slate-700/60 overflow-x-auto flex-nowrap oc-scroll-tabs">
          <button
            type="button"
            onClick={handleBackToOverview}
            className={`relative z-10 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors active:scale-[0.97] ${
              activeCategory === null
                ? 'text-sky-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {activeCategory === null && (
              <motion.span
                layoutId="twin-category-pill"
                transition={reducedMotion ? { duration: 0.01 } : HUD_JELLY_SPRING}
                aria-hidden="true"
                className="absolute inset-0 rounded-md -z-10 bg-sky-400/20 border border-sky-400/45 shadow-[0_0_16px_-4px_rgba(56,189,248,0.45)]"
              />
            )}
            <span className="relative z-10">Overview</span>
          </button>
          {TWIN_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => (active ? handleBackToOverview() : handleSelectCategory(cat.id))}
                title={cat.regionLabel}
                className={`relative z-10 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors active:scale-[0.97] ${
                  active
                    ? 'text-sky-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="twin-category-pill"
                    transition={reducedMotion ? { duration: 0.01 } : HUD_JELLY_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md -z-10 bg-sky-400/20 border border-sky-400/45 shadow-[0_0_16px_-4px_rgba(56,189,248,0.45)]"
                  />
                )}
                <span className="relative z-10">{cat.label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* Main Workspace: Smooth Split Transition between Complete Twin Overview & Category Drill-Down */}
      <div
        ref={stageRef}
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 bg-[#060911] oc-safe-overlay flex flex-col lg:flex-row gap-5 overflow-y-auto items-start'
            : 'flex flex-col lg:flex-row gap-5 items-start'
        }
      >
        {/* 3D Astronaut Spatial Stage — glides smoothly left via Flexbox width (ResizeObserver updates WebGL without scaling) */}
        <section
          className={`w-full shrink-0 ${
            activeCategory !== null
              ? 'lg:w-[41%] lg:sticky lg:top-20 min-h-[380px] sm:min-h-[440px] lg:h-[640px]'
              : 'lg:w-[66%] min-h-[380px] sm:min-h-[480px] lg:min-h-[600px]'
          } oc-surface rounded-lg relative overflow-hidden flex flex-col justify-between bg-[#060911] ${
            reducedMotion ? '' : 'transition-[width,min-height] duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]'
          }`}
        >
          {/* Active 3D or 2D Canvas Surface */}
          <div className="absolute inset-0">
            {show2D ? (
              <TwinSchematic2D
                snapshot={snapshot}
                selectedMetric={selectedMetric}
                focusView={focusView}
                activeCategory={activeCategory}
                hotspotMode={hotspotMode}
                simpleMode={simpleMode}
                onSelectMetric={setSelectedMetric}
                onSelectCategory={handleSelectCategory}
                fallbackReason={webglError}
              />
            ) : (
              <TwinWebGLErrorBoundary
                onError={(msg) => setWebglError(msg)}
                fallback={
                  <TwinSchematic2D
                    snapshot={snapshot}
                    selectedMetric={selectedMetric}
                    focusView={focusView}
                    activeCategory={activeCategory}
                    hotspotMode={hotspotMode}
                    simpleMode={simpleMode}
                    onSelectMetric={setSelectedMetric}
                    onSelectCategory={handleSelectCategory}
                    fallbackReason="WebGL fallback active"
                  />
                }
              >
                <Suspense
                  fallback={
                    <div className="w-full h-full flex items-center justify-center bg-[#060910]">
                      <MinimalOrbitalLoader label="Loading 3D Twin…" size="sm" />
                    </div>
                  }
                >
                  <LazyAstronautTwinCanvas
                    snapshot={snapshot}
                    selectedMetric={selectedMetric}
                    focusView={focusView}
                    activeCategory={activeCategory}
                    hotspotMode={hotspotMode}
                    visualizationMode={visualizationMode}
                    visorOpen={visorOpen}
                    simpleMode={simpleMode}
                    resetCameraSignal={resetCameraSignal}
                    pulsedMetrics={liveSync.pipelineMeta.lastUpdatedMetrics as TwinMetricKey[] | undefined}
                    pulseTimestamp={liveSync.pipelineMeta.lastSyncAt}
                    onSelectMetric={setSelectedMetric}
                    onSelectCategory={handleSelectCategory}
                    onWebGLUnavailable={(reason) =>
                      setWebglError(reason || 'WebGL2 unavailable on current display driver')
                    }
                  />
                </Suspense>
              </TwinWebGLErrorBoundary>
            )}
          </div>

          {/* Quiet Top Bar Inside Stage (solid surface, zero backdrop-blur) */}
          <div className="relative z-10 pointer-events-none p-4 flex items-start justify-between gap-3">
            <div className="pointer-events-auto px-3 py-1.5 rounded-md bg-[#090e19]/92 border border-slate-800/85 text-[11px] font-mono text-slate-300">
              <span>{profile.missionId}</span>
              <span className="text-slate-600 mx-1.5">·</span>
              <span>
                {visualizationMode === 'anatomy'
                  ? activeCategory === 'sleep'
                    ? 'Anatomy · Circadian orientation (no brain EEG)'
                    : activeCategory === 'immune'
                    ? 'Anatomy · Sentinel model (no immune assay)'
                    : 'Anatomy · Non-diagnostic physiological view'
                  : 'Drag to orbit · Scroll to zoom'}
              </span>
            </div>

            <div className="pointer-events-auto flex items-center gap-2">
              {snapshot.missingCount > 0 && (
                <span className="px-2.5 py-1 rounded-md bg-[#090e19]/92 border border-slate-700/85 text-[11px] font-mono text-slate-400">
                  {snapshot.missingCount}/6 unavailable
                </span>
              )}
              <button
                type="button"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
                className="twin-stage-btn hud-btn-subtle p-2 rounded-md bg-[#090e19]/88 backdrop-blur-md border border-slate-700/75 text-slate-300 hover:text-sky-200"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Collapsible Bottom Control Dock */}
          <div className="relative z-10 p-3 sm:p-4 flex justify-center pointer-events-none">
            <div className="pointer-events-auto w-full max-w-[700px] rounded-lg bg-[#090e19]/82 backdrop-blur-md border border-slate-700/70 shadow-lg">
              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs min-w-0">
                  <span className="font-mono text-sky-300 truncate">
                    {activeCategory
                      ? TWIN_CATEGORIES.find((c) => c.id === activeCategory)?.label
                      : activeViewMeta.label}
                  </span>
                  <span className="hidden sm:inline text-slate-500">·</span>
                  <span className="hidden sm:inline text-slate-400 truncate max-w-[340px]">
                    {activeCategory
                      ? TWIN_CATEGORIES.find((c) => c.id === activeCategory)?.regionLabel
                      : activeViewMeta.description}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDockExpanded((v) => !v)}
                  className="twin-stage-btn hud-btn-subtle inline-flex items-center gap-1 px-2 py-1 rounded border border-transparent text-[11px] font-mono text-slate-400 hover:text-slate-200 shrink-0"
                >
                  <span>{dockExpanded ? 'Hide Controls' : 'Views'}</span>
                  {dockExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {dockExpanded && (
                <div className="px-3 pb-3 pt-1.5 border-t border-slate-800/80 space-y-2">
                  <LayoutGroup id="twin-dock-view-modes">
                    <div className="flex flex-nowrap md:flex-wrap overflow-x-auto oc-scroll-tabs gap-1.5">
                      {TWIN_VIEW_MODES.map((mode) => {
                        const active = !activeCategory && focusView === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => {
                              setActiveCategory(null);
                              handleSelectView(mode.id);
                            }}
                            className={`twin-stage-btn relative z-10 px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 border transition-colors active:scale-[0.97] ${
                              active
                                ? 'border-transparent text-sky-100'
                                : 'bg-[#060910]/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="twin-dock-view-pill"
                                transition={reducedMotion ? { duration: 0.01 } : HUD_JELLY_SPRING}
                                aria-hidden="true"
                                className="absolute inset-0 rounded -z-10 bg-sky-400/20 border border-sky-400/45 shadow-[0_0_14px_-4px_rgba(56,189,248,0.45)]"
                              />
                            )}
                            <span className="relative z-10">{mode.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </LayoutGroup>

                  {/* Mobile / Direct 6-Indicator Quick Selector */}
                  <div className="flex flex-nowrap overflow-x-auto oc-scroll-tabs gap-1.5 sm:hidden">
                    {TWIN_METRIC_ORDER.map((id) => {
                      const ind = snapshot.indicators[id];
                      const active = selectedMetric === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSelectedMetric(id)}
                          className={`twin-stage-btn hud-btn-subtle px-2 py-1 rounded text-[11px] font-mono border whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                              : 'bg-[#060910] border-slate-800 text-slate-400'
                          }`}
                        >
                          {ind.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right Column: Expanded Category Drill-Down OR Default 6-Sensor Overview Inspector */}
        <div className="flex-1 min-w-0 w-full">
          <AnimatePresence mode="wait" initial={false}>
            {activeCategory !== null ? (
              <motion.div
                key={`drilldown-${activeCategory}`}
                initial={reducedMotion ? false : { opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 16 }}
                transition={
                  reducedMotion
                    ? { duration: 0.01 }
                    : { duration: 0.26, ease: [0.16, 1, 0.3, 1] }
                }
              >
                <TwinCategoryDrilldown
                  categoryId={activeCategory}
                  onSelectCategory={handleSelectCategory}
                  onBackToOverview={handleBackToOverview}
                  profile={profile}
                  currentDay={currentDay}
                  onChangeDay={onChangeDay}
                  dailyList={dailyList}
                  currentEval={currentEval}
                  baselines={baselines}
                  earthStats={earthStats}
                  exercise={exercise}
                  bone={bone}
                  immune={immune}
                  alerts={alerts}
                  snapshot={snapshot}
                  inputMode={liveSync.inputMode}
                  onSelectMetricOnTwin={(m) => {
                    setSelectedMetric(m);
                  }}
                  onTriggerRedFlag={onTriggerRedFlag}
                  onOpenPacket={onOpenPacket}
                  onViewCategoryHistory={onViewCategoryHistory}
                />
              </motion.div>
            ) : (
              <motion.aside
                key="twin-overview-inspector"
                initial={reducedMotion ? false : { opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: 14 }}
                transition={
                  reducedMotion
                    ? { duration: 0.01 }
                    : { duration: 0.24, ease: [0.16, 1, 0.3, 1] }
                }
                className="flex flex-col gap-4"
              >
                <div className="oc-surface rounded-lg p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-mono text-sky-300">
                        {activeIndicator.sensorSite}
                      </div>
                      <h2 className="text-lg font-semibold text-slate-100 mt-0.5">
                        {activeIndicator.label}
                      </h2>
                    </div>
                    <QualityText confidence={activeIndicator.confidence} />
                  </div>

                  <div className="pt-3 border-t border-slate-800/70">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Day {currentDay} Reading</span>
                      {activeIndicator.sourceMode && (
                        <SourceModeText mode={activeIndicator.sourceMode} />
                      )}
                    </div>

                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span className="font-mono tabular-nums text-3xl font-semibold text-slate-100">
                        {activeIndicator.latestDisplay}
                      </span>
                      {activeIndicator.unit &&
                        activeIndicator.latestDisplay !== 'Unavailable' &&
                        activeIndicator.latestDisplay !== 'No log today' && (
                          <span className="font-mono text-sm text-slate-400">
                            {activeIndicator.unit}
                          </span>
                        )}
                    </div>

                    <div className={`font-mono tabular-nums text-xs mt-1.5 ${statusTextClass(activeIndicator.status)}`}>
                      {activeIndicator.deltaDisplay}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-800/70 border-t border-slate-800/70 text-xs">
                    <div className="py-2 flex items-center justify-between gap-3">
                      <span className="text-slate-400">Personal Baseline</span>
                      <span className="font-mono tabular-nums text-slate-200 text-right">
                        {activeIndicator.baselineDisplay}
                      </span>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <span className="text-slate-400">7-Day Trend</span>
                      <span className="font-mono tabular-nums text-slate-200 text-right">
                        {activeIndicator.trend7dDisplay}
                      </span>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <span className="text-slate-400">Measured At</span>
                      <span className="font-mono tabular-nums text-slate-300 text-right">
                        {activeIndicator.timestampDisplay}
                      </span>
                    </div>
                    {activeIndicator.concernC !== null && (
                      <div className="py-2 flex items-center justify-between gap-3">
                        <span className="text-slate-400">Concern Score (c)</span>
                        <span className="font-mono tabular-nums text-slate-200">
                          {activeIndicator.concernC.toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed pt-3 border-t border-slate-800/70">
                    {activeIndicator.caveat}
                  </p>

                  {snapshot.activeAlertsForDay.length > 0 && (
                    <div className="rounded-md bg-amber-500/8 border border-amber-500/25 p-3 space-y-1">
                      <div className="text-[11px] font-mono text-amber-300">
                        Active Day {currentDay} Rule ({snapshot.activeAlertsForDay[0].rule_id})
                      </div>
                      <div className="text-xs text-slate-200">
                        {snapshot.activeAlertsForDay[0].title}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const catMap: Record<TwinMetricKey, TwinCategoryId> = {
                          resting_hr: 'cardiovascular',
                          hrv_rmssd: 'cardiovascular',
                          sleep_duration: 'sleep',
                          sleep_timing: 'sleep',
                          activity: 'bone',
                          skin_temp_dev: 'immune',
                        };
                        handleSelectCategory(catMap[selectedMetric]);
                      }}
                      className="hud-btn-primary inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-sky-500/18 hover:bg-sky-500/26 border border-sky-400/45 text-xs font-medium text-sky-100"
                    >
                      <span>Category Drill-Down</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('health', activeIndicator.target)}
                      className="hud-btn-subtle inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#080C15]/80 border border-slate-700/70 text-xs font-medium text-slate-200"
                    >
                      <span>Health Module</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <MobileAccordion
                  title="All 6 Twin Sensors & Context Notes"
                  subtitle="Tap to switch active indicator or view domain summaries"
                  badge={`${TWIN_METRIC_ORDER.length} sensors`}
                >
                  <div className="oc-surface rounded-lg divide-y divide-slate-800/70">
                    {TWIN_METRIC_ORDER.map((id) => {
                      const item = snapshot.indicators[id];
                      const active = selectedMetric === id;
                      const valueStr =
                        item.latestDisplay === 'Unavailable' || item.latestDisplay === 'No log today'
                          ? item.latestDisplay
                          : `${item.latestDisplay}${item.unit ? ` ${item.unit}` : ''}`;

                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setSelectedMetric(id)}
                          className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors active:scale-[0.99] ${
                            active ? 'bg-sky-400/12' : 'hover:bg-slate-800/35'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDotClass(item.status)}`} />
                            <span className="font-medium text-slate-200 truncate">{item.shortLabel}</span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-300 shrink-0">
                            {valueStr}
                          </span>
                        </button>
                      );
                    })}

                    <div className="px-4 py-3 text-[11px] text-slate-400 space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Behavioral Wellness Check-In</span>
                        <span className="font-mono text-slate-300 text-right">{snapshot.contextNotes.behavioralSummary}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Musculoskeletal</span>
                        <span className="font-mono text-slate-300 text-right">{snapshot.contextNotes.boneSummary}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Dosimetry</span>
                        <span className="font-mono text-slate-300 text-right">{snapshot.contextNotes.radiationSummary}</span>
                      </div>
                    </div>
                  </div>
                </MobileAccordion>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
