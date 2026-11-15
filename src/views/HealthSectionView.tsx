import React, { useEffect, useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type {
  AstronautProfile,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  EarthMetricStats,
  ExerciseRecord,
  HealthTab,
  ImmuneRecord,
  JournalEntry,
  MetricId,
  OtherHealthSubTab,
  RadiationRecord,
  ScoredSignalDay,
  SignalBaseline,
} from '../types/aeromed';
import {
  CardiovascularView,
  PhysicalActivityView,
  SleepCircadianView,
  TemperatureView,
} from './SystemModulesViews';
import {
  BoneMusculoskeletalView,
  ImmuneHealthView,
  RadiationView,
  WellbeingView,
} from './ClinicalDomainViews';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import { HealthMonitoringView } from './HealthMonitoringView';
import { HUD_JELLY_SPRING, JellySegmentedControl } from '../components/HudMotion';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import {
  SIGNAL_DISPLAY_LABELS,
  SIGNAL_PLAIN_ENGLISH_TOOLTIPS,
  TermTooltip,
} from '../components/StatusHelpers';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';

const CORE_FIVE_SIGNALS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

function buildEmptySignalEval(metricId: MetricId): ScoredSignalDay {
  return {
    metric_id: metricId,
    raw_value: null,
    transformed_value: null,
    unit: ENGINE_CONFIG.metrics[metricId].unit,
    quality: {
      confidence: 'Insufficient',
      quality_pass: false,
      alert_mode: 'SUPPRESSED',
      reason_codes: ['No reading recorded'],
      eligible: false,
    },
    score_m: null,
    concern_c: null,
    raw_diff: null,
    ewma_c: null,
    ewma_drift_flag: false,
    no_score_reason: 'No reading',
    source_mode: 'SIMULATED_DATA',
    timestamp: '',
  };
}

interface HealthSectionViewProps {
  activeTab: HealthTab;
  onChangeTab: (t: HealthTab) => void;
  otherSubTab: OtherHealthSubTab;
  onChangeOtherSubTab: (t: OtherHealthSubTab) => void;
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  currentEval?: DailyEvaluation;
  earthStats: Record<MetricId, EarthMetricStats>;
  dayCycleMinutes: number;
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  radiation: RadiationRecord[];
  journal: JournalEntry[];
  onAddManualMeasurement: (entry: {
    day_id: number;
    metric_id: MetricId;
    raw_value: number;
    quality_pass: boolean;
  }) => void;
  onAddExercise: (rec: Omit<ExerciseRecord, 'id' | 'timestamp'>) => void;
  onAddBone: (rec: Omit<BoneMusculoskeletalRecord, 'id' | 'timestamp'>) => void;
  onAddImmune: (rec: Omit<ImmuneRecord, 'id' | 'timestamp'>) => void;
  onAddRadiation: (rec: Omit<RadiationRecord, 'id' | 'timestamp'>) => void;
  isCheckinCompleted?: boolean;
  focusCheckinSignal?: number;
  onAddCheckin: (entry: Omit<JournalEntry, 'id' | 'timestamp' | 'synced'>) => Promise<boolean> | boolean | void;
}

const HEALTH_TABS: Array<{ id: HealthTab; label: string }> = [
  { id: 'cardiovascular', label: 'Cardiovascular' },
  { id: 'sleep', label: 'Sleep & Circadian' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'activity', label: 'Activity & Recovery' },
  { id: 'wellbeing', label: 'Wellness Check-In' },
  { id: 'other', label: 'Other Health' },
];

export const HealthSectionView: React.FC<HealthSectionViewProps> = ({
  activeTab,
  onChangeTab,
  otherSubTab,
  onChangeOtherSubTab,
  profile,
  currentDay,
  dailyList,
  baselines,
  currentEval,
  earthStats,
  dayCycleMinutes,
  exercise,
  bone,
  immune,
  radiation,
  journal,
  onAddManualMeasurement,
  onAddExercise,
  onAddBone,
  onAddImmune,
  onAddRadiation,
  isCheckinCompleted = false,
  focusCheckinSignal = 0,
  onAddCheckin,
}) => {
  const [showRawAudit, setShowRawAudit] = useState(false);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (focusCheckinSignal > 0) {
      setShowRawAudit(false);
    }
  }, [focusCheckinSignal]);

  const daily45 = useMemo<DailyEvaluation[]>(() => {
    const byDay = new Map(dailyList.map((d) => [d.day_id, d]));
    const out: DailyEvaluation[] = [];
    for (let day = 1; day <= 45; day++) {
      const existing = byDay.get(day);
      if (existing) {
        out.push(existing);
      } else {
        out.push({
          astronaut_id: profile.id,
          day_id: day,
          date_label: `Day ${day}`,
          signals: {
            resting_hr: buildEmptySignalEval('resting_hr'),
            hrv_rmssd: buildEmptySignalEval('hrv_rmssd'),
            sleep_duration: buildEmptySignalEval('sleep_duration'),
            sleep_timing: buildEmptySignalEval('sleep_timing'),
            skin_temp_dev: buildEmptySignalEval('skin_temp_dev'),
          },
          rolling_28d: {},
          scored_signal_count: 0,
          overall_confidence: 'Insufficient',
          data_quality_warning: true,
          shown_tier: 'None',
          raw_tier: 'None',
          hysteresis_hold_days: 0,
          active_rules: [],
          crew_banner_r7: false,
          r7_related_crew: [],
        });
      }
    }
    return out;
  }, [dailyList, profile.id]);

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Unified Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-b border-slate-800/75 pb-3 md:pb-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-100">
            Astronaut Detail
          </h1>
          <p className="text-xs md:text-sm text-slate-400 mt-1">
            {getCrewNumberLabel(profile.id)} · {profile.name} ({profile.callsign}) · Mission Day {currentDay}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowRawAudit((v) => !v)}
          className={`hud-btn-primary inline-flex items-center justify-center gap-1.5 px-3 py-2 md:py-1.5 rounded-md border text-xs font-medium self-start md:self-auto whitespace-nowrap ${
            showRawAudit
              ? 'border-sky-400/45 bg-sky-500/18 text-sky-100'
              : 'border-slate-700/80 bg-[#0B101B]/80 text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{showRawAudit ? 'Back to Modules' : 'Signal Audit & Manual Entry'}</span>
        </button>
      </div>

      {/* 5-Signal 45-Day Overview Charts with Shaded D1-14 Normal Range & Current Day Marker */}
      {!showRawAudit && (
        <section
          aria-label="Core 5 Physiological Signals (Days 1 to 45)"
          className="oc-surface rounded-xl p-4 md:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                5-Signal Overview (Days 1–45)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Green shaded band = personal normal range (from Days 1–14). Blue line = current day (Day {currentDay}).
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {currentEval?.scored_signal_count ?? 0} of 5 signals valid today
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {CORE_FIVE_SIGNALS.map((metricId) => {
              const spec = ENGINE_CONFIG.metrics[metricId];
              const sig = currentEval?.signals[metricId];
              const base = baselines[metricId];
              const val = sig?.raw_value;
              const valStr =
                val !== null && val !== undefined && sig?.quality.eligible
                  ? metricId === 'sleep_timing'
                    ? `${val >= 0 ? '+' : ''}${val.toFixed(0)} ${spec.unit}`
                    : `${val.toFixed(spec.precision)} ${spec.unit}`
                  : 'MISSING';
              const scoreC = sig?.concern_c;
              return (
                <div
                  key={metricId}
                  className="rounded-lg border border-slate-800/85 bg-[#080C15] p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-medium text-slate-200">
                      <TermTooltip
                        term={SIGNAL_DISPLAY_LABELS[metricId]}
                        explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS[metricId]}
                      />
                    </div>
                    <div className="text-right font-mono tabular-nums text-xs shrink-0">
                      <span className="font-semibold text-slate-100">{valStr}</span>
                      <span
                        className={`ml-2 ${
                          scoreC !== null && scoreC !== undefined && scoreC >= 2.0
                            ? 'text-red-300'
                            : scoreC !== null && scoreC !== undefined && scoreC >= 1.5
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        c {scoreC !== null && scoreC !== undefined ? scoreC.toFixed(1) : '—'}
                      </span>
                    </div>
                  </div>

                  <TelemetryChart
                    metricId={metricId}
                    daily={daily45}
                    baseline={base}
                    selectedDay={currentDay}
                    height={146}
                    compact
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Sub-Navigation Tabs with Jelly Spring Indicator */}
      <LayoutGroup id="health-section-tabs">
        <div
          role="tablist"
          aria-label="Health Monitoring Domains"
          className="oc-scroll-tabs flex flex-nowrap items-center gap-1 p-1 rounded-lg bg-[#080C15]/80 backdrop-blur-md border border-slate-700/60 overflow-x-auto w-full md:w-fit max-w-full"
        >
          {HEALTH_TABS.map((tab) => {
            const active = !showRawAudit && activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setShowRawAudit(false);
                  onChangeTab(tab.id);
                }}
                className={`relative z-10 min-h-[44px] md:min-h-0 px-3.5 py-2 md:py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors active:scale-[0.97] ${
                  active ? 'text-sky-100' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="health-section-tab-pill"
                    transition={reducedMotion ? { duration: 0.01 } : HUD_JELLY_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md -z-10 bg-sky-400/20 border border-sky-400/45 shadow-[0_0_16px_-4px_rgba(56,189,248,0.45)]"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* Content Area */}
      <motion.div
        key={showRawAudit ? 'raw-audit' : activeTab === 'other' ? `other-${otherSubTab}` : activeTab}
        initial={reducedMotion ? false : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0.01 : 0.28, ease: [0.16, 1, 0.3, 1] }}
      >
        {showRawAudit ? (
          <HealthMonitoringView
            astronautId={profile.id}
            currentDay={currentDay}
            dailyList={dailyList}
            baselines={baselines}
            onAddManualMeasurement={onAddManualMeasurement}
          />
        ) : (
          <>
            {activeTab === 'cardiovascular' && (
              <CardiovascularView
                profile={profile}
                currentDay={currentDay}
                dailyList={dailyList}
                baselines={baselines}
                earthStats={earthStats}
                exercise={exercise}
              />
            )}

            {activeTab === 'sleep' && (
              <SleepCircadianView
                profile={profile}
                currentDay={currentDay}
                dailyList={dailyList}
                baselines={baselines}
                earthStats={earthStats}
                dayCycleMinutes={dayCycleMinutes}
              />
            )}

            {activeTab === 'temperature' && (
              <TemperatureView
                currentDay={currentDay}
                dailyList={dailyList}
                baselines={baselines}
                earthStats={earthStats}
              />
            )}

            {activeTab === 'activity' && (
              <PhysicalActivityView
                astronautId={profile.id}
                currentDay={currentDay}
                exercise={exercise}
                onAddExercise={onAddExercise}
              />
            )}

            {activeTab === 'wellbeing' && (
              <WellbeingView
                astronautId={profile.id}
                currentDay={currentDay}
                journal={journal}
                dailyList={dailyList}
                exercise={exercise}
                isCheckinCompleted={isCheckinCompleted}
                focusCheckinSignal={focusCheckinSignal}
                onAddCheckin={onAddCheckin}
              />
            )}

            {activeTab === 'other' && (
              <div className="space-y-5">
                <JellySegmentedControl
                  layoutId="health-other-subtab"
                  size="sm"
                  ariaLabel="Other Health Domain Sub-Tabs"
                  value={otherSubTab}
                  onChange={(sub) => onChangeOtherSubTab(sub)}
                  options={[
                    { id: 'bone', label: 'Bone & Musculoskeletal' },
                    { id: 'immune', label: 'Immune Health' },
                  ]}
                />

                {otherSubTab === 'bone' && (
                  <BoneMusculoskeletalView
                    astronautId={profile.id}
                    currentDay={currentDay}
                    records={bone}
                    exercise={exercise}
                    onAddRecord={onAddBone}
                  />
                )}

                {otherSubTab === 'immune' && (
                  <ImmuneHealthView
                    astronautId={profile.id}
                    currentDay={currentDay}
                    records={immune}
                    currentEval={currentEval}
                    onAddRecord={onAddImmune}
                  />
                )}
              </div>
            )}

            {activeTab === 'radiation' && (
              <RadiationView
                astronautId={profile.id}
                currentDay={currentDay}
                records={radiation}
                onAddRadiation={onAddRadiation}
              />
            )}
          </>
        )}
      </motion.div>
    </div>
  );
};
