import { ASTRONAUT_PROFILES, ENGINE_CONFIG } from './config.ts';
import { AEROMED_DEMO_CSV } from './demoCsvData.ts';
import type {
  BoneMusculoskeletalRecord,
  DataSourceMode,
  ExerciseRecord,
  ImmuneRecord,
  JournalEntry,
  MetricId,
  RadiationRecord,
  RawTelemetryInput,
  SimPresetId,
} from '../types/aeromed.ts';

export type CsvScenarioCode = 'A' | 'B' | 'W';

export interface ParsedCsvTelemetryInput extends RawTelemetryInput {
  csv_scenario: CsvScenarioCode;
}

const VALID_METRICS = new Set<MetricId>([
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
]);

function normalizeCsvUnit(metricId: MetricId, unitRaw: string): string {
  const u = (unitRaw || '').trim();
  if (metricId === 'skin_temp_dev' && (u.toLowerCase() === 'degc' || u.toLowerCase() === 'c')) {
    return '°C';
  }
  return u || ENGINE_CONFIG.metrics[metricId].unit;
}

let cachedParsedDemoCsv: ParsedCsvTelemetryInput[] | null = null;

/**
 * Parses AeroMed_demo_data.csv verbatim into normalized telemetry records.
 * Columns: scenario,astronaut_id,day_id,metric_id,raw_value,unit,protocol_version,device_id,context_id,quality_pass,exclusion_reason,review_state
 */
export function parseAeroMedDemoCsv(
  csvText: string = AEROMED_DEMO_CSV,
  sourceMode: DataSourceMode = 'SIMULATED_DATA'
): ParsedCsvTelemetryInput[] {
  if (csvText === AEROMED_DEMO_CSV && sourceMode === 'SIMULATED_DATA' && cachedParsedDemoCsv) {
    return cachedParsedDemoCsv;
  }

  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length <= 1) return [];

  const startMs = Date.UTC(2026, 9, 1);
  const out: ParsedCsvTelemetryInput[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(',');
    if (cols.length < 12) continue;

    const csvScenario = cols[0].trim() as CsvScenarioCode;
    const astronautId = cols[1].trim();
    const dayId = Number(cols[2].trim());
    const metricId = cols[3].trim() as MetricId;
    const rawStr = cols[4].trim();
    const rawValue = rawStr === '' || rawStr.toLowerCase() === 'null' || rawStr.toLowerCase() === 'na'
      ? null
      : Number(rawStr);
    const unit = normalizeCsvUnit(metricId, cols[5]);
    const protocolVersion = cols[6].trim() || 'v1';
    const deviceId = cols[7].trim() || 'demo_csv_sensor';
    const contextId = cols[8].trim() || `csv_scenario_${csvScenario.toLowerCase()}`;
    const qualityPass = cols[9].trim().toLowerCase() === 'true';
    const exclusionReason = cols[10].trim();
    const reviewState = cols[11].trim() || 'csv_loaded';

    if (!VALID_METRICS.has(metricId) || !Number.isInteger(dayId)) continue;

    out.push({
      id: `csv-${csvScenario}-${astronautId}-d${dayId}-${metricId}`,
      csv_scenario: csvScenario,
      scenario: 'SIM',
      astronaut_id: astronautId,
      day_id: dayId,
      metric_id: metricId,
      raw_value: rawValue !== null && Number.isFinite(rawValue) ? rawValue : null,
      unit,
      timestamp: new Date(startMs + (dayId - 1) * 86400000).toISOString(),
      protocol_version: protocolVersion,
      device_id: deviceId,
      context_id: contextId,
      source_mode: sourceMode,
      quality_pass: qualityPass,
      exclusion_reason: exclusionReason,
      review_state: reviewState,
      coverage: 0.94,
      valid_minutes: 330,
      artifact_ratio: 0.03,
      valid_nn_intervals: 520,
      ectopy_ratio: 0.015,
      onset_present: true,
      offset_present: true,
      stage_confidence: 0.85,
    });
  }

  if (csvText === AEROMED_DEMO_CSV && sourceMode === 'SIMULATED_DATA') {
    cachedParsedDemoCsv = out;
  }
  return out;
}

/**
 * Produces nominal D1..45 telemetry for a crew member when a CSV scenario only ships crew1 (B or W).
 * Uses CSV A's nominal crew3/crew4 verbatim, and for crew2 extends CSV A's D1..14 nominal baseline
 * smoothly across D15..45 so crew2 stays healthy with zero alerts.
 */
function buildNominalCrewFromCsv(
  csvRows: ParsedCsvTelemetryInput[],
  astronautId: string,
  preset: SimPresetId,
  sourceMode: DataSourceMode
): RawTelemetryInput[] {
  if (astronautId === 'crew3' || astronautId === 'crew4') {
    return csvRows
      .filter((r) => r.csv_scenario === 'A' && r.astronaut_id === astronautId)
      .map((r) => ({
        ...r,
        id: `${preset}-${r.astronaut_id}-d${r.day_id}-${r.metric_id}`,
        context_id: `csv_${preset.toLowerCase()}_nominal`,
        source_mode: sourceMode,
      }));
  }

  // Extend crew2 nominal D1..14 baseline days cleanly across D15..45
  const crew2D14 = csvRows.filter(
    (r) => r.csv_scenario === 'A' && r.astronaut_id === 'crew2' && r.day_id <= 14
  );
  const startMs = Date.UTC(2026, 9, 1);
  const out: RawTelemetryInput[] = [];
  for (let day = 1; day <= 45; day++) {
    const templateDay = ((day - 1) % 14) + 1;
    const dayRows = crew2D14.filter((r) => r.day_id === templateDay);
    for (const r of dayRows) {
      out.push({
        ...r,
        id: `${preset}-crew2-d${day}-${r.metric_id}`,
        day_id: day,
        timestamp: new Date(startMs + (day - 1) * 86400000).toISOString(),
        context_id: `csv_${preset.toLowerCase()}_nominal`,
        source_mode: sourceMode,
      });
    }
  }
  return out;
}

/**
 * Returns the full multi-crew D1..45 dataset for the selected Scenario (A, B, W, C, or D)
 * driven directly by AeroMed_demo_data.csv and Scenario Table §7.
 */
export function getScenarioDataset(
  preset: SimPresetId,
  sourceMode: DataSourceMode = 'SIMULATED_DATA'
): RawTelemetryInput[] {
  const csvRows = parseAeroMedDemoCsv(AEROMED_DEMO_CSV, sourceMode);

  if (preset === 'SCENARIO_A' || preset === 'SCENARIO_C') {
    return csvRows
      .filter((r) => r.csv_scenario === 'A')
      .map((r) => ({
        ...r,
        id: `${preset}-${r.astronaut_id}-d${r.day_id}-${r.metric_id}`,
        context_id: `csv_${preset.toLowerCase()}`,
        source_mode: sourceMode,
      }));
  }

  if (preset === 'SCENARIO_B' || preset === 'SCENARIO_W') {
    const csvCode: CsvScenarioCode = preset === 'SCENARIO_B' ? 'B' : 'W';
    const crew1Rows = csvRows
      .filter((r) => r.csv_scenario === csvCode && r.astronaut_id === 'crew1')
      .map((r) => ({
        ...r,
        id: `${preset}-${r.astronaut_id}-d${r.day_id}-${r.metric_id}`,
        context_id: `csv_${preset.toLowerCase()}`,
        source_mode: sourceMode,
      }));
    const otherCrew = ['crew2', 'crew3', 'crew4'].flatMap((id) =>
      buildNominalCrewFromCsv(csvRows, id, preset, sourceMode)
    );
    return [...crew1Rows, ...otherCrew];
  }

  // SCENARIO_D (Rebaseline):
  // Steady shift of ~1 SD in the bad direction for 20 days (Day 15..34) for crew1
  // built over crew1's CSV nominal D1..14 baseline, then stabilizing at the new baseline D35..45.
  const crew1Nominal14 = csvRows.filter(
    (r) => r.csv_scenario === 'A' && r.astronaut_id === 'crew1' && r.day_id <= 14
  );
  const startMs = Date.UTC(2026, 9, 1);
  const sdShiftByMetric: Record<MetricId, number> = {
    resting_hr: ENGINE_CONFIG.metrics.resting_hr.sdReference, // +2.68 bpm
    hrv_rmssd: ENGINE_CONFIG.metrics.hrv_rmssd.sdReference, // -0.15 ln(ms) -> exp(-0.15)
    sleep_duration: ENGINE_CONFIG.metrics.sleep_duration.sdReference, // -1.09 h
    sleep_timing: ENGINE_CONFIG.metrics.sleep_timing.sdReference, // +32.1 min
    skin_temp_dev: ENGINE_CONFIG.metrics.skin_temp_dev.sdReference, // +0.3 °C
  };

  const crew1ScenarioD: RawTelemetryInput[] = [];
  for (let day = 1; day <= 45; day++) {
    const templateDay = ((day - 1) % 14) + 1;
    const templateRows = crew1Nominal14.filter((r) => r.day_id === templateDay);
    const inShift = day >= 15; // Steady ~1 SD shift starting day 15 (20 days before/into rebaseline window)
    for (const baseRow of templateRows) {
      let val = baseRow.raw_value;
      if (val !== null && inShift) {
        const sd = sdShiftByMetric[baseRow.metric_id];
        if (baseRow.metric_id === 'resting_hr') {
          val = Number((val + sd).toFixed(4));
        } else if (baseRow.metric_id === 'hrv_rmssd') {
          val = Number((val * Math.exp(-sd)).toFixed(4));
        } else if (baseRow.metric_id === 'sleep_duration') {
          val = Number(Math.max(3.5, val - sd).toFixed(4));
        } else if (baseRow.metric_id === 'sleep_timing') {
          val = Number((val + sd).toFixed(4));
        } else if (baseRow.metric_id === 'skin_temp_dev') {
          val = Number((val + sd).toFixed(4));
        }
      }
      crew1ScenarioD.push({
        ...baseRow,
        id: `SCENARIO_D-crew1-d${day}-${baseRow.metric_id}`,
        scenario: 'D',
        day_id: day,
        raw_value: val,
        timestamp: new Date(startMs + (day - 1) * 86400000).toISOString(),
        context_id: day >= 15 && day <= 34 ? 'scenario_d_1sd_shift' : 'scenario_d_rebaseline',
        source_mode: sourceMode,
      });
    }
  }

  const otherCrewD = ['crew2', 'crew3', 'crew4'].flatMap((id) =>
    buildNominalCrewFromCsv(csvRows, id, 'SCENARIO_D', sourceMode).map((r) => ({
      ...r,
      scenario: 'D' as const,
    }))
  );

  return [...crew1ScenarioD, ...otherCrewD];
}

export type FaultInjectionType =
  | 'NONE'
  | 'MISSING_GAPS'
  | 'SPIKE_INVALID_QUALITY'
  | 'ROUNDED_HR_SCALE_UNAVAIL'
  | 'FLAT_SERIES'
  | 'INSUFFICIENT_BASELINE';

export function applyFaultInjection(
  samples: RawTelemetryInput[],
  astronautId: string,
  fault: FaultInjectionType
): RawTelemetryInput[] {
  if (fault === 'NONE') return samples;
  return samples.map((s) => {
    if (s.astronaut_id !== astronautId) return s;

    if (fault === 'MISSING_GAPS') {
      // ~5% missing days + a 3-day dropout run (days 20..22, plus day 17 and 33)
      if ((s.day_id >= 20 && s.day_id <= 22) || s.day_id === 17 || s.day_id === 33) {
        return {
          ...s,
          raw_value: null,
          quality_pass: false,
          exclusion_reason: 'simulated_telemetry_dropout',
        };
      }
    }

    if (fault === 'SPIKE_INVALID_QUALITY') {
      if (s.day_id === 25 && s.metric_id === 'resting_hr') {
        return {
          ...s,
          raw_value: (s.raw_value ?? 62) + 18.5, // +4+ SD artifact spike with quality_pass=false
          quality_pass: false,
          artifact_ratio: 0.42,
          exclusion_reason: 'motion_artifact_spike',
        };
      }
    }

    if (fault === 'ROUNDED_HR_SCALE_UNAVAIL') {
      if (s.metric_id === 'resting_hr' && s.day_id <= 14) {
        return {
          ...s,
          raw_value: 60, // flat whole-bpm rounded HR -> MAD = 0 -> SCALE_UNAVAILABLE
        };
      }
    }

    if (fault === 'FLAT_SERIES') {
      if (s.metric_id === 'skin_temp_dev') {
        return {
          ...s,
          raw_value: 33.7,
        };
      }
    }

    if (fault === 'INSUFFICIENT_BASELINE') {
      if (s.day_id >= 4 && s.day_id <= 12) {
        return {
          ...s,
          raw_value: null,
          quality_pass: false,
          exclusion_reason: 'baseline_dropout_fault',
        };
      }
    }

    return s;
  });
}

export function buildSeededDomainLogs(astronautId: string): {
  journal: JournalEntry[];
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  radiation: RadiationRecord[];
} {
  const startMs = Date.UTC(2026, 9, 1);
  const ts = (day: number) => new Date(startMs + (day - 1) * 86400000).toISOString();

  // Days 1..14 personal baseline + mission days 15..26 behavioral check-ins
  const journal: JournalEntry[] = [];
  for (let d = 1; d <= 14; d++) {
    journal.push({
      id: `j-${astronautId}-${d}`,
      astronaut_id: astronautId,
      day_id: d,
      timestamp: ts(d),
      wellbeing: 4,
      fatigue: 2,
      mood: d % 5 === 0 ? 5 : 4,
      stress: 2,
      concentration: 4,
      motivation: 4,
      social_isolation: 2,
      social_contacts: 3 + (d % 2), // baseline mean ~3.5 voluntary 10+ min conversations/day
      safety_flag_yes: false,
      planned_event: 'None',
      checkin_status: 'Completed',
      sleep_notes: d === 1 ? 'Nominal baseline check-in.' : '',
      discomfort_notes: '',
      exercise_notes: '',
      general_notes: d === 1 ? 'Baseline calibration daily check-in.' : 'Routine daily check-in.',
      source_mode: 'MANUAL_ENTRY',
      synced: true,
    });
  }

  const missionCheckinDays: Array<{
    day: number;
    mood: number;
    social_contacts: number;
    wellbeing: number;
    fatigue: number;
    stress: number;
    planned_event: JournalEntry['planned_event'];
    sleep_notes: string;
    discomfort_notes: string;
    exercise_notes: string;
    general_notes: string;
  }> = [
    {
      day: 16,
      mood: 4,
      social_contacts: 4,
      wellbeing: 4,
      fatigue: 2,
      stress: 2,
      planned_event: 'None',
      sleep_notes: 'Restful main sleep period; minimal cabin noise.',
      discomfort_notes: 'None reported.',
      exercise_notes: 'Completed 45 min ARED squats/deadlifts + 30 min CEVIS.',
      general_notes: 'Routine robotics inspection completed on schedule.',
    },
    {
      day: 18,
      mood: 4,
      social_contacts: 2,
      wellbeing: 4,
      fatigue: 3,
      stress: 2,
      planned_event: 'EVA Day',
      sleep_notes: 'Adjusted pre-EVA sleep block.',
      discomfort_notes: 'None.',
      exercise_notes: 'Suit prep & EVA payload ops.',
      general_notes: 'Planned EVA Day — excluded from behavioral trigger counts.',
    },
    {
      day: 22,
      mood: astronautId === 'crew1' || astronautId === 'crew2' ? 3 : 4,
      social_contacts: astronautId === 'crew1' ? 2 : 3,
      wellbeing: 3,
      fatigue: 4,
      stress: 3,
      planned_event: 'None',
      sleep_notes: 'Woke twice during main sleep window; felt warm under blanket.',
      discomfort_notes: 'Mild lower-back stiffness after harness adjustment.',
      exercise_notes: 'Reduced aerobic session to 20 min light spin.',
      general_notes: 'Monitoring hydration and resting schedule.',
    },
    {
      day: 23,
      mood: astronautId === 'crew1' || astronautId === 'crew2' ? 3 : 4,
      social_contacts: astronautId === 'crew1' ? 2 : 3,
      wellbeing: 3,
      fatigue: 4,
      stress: 3,
      planned_event: 'None',
      sleep_notes: 'Light rest period; continued telemetry watch.',
      discomfort_notes: 'Mild nasal congestion.',
      exercise_notes: 'Light mobility only.',
      general_notes: 'Short crew check-in completed.',
    },
    {
      day: 24,
      mood: astronautId === 'crew1' || astronautId === 'crew2' ? 3 : 4,
      social_contacts: astronautId === 'crew1' ? 2 : 3,
      wellbeing: 2,
      fatigue: 4,
      stress: 4,
      planned_event: 'None',
      sleep_notes: 'Short sleep (4.6h); delayed sleep onset.',
      discomfort_notes: 'General malaise and mild nasal congestion.',
      exercise_notes: 'Strenuous exercise paused pending CMO review.',
      general_notes: 'Escalation packet transmitted to flight surgeon.',
    },
  ];

  // Fill remaining days 15..26 smoothly so baseline & recent window are continuous
  for (let d = 15; d <= 26; d++) {
    const custom = missionCheckinDays.find((m) => m.day === d);
    journal.push({
      id: `j-${astronautId}-${d}`,
      astronaut_id: astronautId,
      day_id: d,
      timestamp: ts(d),
      wellbeing: custom?.wellbeing ?? 4,
      fatigue: custom?.fatigue ?? 2,
      mood: custom?.mood ?? 4,
      stress: custom?.stress ?? 2,
      concentration: custom ? 3 : 4,
      motivation: custom ? 3 : 4,
      social_isolation: custom && custom.social_contacts <= 2 ? 3 : 2,
      social_contacts: custom?.social_contacts ?? 3 + (d % 2),
      safety_flag_yes: false,
      planned_event: custom?.planned_event ?? 'None',
      checkin_status: 'Completed',
      sleep_notes: custom?.sleep_notes ?? '',
      discomfort_notes: custom?.discomfort_notes ?? '',
      exercise_notes: custom?.exercise_notes ?? '',
      general_notes: custom?.general_notes ?? 'Routine daily behavioral check-in.',
      source_mode: 'MANUAL_ENTRY',
      synced: true,
    });
  }

  const exercise: ExerciseRecord[] = Array.from({ length: 14 }, (_, idx) => {
    const day = 15 + idx;
    const isReduced = day >= 22 && day <= 24;
    const isInsufficient = day === 28;
    return {
      id: `ex-${astronautId}-${day}`,
      astronaut_id: astronautId,
      day_id: day,
      timestamp: ts(day),
      aerobic_min: isInsufficient ? 0 : isReduced ? 15 : 35 + (idx % 3) * 5,
      resistance_min: isInsufficient ? 0 : isReduced ? 0 : 45,
      wear_hours: isInsufficient ? 14.5 : 21.8,
      invalid_minutes_ratio: isInsufficient ? 0.28 : 0.04,
      equipment: idx % 2 === 0 ? 'ARED' : 'T2 Treadmill',
      adherence_status: isInsufficient
        ? 'Insufficient Wear'
        : isReduced
        ? 'Partial'
        : 'Completed',
      notes: isReduced
        ? 'Light recovery load during fatigue window.'
        : isInsufficient
        ? 'Watch removed for charging (>8h off-wrist).'
        : 'Prescribed countermeasure protocol completed.',
      source_mode: 'SIMULATED_DATA',
    };
  });

  const bone: BoneMusculoskeletalRecord[] = [
    {
      id: `bone-${astronautId}-15`,
      astronaut_id: astronautId,
      day_id: 15,
      timestamp: ts(15),
      record_type: 'Countermeasure Session',
      region: 'Lumbar Spine',
      discomfort_score: 1,
      mobility_status: 'Full',
      measured_bone_density_available: false,
      notes: 'ARED axial loading nominal. Note: in-flight DEXA bone mineral density measurement unavailable.',
      source_mode: 'MANUAL_ENTRY',
    },
    {
      id: `bone-${astronautId}-22`,
      astronaut_id: astronautId,
      day_id: 22,
      timestamp: ts(22),
      record_type: 'Manual Discomfort Log',
      region: 'Lumbar Spine',
      discomfort_score: 3,
      mobility_status: 'Mild Stiffness',
      measured_bone_density_available: false,
      notes: 'Mild morning spinal elongation stiffness; resolved after light stretching.',
      source_mode: 'MANUAL_ENTRY',
    },
  ];

  const immune: ImmuneRecord[] = [
    {
      id: `imm-${astronautId}-23`,
      astronaut_id: astronautId,
      day_id: 23,
      timestamp: ts(23),
      entry_type: 'Symptom Observation',
      symptoms: ['Fatigue', 'Mild nasal congestion'],
      severity: 'Mild',
      notes: 'Self-logged nonspecific symptoms coinciding with elevated resting HR and skin temperature trend. No clinical infection lab test performed.',
      source_mode: 'MANUAL_ENTRY',
    },
  ];

  // Reference deep-space dosimetry rates (Earth days only):
  // Days 1..18: Transit (1.84 +/- 0.3 mSv/day) -> Days 1..14 prior cumulative = 14 * 1.84 = 25.76 mSv
  // Days 19..30: Deep-space habitat (0.64 +/- 0.12 mSv/day; 0.21 +/- 0.04 mGy/day absorbed)
  let cumDose = 14 * ENGINE_CONFIG.radiation.phases.transitOut.doseRateMsvPerDay;
  const radiation: RadiationRecord[] = Array.from({ length: 16 }, (_, i) => {
    const day = 15 + i;
    const isHabitat = day >= 19;
    const dailyDose = isHabitat
      ? ENGINE_CONFIG.radiation.phases.marsSurface.doseRateMsvPerDay
      : ENGINE_CONFIG.radiation.phases.transitOut.doseRateMsvPerDay;
    const absorbedMgy = isHabitat
      ? ENGINE_CONFIG.radiation.phases.marsSurface.absorbedRateMgyPerDay
      : undefined;
    cumDose = Number((cumDose + dailyDose).toFixed(2));
    return {
      id: `rad-${astronautId}-${day}`,
      astronaut_id: astronautId,
      day_id: day,
      timestamp: ts(day),
      phase: isHabitat ? 'Deep-space habitat' : 'Transit',
      daily_dose_msv: dailyDose,
      absorbed_dose_mgy: absorbedMgy,
      cumulative_dose_msv: cumDose,
      event_type: 'GCR Background',
      data_source_label: 'SIMULATED_DOSIMETER',
      data_quality: 'High',
      notes: isHabitat
        ? `Deep-space habitat reference rate (approx. 0.64 mSv/d, Day ${day}).`
        : 'Deep-space transit reference rate (approx. 1.84 mSv/day; Zeitlin et al. 2013).',
    };
  });

  return { journal, exercise, bone, immune, radiation };
}
