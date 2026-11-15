import { ASTRONAUT_PROFILES, ENGINE_CONFIG } from './config.ts';
import { getScenarioDataset } from './csvLoader.ts';
import { evaluateSampleQuality } from './quality.ts';
import { evaluateAstronautSeries } from './detection.ts';
import type {
  AlertMode,
  DataSourceMode,
  EvaluatedQuality,
  ExerciseRecord,
  IngestionRecordInput,
  InputMode,
  LiveComparisonSummary,
  MetricId,
  PipelineMetricId,
  QualityConfidence,
  RawTelemetryInput,
  RejectedIngestionItem,
  ScenarioId,
  SignalBaseline,
  SimPresetId,
  ValidatedPipelineRecord,
} from '../types/aeromed.ts';

const VALID_ASTRONAUT_IDS = new Set(ASTRONAUT_PROFILES.map((p) => p.id));
const CORE_METRICS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

const ALL_PIPELINE_METRICS = new Set<PipelineMetricId>([...CORE_METRICS, 'activity']);
const VALID_SOURCE_MODES = new Set<DataSourceMode>([
  'SIMULATED_DATA',
  'MANUAL_ENTRY',
  'REAL_SENSOR',
]);

const MAX_FUTURE_DRIFT_MS = 5 * 60 * 1000; // Rule G5: >5 min ahead of sync -> BAD_TIMESTAMP
const STALE_CUTOFF_HOURS = 48; // Rule G4: >48h late/aged -> stale, stored but not scored

export interface UnitNormalizationResult {
  valid: boolean;
  normalizedValue: number | null;
  normalizedUnit: string;
  originalUnit: string;
  error?: string;
}

export function normalizeMeasurementUnit(
  metricId: PipelineMetricId,
  rawValue: number | null,
  unitRaw: string
): UnitNormalizationResult {
  const unit = (unitRaw || '').trim();
  if (!unit) {
    return {
      valid: false,
      normalizedValue: null,
      normalizedUnit: '',
      originalUnit: unitRaw || '',
      error: `Missing unit for metric "${metricId}".`,
    };
  }

  const uLower = unit.toLowerCase();

  if (metricId === 'resting_hr') {
    if (uLower === 'bpm' || uLower === 'beats/min' || uLower === 'beats per minute') {
      return { valid: true, normalizedValue: rawValue, normalizedUnit: 'bpm', originalUnit: unit };
    }
    return {
      valid: false,
      normalizedValue: null,
      normalizedUnit: 'bpm',
      originalUnit: unit,
      error: `Incompatible unit "${unit}" for resting_hr (expected bpm).`,
    };
  }

  if (metricId === 'hrv_rmssd') {
    if (uLower === 'ms' || uLower === 'msec' || uLower === 'millisecond' || uLower === 'milliseconds') {
      return { valid: true, normalizedValue: rawValue, normalizedUnit: 'ms', originalUnit: unit };
    }
    if (uLower === 's' || uLower === 'sec' || uLower === 'seconds') {
      return {
        valid: true,
        normalizedValue: rawValue !== null ? Number((rawValue * 1000).toFixed(2)) : null,
        normalizedUnit: 'ms',
        originalUnit: unit,
      };
    }
    return {
      valid: false,
      normalizedValue: null,
      normalizedUnit: 'ms',
      originalUnit: unit,
      error: `Incompatible unit "${unit}" for hrv_rmssd (expected ms or s).`,
    };
  }

  if (metricId === 'sleep_duration') {
    if (uLower === 'h' || uLower === 'hr' || uLower === 'hrs' || uLower === 'hour' || uLower === 'hours') {
      return { valid: true, normalizedValue: rawValue, normalizedUnit: 'h', originalUnit: unit };
    }
    if (uLower === 'min' || uLower === 'mins' || uLower === 'minute' || uLower === 'minutes') {
      return {
        valid: true,
        normalizedValue: rawValue !== null ? Number((rawValue / 60).toFixed(3)) : null,
        normalizedUnit: 'h',
        originalUnit: unit,
      };
    }
    return {
      valid: false,
      normalizedValue: null,
      normalizedUnit: 'h',
      originalUnit: unit,
      error: `Incompatible unit "${unit}" for sleep_duration (expected h or min).`,
    };
  }

  if (metricId === 'sleep_timing') {
    if (uLower === 'min' || uLower === 'mins' || uLower === 'minute' || uLower === 'minutes') {
      return { valid: true, normalizedValue: rawValue, normalizedUnit: 'min', originalUnit: unit };
    }
    if (uLower === 'h' || uLower === 'hr' || uLower === 'hours') {
      return {
        valid: true,
        normalizedValue: rawValue !== null ? Number((rawValue * 60).toFixed(2)) : null,
        normalizedUnit: 'min',
        originalUnit: unit,
      };
    }
    return {
      valid: false,
      normalizedValue: null,
      normalizedUnit: 'min',
      originalUnit: unit,
      error: `Incompatible unit "${unit}" for sleep_timing (expected min or h).`,
    };
  }

  if (metricId === 'skin_temp_dev') {
    if (uLower === '°c' || uLower === 'c' || uLower === 'degc' || uLower === 'celsius') {
      return { valid: true, normalizedValue: rawValue, normalizedUnit: '°C', originalUnit: unit };
    }
    if (uLower === '°f' || uLower === 'f' || uLower === 'degf' || uLower === 'fahrenheit') {
      return {
        valid: true,
        normalizedValue: rawValue !== null ? Number((((rawValue - 32) * 5) / 9).toFixed(3)) : null,
        normalizedUnit: '°C',
        originalUnit: unit,
      };
    }
    if (uLower === 'k' || uLower === 'kelvin') {
      return {
        valid: true,
        normalizedValue: rawValue !== null ? Number((rawValue - 273.15).toFixed(3)) : null,
        normalizedUnit: '°C',
        originalUnit: unit,
      };
    }
    return {
      valid: false,
      normalizedValue: null,
      normalizedUnit: '°C',
      originalUnit: unit,
      error: `Incompatible unit "${unit}" for skin_temp_dev (expected °C, °F, or K).`,
    };
  }

  // activity
  if (uLower === 'min' || uLower === 'mins' || uLower === 'minute' || uLower === 'minutes') {
    return { valid: true, normalizedValue: rawValue, normalizedUnit: 'min', originalUnit: unit };
  }
  if (uLower === 'h' || uLower === 'hr' || uLower === 'hours') {
    return {
      valid: true,
      normalizedValue: rawValue !== null ? Number((rawValue * 60).toFixed(1)) : null,
      normalizedUnit: 'min',
      originalUnit: unit,
    };
  }
  return {
    valid: false,
    normalizedValue: null,
    normalizedUnit: 'min',
    originalUnit: unit,
    error: `Incompatible unit "${unit}" for activity (expected min or h).`,
  };
}

export function evaluateActivityQuality(input: IngestionRecordInput): EvaluatedQuality {
  const wearHours = input.activity_payload?.wear_hours ?? (input.coverage !== undefined ? input.coverage * 24 : 21.5);
  const invalidRatio = input.activity_payload?.invalid_minutes_ratio ?? input.artifact_ratio ?? 0.03;
  const state: { conf: QualityConfidence; reasons: string[] } = {
    conf: 'High',
    reasons: [],
  };

  const worse = (next: QualityConfidence, code: string) => {
    const rank: Record<QualityConfidence, number> = { High: 0, Reduced: 1, Insufficient: 2 };
    if (rank[next] > rank[state.conf]) state.conf = next;
    if (!state.reasons.includes(code)) state.reasons.push(code);
  };

  if (input.raw_value === null || input.raw_value === undefined || !Number.isFinite(input.raw_value) || input.raw_value < 0) {
    worse('Insufficient', 'ACT_MISSING_OR_NEGATIVE');
  }
  if (input.quality_pass !== true) {
    worse('Insufficient', 'G2_QUALITY_PASS_FALSE');
  }
  if (wearHours < 16) {
    worse('Insufficient', 'ACT_LOW_WEAR_UNDER_16H');
  } else if (wearHours < 20) {
    worse('Reduced', 'ACT_REDUCED_WEAR_16_TO_20H');
  }
  if (invalidRatio > 0.25) {
    worse('Insufficient', 'ACT_HIGH_INVALID_MINUTES');
  } else if (invalidRatio > 0.1) {
    worse('Reduced', 'ACT_MODERATE_INVALID_MINUTES');
  }
  if (input.late_hours !== undefined && input.late_hours > 48) {
    worse('Insufficient', 'G4_LATE_DATA_OVER_48H');
  }

  const quality_pass = state.conf !== 'Insufficient';
  const alert_mode: AlertMode = state.conf === 'High' ? 'NORMAL' : state.conf === 'Reduced' ? 'WARNING' : 'SUPPRESSED';

  return {
    confidence: state.conf,
    quality_pass,
    alert_mode,
    reason_codes: state.reasons,
    eligible: quality_pass && input.raw_value !== null && Number.isFinite(input.raw_value),
  };
}

function resolveSourceLabel(
  sourceMode: DataSourceMode
): ValidatedPipelineRecord['source_label'] {
  if (sourceMode === 'SIMULATED_DATA') return 'SIMULATED';
  if (sourceMode === 'REAL_SENSOR') return 'AUTHORIZED_WEARABLE';
  return 'MANUAL_ENTRY';
}

function resolveInputMode(input: IngestionRecordInput): InputMode {
  if (input.input_mode) return input.input_mode;
  if (input.source_mode === 'REAL_SENSOR') return 'DEVICE_INTEGRATION';
  return 'LIVE_SIMULATION';
}

export function validateAndNormalizeRecord(
  input: IngestionRecordInput,
  index = 0,
  nowIsoOverride?: string
): { ok: true; record: ValidatedPipelineRecord } | { ok: false; rejection: RejectedIngestionItem } {
  const reasons: string[] = [];

  if (!input || typeof input !== 'object') {
    return {
      ok: false,
      rejection: { index, reasons: ['Record must be a JSON object.'] },
    };
  }

  const astronautId = String(input.astronaut_id || '').trim();
  if (!astronautId || (!VALID_ASTRONAUT_IDS.has(astronautId) && !astronautId.startsWith('test_'))) {
    reasons.push(`Unknown or missing astronaut_id "${astronautId}".`);
  }

  if (!ALL_PIPELINE_METRICS.has(input.metric_id)) {
    reasons.push(`Unsupported metric_id "${String(input.metric_id)}".`);
  }

  if (!VALID_SOURCE_MODES.has(input.source_mode)) {
    reasons.push(`Invalid source_mode "${String(input.source_mode)}".`);
  }

  const deviceId =
    input.device_id !== undefined
      ? String(input.device_id).trim()
      : input.source_mode === 'REAL_SENSOR'
      ? ''
      : input.source_mode === 'SIMULATED_DATA'
      ? 'sim_watch_live_stream'
      : 'manual_entry_ui';
  if (!deviceId) {
    reasons.push('Missing sensor/source identifier (device_id).');
  }

  const dayId = Number(input.day_id);
  if (!Number.isInteger(dayId) || dayId < 1 || dayId > 1000) {
    reasons.push(`Invalid mission day_id "${String(input.day_id)}".`);
  }

  let numericVal: number | null = null;
  if (input.raw_value === null || input.raw_value === undefined) {
    numericVal = null;
  } else if (typeof input.raw_value === 'number') {
    if (!Number.isFinite(input.raw_value)) {
      reasons.push('raw_value must be finite number or null.');
    } else {
      numericVal = input.raw_value;
    }
  } else if (typeof input.raw_value === 'string') {
    const trimmed = String(input.raw_value).trim();
    if (!trimmed) {
      reasons.push('raw_value must be finite number or null (empty string rejected).');
    } else if (!Number.isFinite(Number(trimmed))) {
      reasons.push('raw_value must be finite number or null (non-numeric string rejected).');
    } else {
      numericVal = Number(trimmed);
    }
  } else {
    reasons.push('raw_value must be finite number or null.');
  }

  // Timestamp validation & UTC normalization
  const rawTs = String(input.timestamp || '').trim();
  const parsedMs = Date.parse(rawTs);
  if (!rawTs || !Number.isFinite(parsedMs)) {
    reasons.push(`Invalid ISO-8601 timestamp "${rawTs}".`);
  }

  // Unit validation & normalization
  const unitNorm = ALL_PIPELINE_METRICS.has(input.metric_id)
    ? normalizeMeasurementUnit(input.metric_id, numericVal, input.unit)
    : { valid: false, normalizedValue: null, normalizedUnit: '', originalUnit: input.unit || '', error: 'Invalid metric.' };

  if (!unitNorm.valid && unitNorm.error) {
    reasons.push(unitNorm.error);
  }

  if (reasons.length > 0) {
    return {
      ok: false,
      rejection: {
        index,
        id: input.id,
        astronaut_id: astronautId || undefined,
        metric_id: String(input.metric_id || ''),
        reasons,
      },
    };
  }

  const refNowIso = nowIsoOverride || input.reference_now_iso || new Date().toISOString();
  const refNowMs = Date.parse(refNowIso);
  const normalizedTs = new Date(parsedMs).toISOString();
  const inputMode = resolveInputMode(input);

  // Check future timestamp (> 5 min ahead of sync) & staleness (> 48h old in live/device modes)
  const driftForwardMs = parsedMs - refNowMs;
  const ageHours = Number(((refNowMs - parsedMs) / 3600000).toFixed(2));
  const futureTimestamp = driftForwardMs > MAX_FUTURE_DRIFT_MS;

  if (futureTimestamp) {
    return {
      ok: false,
      rejection: {
        index,
        id: input.id,
        astronaut_id: astronautId,
        metric_id: String(input.metric_id),
        reasons: ['BAD_TIMESTAMP: timestamp is >5 min ahead of server clock.'],
      },
    };
  }

  // Staleness (>48h cutoff) applies to live/device ingestion or explicit late_hours
  const effectiveLateHours =
    input.late_hours !== undefined ? input.late_hours : Math.max(0, ageHours);

  const isStale =
    ageHours > STALE_CUTOFF_HOURS ||
    (input.late_hours !== undefined && input.late_hours > STALE_CUTOFF_HOURS);

  const staleReason = isStale
    ? `Measurement is stale (${Math.max(ageHours, input.late_hours ?? 0).toFixed(1)}h old > 48h cutoff). Stored for audit; excluded from scoring.`
    : undefined;

  const qualityPassFlag = input.quality_pass === true;
  const exclusionReason = input.exclusion_reason || '';

  const normalizedRecordId =
    input.id ||
    `${input.source_mode.toLowerCase()}-${input.scenario || 'SIM'}-${astronautId}-d${dayId}-${input.metric_id}-${normalizedTs}`;

  const dedupeKey = `${astronautId}:${input.scenario || 'SIM'}:${dayId}:${input.metric_id}:${normalizedTs}:${unitNorm.normalizedValue ?? 'null'}`;

  let quality: EvaluatedQuality;
  if (input.metric_id === 'activity') {
    quality = evaluateActivityQuality({
      ...input,
      raw_value: unitNorm.normalizedValue,
      quality_pass: qualityPassFlag,
      late_hours: effectiveLateHours,
    });
  } else {
    const rawForQuality: RawTelemetryInput = {
      id: normalizedRecordId,
      astronaut_id: astronautId,
      scenario: (input.scenario as ScenarioId) || 'SIM',
      day_id: dayId,
      metric_id: input.metric_id,
      raw_value: unitNorm.normalizedValue,
      unit: unitNorm.normalizedUnit,
      timestamp: normalizedTs,
      protocol_version: input.protocol_version || 'v1',
      device_id: deviceId,
      context_id: input.context_id || 'pipeline_ingest',
      source_mode: input.source_mode,
      quality_pass: qualityPassFlag,
      exclusion_reason: exclusionReason,
      review_state: input.review_state || (input.source_mode === 'SIMULATED_DATA' ? 'simulated_stream' : 'sensor_ingested'),
      coverage: input.coverage,
      valid_minutes: input.valid_minutes,
      artifact_ratio: input.artifact_ratio,
      valid_nn_intervals: input.valid_nn_intervals,
      ectopy_ratio: input.ectopy_ratio,
      flatline_minutes: input.flatline_minutes,
      onset_present: input.onset_present,
      offset_present: input.offset_present,
      stage_confidence: input.stage_confidence,
      late_hours: effectiveLateHours,
      duplicate_ignored: input.duplicate_ignored,
    };
    quality = evaluateSampleQuality(rawForQuality);
  }

  const record: ValidatedPipelineRecord = {
    id: normalizedRecordId,
    astronaut_id: astronautId,
    scenario: (input.scenario as ScenarioId) || 'SIM',
    day_id: dayId,
    metric_id: (input.metric_id === 'activity' ? 'resting_hr' : input.metric_id) as MetricId, // preserve RawTelemetryInput compatibility; real metric in pipeline_metric_id
    pipeline_metric_id: input.metric_id,
    raw_value: unitNorm.normalizedValue,
    unit: unitNorm.normalizedUnit,
    original_unit: unitNorm.originalUnit,
    original_value: numericVal,
    normalized_unit: unitNorm.normalizedUnit,
    timestamp: normalizedTs,
    ingested_at: refNowIso,
    protocol_version: input.protocol_version || 'v1',
    device_id: deviceId,
    context_id: input.context_id || 'pipeline_ingest',
    source_mode: input.source_mode,
    input_mode: inputMode,
    sim_preset: input.sim_preset,
    source_label: resolveSourceLabel(input.source_mode),
    quality_pass: quality.quality_pass,
    exclusion_reason: exclusionReason,
    review_state:
      input.review_state ||
      (input.source_mode === 'SIMULATED_DATA' ? 'SIMULATED' : 'pipeline_verified'),
    coverage: input.coverage,
    valid_minutes: input.valid_minutes,
    artifact_ratio: input.artifact_ratio,
    valid_nn_intervals: input.valid_nn_intervals,
    ectopy_ratio: input.ectopy_ratio,
    flatline_minutes: input.flatline_minutes,
    onset_present: input.onset_present,
    offset_present: input.offset_present,
    stage_confidence: input.stage_confidence,
    late_hours: effectiveLateHours,
    duplicate_ignored: input.duplicate_ignored,
    dedupe_key: dedupeKey,
    is_stale: isStale,
    age_hours: ageHours,
    stale_reason: staleReason,
    quality,
    activity_payload:
      input.metric_id === 'activity'
        ? {
            aerobic_min:
              input.activity_payload?.aerobic_min ??
              Math.round((unitNorm.normalizedValue ?? 0) * 0.45),
            resistance_min:
              input.activity_payload?.resistance_min ??
              Math.round((unitNorm.normalizedValue ?? 0) * 0.55),
            wear_hours: input.activity_payload?.wear_hours ?? 21.5,
            invalid_minutes_ratio: input.activity_payload?.invalid_minutes_ratio ?? 0.03,
            equipment: input.activity_payload?.equipment ?? 'ARED',
            notes: input.activity_payload?.notes ?? 'Ingested via unified pipeline',
          }
        : undefined,
  };

  return { ok: true, record };
}

export function buildExerciseFromPipelineRecord(rec: ValidatedPipelineRecord): ExerciseRecord | null {
  if (rec.pipeline_metric_id !== 'activity') return null;
  const payload = rec.activity_payload;
  const aerobic = payload?.aerobic_min ?? 0;
  const resistance = payload?.resistance_min ?? 0;
  const wearHours = payload?.wear_hours ?? 21.5;
  const adherence: ExerciseRecord['adherence_status'] =
    !rec.quality.quality_pass || wearHours < 16
      ? 'Insufficient Wear'
      : aerobic + resistance >= 45
      ? 'Completed'
      : aerobic + resistance > 0
      ? 'Partial'
      : 'Missed';

  return {
    id: rec.id,
    astronaut_id: rec.astronaut_id,
    day_id: rec.day_id,
    timestamp: rec.timestamp,
    aerobic_min: aerobic,
    resistance_min: resistance,
    wear_hours: wearHours,
    invalid_minutes_ratio: payload?.invalid_minutes_ratio ?? 0.03,
    equipment: payload?.equipment ?? 'ARED',
    adherence_status: adherence,
    notes: `${rec.source_label}: ${payload?.notes || 'Activity telemetry ingested'}`,
    source_mode: rec.source_mode,
    sim_preset: rec.sim_preset,
  };
}

/**
 * Step 6–9 Live Comparison against Personal 14-Day Frozen Baseline + Risk Engine
 * Strictly observes:
 * - No silent substitution of invalid/missing readings
 * - Pre-mission historical baseline kept separate from 14-day mission baseline
 * - Skin temp compared against baseline & trend; standalone skin-temp rule not fabricated
 * - Activity logged & quality-assessed; automated 5-signal scoring not applied to activity
 */
export function buildLiveComparisonSummary(
  rec: ValidatedPipelineRecord,
  allCrewSamples: RawTelemetryInput[],
  demoMode: boolean
): LiveComparisonSummary {
  const profile =
    ASTRONAUT_PROFILES.find((p) => p.id === rec.astronaut_id) || ASTRONAUT_PROFILES[0];

  if (rec.pipeline_metric_id === 'activity') {
    return {
      astronaut_id: rec.astronaut_id,
      astronaut_name: profile.name,
      metric_id: 'activity',
      day_id: rec.day_id,
      validated: true,
      normalized_value: rec.raw_value,
      normalized_unit: rec.normalized_unit,
      normalized_timestamp: rec.timestamp,
      is_stale: rec.is_stale,
      age_hours: rec.age_hours,
      quality: rec.quality,
      baseline_status: 'NOT_APPLICABLE_ACTIVITY',
      baseline_frozen: false,
      baseline_display_value: null,
      delta_vs_baseline: null,
      concern_c: null,
      trend_delta_7d: null,
      risk_engine_ran: false,
      risk_engine_note: 'Wear hours & countermeasure adherence assessed; EX-4 log rule inactive per spec.',
      tier_after_ingest: 'None',
      source_label: rec.source_label,
      sim_preset: rec.sim_preset,
    };
  }

  const metricId = rec.pipeline_metric_id as MetricId;
  const maxDay = Math.max(rec.day_id, ...allCrewSamples.map((s) => s.day_id));
  const evalRes = evaluateAstronautSeries({
    astronautId: rec.astronaut_id,
    samples: allCrewSamples,
    maxDay,
    demoMode,
    missionStartDateIso: profile.missionStartDate,
    defaultSourceMode: rec.source_mode,
  });

  const baseline = evalRes.baselines[metricId];
  const dayEval = evalRes.daily.find((d) => d.day_id === rec.day_id);
  const sigEval = dayEval?.signals[metricId];

  // 7-day trend delta (current vs mean of previous up to 6 eligible days)
  const prevEligible = evalRes.daily
    .filter((d) => d.day_id < rec.day_id && d.day_id >= Math.max(1, rec.day_id - 6))
    .map((d) => d.signals[metricId]?.raw_value)
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  const prevMean =
    prevEligible.length > 0
      ? prevEligible.reduce((a, b) => a + b, 0) / prevEligible.length
      : null;
  const trendDelta =
    rec.raw_value !== null && prevMean !== null && rec.quality.eligible
      ? Number((rec.raw_value - prevMean).toFixed(3))
      : null;

  // Skin temperature rule transparency:
  // If only skin_temp_dev is present / standalone in real-time, do not fire standalone skin-temp rule.
  const scoredCountToday = dayEval?.scored_signal_count ?? 0;
  const isSkinTemp = metricId === 'skin_temp_dev';

  let riskEngineRan = true;
  let riskEngineNote = `Evaluated against 14-day mission baseline (${scoredCountToday}/5 signals scored).`;

  if (!rec.quality.eligible || rec.is_stale) {
    riskEngineRan = false;
    riskEngineNote = 'Reading invalid, stale (>48h), or Insufficient quality — excluded from scoring (never counted as healthy).';
  } else if (isSkinTemp) {
    riskEngineRan = false;
    riskEngineNote =
      'Skin temperature baseline diff & trend updated. Standalone skin-temp scoring withheld without a separately validated clinical rule (peripheral skin ≠ core temp).';
  } else if (baseline.status !== 'READY') {
    riskEngineRan = false;
    riskEngineNote = `Baseline status is ${baseline.status}; risk scoring awaits frozen 14-day anchor.`;
  }

  return {
    astronaut_id: rec.astronaut_id,
    astronaut_name: profile.name,
    metric_id: metricId,
    day_id: rec.day_id,
    validated: true,
    normalized_value: rec.raw_value,
    normalized_unit: rec.normalized_unit,
    normalized_timestamp: rec.timestamp,
    is_stale: rec.is_stale,
    age_hours: rec.age_hours,
    quality: rec.quality,
    baseline_status: baseline.status,
    baseline_frozen: baseline.frozen,
    baseline_display_value: baseline.raw_median_display,
    delta_vs_baseline:
      sigEval?.raw_diff !== null && sigEval?.raw_diff !== undefined
        ? Number(sigEval.raw_diff.toFixed(3))
        : null,
    concern_c:
      !isSkinTemp && sigEval?.concern_c !== null && sigEval?.concern_c !== undefined
        ? Number(sigEval.concern_c.toFixed(3))
        : null,
    trend_delta_7d: trendDelta,
    risk_engine_ran: riskEngineRan,
    risk_engine_note: riskEngineNote,
    tier_after_ingest: dayEval?.shown_tier ?? 'None',
    source_label: rec.source_label,
    sim_preset: rec.sim_preset,
  };
}

export interface SimScenarioDescriptor {
  id: SimPresetId;
  code: string;
  label: string;
  shortTitle: string;
  description: string;
  expectedOutcome: string;
  defaultStartDay: number;
  highlightMetric: PipelineMetricId;
  isPrompt8Core?: boolean;
}

export const SIM_SCENARIO_PRESETS: SimScenarioDescriptor[] = [
  {
    id: 'SCENARIO_A',
    code: 'Scenario A',
    label: 'Scenario A — 3-Day Illness (CSV)',
    shortTitle: '3-Day Illness',
    description: 'Parsed from AeroMed_demo_data.csv (scenario A, starts Day 21). Crew 1 progresses Watch -> Act -> Escalate over D22–D24; Crew 2 follows +2d.',
    expectedOutcome: 'Crew 1: Watch D22 · Act D23 · Escalate D24; Crew 2: +2d & R7 banner D25; Crew 3 & 4: Normal.',
    defaultStartDay: 20,
    highlightMetric: 'resting_hr',
    isPrompt8Core: true,
  },
  {
    id: 'SCENARIO_B',
    code: 'Scenario B',
    label: 'Scenario B — Slow Stress Drift (CSV)',
    shortTitle: 'Slow Stress Drift',
    description: 'Parsed from AeroMed_demo_data.csv (scenario B). Gradual 25-day autonomic stress drift from Day 15 without fever overlay.',
    expectedOutcome: 'Crew 1: Watch D30 (R1b) · Act D31 (R6 stress, no fever) · Escalate D32 (E1); Crew 2–4: Normal.',
    defaultStartDay: 20,
    highlightMetric: 'hrv_rmssd',
    isPrompt8Core: true,
  },
  {
    id: 'SCENARIO_W',
    code: 'Scenario W',
    label: 'Scenario W — Mild Blip (CSV)',
    shortTitle: 'Mild Blip',
    description: 'Parsed from AeroMed_demo_data.csv (scenario W, from Day 21). Brief HR/HRV perturbation on D21–22 that resolves cleanly on D23.',
    expectedOutcome: 'Crew 1: Watch D22 (R1b) only · 0 Act or Escalate alerts across D1–45.',
    defaultStartDay: 20,
    highlightMetric: 'resting_hr',
    isPrompt8Core: true,
  },
  {
    id: 'SCENARIO_C',
    code: 'Scenario C',
    label: 'Scenario C — Shared Illness (R7)',
    shortTitle: 'Shared Illness (R7)',
    description: 'Multi-crew illness transmission pattern from AeroMed_demo_data.csv: Crew 2 follows Crew 1 two days later while Crew 3 & 4 remain nominal.',
    expectedOutcome: 'Crew 1 hits R2 D23 -> Crew 2 hits R2 D25 -> Cross-crew R7 banner activates Day 25.',
    defaultStartDay: 25,
    highlightMetric: 'skin_temp_dev',
    isPrompt8Core: true,
  },
  {
    id: 'SCENARIO_D',
    code: 'Scenario D',
    label: 'Scenario D — Steady 1 SD Shift & Rebaseline',
    shortTitle: 'Steady Shift & Rebaseline',
    description: 'Steady ~1 SD shift for 20 days starting Day 15 over CSV baseline, followed by simulated medical rebaseline starting a new 14-day collection.',
    expectedOutcome: 'Keeps old baseline anchor during 14-day recollection; scoring resumes cleanly once new anchor freezes.',
    defaultStartDay: 28,
    highlightMetric: 'resting_hr',
    isPrompt8Core: true,
  },
];

export const UI_SCENARIO_PRESETS: SimScenarioDescriptor[] = SIM_SCENARIO_PRESETS.filter(
  (p) => p.id === 'SCENARIO_A' || p.id === 'SCENARIO_B' || p.id === 'SCENARIO_W'
);

/**
 * Generates a live telemetry ingestion batch for `(astronautId, dayId)` sourced directly
 * from the active CSV/spec scenario dataset, with fresh UTC timestamp for pipeline validation.
 */
export function generateLiveSimBatchForDay(
  astronautId: string,
  dayId: number,
  tickSeed: number,
  preset: SimPresetId = 'SCENARIO_A'
): IngestionRecordInput[] {
  const dataset = getScenarioDataset(preset, 'SIMULATED_DATA');
  const dayRows = dataset.filter((r) => r.astronaut_id === astronautId && r.day_id === dayId);
  const nowIso = new Date().toISOString();

  const hrRow = dayRows.find((r) => r.metric_id === 'resting_hr');
  const tempRow = dayRows.find((r) => r.metric_id === 'skin_temp_dev');
  const elevated = (hrRow?.raw_value ?? 62) > 66 || (tempRow?.raw_value ?? 33.7) > 34.2;

  const aerobicMin = elevated ? 15 : 35;
  const resistanceMin = elevated ? 15 : 40;

  const metricRecords: IngestionRecordInput[] = dayRows.map((row) => ({
    id: `sim-live-${astronautId}-d${dayId}-t${tickSeed}-${row.metric_id}`,
    astronaut_id: astronautId,
    scenario: preset === 'SCENARIO_D' ? 'D' : 'SIM',
    day_id: dayId,
    metric_id: row.metric_id,
    raw_value: row.raw_value,
    unit: row.unit,
    timestamp: nowIso,
    protocol_version: row.protocol_version,
    device_id: row.device_id || 'sim_watch_live_stream',
    context_id: `live_sim_${preset.toLowerCase()}_tick_${tickSeed}`,
    source_mode: 'SIMULATED_DATA',
    input_mode: 'LIVE_SIMULATION',
    sim_preset: preset,
    quality_pass: row.quality_pass,
    exclusion_reason: row.exclusion_reason,
    review_state: 'SIMULATED',
    coverage: row.coverage ?? 0.94,
    valid_minutes: row.valid_minutes ?? 330,
    artifact_ratio: row.artifact_ratio ?? 0.03,
    valid_nn_intervals: row.valid_nn_intervals ?? 520,
    ectopy_ratio: row.ectopy_ratio ?? 0.015,
    onset_present: row.onset_present ?? true,
    offset_present: row.offset_present ?? true,
    stage_confidence: row.stage_confidence ?? 0.85,
  }));

  metricRecords.push({
    id: `sim-live-${astronautId}-d${dayId}-t${tickSeed}-activity`,
    astronaut_id: astronautId,
    scenario: preset === 'SCENARIO_D' ? 'D' : 'SIM',
    day_id: dayId,
    metric_id: 'activity',
    raw_value: aerobicMin + resistanceMin,
    unit: 'min',
    timestamp: nowIso,
    protocol_version: 'v1',
    device_id: 'sim_watch_live_stream',
    context_id: `live_sim_${preset.toLowerCase()}_tick_${tickSeed}`,
    source_mode: 'SIMULATED_DATA',
    input_mode: 'LIVE_SIMULATION',
    sim_preset: preset,
    quality_pass: true,
    exclusion_reason: '',
    review_state: 'SIMULATED',
    coverage: 0.94,
    activity_payload: {
      aerobic_min: aerobicMin,
      resistance_min: resistanceMin,
      wear_hours: 21.8,
      invalid_minutes_ratio: 0.03,
      equipment: dayId % 2 === 0 ? 'ARED' : 'T2 Treadmill',
      notes: `${preset} telemetry tick (CSV/spec)`,
    },
  });

  return metricRecords;
}
