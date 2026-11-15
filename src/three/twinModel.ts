import type {
  AlertRecord,
  AstronautProfile,
  BehavioralDayResult,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  DataSourceMode,
  ExerciseRecord,
  HealthTab,
  ImmuneRecord,
  MetricId,
  OtherHealthSubTab,
  QualityConfidence,
  RadiationRecord,
  RiskCategory,
  SignalBaseline,
  TierLevel,
} from '../types/aeromed';
import { ENGINE_CONFIG } from '../engine/config';

export type TwinMetricKey =
  | 'resting_hr'
  | 'hrv_rmssd'
  | 'sleep_duration'
  | 'sleep_timing'
  | 'activity'
  | 'skin_temp_dev';

export type TwinCategoryId = 'cardiovascular' | 'sleep' | 'bone' | 'immune';

export type TwinFocusView =
  | 'overall'
  | 'cardiovascular'
  | 'sleep'
  | 'activity'
  | 'temperature'
  | 'bone'
  | 'immune';

export type TwinSignalStatus = 'nominal' | 'watch' | 'elevated' | 'missing';

export interface TwinIndicatorState {
  id: TwinMetricKey;
  viewGroup: Exclude<TwinFocusView, 'overall'>;
  label: string;
  shortLabel: string;
  sensorSite: string;
  latestDisplay: string;
  unit: string;
  baselineDisplay: string;
  deltaDisplay: string;
  trend7dDisplay: string;
  confidence: QualityConfidence;
  timestampDisplay: string;
  sourceMode: DataSourceMode | null;
  concernC: number | null;
  status: TwinSignalStatus;
  caveat: string;
  target: {
    healthTab: HealthTab;
    otherSubTab?: OtherHealthSubTab;
  };
}

export interface TwinTelemetrySnapshot {
  astronautId: string;
  dayId: number;
  overallTier: TierLevel;
  overallStatus: TwinSignalStatus;
  heartRateBpm: number | null;
  indicators: Record<TwinMetricKey, TwinIndicatorState>;
  activeAlertsForDay: AlertRecord[];
  elevatedCount: number;
  missingCount: number;
  contextNotes: {
    boneSummary: string;
    immuneSummary: string;
    radiationSummary: string;
    behavioralSummary: string;
  };
}

export const TWIN_CATEGORIES: Array<{
  id: TwinCategoryId;
  riskCategory: RiskCategory;
  label: string;
  shortLabel: string;
  regionLabel: string;
  summary: string;
  focusView: TwinFocusView;
  defaultMetric: TwinMetricKey;
}> = [
  {
    id: 'cardiovascular',
    riskCategory: 'Cardiovascular',
    label: 'Cardiovascular',
    shortLabel: 'Cardio',
    regionLabel: 'Thoracic / Chest Biometric Region',
    summary: 'Resting heart rate, autonomic HRV (RMSSD), exercise load, and sleep context.',
    focusView: 'cardiovascular',
    defaultMetric: 'resting_hr',
  },
  {
    id: 'sleep',
    riskCategory: 'Sleep and circadian',
    label: 'Sleep & Circadian',
    shortLabel: 'Sleep',
    regionLabel: 'Cranial / Visor Circadian Region',
    summary: 'Sleep duration, circular onset timing drift, quality coverage, and autonomic context.',
    focusView: 'sleep',
    defaultMetric: 'sleep_duration',
  },
  {
    id: 'bone',
    riskCategory: 'Bone and musculoskeletal',
    label: 'Bone & Musculoskeletal',
    shortLabel: 'Musculoskeletal',
    regionLabel: 'Axial Spine & Lower-Limb ARED Region',
    summary: 'Aerobic & resistance adherence, mobility logs, and recovery context (no in-flight BMD).',
    focusView: 'bone',
    defaultMetric: 'activity',
  },
  {
    id: 'immune',
    riskCategory: 'Immune / possible illness',
    label: 'Immune / Possible Illness',
    shortLabel: 'Immune',
    regionLabel: 'Multi-System Wearable & Symptom Region',
    summary: 'Nonspecific multi-signal drift across HR, HRV, sleep, activity, and peripheral skin temp.',
    focusView: 'immune',
    defaultMetric: 'hrv_rmssd',
  },
];

export const TWIN_VIEW_MODES: Array<{
  id: TwinFocusView;
  label: string;
  shortLabel: string;
  description: string;
  primaryMetric: TwinMetricKey;
}> = [
  {
    id: 'overall',
    label: 'Overall Health',
    shortLabel: 'Overall',
    description: 'Full-suit wearable sensor overview across all six monitored streams.',
    primaryMetric: 'resting_hr',
  },
  {
    id: 'cardiovascular',
    label: 'Cardiovascular',
    shortLabel: 'Cardio',
    description: 'Chest harness resting heart rate and autonomic HRV (RMSSD) drift.',
    primaryMetric: 'resting_hr',
  },
  {
    id: 'sleep',
    label: 'Sleep & Circadian',
    shortLabel: 'Sleep',
    description: 'Nocturnal sleep duration and circular timing drift vs. mission schedule.',
    primaryMetric: 'sleep_duration',
  },
  {
    id: 'activity',
    label: 'Activity & Recovery',
    shortLabel: 'Activity',
    description: 'ARED resistance and aerobic countermeasure adherence with HRV recovery.',
    primaryMetric: 'activity',
  },
  {
    id: 'temperature',
    label: 'Temperature Trend',
    shortLabel: 'Temp',
    description: 'Peripheral wrist thermistor deviation (supplementary trend only; not core fever).',
    primaryMetric: 'skin_temp_dev',
  },
];

export const TWIN_METRIC_ORDER: TwinMetricKey[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'activity',
  'skin_temp_dev',
];

function computeMetric7dTrend(
  dailyList: DailyEvaluation[],
  currentDay: number,
  metricId: MetricId,
  precision: number,
  unit: string,
  signed = false
): string {
  const window = dailyList
    .filter((d) => d.day_id <= currentDay && d.day_id >= Math.max(1, currentDay - 6))
    .map((d) => ({
      day: d.day_id,
      val: d.signals[metricId]?.raw_value ?? null,
    }))
    .filter((p): p is { day: number; val: number } => p.val !== null && Number.isFinite(p.val));

  if (window.length < 3) {
    return 'Insufficient 7d trend';
  }

  const splitIdx = Math.floor(window.length / 2);
  const prior = window.slice(0, splitIdx);
  const recent = window.slice(splitIdx);
  const priorMean = prior.reduce((s, p) => s + p.val, 0) / prior.length;
  const recentMean = recent.reduce((s, p) => s + p.val, 0) / recent.length;
  const diff = recentMean - priorMean;
  const sign = diff >= 0 ? '+' : '';
  const suffix = signed ? '' : '';
  return `${sign}${diff.toFixed(precision)} ${unit} vs early wk (${window.length}d)${suffix}`;
}

function formatTimestampShort(iso: string | undefined): string {
  if (!iso) return 'No timestamp';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return `${dt.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function statusFromConcern(
  rawValue: number | null | undefined,
  concernC: number | null | undefined,
  confidence: QualityConfidence | undefined
): TwinSignalStatus {
  if (rawValue === null || rawValue === undefined || confidence === 'Insufficient') {
    return 'missing';
  }
  const c = concernC ?? 0;
  if (c >= 2.0) return 'elevated';
  if (c >= 1.5) return 'watch';
  return 'nominal';
}

export function statusColorHex(status: TwinSignalStatus): number {
  switch (status) {
    case 'elevated':
      return 0xf87171;
    case 'watch':
      return 0xfbbf24;
    case 'missing':
      return 0x64748b;
    default:
      return 0x38bdf8;
  }
}

export function buildTwinTelemetrySnapshot(params: {
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  currentEval?: DailyEvaluation;
  baselines: Record<MetricId, SignalBaseline>;
  exercise?: ExerciseRecord[];
  bone?: BoneMusculoskeletalRecord[];
  immune?: ImmuneRecord[];
  radiation?: RadiationRecord[];
  behavioralDay?: BehavioralDayResult;
  alerts?: AlertRecord[];
}): TwinTelemetrySnapshot {
  const {
    profile,
    currentDay,
    dailyList,
    currentEval,
    baselines,
    exercise = [],
    bone = [],
    immune = [],
    radiation = [],
    behavioralDay,
    alerts = [],
  } = params;

  const activeAlertsForDay = alerts.filter((a) => a.day_id === currentDay || a.rule_id === 'E4');

  const hrSig = currentEval?.signals.resting_hr;
  const hrvSig = currentEval?.signals.hrv_rmssd;
  const sleepDurSig = currentEval?.signals.sleep_duration;
  const sleepTimeSig = currentEval?.signals.sleep_timing;
  const tempSig = currentEval?.signals.skin_temp_dev;

  const hrBase = baselines.resting_hr?.raw_median_display;
  const hrvBase = baselines.hrv_rmssd?.raw_median_display;
  const sleepDurBase = baselines.sleep_duration?.raw_median_display;
  const sleepTimeBase = baselines.sleep_timing?.raw_median_display;
  const tempBase = baselines.skin_temp_dev?.raw_median_display;

  // Exercise / activity telemetry up to currentDay
  const exForDay = exercise
    .filter((e) => e.day_id === currentDay)
    .slice(-1)[0];
  const exRecent7d = exercise.filter(
    (e) => e.day_id <= currentDay && e.day_id >= Math.max(1, currentDay - 6)
  );
  const completed7d = exRecent7d.filter((e) => e.adherence_status === 'Completed').length;
  const avgMin7d =
    exRecent7d.length > 0
      ? exRecent7d.reduce((s, e) => s + e.aerobic_min + e.resistance_min, 0) / exRecent7d.length
      : null;

  let activityStatus: TwinSignalStatus = 'missing';
  if (exForDay) {
    if (exForDay.adherence_status === 'Missed' || exForDay.adherence_status === 'Insufficient Wear') {
      activityStatus = 'watch';
    } else {
      activityStatus = 'nominal';
    }
  } else if (exRecent7d.length > 0) {
    activityStatus = completed7d < 3 ? 'watch' : 'nominal';
  }

  const totalDayMin = exForDay ? exForDay.aerobic_min + exForDay.resistance_min : null;

  const indicators: Record<TwinMetricKey, TwinIndicatorState> = {
    resting_hr: {
      id: 'resting_hr',
      viewGroup: 'cardiovascular',
      label: 'Resting Heart Rate',
      shortLabel: 'Resting HR',
      sensorSite: 'Chest Biometric Harness (PPG / ECG)',
      latestDisplay:
        hrSig?.raw_value !== null && hrSig?.raw_value !== undefined
          ? `${hrSig.raw_value.toFixed(1)}`
          : 'Unavailable',
      unit: 'bpm',
      baselineDisplay:
        hrBase !== null && hrBase !== undefined ? `${hrBase.toFixed(1)} bpm` : 'Collecting',
      deltaDisplay:
        hrSig?.raw_diff !== null && hrSig?.raw_diff !== undefined && hrBase !== null && hrBase !== undefined
          ? `${hrSig.raw_diff >= 0 ? '+' : ''}${hrSig.raw_diff.toFixed(1)} bpm vs ${hrBase.toFixed(1)} bpm base`
          : 'No baseline diff',
      trend7dDisplay: computeMetric7dTrend(dailyList, currentDay, 'resting_hr', 1, 'bpm'),
      confidence: hrSig?.quality.confidence ?? 'Insufficient',
      timestampDisplay: formatTimestampShort(hrSig?.timestamp),
      sourceMode: hrSig?.source_mode ?? null,
      concernC: hrSig?.concern_c ?? null,
      status: statusFromConcern(hrSig?.raw_value, hrSig?.concern_c, hrSig?.quality.confidence),
      caveat: ENGINE_CONFIG.metrics.resting_hr.caveat,
      target: { healthTab: 'cardiovascular' },
    },
    hrv_rmssd: {
      id: 'hrv_rmssd',
      viewGroup: 'cardiovascular',
      label: 'Heart Rate Variability (RMSSD)',
      shortLabel: 'HRV (RMSSD)',
      sensorSite: 'Chest Autonomic Lead (ln-RMSSD)',
      latestDisplay:
        hrvSig?.raw_value !== null && hrvSig?.raw_value !== undefined
          ? `${hrvSig.raw_value.toFixed(1)}`
          : 'Unavailable',
      unit: 'ms',
      baselineDisplay:
        hrvBase !== null && hrvBase !== undefined ? `${hrvBase.toFixed(1)} ms` : 'Collecting',
      deltaDisplay:
        hrvSig?.raw_diff !== null && hrvSig?.raw_diff !== undefined && hrvBase !== null && hrvBase !== undefined
          ? `${hrvSig.raw_diff >= 0 ? '+' : ''}${hrvSig.raw_diff.toFixed(1)} ms vs ${hrvBase.toFixed(1)} ms base`
          : 'No baseline diff',
      trend7dDisplay: computeMetric7dTrend(dailyList, currentDay, 'hrv_rmssd', 1, 'ms'),
      confidence: hrvSig?.quality.confidence ?? 'Insufficient',
      timestampDisplay: formatTimestampShort(hrvSig?.timestamp),
      sourceMode: hrvSig?.source_mode ?? null,
      concernC: hrvSig?.concern_c ?? null,
      status: statusFromConcern(hrvSig?.raw_value, hrvSig?.concern_c, hrvSig?.quality.confidence),
      caveat: ENGINE_CONFIG.metrics.hrv_rmssd.caveat,
      target: { healthTab: 'cardiovascular' },
    },
    sleep_duration: {
      id: 'sleep_duration',
      viewGroup: 'sleep',
      label: 'Sleep Duration',
      shortLabel: 'Sleep Duration',
      sensorSite: 'Visor / Wrist Nocturnal Actigraphy',
      latestDisplay:
        sleepDurSig?.raw_value !== null && sleepDurSig?.raw_value !== undefined
          ? `${sleepDurSig.raw_value.toFixed(2)}`
          : 'Unavailable',
      unit: 'h',
      baselineDisplay:
        sleepDurBase !== null && sleepDurBase !== undefined
          ? `${sleepDurBase.toFixed(2)} h (Plan ${profile.plannedSleepHours} h)`
          : `Plan ${profile.plannedSleepHours} h`,
      deltaDisplay:
        sleepDurSig?.raw_diff !== null && sleepDurSig?.raw_diff !== undefined && sleepDurBase !== null && sleepDurBase !== undefined
          ? `${sleepDurSig.raw_diff >= 0 ? '+' : ''}${sleepDurSig.raw_diff.toFixed(2)} h vs ${sleepDurBase.toFixed(2)} h base`
          : 'No baseline diff',
      trend7dDisplay: computeMetric7dTrend(dailyList, currentDay, 'sleep_duration', 2, 'h'),
      confidence: sleepDurSig?.quality.confidence ?? 'Insufficient',
      timestampDisplay: formatTimestampShort(sleepDurSig?.timestamp),
      sourceMode: sleepDurSig?.source_mode ?? null,
      concernC: sleepDurSig?.concern_c ?? null,
      status: statusFromConcern(
        sleepDurSig?.raw_value,
        sleepDurSig?.concern_c,
        sleepDurSig?.quality.confidence
      ),
      caveat: ENGINE_CONFIG.metrics.sleep_duration.caveat,
      target: { healthTab: 'sleep' },
    },
    sleep_timing: {
      id: 'sleep_timing',
      viewGroup: 'sleep',
      label: 'Sleep Timing & Circadian Alignment',
      shortLabel: 'Sleep Timing',
      sensorSite: 'Circadian Onset Anchor (Circular Residual)',
      latestDisplay:
        sleepTimeSig?.raw_value !== null && sleepTimeSig?.raw_value !== undefined
          ? `${sleepTimeSig.raw_value >= 0 ? '+' : ''}${sleepTimeSig.raw_value.toFixed(0)}`
          : 'Unavailable',
      unit: 'min',
      baselineDisplay:
        sleepTimeBase !== null && sleepTimeBase !== undefined
          ? `${sleepTimeBase >= 0 ? '+' : ''}${sleepTimeBase.toFixed(0)} min (${profile.plannedSleepStartUtc} UTC)`
          : `${profile.plannedSleepStartUtc} UTC target`,
      deltaDisplay:
        sleepTimeSig?.raw_diff !== null && sleepTimeSig?.raw_diff !== undefined && sleepTimeBase !== null && sleepTimeBase !== undefined
          ? `${sleepTimeSig.raw_diff >= 0 ? '+' : ''}${sleepTimeSig.raw_diff.toFixed(0)} min vs ${sleepTimeBase >= 0 ? '+' : ''}${sleepTimeBase.toFixed(0)} min base`
          : 'No baseline diff',
      trend7dDisplay: computeMetric7dTrend(dailyList, currentDay, 'sleep_timing', 0, 'min', true),
      confidence: sleepTimeSig?.quality.confidence ?? 'Insufficient',
      timestampDisplay: formatTimestampShort(sleepTimeSig?.timestamp),
      sourceMode: sleepTimeSig?.source_mode ?? null,
      concernC: sleepTimeSig?.concern_c ?? null,
      status: statusFromConcern(
        sleepTimeSig?.raw_value,
        sleepTimeSig?.concern_c,
        sleepTimeSig?.quality.confidence
      ),
      caveat:
        'Measures nocturnal onset shift vs. planned sleep window; wearable actigraphy does not claim clinical sleep-stage polysomnography.',
      target: { healthTab: 'sleep' },
    },
    activity: {
      id: 'activity',
      viewGroup: 'activity',
      label: 'Exercise & Activity Countermeasure',
      shortLabel: 'Exercise / ARED',
      sensorSite: 'Waist / Countermeasure Equipment Log',
      latestDisplay: totalDayMin !== null ? `${totalDayMin}` : 'No log today',
      unit: totalDayMin !== null ? 'min' : '',
      baselineDisplay:
        exForDay
          ? `${exForDay.equipment} · ${exForDay.adherence_status}`
          : 'Adherence tracked vs. schedule',
      deltaDisplay:
        exForDay
          ? `${exForDay.resistance_min}m resistance · ${exForDay.aerobic_min}m aerobic`
          : 'Log missing for selected day',
      trend7dDisplay:
        exRecent7d.length > 0 && avgMin7d !== null
          ? `${completed7d}/${exRecent7d.length} completed · ${avgMin7d.toFixed(0)} min/d avg`
          : 'No 7d activity logs',
      confidence: exForDay
        ? exForDay.invalid_minutes_ratio > 0.25 || exForDay.wear_hours < 4
          ? 'Reduced'
          : 'High'
        : 'Insufficient',
      timestampDisplay: formatTimestampShort(exForDay?.timestamp),
      sourceMode: exForDay?.source_mode ?? null,
      concernC: null,
      status: activityStatus,
      caveat:
        'Tracks countermeasure adherence and wear coverage; never infers bone mineral density in-flight (DEXA is ground/post-flight only).',
      target: { healthTab: 'activity' },
    },
    skin_temp_dev: {
      id: 'skin_temp_dev',
      viewGroup: 'temperature',
      label: 'Skin Temperature (Peripheral)',
      shortLabel: 'Skin Temp',
      sensorSite: 'Left Wrist Peripheral Thermistor',
      latestDisplay:
        tempSig?.raw_value !== null && tempSig?.raw_value !== undefined
          ? `${tempSig.raw_value.toFixed(2)}`
          : 'Unavailable',
      unit: '°C',
      baselineDisplay:
        tempBase !== null && tempBase !== undefined
          ? `${tempBase.toFixed(2)} °C`
          : 'Collecting',
      deltaDisplay:
        tempSig?.raw_diff !== null && tempSig?.raw_diff !== undefined && tempBase !== null && tempBase !== undefined
          ? `${tempSig.raw_diff >= 0 ? '+' : ''}${tempSig.raw_diff.toFixed(2)} °C vs ${tempBase.toFixed(2)} °C base`
          : 'No baseline diff',
      trend7dDisplay: computeMetric7dTrend(dailyList, currentDay, 'skin_temp_dev', 2, '°C', true),
      confidence: tempSig?.quality.confidence ?? 'Insufficient',
      timestampDisplay: formatTimestampShort(tempSig?.timestamp),
      sourceMode: tempSig?.source_mode ?? null,
      concernC: tempSig?.concern_c ?? null,
      status: statusFromConcern(tempSig?.raw_value, tempSig?.concern_c, tempSig?.quality.confidence),
      caveat:
        'Supplementary peripheral skin temperature reading only — NOT core body temperature and must not be interpreted as internal fever or organ status.',
      target: { healthTab: 'temperature' },
    },
  };

  const list = Object.values(indicators);
  const elevatedCount = list.filter((i) => i.status === 'elevated' || i.status === 'watch').length;
  const missingCount = list.filter((i) => i.status === 'missing').length;

  const overallTier = currentEval?.shown_tier ?? 'None';
  const overallStatus: TwinSignalStatus =
    overallTier === 'Act' || overallTier === 'Escalate'
      ? 'elevated'
      : overallTier === 'Watch'
      ? 'watch'
      : missingCount === list.length
      ? 'missing'
      : 'nominal';

  const latestBone = bone.filter((b) => b.day_id <= currentDay).slice(-1)[0];
  const latestImmune = immune.filter((i) => i.day_id <= currentDay).slice(-1)[0];
  const latestRad = radiation.filter((r) => r.day_id <= currentDay).slice(-1)[0];

  const heartRateBpm =
    hrSig?.raw_value !== null &&
    hrSig?.raw_value !== undefined &&
    hrSig?.quality.confidence !== 'Insufficient' &&
    Number.isFinite(hrSig.raw_value)
      ? hrSig.raw_value
      : null;

  return {
    astronautId: profile.id,
    dayId: currentDay,
    overallTier,
    overallStatus,
    heartRateBpm,
    indicators,
    activeAlertsForDay,
    elevatedCount,
    missingCount,
    contextNotes: {
      boneSummary: latestBone
        ? `${latestBone.region} ${latestBone.discomfort_score}/10 (${latestBone.mobility_status})`
        : 'No discomfort logged',
      immuneSummary: latestImmune
        ? `${latestImmune.severity}${latestImmune.symptoms.length ? ` · ${latestImmune.symptoms.join(', ')}` : ''}`
        : 'No symptom report',
      radiationSummary: latestRad
        ? `${latestRad.cumulative_dose_msv.toFixed(1)} mSv cum. (approx.)`
        : 'Dosimetry baseline',
      behavioralSummary:
        behavioralDay && behavioralDay.mood !== null
          ? `Mood ${behavioralDay.mood}/5 · ${behavioralDay.social_contacts ?? '—'} chats`
          : 'Check-in not logged',
    },
  };
}
