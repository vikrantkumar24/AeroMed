import { ENGINE_CONFIG } from './config.ts';
import type {
  AstronautProfile,
  EarthCohortConfig,
  EarthMetricStats,
  MetricId,
  PipelineMetricId,
  QualityConfidence,
} from '../types/aeromed.ts';

export interface EarthProvenanceMetadata {
  id: string;
  datasetName: string;
  source: string;
  collectionMethod: string;
  populationDescription: string;
  units: string;
  measurementProtocol: string;
  dateRange: string;
  knownLimitations: string;
  isSynthetic: boolean;
}

export interface EarthActivityStats {
  median_min_per_day: number;
  iqr_low: number;
  iqr_high: number;
  p5: number;
  p95: number;
  unit: string;
  measurement_method: string;
  protocol_tag: string;
  data_quality: QualityConfidence;
  note: string;
}

export interface ImportedEarthDataset {
  provenance: EarthProvenanceMetadata;
  metrics: Partial<
    Record<
      PipelineMetricId,
      {
        median: number;
        iqr_low: number;
        iqr_high: number;
        p5: number;
        p95: number;
        sd?: number;
        unit: string;
        measurement_method: string;
        protocol_tag: string;
        data_quality: QualityConfidence;
        age_group?: string;
        note?: string;
      }
    >
  >;
}

export type ComparabilityLevel = 'COMPARABLE' | 'CAUTION' | 'INCOMPATIBLE' | 'UNAVAILABLE';

export interface ComparabilityResult {
  level: ComparabilityLevel;
  label: string;
  reason: string;
  allowComparison: boolean;
}

export const EARTH_COHORT_PRESETS: EarthCohortConfig[] = [
  {
    id: 'earth-fit-35-44',
    name: 'Synthetic Terrestrial Cohort · Endurance Active (35–44y)',
    ageGroup: '35-44',
    activityLevel: 'High Endurance',
    sleepSchedule: 'Regular Nocturnal (7-8h)',
    sensorType: 'Optical PPG + Skin Thermistor',
    collectionPeriod: '2025-01 to 2026-06 (Synthetic Reference Model)',
    sampleSizeN: 420,
    isSynthetic: true,
  },
  {
    id: 'earth-mod-25-34',
    name: 'Synthetic Terrestrial Cohort · Moderately Active (25–34y)',
    ageGroup: '25-34',
    activityLevel: 'Moderate Active',
    sleepSchedule: 'Regular Nocturnal (7-8h)',
    sensorType: 'Optical PPG + Skin Thermistor',
    collectionPeriod: '2025-01 to 2026-06 (Synthetic Reference Model)',
    sampleSizeN: 510,
    isSynthetic: true,
  },
  {
    id: 'earth-shift-all',
    name: 'Synthetic Terrestrial Cohort · Shift / Irregular Sleep (25–54y)',
    ageGroup: 'All Adults (25-54)',
    activityLevel: 'Moderate Active',
    sleepSchedule: 'Shift / Irregular',
    sensorType: 'ECG Holter + Actigraphy',
    collectionPeriod: '2025-03 to 2026-06 (Synthetic Reference Model)',
    sampleSizeN: 265,
    isSynthetic: true,
  },
  {
    id: 'earth-sed-45-54',
    name: 'Synthetic Terrestrial Cohort · Sedentary Baseline (45–54y)',
    ageGroup: '45-54',
    activityLevel: 'Sedentary',
    sleepSchedule: 'Regular Nocturnal (7-8h)',
    sensorType: 'Optical PPG + Skin Thermistor',
    collectionPeriod: '2025-01 to 2026-06 (Synthetic Reference Model)',
    sampleSizeN: 340,
    isSynthetic: true,
  },
];

export const EARTH_SCIENTIFIC_SAFEGUARDS = [
  'An Earth reference cohort is never a direct medical control group for spaceflight physiology.',
  'Three reference groups — Mission Baseline (D1–14), Pre-Mission Reference, and Earth Population Reference — are kept strictly separate and never merged.',
  'Measurement units and protocols (e.g., peripheral wrist thermistor vs. core temperature; optical PPG vs. ECG) must pass comparability checks before comparison is displayed.',
  'Default Earth cohorts are SYNTHETIC DEMONSTRATION MODELS, not empirical clinical population norms.',
  'Synthetic astronaut mission telemetry must never be treated as an Earth population reference unless external source documentation establishes it.',
  'Distributions (median, IQR, 5th–95th percentiles) are shown rather than single cutoffs to preserve biological variance.',
  'Statistical divergence between an astronaut and an Earth cohort never proves causation (microgravity, sleep schedule, workload, or device bias may explain differences).',
  'Within-person frozen 14-day mission baselines remain authoritative for Watch, Act, and Escalate detection.',
  'Missing or protocol-incompatible Earth metrics are explicitly marked Unavailable/Incompatible rather than approximated.',
  'Provenance metadata (dataset name, source, collection method, population, units, protocol, date range, limitations) accompanies every reference.',
];

export function buildPresetProvenance(config: EarthCohortConfig): EarthProvenanceMetadata {
  return {
    id: config.id,
    datasetName: config.name,
    source: 'AeroMed Parametric Synthetic Reference Model (Demonstration Only)',
    collectionMethod: config.sensorType,
    populationDescription: `${config.ageGroup} adults · ${config.activityLevel} · ${config.sleepSchedule} (N=${config.sampleSizeN})`,
    units: 'bpm (HR), ms (HRV RMSSD), h (Sleep Duration), min (Sleep Timing), °C (Peripheral Skin Temp)',
    measurementProtocol:
      config.sensorType === 'ECG Holter + Actigraphy'
        ? 'Nocturnal ECG RMSSD + actigraphy sleep onset/offset residual vs scheduled sleep window'
        : 'Resting optical PPG + actigraphy sleep onset residual + peripheral wrist skin thermistor',
    dateRange: config.collectionPeriod,
    knownLimitations:
      'Synthetic parametric demonstration distribution; excludes microgravity fluid shifts, EVA exertion profiles, and mission capsule lighting. No synthetic cohort distribution exists for daily countermeasure exercise minutes.',
    isSynthetic: true,
  };
}

export function getPreMissionPersonalReference(
  profile: AstronautProfile,
  metricId: PipelineMetricId
): { value: number | null; unit: string; available: boolean; note: string } {
  const pre = profile.preMissionSummary;
  if (metricId === 'resting_hr') {
    return {
      value: pre.resting_hr,
      unit: 'bpm',
      available: true,
      note: 'Pre-flight ground baseline mean (separate from D1–14 in-flight anchor).',
    };
  }
  if (metricId === 'hrv_rmssd') {
    return {
      value: pre.hrv_rmssd_ms,
      unit: 'ms',
      available: true,
      note: 'Pre-flight nocturnal RMSSD reference.',
    };
  }
  if (metricId === 'sleep_duration') {
    return {
      value: pre.sleep_duration_h,
      unit: 'h',
      available: true,
      note: 'Pre-flight habitual sleep duration.',
    };
  }
  if (metricId === 'skin_temp_dev') {
    return {
      value: pre.skin_temp_c,
      unit: '°C',
      available: true,
      note: 'Pre-flight peripheral wrist thermistor reference (not core temp).',
    };
  }
  if (metricId === 'sleep_timing') {
    return {
      value: null,
      unit: 'min',
      available: false,
      note: 'Pre-mission circular sleep timing residual not logged; planned schedule is UTC ground reference.',
    };
  }
  return {
    value: null,
    unit: 'min',
    available: false,
    note: 'In-flight ARED/CEVIS/T2 exercise protocol cannot be directly equated to terrestrial workouts.',
  };
}

export function computeEarthReferenceStats(config: EarthCohortConfig): Record<MetricId, EarthMetricStats> {
  const ageHrOffset = config.ageGroup === '25-34' ? -1.2 : config.ageGroup === '45-54' ? 1.8 : 0;
  const actHrOffset =
    config.activityLevel === 'High Endurance' ? -5.8 : config.activityLevel === 'Sedentary' ? 5.2 : 0;

  const ageHrvMult = config.ageGroup === '25-34' ? 1.14 : config.ageGroup === '45-54' ? 0.84 : 1.0;
  const actHrvMult =
    config.activityLevel === 'High Endurance' ? 1.2 : config.activityLevel === 'Sedentary' ? 0.85 : 1.0;
  const shiftHrvMult = config.sleepSchedule === 'Shift / Irregular' ? 0.89 : 1.0;

  const sleepMedian = config.sleepSchedule === 'Shift / Irregular' ? 6.25 : 7.35;
  const sleepIqrHalf = config.sleepSchedule === 'Shift / Irregular' ? 0.95 : 0.55;
  const timingSd = config.sleepSchedule === 'Shift / Irregular' ? 54.0 : 24.5;
  const timingMedian = config.sleepSchedule === 'Shift / Irregular' ? 18.0 : 2.0;

  const tempOffset = config.sensorType === 'ECG Holter + Actigraphy' ? -0.15 : 0;

  const hrMed = Number((63.5 + ageHrOffset + actHrOffset).toFixed(2));
  const hrSd = 5.4;

  const hrvMed = Number((49.5 * ageHrvMult * actHrvMult * shiftHrvMult).toFixed(1));
  const hrvSd = Number((hrvMed * 0.24).toFixed(1));

  const tempMed = Number((33.65 + tempOffset).toFixed(2));
  const tempSd = 0.36;

  const quality: QualityConfidence =
    config.sensorType === 'ECG Holter + Actigraphy' ? 'High' : 'Reduced';

  return {
    resting_hr: {
      metric_id: 'resting_hr',
      label: ENGINE_CONFIG.metrics.resting_hr.label,
      unit: 'bpm',
      median: hrMed,
      mean: Number((hrMed + 0.4).toFixed(2)),
      iqr_low: Number((hrMed - 3.6).toFixed(2)),
      iqr_high: Number((hrMed + 3.8).toFixed(2)),
      p5: Number((hrMed - 8.9).toFixed(2)),
      p95: Number((hrMed + 9.2).toFixed(2)),
      sd: hrSd,
      measurement_method: `${config.sensorType} · Resting window`,
      data_quality: 'High',
    },
    hrv_rmssd: {
      metric_id: 'hrv_rmssd',
      label: ENGINE_CONFIG.metrics.hrv_rmssd.label,
      unit: 'ms',
      median: hrvMed,
      mean: Number((hrvMed * 1.06).toFixed(1)),
      iqr_low: Number((hrvMed * 0.78).toFixed(1)),
      iqr_high: Number((hrvMed * 1.28).toFixed(1)),
      p5: Number((hrvMed * 0.56).toFixed(1)),
      p95: Number((hrvMed * 1.65).toFixed(1)),
      sd: hrvSd,
      measurement_method: `${config.sensorType} · Nocturnal RMSSD`,
      data_quality: quality,
    },
    sleep_duration: {
      metric_id: 'sleep_duration',
      label: ENGINE_CONFIG.metrics.sleep_duration.label,
      unit: 'h',
      median: sleepMedian,
      mean: Number((sleepMedian - 0.08).toFixed(2)),
      iqr_low: Number((sleepMedian - sleepIqrHalf).toFixed(2)),
      iqr_high: Number((sleepMedian + sleepIqrHalf).toFixed(2)),
      p5: Number((sleepMedian - sleepIqrHalf * 2.1).toFixed(2)),
      p95: Number((sleepMedian + sleepIqrHalf * 1.9).toFixed(2)),
      sd: Number((sleepIqrHalf * 1.48).toFixed(2)),
      measurement_method: `${config.sensorType} · Main sleep episode`,
      data_quality: 'High',
    },
    sleep_timing: {
      metric_id: 'sleep_timing',
      label: ENGINE_CONFIG.metrics.sleep_timing.label,
      unit: 'min',
      median: timingMedian,
      mean: Number((timingMedian + 2.4).toFixed(1)),
      iqr_low: Number((timingMedian - timingSd * 0.67).toFixed(1)),
      iqr_high: Number((timingMedian + timingSd * 0.67).toFixed(1)),
      p5: Number((timingMedian - timingSd * 1.64).toFixed(1)),
      p95: Number((timingMedian + timingSd * 1.64).toFixed(1)),
      sd: timingSd,
      measurement_method: 'Actigraphy / onset-offset residual vs scheduled sleep',
      data_quality: 'High',
    },
    skin_temp_dev: {
      metric_id: 'skin_temp_dev',
      label: ENGINE_CONFIG.metrics.skin_temp_dev.label,
      unit: '°C',
      median: tempMed,
      mean: tempMed,
      iqr_low: Number((tempMed - 0.24).toFixed(2)),
      iqr_high: Number((tempMed + 0.24).toFixed(2)),
      p5: Number((tempMed - 0.59).toFixed(2)),
      p95: Number((tempMed + 0.59).toFixed(2)),
      sd: tempSd,
      measurement_method: `${config.sensorType} · Peripheral wrist skin temperature (NOT core)`,
      data_quality: quality,
    },
  };
}

export function checkMetricComparability(opts: {
  metricId: PipelineMetricId;
  profile: AstronautProfile;
  earthUnit?: string | null;
  earthProtocol?: string | null;
  earthAgeGroup?: string;
  hasEarthMetric: boolean;
}): ComparabilityResult {
  const { metricId, profile, earthUnit, earthProtocol, earthAgeGroup, hasEarthMetric } = opts;

  if (!hasEarthMetric) {
    return {
      level: 'UNAVAILABLE',
      label: 'Reference Unavailable',
      reason:
        metricId === 'activity'
          ? 'No sourced Earth cohort distribution exists for this activity signal; only NASA-STD-3001 countermeasure adherence (>=80% personal baseline) applies in-flight.'
          : 'No Earth reference statistics provided for this metric in the active cohort dataset.',
      allowComparison: false,
    };
  }

  const expectedUnit = metricId === 'activity' ? 'min' : ENGINE_CONFIG.metrics[metricId].unit;
  const uNorm = (earthUnit || '').trim().toLowerCase();
  const expNorm = expectedUnit.trim().toLowerCase();

  const unitCompatible =
    uNorm === expNorm ||
    (expNorm === '°c' && (uNorm === 'degc' || uNorm === 'c' || uNorm === 'celsius')) ||
    (expNorm === 'min' && (uNorm === 'min' || uNorm === 'min/d' || uNorm === 'minutes' || uNorm === 'min/day'));

  if (!unitCompatible) {
    return {
      level: 'INCOMPATIBLE',
      label: 'Incompatible Units',
      reason: `Earth dataset reports "${earthUnit}" whereas astronaut telemetry uses "${expectedUnit}". Direct numeric comparison is blocked.`,
      allowComparison: false,
    };
  }

  const protoLower = (earthProtocol || '').toLowerCase();

  if (metricId === 'skin_temp_dev' && (protoLower.includes('core') || protoLower.includes('oral') || protoLower.includes('tympanic'))) {
    return {
      level: 'INCOMPATIBLE',
      label: 'Incompatible Site (Core vs Peripheral)',
      reason:
        'Earth dataset uses core/oral temperature while astronaut telemetry records peripheral wrist thermistor skin temperature. Do not equate peripheral skin temperature to core body temperature.',
      allowComparison: false,
    };
  }

  if (metricId === 'sleep_timing' && (protoLower.includes('clock') || protoLower.includes('bedtime hour'))) {
    return {
      level: 'INCOMPATIBLE',
      label: 'Incompatible Protocol (Clock Time vs Residual)',
      reason:
        'Earth dataset uses raw clock time instead of circular sleep-onset residual (minutes from planned sleep). Direct comparison is blocked.',
      allowComparison: false,
    };
  }

  const warnings: string[] = [];
  if (metricId === 'hrv_rmssd' && protoLower.includes('ecg') && !protoLower.includes('ppg')) {
    warnings.push('Earth cohort uses ECG Holter while wearable telemetry uses optical PPG RMSSD.');
  }
  if (metricId === 'skin_temp_dev') {
    warnings.push('Peripheral skin temperature depends on ambient cabin hardware and thermistor placement (not core fever).');
  }
  if (earthAgeGroup && earthAgeGroup !== 'All Adults (25-54)' && earthAgeGroup !== profile.ageGroup) {
    warnings.push(`Cohort age group (${earthAgeGroup}) differs from ${profile.callsign} (${profile.ageGroup}).`);
  }

  if (warnings.length > 0) {
    return {
      level: 'CAUTION',
      label: 'Partial / Interpret with Caution',
      reason: warnings.join(' '),
      allowComparison: true,
    };
  }

  return {
    level: 'COMPARABLE',
    label: 'Unit & Protocol Compatible',
    reason: 'Units and measurement modality align for non-diagnostic contextual comparison.',
    allowComparison: true,
  };
}

export const SAMPLE_EARTH_CSV_TEMPLATE = [
  'metric_id,median,iqr_low,iqr_high,p5,p95,unit,protocol,notes',
  'resting_hr,61.0,57.2,65.4,52.0,72.5,bpm,Resting PPG morning window,Healthy active ground adults (N=312)',
  'hrv_rmssd,48.5,38.0,61.2,27.5,79.0,ms,Nocturnal PPG RMSSD,Healthy active ground adults (N=312)',
  'sleep_duration,7.25,6.65,7.85,5.90,8.55,h,Main sleep actigraphy,Nocturnal sleepers (N=312)',
  'sleep_timing,4.0,-18.0,26.0,-42.0,55.0,min,Circular residual vs scheduled sleep,Actigraphy onset alignment',
  'activity,58.0,42.0,75.0,25.0,105.0,min,Daily structured moderate-vigorous min/day,Wrist accelerometer ground cohort',
  'skin_temp_dev,33.6,33.35,33.85,33.05,34.15,°C,Peripheral wrist skin thermistor (NOT core),Ambient controlled sleep room',
].join('\n');

export function parseImportedEarthCsv(
  csvText: string,
  provenance: Omit<EarthProvenanceMetadata, 'id' | 'isSynthetic'>
): { ok: true; dataset: ImportedEarthDataset } | { ok: false; error: string } {
  const trimmed = csvText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return { ok: false, error: 'Earth reference CSV must include a header row and at least one metric row.' };
  }

  const headerLower = lines[0].toLowerCase();
  if (
    headerLower.includes('scenario') &&
    headerLower.includes('astronaut_id') &&
    headerLower.includes('day_id')
  ) {
    return {
      ok: false,
      error:
        'Rejected: AeroMed mission telemetry CSV (scenario, astronaut_id, day_id) cannot be imported as an Earth population reference unless source documentation explicitly establishes it.',
    };
  }

  const cols = lines[0].split(',').map((c) => c.trim().toLowerCase());
  const idxMetric = cols.indexOf('metric_id');
  const idxMed = cols.indexOf('median');
  const idxUnit = cols.indexOf('unit');

  if (idxMetric === -1 || idxMed === -1 || idxUnit === -1) {
    return {
      ok: false,
      error: 'CSV header must contain at least: metric_id, median, unit (optional: iqr_low, iqr_high, p5, p95, protocol, notes).',
    };
  }

  const idxIqrLo = cols.indexOf('iqr_low');
  const idxIqrHi = cols.indexOf('iqr_high');
  const idxP5 = cols.indexOf('p5');
  const idxP95 = cols.indexOf('p95');
  const idxProto = cols.indexOf('protocol');
  const idxNotes = cols.indexOf('notes');

  const VALID_METRICS = new Set<PipelineMetricId>([
    'resting_hr',
    'hrv_rmssd',
    'sleep_duration',
    'sleep_timing',
    'activity',
    'skin_temp_dev',
  ]);

  const metrics: ImportedEarthDataset['metrics'] = {};
  let parsedCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const row = lines[i].split(',').map((c) => c.trim());
    const mId = row[idxMetric] as PipelineMetricId;
    if (!VALID_METRICS.has(mId)) continue;
    const med = Number(row[idxMed]);
    if (!Number.isFinite(med)) continue;
    const unit = row[idxUnit] || '';
    const iqrLo = idxIqrLo >= 0 && Number.isFinite(Number(row[idxIqrLo])) ? Number(row[idxIqrLo]) : med;
    const iqrHi = idxIqrHi >= 0 && Number.isFinite(Number(row[idxIqrHi])) ? Number(row[idxIqrHi]) : med;
    const p5 = idxP5 >= 0 && Number.isFinite(Number(row[idxP5])) ? Number(row[idxP5]) : iqrLo;
    const p95 = idxP95 >= 0 && Number.isFinite(Number(row[idxP95])) ? Number(row[idxP95]) : iqrHi;
    const proto = (idxProto >= 0 && row[idxProto]) || provenance.measurementProtocol;
    const note = idxNotes >= 0 ? row[idxNotes] : undefined;

    metrics[mId] = {
      median: med,
      iqr_low: iqrLo,
      iqr_high: iqrHi,
      p5,
      p95,
      unit,
      measurement_method: proto,
      protocol_tag: proto,
      data_quality: 'High',
      note,
    };
    parsedCount++;
  }

  if (parsedCount === 0) {
    return {
      ok: false,
      error: 'No valid metric rows found. Supported metric_id values: resting_hr, hrv_rmssd, sleep_duration, sleep_timing, activity, skin_temp_dev.',
    };
  }

  return {
    ok: true,
    dataset: {
      provenance: {
        ...provenance,
        id: `imported-${Date.now()}`,
        isSynthetic: false,
      },
      metrics,
    },
  };
}
