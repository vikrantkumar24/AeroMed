import type {
  AlertMode,
  EvaluatedQuality,
  QualityConfidence,
  RawTelemetryInput,
} from '../types/aeromed.ts';

const CONFIDENCE_RANK: Record<QualityConfidence, number> = {
  High: 0,
  Reduced: 1,
  Insufficient: 2,
};

function worstConfidence(a: QualityConfidence, b: QualityConfidence): QualityConfidence {
  return CONFIDENCE_RANK[a] >= CONFIDENCE_RANK[b] ? a : b;
}

export function evaluateSampleQuality(sample: RawTelemetryInput | undefined | null): EvaluatedQuality {
  if (!sample) {
    return {
      confidence: 'Insufficient',
      quality_pass: false,
      alert_mode: 'SUPPRESSED',
      reason_codes: ['G1_MISSING_DAY'],
      eligible: false,
    };
  }

  const state: { conf: QualityConfidence; reasons: string[] } = {
    conf: 'High',
    reasons: [],
  };

  const flag = (level: QualityConfidence, code: string) => {
    state.conf = worstConfidence(state.conf, level);
    if (!state.reasons.includes(code)) state.reasons.push(code);
  };

  // G1/G2: finite value, not excluded, quality_pass explicit boolean true
  if (sample.raw_value === null || sample.raw_value === undefined || !Number.isFinite(sample.raw_value)) {
    flag('Insufficient', 'G1_NON_FINITE_OR_MISSING');
  }

  if (sample.exclusion_reason && sample.exclusion_reason.trim().length > 0) {
    flag('Insufficient', `G2_EXCLUDED:${sample.exclusion_reason}`);
  }

  if (sample.quality_pass !== true) {
    flag('Insufficient', 'G2_QUALITY_PASS_FALSE');
  }

  // G4: Late data > 48h after day ends
  if (sample.late_hours !== undefined && sample.late_hours > 48) {
    flag('Insufficient', 'G4_LATE_DATA_OVER_48H');
  }

  // G5: Bad timestamp
  if (sample.duplicate_ignored) {
    flag('Insufficient', 'G5_DUPLICATE_TIMESTAMP');
  }

  // Signal-specific Data-Quality Rules (v1.0 draft)
  if (sample.metric_id === 'resting_hr') {
    if (sample.raw_value !== null && (sample.raw_value < 25 || sample.raw_value > 220)) {
      flag('Insufficient', 'HR_OUT_OF_RANGE');
    }
    if (sample.flatline_minutes !== undefined && sample.flatline_minutes >= 30) {
      flag('Insufficient', 'HR_FLATLINE_30M');
    }
    if (sample.coverage !== undefined && sample.valid_minutes !== undefined) {
      if (sample.coverage < 0.5 || sample.valid_minutes < 120) {
        flag('Insufficient', 'HR_LOW_COVERAGE');
      } else if (sample.coverage < 0.8 || sample.valid_minutes < 240) {
        flag('Reduced', 'HR_REDUCED_COVERAGE');
      }
    }
    if (sample.artifact_ratio !== undefined) {
      if (sample.artifact_ratio > 0.25) flag('Insufficient', 'HR_HIGH_ARTIFACT');
      else if (sample.artifact_ratio > 0.1) flag('Reduced', 'HR_MODERATE_ARTIFACT');
    }
  }

  if (sample.metric_id === 'hrv_rmssd') {
    if (sample.raw_value !== null && sample.raw_value <= 0) {
      flag('Insufficient', 'HRV_NON_POSITIVE_RMSSD');
    }
    if (sample.valid_nn_intervals !== undefined && sample.valid_nn_intervals < 300) {
      flag('Insufficient', 'HRV_LOW_NN_INTERVALS');
    }
    if (sample.ectopy_ratio !== undefined) {
      if (sample.ectopy_ratio > 0.15) flag('Insufficient', 'HRV_HIGH_ECTOPY');
      else if (sample.ectopy_ratio > 0.05) flag('Reduced', 'HRV_MODERATE_ECTOPY');
    }
    if (sample.coverage !== undefined && sample.valid_minutes !== undefined) {
      if (sample.coverage < 0.5 || sample.valid_minutes < 120) {
        flag('Insufficient', 'HRV_LOW_COVERAGE');
      } else if (sample.coverage < 0.8 || sample.valid_minutes < 240) {
        flag('Reduced', 'HRV_REDUCED_COVERAGE');
      }
    }
    if (sample.artifact_ratio !== undefined) {
      if (sample.artifact_ratio > 0.25) flag('Insufficient', 'HRV_HIGH_BEATS_REJECTED');
      else if (sample.artifact_ratio > 0.1) flag('Reduced', 'HRV_MODERATE_BEATS_REJECTED');
    }
  }

  if (sample.metric_id === 'sleep_duration') {
    if (sample.raw_value !== null && (sample.raw_value < 0 || sample.raw_value > 16)) {
      flag('Insufficient', sample.raw_value < 0 ? 'SD_NEGATIVE' : 'SD_OVER_16H');
    }
    if (sample.coverage !== undefined) {
      if (sample.coverage < 0.7) flag('Insufficient', 'SD_LOW_COVERAGE');
      else if (sample.coverage < 0.9) flag('Reduced', 'SD_REDUCED_COVERAGE');
    }
  }

  if (sample.metric_id === 'sleep_timing') {
    if (sample.raw_value !== null && (sample.raw_value < -720 || sample.raw_value > 720)) {
      flag('Insufficient', 'SQ_TIMING_OUT_OF_RANGE');
    }
    if (sample.onset_present === false || sample.offset_present === false) {
      flag('Insufficient', 'SQ_3_ONSET_OR_OFFSET_MISSING');
    }
    if (sample.coverage !== undefined) {
      if (sample.coverage < 0.7) flag('Insufficient', 'SQ_LOW_COVERAGE');
      else if (sample.coverage < 0.9) flag('Reduced', 'SQ_REDUCED_COVERAGE');
    }
    if (sample.artifact_ratio !== undefined) {
      if (sample.artifact_ratio > 0.25) flag('Insufficient', 'SQ_HIGH_ARTIFACT');
      else if (sample.artifact_ratio > 0.1) flag('Reduced', 'SQ_MODERATE_ARTIFACT');
    }
    if (sample.stage_confidence !== undefined && sample.stage_confidence < 0.6) {
      flag('Reduced', 'SQ_LOW_STAGE_CONFIDENCE');
    }
  }

  if (sample.metric_id === 'skin_temp_dev') {
    if (sample.raw_value !== null && (sample.raw_value < 25 || sample.raw_value > 42)) {
      flag('Insufficient', 'TEMP_OUT_OF_RANGE');
    }
    if (sample.coverage !== undefined && sample.coverage < 0.5) {
      flag('Insufficient', 'TEMP_LOW_COVERAGE');
    }
  }

  const quality_pass = state.conf !== 'Insufficient';
  const alert_mode: AlertMode =
    state.conf === 'High' ? 'NORMAL' : state.conf === 'Reduced' ? 'WARNING' : 'SUPPRESSED';

  return {
    confidence: state.conf,
    quality_pass,
    alert_mode,
    reason_codes: state.reasons,
    eligible: quality_pass && sample.raw_value !== null && Number.isFinite(sample.raw_value),
  };
}
