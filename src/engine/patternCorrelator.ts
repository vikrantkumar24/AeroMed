import { ENGINE_CONFIG } from './config.ts';
import type {
  AstronautProfile,
  DailyEvaluation,
  ExerciseRecord,
  MetricId,
  PipelineMetricId,
  QualityConfidence,
  SignalBaseline,
  TierLevel,
} from '../types/aeromed.ts';

export type SignalMovementState = 'moving_away' | 'improving' | 'stable' | 'missing';
export type SignalDirection = 'up' | 'down' | 'flat' | 'missing';

export interface SignalDailyPoint {
  day_id: number;
  date_label: string;
  raw_value: number | null;
  /** Signed shift oriented so positive = moving away from healthy personal baseline */
  deviation_score: number | null;
  quality: QualityConfidence;
  eligible: boolean;
}

export interface SignalPatternState {
  id: PipelineMetricId;
  label: string;
  shortLabel: string;
  unit: string;
  isCoreFiveSignal: boolean;
  movementState: SignalMovementState;
  direction: SignalDirection;
  currentValueText: string;
  baselineValueText: string;
  deltaText: string;
  deviationScore: number | null;
  durationDays: number;
  quality: QualityConfidence;
  note: string;
  series: SignalDailyPoint[];
}

export interface SignalPairCorrelation {
  rowId: PipelineMetricId;
  colId: PipelineMetricId;
  pairedDays: number;
  coDriftDays: number;
  pearsonR: number | null;
  relationLabel: string;
}

export interface PatternTimelineEvent {
  day_id: number;
  date_label: string;
  kind: 'co_drift' | 'signal_shift' | 'quality_drop' | 'recovery';
  signals: PipelineMetricId[];
  summary: string;
  engineTier: TierLevel;
}

export interface DetectedMultiSignalPattern {
  id: string;
  title: string;
  signalsInvolved: PipelineMetricId[];
  durationDays: number;
  startDay: number | null;
  endDay: number;
  strengthLabel: 'Multi-Signal Divergence' | 'Single-Signal Shift' | 'Nominal / Within Baseline' | 'Baseline Collecting';
  qualitySummary: string;
  explanation: string;
  additionalTempNote: string | null;
}

export interface MultiSignalAnalysisResult {
  astronautId: string;
  currentDay: number;
  windowDays: number;
  windowStartDay: number;
  signals: SignalPatternState[];
  coreChangingCount: number;
  matrix: SignalPairCorrelation[];
  detectedPattern: DetectedMultiSignalPattern;
  timeline: PatternTimelineEvent[];
  engineGuardrailNote: string;
}

const CORE_FIVE_ORDER: PipelineMetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'activity',
];

const ALL_SIX_ORDER: PipelineMetricId[] = [...CORE_FIVE_ORDER, 'skin_temp_dev'];

const DEVIATION_THRESHOLD = 1.0; // analytical threshold for "moving away from baseline" (does not alter Watch/Act/Escalate)

function evaluateActivityQuality(rec?: ExerciseRecord): QualityConfidence {
  if (!rec) return 'Insufficient';
  if (rec.adherence_status === 'Insufficient Wear' || rec.wear_hours < 12) return 'Insufficient';
  if (rec.wear_hours < 16 || rec.invalid_minutes_ratio > 0.25) return 'Reduced';
  return 'High';
}

function computeBaselineActivityMedian(exercise: ExerciseRecord[]): number | null {
  const baselineSessions = exercise
    .filter((e) => e.day_id >= 1 && e.day_id <= 14 && evaluateActivityQuality(e) !== 'Insufficient')
    .map((e) => e.aerobic_min + e.resistance_min);
  if (baselineSessions.length < 3) return null;
  const sorted = [...baselineSessions].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computePearsonR(xs: number[], ys: number[]): number | null {
  if (xs.length < 4 || xs.length !== ys.length) return null;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (!Number.isFinite(den) || den < 1e-6) return null;
  return Number((num / den).toFixed(2));
}

function getMetricMeta(id: PipelineMetricId): {
  label: string;
  shortLabel: string;
  unit: string;
  precision: number;
  isCoreFive: boolean;
} {
  if (id === 'activity') {
    return {
      label: 'Exercise / Activity',
      shortLabel: 'Activity',
      unit: 'min',
      precision: 0,
      isCoreFive: true,
    };
  }
  const spec = ENGINE_CONFIG.metrics[id];
  return {
    label: id === 'skin_temp_dev' ? 'Skin Temp (Additional Trend)' : spec.label,
    shortLabel: id === 'skin_temp_dev' ? 'Skin Temp*' : spec.shortLabel,
    unit: spec.unit,
    precision: spec.precision,
    isCoreFive: id !== 'skin_temp_dev',
  };
}

function consecutiveDuration(series: SignalDailyPoint[]): number {
  let streak = 0;
  for (let i = series.length - 1; i >= 0; i--) {
    const pt = series[i];
    if (pt.eligible && pt.deviation_score !== null && pt.deviation_score >= DEVIATION_THRESHOLD) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

function classifyMovement(
  series: SignalDailyPoint[],
  current: SignalDailyPoint | undefined
): { movementState: SignalMovementState; direction: SignalDirection } {
  if (!current || !current.eligible || current.raw_value === null) {
    return { movementState: 'missing', direction: 'missing' };
  }

  const recentValid = series
    .slice(Math.max(0, series.length - 4), Math.max(0, series.length - 1))
    .filter((p) => p.eligible && p.deviation_score !== null);

  const curDev = current.deviation_score;
  const prevDev = recentValid.length > 0 ? recentValid[recentValid.length - 1].deviation_score : null;

  if (curDev !== null && curDev >= DEVIATION_THRESHOLD) {
    return {
      movementState: 'moving_away',
      direction: prevDev !== null && curDev < prevDev - 0.35 ? 'down' : 'up',
    };
  }

  if (
    prevDev !== null &&
    curDev !== null &&
    prevDev >= DEVIATION_THRESHOLD &&
    curDev < prevDev - 0.25
  ) {
    return { movementState: 'improving', direction: 'down' };
  }

  return { movementState: 'stable', direction: 'flat' };
}

export function analyzeMultiSignalPatterns(opts: {
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  exercise: ExerciseRecord[];
  windowDays?: number;
}): MultiSignalAnalysisResult {
  const { profile, currentDay, dailyList, baselines, exercise, windowDays = 10 } = opts;

  const visibleDaily = dailyList.filter((d) => d.day_id <= currentDay);
  const windowStartDay = Math.max(1, currentDay - windowDays + 1);
  const windowDaily = visibleDaily.filter((d) => d.day_id >= windowStartDay);

  const activityBaselineMin = computeBaselineActivityMedian(exercise);
  const exerciseByDay = new Map<number, ExerciseRecord>();
  for (const ex of exercise) {
    if (ex.day_id <= currentDay) {
      exerciseByDay.set(ex.day_id, ex);
    }
  }

  const signals: SignalPatternState[] = ALL_SIX_ORDER.map((id) => {
    const meta = getMetricMeta(id);

    const series: SignalDailyPoint[] = windowDaily.map((d) => {
      if (id === 'activity') {
        const ex = exerciseByDay.get(d.day_id);
        const qual = evaluateActivityQuality(ex);
        if (!ex || qual === 'Insufficient') {
          return {
            day_id: d.day_id,
            date_label: d.date_label,
            raw_value: ex ? ex.aerobic_min + ex.resistance_min : null,
            deviation_score: null,
            quality: qual,
            eligible: false,
          };
        }
        const totalMin = ex.aerobic_min + ex.resistance_min;
        let devScore: number | null = null;
        if (activityBaselineMin !== null && activityBaselineMin > 0) {
          const ratioDrop = (activityBaselineMin - totalMin) / activityBaselineMin;
          // 20% drop (NASA-STD-3001 80% adherence reference) corresponds to ~1.5 normalized shift
          devScore = Number(((ratioDrop / 0.2) * 1.5).toFixed(2));
        } else if (ex.adherence_status === 'Missed') {
          devScore = 2.0;
        } else if (ex.adherence_status === 'Partial') {
          devScore = 1.2;
        } else {
          devScore = 0;
        }
        return {
          day_id: d.day_id,
          date_label: d.date_label,
          raw_value: totalMin,
          deviation_score: devScore,
          quality: qual,
          eligible: true,
        };
      }

      const sig = d.signals[id];
      return {
        day_id: d.day_id,
        date_label: d.date_label,
        raw_value: sig.raw_value,
        deviation_score: sig.concern_c !== null ? Number(sig.concern_c.toFixed(2)) : null,
        quality: sig.quality.confidence,
        eligible: sig.quality.eligible,
      };
    });

    const currentPt = series[series.length - 1];
    const currentDayEval = visibleDaily[visibleDaily.length - 1];
    const { movementState, direction: rawMoveDir } = classifyMovement(series, currentPt);

    let direction: SignalDirection = rawMoveDir;
    let currentValueText = 'MISSING';
    let baselineValueText = 'Collecting';
    let deltaText = 'Unavailable';
    let note = '';

    if (id === 'activity') {
      const exToday = exerciseByDay.get(currentDay);
      if (exToday) {
        const totalMin = exToday.aerobic_min + exToday.resistance_min;
        currentValueText = `${totalMin} min`;
        if (activityBaselineMin !== null && activityBaselineMin > 0) {
          baselineValueText = `${Math.round(activityBaselineMin)} min`;
          const pct = Math.round(((totalMin - activityBaselineMin) / activityBaselineMin) * 100);
          deltaText = `${pct >= 0 ? '+' : ''}${pct}% vs ${Math.round(activityBaselineMin)} min base`;
          direction = totalMin > activityBaselineMin ? 'up' : totalMin < activityBaselineMin ? 'down' : 'flat';
        } else {
          baselineValueText = 'Adherence log';
          deltaText = exToday.adherence_status;
        }
        note = `${exToday.equipment} · ${exToday.adherence_status}`;
      } else {
        currentValueText = 'MISSING';
        baselineValueText = activityBaselineMin !== null ? `${Math.round(activityBaselineMin)} min` : 'Adherence log';
        deltaText = 'No session logged';
        direction = 'missing';
        note = `No exercise record logged on Day ${currentDay}.`;
      }
    } else {
      const sig = currentDayEval?.signals[id];
      const base = baselines[id];
      const spec = ENGINE_CONFIG.metrics[id];

      if (sig && sig.raw_value !== null) {
        currentValueText = `${sig.raw_value.toFixed(meta.precision)} ${meta.unit}`;
      }
      if (base?.raw_median_display !== null && base?.raw_median_display !== undefined) {
        baselineValueText = `${base.raw_median_display.toFixed(meta.precision)} ${meta.unit}`;
      } else if (base?.status) {
        baselineValueText = base.status === 'COLLECTING' ? `Collecting (${base.collecting_day}/14)` : base.status;
      }

      if (sig && sig.raw_diff !== null) {
        const diffSign = sig.raw_diff >= 0 ? '+' : '';
        const baseCtx =
          base?.raw_median_display !== null && base?.raw_median_display !== undefined
            ? ` vs ${base.raw_median_display.toFixed(meta.precision)} ${meta.unit} base`
            : '';
        deltaText = `${diffSign}${sig.raw_diff.toFixed(meta.precision)} ${meta.unit}${baseCtx}`;
        if (sig.concern_c !== null) {
          deltaText += ` (c=${sig.concern_c.toFixed(2)})`;
        }
        direction = Math.abs(sig.raw_diff) < 1e-4 ? 'flat' : sig.raw_diff > 0 ? 'up' : 'down';
      } else if (sig?.no_score_reason) {
        deltaText = sig.no_score_reason;
      }

      note =
        id === 'skin_temp_dev'
          ? 'Peripheral thermistor only; not part of the 5-signal core engine.'
          : movementState === 'moving_away'
          ? `Moved away in unfavorable direction (${spec.badDirection === 'up' ? 'elevated' : 'suppressed'}).`
          : movementState === 'improving'
          ? 'Returning closer to personal baseline.'
          : movementState === 'missing'
          ? sig?.no_score_reason || 'Missing or excluded by quality gate.'
          : 'Within normal baseline variation.';
    }

    const durationDays = consecutiveDuration(series);

    return {
      id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      unit: meta.unit,
      isCoreFiveSignal: meta.isCoreFive,
      movementState,
      direction,
      currentValueText,
      baselineValueText,
      deltaText,
      deviationScore: currentPt?.deviation_score ?? null,
      durationDays,
      quality: currentPt?.quality || 'Insufficient',
      note,
      series,
    };
  });

  // Compute 5x5 core signal relationship matrix over visible window
  const matrix: SignalPairCorrelation[] = [];
  for (const rowId of CORE_FIVE_ORDER) {
    const rowSig = signals.find((s) => s.id === rowId)!;
    for (const colId of CORE_FIVE_ORDER) {
      const colSig = signals.find((s) => s.id === colId)!;
      if (rowId === colId) {
        const validCount = rowSig.series.filter((p) => p.eligible && p.deviation_score !== null).length;
        const shiftCount = rowSig.series.filter(
          (p) => p.eligible && p.deviation_score !== null && p.deviation_score >= DEVIATION_THRESHOLD
        ).length;
        matrix.push({
          rowId,
          colId,
          pairedDays: validCount,
          coDriftDays: shiftCount,
          pearsonR: validCount >= 4 ? 1 : null,
          relationLabel: `${shiftCount}d shifted of ${validCount} valid days`,
        });
        continue;
      }

      const xs: number[] = [];
      const ys: number[] = [];
      let coDriftDays = 0;
      for (let i = 0; i < rowSig.series.length; i++) {
        const a = rowSig.series[i];
        const b = colSig.series.find((p) => p.day_id === a.day_id);
        if (
          a.eligible &&
          b &&
          b.eligible &&
          a.deviation_score !== null &&
          b.deviation_score !== null
        ) {
          xs.push(a.deviation_score);
          ys.push(b.deviation_score);
          if (a.deviation_score >= DEVIATION_THRESHOLD && b.deviation_score >= DEVIATION_THRESHOLD) {
            coDriftDays++;
          }
        }
      }

      const pearsonR = computePearsonR(xs, ys);
      let relationLabel = 'Insufficient paired days';
      if (pearsonR !== null) {
        if (pearsonR >= 0.55) relationLabel = `Positive co-drift (r=${pearsonR.toFixed(2)}, ${coDriftDays}d together)`;
        else if (pearsonR <= -0.55) relationLabel = `Inverse coupling (r=${pearsonR.toFixed(2)}, ${coDriftDays}d together)`;
        else relationLabel = `Weak / independent (r=${pearsonR.toFixed(2)}, ${coDriftDays}d together)`;
      } else if (xs.length >= 4) {
        relationLabel = `Low variance (${coDriftDays}d together across ${xs.length}d)`;
      }

      matrix.push({
        rowId,
        colId,
        pairedDays: xs.length,
        coDriftDays,
        pearsonR,
        relationLabel,
      });
    }
  }

  // Build Mission Timeline of multi-signal & quality events within window
  const timeline: PatternTimelineEvent[] = [];
  for (const d of windowDaily) {
    const shiftedCore = CORE_FIVE_ORDER.filter((id) => {
      const sig = signals.find((s) => s.id === id);
      const pt = sig?.series.find((p) => p.day_id === d.day_id);
      return pt?.eligible && pt.deviation_score !== null && pt.deviation_score >= DEVIATION_THRESHOLD;
    });
    const reducedOrMissing = CORE_FIVE_ORDER.filter((id) => {
      const sig = signals.find((s) => s.id === id);
      const pt = sig?.series.find((p) => p.day_id === d.day_id);
      return !pt || pt.quality !== 'High';
    });

    if (shiftedCore.length >= 2) {
      const names = shiftedCore.map((id) => getMetricMeta(id).shortLabel).join(' + ');
      timeline.push({
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'co_drift',
        signals: shiftedCore,
        summary: `${shiftedCore.length} core signals moved away together: ${names}.`,
        engineTier: d.shown_tier,
      });
    } else if (shiftedCore.length === 1) {
      const id = shiftedCore[0];
      timeline.push({
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'signal_shift',
        signals: shiftedCore,
        summary: `${getMetricMeta(id).shortLabel} shifted off personal baseline.`,
        engineTier: d.shown_tier,
      });
    } else if (reducedOrMissing.length >= 2 && d.day_id >= 15) {
      timeline.push({
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'quality_drop',
        signals: reducedOrMissing,
        summary: `${reducedOrMissing.length} signals had Reduced or Insufficient quality.`,
        engineTier: d.shown_tier,
      });
    }
  }

  // Compute current multi-signal detected pattern and deterministic explanation
  const coreSignals = signals.filter((s) => s.isCoreFiveSignal);
  const changingCore = coreSignals.filter((s) => s.movementState === 'moving_away');
  const tempSignal = signals.find((s) => s.id === 'skin_temp_dev');

  // Duration of combined pattern: consecutive days ending at currentDay with >= 2 changing core signals (or 1 if single)
  let patternDuration = 0;
  let patternStartDay: number | null = null;
  if (changingCore.length >= 2) {
    for (let i = windowDaily.length - 1; i >= 0; i--) {
      const day = windowDaily[i].day_id;
      const countThatDay = coreSignals.filter((s) => {
        const pt = s.series.find((p) => p.day_id === day);
        return pt?.eligible && pt.deviation_score !== null && pt.deviation_score >= DEVIATION_THRESHOLD;
      }).length;
      if (countThatDay >= 2) {
        patternDuration++;
        patternStartDay = day;
      } else {
        break;
      }
    }
  } else if (changingCore.length === 1) {
    patternDuration = changingCore[0].durationDays;
    patternStartDay = patternDuration > 0 ? currentDay - patternDuration + 1 : null;
  }

  // Quality breakdown for changing signals
  const qualCounts = { High: 0, Reduced: 0, Insufficient: 0 };
  for (const s of changingCore.length > 0 ? changingCore : coreSignals) {
    qualCounts[s.quality]++;
  }
  const qualParts: string[] = [];
  if (qualCounts.High > 0) qualParts.push(`High for ${qualCounts.High} signal${qualCounts.High > 1 ? 's' : ''}`);
  if (qualCounts.Reduced > 0) qualParts.push(`Reduced for ${qualCounts.Reduced} signal${qualCounts.Reduced > 1 ? 's' : ''}`);
  if (qualCounts.Insufficient > 0) {
    qualParts.push(`Insufficient for ${qualCounts.Insufficient} signal${qualCounts.Insufficient > 1 ? 's' : ''}`);
  }
  const qualitySummary = qualParts.join(', ') || 'No eligible signals';

  const baselineCollecting = currentDay < 15;
  let detectedPattern: DetectedMultiSignalPattern;

  const additionalTempNote =
    tempSignal && tempSignal.movementState === 'moving_away'
      ? `Additional trend: Peripheral skin temperature also shifted (${tempSignal.deltaText}, quality ${tempSignal.quality}); shown for context only and not included in the 5-signal core engine.`
      : null;

  if (baselineCollecting) {
    detectedPattern = {
      id: `pat-collecting-d${currentDay}`,
      title: `Personal baseline collection in progress (Day ${currentDay} of 14)`,
      signalsInvolved: [],
      durationDays: 0,
      startDay: null,
      endDay: currentDay,
      strengthLabel: 'Baseline Collecting',
      qualitySummary,
      explanation: `Day ${currentDay} of 14 is inside ${profile.name}'s personal mission baseline window. Multi-signal pattern scoring activates once the frozen Day 1–14 baseline meets quality gates (>=7 eligible days across both weeks).`,
      additionalTempNote,
    };
  } else if (changingCore.length >= 2) {
    const names = changingCore.map((s) => s.shortLabel);
    const joinedNames =
      names.length === 2
        ? `${names[0]} and ${names[1]}`
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const details = changingCore.map((s) => `${s.shortLabel} (${s.deltaText})`).join(', ');
    const durPhrase =
      patternDuration > 1
        ? `over the last ${patternDuration} mission days (Day ${patternStartDay}–${currentDay})`
        : `on mission Day ${currentDay}`;

    detectedPattern = {
      id: `pat-multi-d${currentDay}`,
      title: `${changingCore.length}-Signal Co-Shift: ${joinedNames}`,
      signalsInvolved: changingCore.map((s) => s.id),
      durationDays: patternDuration,
      startDay: patternStartDay,
      endDay: currentDay,
      strengthLabel: 'Multi-Signal Divergence',
      qualitySummary,
      explanation: `${joinedNames} have moved away from ${profile.name}'s established personal baseline ${durPhrase}: ${details}. Data quality is ${qualitySummary}. This is an analytical trend requiring review, not a diagnosis.`,
      additionalTempNote,
    };
  } else if (changingCore.length === 1) {
    const single = changingCore[0];
    detectedPattern = {
      id: `pat-single-d${currentDay}`,
      title: `Isolated Shift: ${single.shortLabel}`,
      signalsInvolved: [single.id],
      durationDays: patternDuration,
      startDay: patternStartDay,
      endDay: currentDay,
      strengthLabel: 'Single-Signal Shift',
      qualitySummary,
      explanation: `${single.label} (${single.deltaText}) has moved away from ${profile.name}'s personal baseline for ${Math.max(1, patternDuration)} day(s), while other scored core signals remain stable. Data quality is ${single.quality}. This is a single-signal trend for observation, not a diagnosis.`,
      additionalTempNote,
    };
  } else {
    const insufficientCount = coreSignals.filter((s) => s.quality === 'Insufficient').length;
    detectedPattern = {
      id: `pat-nominal-d${currentDay}`,
      title: 'No Concurrent Multi-Signal Divergence',
      signalsInvolved: [],
      durationDays: 0,
      startDay: null,
      endDay: currentDay,
      strengthLabel: 'Nominal / Within Baseline',
      qualitySummary,
      explanation:
        insufficientCount > 0
          ? `Available scored core signals remain near ${profile.name}'s personal baseline on Day ${currentDay}; ${insufficientCount} core signal(s) had Insufficient quality or missing logs and were not treated as healthy.`
          : `All 5 core signals remain within normal variation around ${profile.name}'s personal baseline on Day ${currentDay}.`,
      additionalTempNote,
    };
  }

  return {
    astronautId: profile.id,
    currentDay,
    windowDays,
    windowStartDay,
    signals,
    coreChangingCount: changingCore.length,
    matrix,
    detectedPattern,
    timeline: timeline.slice(-8).reverse(),
    engineGuardrailNote:
      'Analytical pattern overlay only. Existing Watch/Act/Escalate rules require >=3/5 scored signals for Act/E1, drop only after 2 consecutive days below trigger, and keep E1/E4 as the only Escalate triggers.',
  };
}
