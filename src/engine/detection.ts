import { ENGINE_CONFIG } from './config.ts';
import { evaluateSampleQuality } from './quality.ts';
import {
  computePhaseCumulativeRadiation,
  evaluateBehavioralSeries,
} from './behavioralAndRadiation.ts';
import type {
  AcceptanceTestResult,
  AlertRecord,
  DailyEvaluation,
  DataSourceMode,
  JournalEntry,
  MetricId,
  RawTelemetryInput,
  RuleId,
  RuleTriggerDetail,
  ScoredSignalDay,
  SignalBaseline,
  TierLevel,
} from '../types/aeromed.ts';

const ALL_METRICS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

const TIER_ORDER: Record<TierLevel, number> = {
  None: 0,
  Watch: 1,
  Act: 2,
  Escalate: 3,
};

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function transformValue(metricId: MetricId, rawValue: number): number {
  if (metricId === 'hrv_rmssd') {
    return Math.log(rawValue);
  }
  return rawValue;
}

export function untransformValue(metricId: MetricId, transformed: number): number {
  if (metricId === 'hrv_rmssd') {
    return Math.exp(transformed);
  }
  return transformed;
}

export function computeCircularSleepResidual(
  actualMin: number,
  plannedMin: number,
  dayMinutes = ENGINE_CONFIG.evaluation.earthDayMinutes
): number {
  const half = dayMinutes / 2;
  const mod = (((actualMin - plannedMin + half) % dayMinutes) + dayMinutes) % dayMinutes;
  return mod - half;
}

export function computeBaselineAnchor(
  samples: RawTelemetryInput[],
  metricId: MetricId,
  windowStartDay: number,
  currentMissionDay: number,
  demoMode: boolean,
  reviewerName?: string,
  priorAnchor?: SignalBaseline['prior_anchor']
): SignalBaseline {
  const windowEndDay = windowStartDay + ENGINE_CONFIG.baseline.windowDays - 1;
  const elapsedInWindow = Math.max(0, Math.min(ENGINE_CONFIG.baseline.windowDays, currentMissionDay - windowStartDay + 1));

  // During the 14-day collection window, status is COLLECTING
  if (currentMissionDay < windowEndDay) {
    const eligibleSoFar = samples.filter(
      (s) =>
        s.metric_id === metricId &&
        s.day_id >= windowStartDay &&
        s.day_id <= currentMissionDay &&
        evaluateSampleQuality(s).eligible
    ).length;

    return {
      metric_id: metricId,
      status: 'COLLECTING',
      collecting_day: elapsedInWindow,
      eligible_days: eligibleSoFar,
      first_week_days: 0,
      second_week_days: 0,
      max_missing_run: 0,
      median: null,
      mad: null,
      raw_median_display: null,
      approved_by: demoMode ? 'DEMO MODE: approvals simulated' : reviewerName || 'Pending Crew Medical Reviewer',
      frozen: false,
      window_days: [windowStartDay, windowEndDay],
      prior_anchor: priorAnchor,
    };
  }

  let eligibleCount = 0;
  let firstWeek = 0;
  let secondWeek = 0;
  let currentMissingRun = 0;
  let maxMissingRun = 0;
  const validTransformed: number[] = [];

  for (let d = windowStartDay; d <= windowEndDay; d++) {
    const rec = samples.find((s) => s.metric_id === metricId && s.day_id === d);
    const qual = evaluateSampleQuality(rec);
    if (qual.eligible && rec && rec.raw_value !== null) {
      if (metricId === 'hrv_rmssd' && rec.raw_value <= 0) {
        currentMissingRun++;
        maxMissingRun = Math.max(maxMissingRun, currentMissingRun);
        continue;
      }
      eligibleCount++;
      if (d - windowStartDay < 7) firstWeek++;
      else secondWeek++;
      currentMissingRun = 0;
      validTransformed.push(transformValue(metricId, rec.raw_value));
    } else {
      currentMissingRun++;
      maxMissingRun = Math.max(maxMissingRun, currentMissingRun);
    }
  }

  if (
    eligibleCount < ENGINE_CONFIG.baseline.minEligibleDays ||
    firstWeek < ENGINE_CONFIG.baseline.minFirstWeekDays ||
    secondWeek < ENGINE_CONFIG.baseline.minSecondWeekDays ||
    maxMissingRun > ENGINE_CONFIG.baseline.maxConsecutiveMissingDays
  ) {
    return {
      metric_id: metricId,
      status: 'INSUFFICIENT_DATA',
      collecting_day: 14,
      eligible_days: eligibleCount,
      first_week_days: firstWeek,
      second_week_days: secondWeek,
      max_missing_run: maxMissingRun,
      median: null,
      mad: null,
      raw_median_display: null,
      approved_by: demoMode ? 'DEMO MODE: approvals simulated' : reviewerName || 'Unapproved',
      frozen: false,
      window_days: [windowStartDay, windowEndDay],
      prior_anchor: priorAnchor,
    };
  }

  const med = median(validTransformed);
  const mad = median(validTransformed.map((v) => Math.abs(v - med)));

  if (mad === 0 || !Number.isFinite(mad)) {
    return {
      metric_id: metricId,
      status: 'SCALE_UNAVAILABLE',
      collecting_day: 14,
      eligible_days: eligibleCount,
      first_week_days: firstWeek,
      second_week_days: secondWeek,
      max_missing_run: maxMissingRun,
      median: med,
      mad: 0,
      raw_median_display: untransformValue(metricId, med),
      approved_by: demoMode ? 'DEMO MODE: approvals simulated' : reviewerName || 'Pending Crew Medical Reviewer',
      frozen: true,
      window_days: [windowStartDay, windowEndDay],
      prior_anchor: priorAnchor,
    };
  }

  return {
    metric_id: metricId,
    status: 'READY',
    collecting_day: 14,
    eligible_days: eligibleCount,
    first_week_days: firstWeek,
    second_week_days: secondWeek,
    max_missing_run: maxMissingRun,
    median: med,
    mad,
    raw_median_display: untransformValue(metricId, med),
    approved_by: demoMode ? 'DEMO MODE: approvals simulated' : reviewerName || 'Dr. S. Kowalski (Flight Surgeon)',
    frozen: true,
    window_days: [windowStartDay, windowEndDay],
    prior_anchor: priorAnchor,
  };
}

export interface EvaluateAstronautOptions {
  astronautId: string;
  samples: RawTelemetryInput[];
  maxDay: number;
  demoMode: boolean;
  baselineStartDay?: number;
  rebaselineTriggerDay?: number; // Scenario D: day when approved rebaseline starts a new 14-day collection
  missionStartDateIso?: string;
  defaultSourceMode?: DataSourceMode;
}

export interface AstronautEvaluationResult {
  baselines: Record<MetricId, SignalBaseline>;
  daily: DailyEvaluation[];
  alerts: AlertRecord[];
  r2ActiveDays: number[];
}

export function evaluateAstronautSeries(opts: EvaluateAstronautOptions): AstronautEvaluationResult {
  const {
    astronautId,
    samples,
    maxDay,
    demoMode,
    baselineStartDay = 1,
    rebaselineTriggerDay,
    missionStartDateIso = '2026-10-01T00:00:00Z',
    defaultSourceMode = 'SIMULATED_DATA',
  } = opts;

  const astroSamples = samples.filter((s) => s.astronaut_id === astronautId);
  const startMs = new Date(missionStartDateIso).getTime();

  // Compute initial baseline (days 1..14)
  const initialBaselines = {} as Record<MetricId, SignalBaseline>;
  for (const m of ALL_METRICS) {
    initialBaselines[m] = computeBaselineAnchor(
      astroSamples,
      m,
      baselineStartDay,
      Math.min(maxDay, baselineStartDay + 14),
      demoMode
    );
  }

  // If Scenario D rebaseline is triggered and completed, compute new baseline too
  let activeBaselines = { ...initialBaselines };
  if (rebaselineTriggerDay !== undefined && maxDay >= rebaselineTriggerDay) {
    const rebased = {} as Record<MetricId, SignalBaseline>;
    for (const m of ALL_METRICS) {
      const prior =
        initialBaselines[m].median !== null && initialBaselines[m].mad !== null
          ? {
              median: initialBaselines[m].median as number,
              mad: initialBaselines[m].mad as number,
              window_days: initialBaselines[m].window_days,
            }
          : undefined;
      rebased[m] = computeBaselineAnchor(
        astroSamples,
        m,
        rebaselineTriggerDay,
        maxDay,
        demoMode,
        'Dr. S. Kowalski (Rebaseline Approved)',
        prior
      );
    }
    activeBaselines = rebased;
  }

  type WearableRuleId = 'R1' | 'R1b' | 'R2' | 'R4' | 'R5' | 'R5b' | 'R6' | 'E1';
  const streaks: Record<WearableRuleId, number> = {
    R1: 0,
    R1b: 0,
    R2: 0,
    R4: 0,
    R5: 0,
    R5b: 0,
    R6: 0,
    E1: 0,
  };

  const ewmaState: Record<MetricId, number | null> = {
    resting_hr: null,
    hrv_rmssd: null,
    sleep_duration: null,
    sleep_timing: null,
    skin_temp_dev: null,
  };

  let shownTier: TierLevel = 'None';
  let belowShownCount = 0;

  const daily: DailyEvaluation[] = [];
  const alerts: AlertRecord[] = [];
  const r2ActiveDays: number[] = [];

  for (let day = 1; day <= maxDay; day++) {
    const dayDate = new Date(startMs + (day - 1) * 86400000);
    const dateLabel = dayDate.toISOString().slice(0, 10);

    // Choose which baseline is active on this day (Scenario D keeps old anchor during new 14-day collection!)
    const dayBaselines = {} as Record<MetricId, SignalBaseline>;
    for (const m of ALL_METRICS) {
      if (rebaselineTriggerDay !== undefined && day >= rebaselineTriggerDay) {
        const newWindowEnd = rebaselineTriggerDay + 13;
        if (day <= newWindowEnd) {
          // During new collection window, show collecting badge on active view OR keep prior anchor for scoring
          dayBaselines[m] = initialBaselines[m];
        } else {
          dayBaselines[m] = computeBaselineAnchor(
            astroSamples,
            m,
            rebaselineTriggerDay,
            day,
            demoMode,
            'Dr. S. Kowalski (Rebaseline Approved)',
            initialBaselines[m].median !== null && initialBaselines[m].mad !== null
              ? {
                  median: initialBaselines[m].median as number,
                  mad: initialBaselines[m].mad as number,
                  window_days: initialBaselines[m].window_days,
                }
              : undefined
          );
        }
      } else {
        dayBaselines[m] = computeBaselineAnchor(astroSamples, m, baselineStartDay, day, demoMode);
      }
    }

    const signals = {} as Record<MetricId, ScoredSignalDay>;
    let scoredCount = 0;
    let highCount = 0;

    for (const m of ALL_METRICS) {
      const rec = astroSamples.find((s) => s.metric_id === m && s.day_id === day);
      const qual = evaluateSampleQuality(rec);
      const base = dayBaselines[m];
      const spec = ENGINE_CONFIG.metrics[m];

      let transformed: number | null = null;
      let rawDiff: number | null = null;
      let scoreM: number | null = null;
      let concernC: number | null = null;
      let noScoreReason: string | null = null;

      if (rec && rec.raw_value !== null && Number.isFinite(rec.raw_value)) {
        if (m === 'hrv_rmssd' && rec.raw_value <= 0) {
          noScoreReason = 'Invalid RMSSD <= 0';
        } else {
          transformed = transformValue(m, rec.raw_value);
          if (base.raw_median_display !== null) {
            rawDiff = rec.raw_value - base.raw_median_display;
          }
        }
      }

      if (!qual.eligible) {
        noScoreReason = qual.reason_codes.join(', ') || 'Ineligible / missing sample';
      } else if (day < baselineStartDay + ENGINE_CONFIG.baseline.windowDays) {
        noScoreReason = `COLLECTING (day ${day} of 14)`;
      } else if (base.status !== 'READY' || base.median === null || base.mad === null) {
        noScoreReason = base.status;
      } else if (transformed !== null) {
        scoreM = (ENGINE_CONFIG.baseline.madScaleConstant * (transformed - base.median)) / base.mad;
        const sign = spec.badDirection === 'up' ? 1 : -1;
        concernC = scoreM * sign;
        scoredCount++;
        if (qual.confidence === 'High') highCount++;

        // Optional EWMA (display only, not wired into alert tiers)
        const lam = ENGINE_CONFIG.evaluation.ewmaLambda;
        ewmaState[m] = ewmaState[m] === null ? concernC : lam * concernC + (1 - lam) * (ewmaState[m] as number);
      }

      signals[m] = {
        metric_id: m,
        raw_value: rec?.raw_value ?? null,
        transformed_value: transformed,
        unit: spec.unit,
        quality: qual,
        score_m: scoreM,
        concern_c: concernC,
        raw_diff: rawDiff,
        ewma_c: ewmaState[m],
        ewma_drift_flag: ewmaState[m] !== null && (ewmaState[m] as number) >= ENGINE_CONFIG.evaluation.ewmaThreshold,
        no_score_reason: noScoreReason,
        source_mode: rec?.source_mode ?? defaultSourceMode,
        timestamp: rec?.timestamp ?? dayDate.toISOString(),
      };
    }

    // Rule G8/G10: Overall confidence
    const overallConfidence =
      scoredCount < 3
        ? 'Insufficient'
        : scoredCount >= 4 && highCount === scoredCount
        ? 'High'
        : 'Reduced';

    const dataQualityWarning = day >= 15 && scoredCount < ENGINE_CONFIG.evaluation.minScoredSignalsForAct;

    // Evaluate rules only from Day 15 onwards (or when baseline is READY)
    const c = {
      resting_hr: signals.resting_hr.concern_c,
      hrv_rmssd: signals.hrv_rmssd.concern_c,
      sleep_duration: signals.sleep_duration.concern_c,
      sleep_timing: signals.sleep_timing.concern_c,
      skin_temp_dev: signals.skin_temp_dev.concern_c,
    };

    const activeRules: RuleTriggerDetail[] = [];

    if (day >= 15) {
      const validCs = Object.values(c).filter((v): v is number => v !== null);
      const maxC = validCs.length > 0 ? Math.max(...validCs) : null;
      const countOver2 = validCs.filter((v) => v >= ENGINE_CONFIG.thresholds.R1b.cThreshold).length;

      // Any missing signal used in a condition makes that condition FALSE and resets its streak
      const condR1 = maxC !== null && maxC >= ENGINE_CONFIG.thresholds.R1.maxC;
      const condR1b = countOver2 >= ENGINE_CONFIG.thresholds.R1b.minSignals;
      const condR2 =
        c.resting_hr !== null &&
        c.hrv_rmssd !== null &&
        c.skin_temp_dev !== null &&
        c.resting_hr >= ENGINE_CONFIG.thresholds.R2.hrC &&
        c.hrv_rmssd >= ENGINE_CONFIG.thresholds.R2.hrvC &&
        c.skin_temp_dev >= ENGINE_CONFIG.thresholds.R2.tempC;
      const condR4 =
        c.sleep_duration !== null &&
        c.hrv_rmssd !== null &&
        c.sleep_duration >= ENGINE_CONFIG.thresholds.R4.sleepDurC &&
        c.hrv_rmssd >= ENGINE_CONFIG.thresholds.R4.hrvC;
      const condR5 = c.sleep_timing !== null && c.sleep_timing >= ENGINE_CONFIG.thresholds.R5.sleepTimingC;
      const condR5b =
        condR5 &&
        c.sleep_duration !== null &&
        c.sleep_duration >= ENGINE_CONFIG.thresholds.R5b.sleepDurC;
      const condR6 =
        c.resting_hr !== null &&
        c.hrv_rmssd !== null &&
        c.skin_temp_dev !== null &&
        c.resting_hr >= ENGINE_CONFIG.thresholds.R6.hrC &&
        c.hrv_rmssd >= ENGINE_CONFIG.thresholds.R6.hrvC &&
        c.skin_temp_dev < ENGINE_CONFIG.thresholds.R6.tempCMax;

      streaks.R1 = condR1 ? streaks.R1 + 1 : 0;
      streaks.R1b = condR1b ? streaks.R1b + 1 : 0;
      streaks.R2 = condR2 ? streaks.R2 + 1 : 0;
      streaks.R4 = condR4 ? streaks.R4 + 1 : 0;
      streaks.R5 = condR5 ? streaks.R5 + 1 : 0;
      streaks.R5b = condR5b ? streaks.R5b + 1 : 0;
      streaks.R6 = condR6 ? streaks.R6 + 1 : 0;

      // Fewer than 3 of the 5 signals scored today: Act rules cannot fire, so E1 cannot either
      const allowAct = scoredCount >= ENGINE_CONFIG.evaluation.minScoredSignalsForAct;

      const pushRule = (id: WearableRuleId, reqStreak: number, trig: MetricId[]) => {
        if (streaks[id] >= reqStreak) {
          const meta = ENGINE_CONFIG.ruleMeta[id];
          const snap: Partial<Record<MetricId, number>> = {};
          for (const s of trig) {
            if (c[s] !== null) snap[s] = c[s] as number;
          }
          activeRules.push({
            rule_id: id,
            tier: meta.tier,
            category: meta.category,
            message: meta.message,
            streak: streaks[id],
            required_streak: reqStreak,
            triggering_signals: trig,
            concern_scores: snap,
          });
        }
      };

      const maxSignals = ALL_METRICS.filter((m) => c[m] !== null && (c[m] as number) >= ENGINE_CONFIG.thresholds.R1.maxC);
      const ge2Signals = ALL_METRICS.filter((m) => c[m] !== null && (c[m] as number) >= ENGINE_CONFIG.thresholds.R1b.cThreshold);

      pushRule('R1', ENGINE_CONFIG.thresholds.R1.streak, maxSignals);
      pushRule('R1b', ENGINE_CONFIG.thresholds.R1b.streak, ge2Signals);
      pushRule('R5', ENGINE_CONFIG.thresholds.R5.streak, ['sleep_timing']);

      if (allowAct) {
        pushRule('R2', ENGINE_CONFIG.thresholds.R2.streak, ['resting_hr', 'hrv_rmssd', 'skin_temp_dev']);
        pushRule('R4', ENGINE_CONFIG.thresholds.R4.streak, ['sleep_duration', 'hrv_rmssd']);
        pushRule('R5b', ENGINE_CONFIG.thresholds.R5b.streak, ['sleep_timing', 'sleep_duration']);
        pushRule('R6', ENGINE_CONFIG.thresholds.R6.streak, ['resting_hr', 'hrv_rmssd', 'skin_temp_dev']);
      }

      if (activeRules.some((r) => r.rule_id === 'R2')) {
        r2ActiveDays.push(day);
      }

      const actToday = activeRules.some((r) => r.tier === 'Act');
      streaks.E1 = actToday && allowAct ? streaks.E1 + 1 : 0;
      if (streaks.E1 >= ENGINE_CONFIG.thresholds.E1.streak && allowAct) {
        const meta = ENGINE_CONFIG.ruleMeta.E1;
        const actTriggers = Array.from(
          new Set(activeRules.filter((r) => r.tier === 'Act').flatMap((r) => r.triggering_signals))
        );
        const snap: Partial<Record<MetricId, number>> = {};
        for (const s of actTriggers) {
          if (c[s] !== null) snap[s] = c[s] as number;
        }
        activeRules.push({
          rule_id: 'E1',
          tier: 'Escalate',
          category: meta.category,
          message: meta.message,
          streak: streaks.E1,
          required_streak: ENGINE_CONFIG.thresholds.E1.streak,
          triggering_signals: actTriggers,
          concern_scores: snap,
        });
      }
    }

    let rawTier: TierLevel = 'None';
    for (const r of activeRules) {
      if (TIER_ORDER[r.tier] > TIER_ORDER[rawTier]) {
        rawTier = r.tier;
      }
    }
    if (dataQualityWarning && rawTier === 'None') {
      rawTier = 'Watch';
    }

    // Hysteresis: shown tier drops only after 2 consecutive days below it
    if (TIER_ORDER[rawTier] > TIER_ORDER[shownTier]) {
      shownTier = rawTier;
      belowShownCount = 0;
    } else if (TIER_ORDER[rawTier] === TIER_ORDER[shownTier]) {
      belowShownCount = 0;
    } else {
      belowShownCount++;
      if (belowShownCount >= ENGINE_CONFIG.evaluation.hysteresisDropDays) {
        shownTier = rawTier;
        belowShownCount = 0;
      }
    }

    // Rule G11: 28-day rolling reference (display only, Act/Escalate days quarantined)
    const rolling28d: DailyEvaluation['rolling_28d'] = {};
    const windowStart28 = Math.max(1, day - ENGINE_CONFIG.rolling28d.windowDays + 1);
    for (const m of ALL_METRICS) {
      const eligibleVals: number[] = [];
      for (let prevDay = windowStart28; prevDay <= day; prevDay++) {
        const prevEval = daily.find((d) => d.day_id === prevDay);
        const isQuarantined =
          prevDay === day
            ? rawTier === 'Act' || rawTier === 'Escalate'
            : prevEval && (prevEval.raw_tier === 'Act' || prevEval.raw_tier === 'Escalate');
        if (isQuarantined) continue;
        const prevRec = astroSamples.find((s) => s.metric_id === m && s.day_id === prevDay);
        if (prevRec && prevRec.raw_value !== null && evaluateSampleQuality(prevRec).eligible) {
          eligibleVals.push(prevRec.raw_value);
        }
      }
      rolling28d[m] = {
        median: eligibleVals.length > 0 ? median(eligibleVals) : NaN,
        eligible_days: eligibleVals.length,
        ready: eligibleVals.length >= ENGINE_CONFIG.rolling28d.minEligibleDays,
      };
    }

    // Create explainable alert records for active rules
    for (const rule of activeRules) {
      const meta = ENGINE_CONFIG.ruleMeta[rule.rule_id];
      const trigText = rule.triggering_signals
        .map((m) => {
          const val = signals[m].raw_value;
          const sc = signals[m].concern_c;
          return `${ENGINE_CONFIG.metrics[m].shortLabel}: ${val !== null ? val.toFixed(2) : 'N/A'} ${
            ENGINE_CONFIG.metrics[m].unit
          } (c=${sc !== null ? sc.toFixed(2) : 'N/A'})`;
        })
        .join(' · ');

      alerts.push({
        id: `${astronautId}-d${day}-${rule.rule_id}`,
        astronaut_id: astronautId,
        day_id: day,
        detected_at: dayDate.toISOString(),
        rule_id: rule.rule_id,
        tier: rule.tier,
        title: `${rule.rule_id} · ${rule.message}`,
        category: rule.category,
        observed_change: trigText || 'Multi-signal threshold criteria met',
        comparison_baseline: `Personal 14-day frozen median/MAD anchor (${dayBaselines[rule.triggering_signals[0] || 'resting_hr'].window_days.join('–')})`,
        reason_for_flagging: `Rule ${rule.rule_id} held for ${rule.streak} consecutive day(s) (required: ${rule.required_streak}).`,
        data_quality: overallConfidence,
        suggested_next_step: meta.action,
        review_status: 'Unacknowledged',
        reviewer_note: '',
        triggering_signals: rule.triggering_signals,
        scores_snapshot: rule.concern_scores,
      });
    }

    daily.push({
      astronaut_id: astronautId,
      day_id: day,
      date_label: dateLabel,
      signals,
      scored_signal_count: scoredCount,
      overall_confidence: overallConfidence,
      data_quality_warning: dataQualityWarning,
      active_rules: activeRules,
      raw_tier: rawTier,
      shown_tier: shownTier,
      hysteresis_hold_days: belowShownCount,
      crew_banner_r7: false,
      rolling_28d: rolling28d,
    });
  }

  return {
    baselines: activeBaselines,
    daily,
    alerts,
    r2ActiveDays,
  };
}

/**
 * Evaluates Rule R7 across multiple astronauts:
 * Two astronauts each became R2-active within 3 days of each other.
 */
export function applyCrewR7Banner(
  evaluationsByCrew: Record<string, AstronautEvaluationResult>
): void {
  const crewIds = Object.keys(evaluationsByCrew);
  for (const crewA of crewIds) {
    const evalA = evaluationsByCrew[crewA];
    // Find first day of R2 streaks or every R2-active day
    for (const dayA of evalA.r2ActiveDays) {
      for (const crewB of crewIds) {
        if (crewA === crewB) continue;
        const evalB = evaluationsByCrew[crewB];
        const matchingB = evalB.r2ActiveDays.some(
          (dayB) => Math.abs(dayA - dayB) <= ENGINE_CONFIG.evaluation.r7CrewWindowDays && dayA >= dayB
        );
        if (matchingB) {
          const dayRecord = evalA.daily.find((d) => d.day_id === dayA);
          if (dayRecord) {
            dayRecord.crew_banner_r7 = true;
            dayRecord.r7_related_crew = Array.from(new Set([...(dayRecord.r7_related_crew || []), crewB]));
          }
          // Also flag crewB on dayA if crewA became R2-active on dayA after crewB
          const dayRecordB = evalB.daily.find((d) => d.day_id === dayA);
          if (dayRecordB) {
            dayRecordB.crew_banner_r7 = true;
            dayRecordB.r7_related_crew = Array.from(new Set([...(dayRecordB.r7_related_crew || []), crewA]));
          }
        }
      }
    }
  }
}

/**
 * Acceptance Test Suite (Section 8 of AeroMed Implementation Guide v1.3 + Data-Quality Test Cases T1-T10)
 */
export function runAcceptanceTests(): AcceptanceTestResult[] {
  const results: AcceptanceTestResult[] = [];
  const makeSample = (
    day: number,
    metric: MetricId,
    val: number | null,
    extra: Partial<RawTelemetryInput> = {}
  ): RawTelemetryInput => ({
    id: `test-${metric}-${day}`,
    astronaut_id: 'test_crew',
    scenario: 'SIM',
    day_id: day,
    metric_id: metric,
    raw_value: val,
    unit: ENGINE_CONFIG.metrics[metric].unit,
    timestamp: new Date(Date.UTC(2026, 9, day)).toISOString(),
    protocol_version: 'v1',
    device_id: 'test_watch',
    context_id: 'test',
    source_mode: 'SIMULATED_DATA',
    quality_pass: true,
    exclusion_reason: '',
    review_state: 'auto_approved_demo',
    ...extra,
  });

  // Test 1: 6 eligible days -> INSUFFICIENT_DATA; 7 spread -> READY; 7 in first week -> INSUFFICIENT_DATA; 5-day gap -> INSUFFICIENT_DATA
  const sixDays = [1, 2, 3, 9, 10, 11].map((d) => makeSample(d, 'resting_hr', 60 + d * 0.1));
  const res6 = computeBaselineAnchor(sixDays, 'resting_hr', 1, 15, true);
  results.push({
    id: 'AT-1A',
    name: 'Six eligible days in 14-day window gives INSUFFICIENT_DATA',
    spec_ref: 'Guide §8 / G6',
    passed: res6.status === 'INSUFFICIENT_DATA',
    expected: 'INSUFFICIENT_DATA',
    actual: res6.status,
  });

  const sevenSpread = [1, 2, 3, 4, 9, 10, 11].map((d) => makeSample(d, 'resting_hr', 60 + d * 0.1));
  const res7 = computeBaselineAnchor(sevenSpread, 'resting_hr', 1, 15, true);
  results.push({
    id: 'AT-1B',
    name: 'Seven eligible days spread across both halves gives READY',
    spec_ref: 'Guide §8 / G6',
    passed: res7.status === 'READY',
    expected: 'READY',
    actual: res7.status,
  });

  const sevenFirstWeek = [1, 2, 3, 4, 5, 6, 7].map((d) => makeSample(d, 'resting_hr', 60 + d * 0.1));
  const res7w1 = computeBaselineAnchor(sevenFirstWeek, 'resting_hr', 1, 15, true);
  results.push({
    id: 'AT-1C',
    name: 'Seven eligible days all in week 1 gives INSUFFICIENT_DATA',
    spec_ref: 'Guide §8 / G6 / T8',
    passed: res7w1.status === 'INSUFFICIENT_DATA',
    expected: 'INSUFFICIENT_DATA',
    actual: res7w1.status,
  });

  const gap5 = [1, 2, 3, 4, 10, 11, 12, 13, 14].map((d) => makeSample(d, 'resting_hr', 60 + d * 0.1));
  const resGap5 = computeBaselineAnchor(gap5, 'resting_hr', 1, 15, true);
  results.push({
    id: 'AT-1D',
    name: '9 eligible days with 5-day gap gives INSUFFICIENT_DATA',
    spec_ref: 'Guide §8 / T9',
    passed: resGap5.status === 'INSUFFICIENT_DATA',
    expected: 'INSUFFICIENT_DATA',
    actual: resGap5.status,
  });

  // Test 2: Flat baseline -> SCALE_UNAVAILABLE
  const flatSeries = Array.from({ length: 14 }, (_, i) => makeSample(i + 1, 'resting_hr', 60));
  const resFlat = computeBaselineAnchor(flatSeries, 'resting_hr', 1, 15, true);
  results.push({
    id: 'AT-2',
    name: 'Flat baseline (MAD = 0) yields SCALE_UNAVAILABLE without crash',
    spec_ref: 'Guide §8 / G7',
    passed: resFlat.status === 'SCALE_UNAVAILABLE',
    expected: 'SCALE_UNAVAILABLE',
    actual: resFlat.status,
  });

  // Test 3: Quality pass false spike excluded from baseline & scoring
  const spikeData = Array.from({ length: 15 }, (_, i) =>
    makeSample(i + 1, 'resting_hr', i === 14 ? 120 : 60 + (i % 3) * 0.5, {
      quality_pass: i !== 14,
    })
  );
  const spikeEval = evaluateAstronautSeries({
    astronautId: 'test_crew',
    samples: spikeData,
    maxDay: 15,
    demoMode: true,
  });
  const day15Sig = spikeEval.daily.find((d) => d.day_id === 15)?.signals.resting_hr;
  results.push({
    id: 'AT-3',
    name: 'Sensor spike with quality_pass=false yields c=None (excluded from scoring)',
    spec_ref: 'Guide §8 / T6',
    passed: day15Sig?.concern_c === null && day15Sig?.quality.alert_mode === 'SUPPRESSED',
    expected: 'c=null, SUPPRESSED',
    actual: `c=${day15Sig?.concern_c}, mode=${day15Sig?.quality.alert_mode}`,
  });

  // Test 4: Fewer than 3 scored signals -> no Act or E1 rule fires
  const twoSignalsOnly: RawTelemetryInput[] = [];
  for (let d = 1; d <= 17; d++) {
    twoSignalsOnly.push(makeSample(d, 'resting_hr', d >= 15 ? 78 : 60 + (d % 3) * 0.4));
    twoSignalsOnly.push(makeSample(d, 'hrv_rmssd', d >= 15 ? 25 : 55 + (d % 3) * 2));
    twoSignalsOnly.push(makeSample(d, 'skin_temp_dev', d >= 15 ? 36 : 33.6 + (d % 3) * 0.1, { quality_pass: d <= 14 }));
  }
  const twoSigEval = evaluateAstronautSeries({
    astronautId: 'test_crew',
    samples: twoSignalsOnly,
    maxDay: 17,
    demoMode: true,
  });
  const d17 = twoSigEval.daily.find((d) => d.day_id === 17);
  const actFired = d17?.active_rules.some((r) => r.tier === 'Act' || r.tier === 'Escalate');
  results.push({
    id: 'AT-4',
    name: 'Fewer than 3 scored signals blocks Act/E1 and raises Watch + warning',
    spec_ref: 'Guide §8 / G8 / T7',
    passed: !actFired && d17?.data_quality_warning === true && d17?.raw_tier === 'Watch',
    expected: 'No Act/E1, Watch + warning',
    actual: `actFired=${actFired}, rawTier=${d17?.raw_tier}, warning=${d17?.data_quality_warning}`,
  });

  // Test 5: Progressive deterioration, staggered Watch/Act/Escalate, transient Watch, nominal crew, and Crew R7 banner
  const buildNominalSeries = (astronautId: string, days = 45): RawTelemetryInput[] => {
    const rows: RawTelemetryInput[] = [];
    for (let d = 1; d <= days; d++) {
      const jitter = (d % 3) - 1;
      rows.push(
        makeSample(d, 'resting_hr', 60 + jitter * 1.0, { astronaut_id: astronautId }),
        makeSample(d, 'hrv_rmssd', 55 + jitter * 3.0, { astronaut_id: astronautId }),
        makeSample(d, 'sleep_duration', 7.0 + jitter * 0.25, { astronaut_id: astronautId }),
        makeSample(d, 'sleep_timing', 5 + jitter * 8.0, { astronaut_id: astronautId }),
        makeSample(d, 'skin_temp_dev', 33.7 + jitter * 0.1, { astronaut_id: astronautId })
      );
    }
    return rows;
  };

  const overrideMetric = (
    rows: RawTelemetryInput[],
    day: number,
    metric: MetricId,
    value: number
  ) => {
    const rec = rows.find((r) => r.day_id === day && r.metric_id === metric);
    if (rec) rec.raw_value = value;
  };

  const simProgCrew1 = buildNominalSeries('crew1', 45);
  for (const d of [20, 21, 22]) {
    overrideMetric(simProgCrew1, d, 'sleep_timing', 55);
  }
  for (const d of [22, 23, 24]) {
    overrideMetric(simProgCrew1, d, 'resting_hr', 72);
    overrideMetric(simProgCrew1, d, 'hrv_rmssd', 30);
    overrideMetric(simProgCrew1, d, 'skin_temp_dev', 35.0);
  }

  const simProgCrew2 = buildNominalSeries('crew2', 45);
  for (const d of [24, 25]) {
    overrideMetric(simProgCrew2, d, 'resting_hr', 72);
    overrideMetric(simProgCrew2, d, 'hrv_rmssd', 30);
    overrideMetric(simProgCrew2, d, 'skin_temp_dev', 35.0);
  }

  const aCrew1 = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: simProgCrew1,
    maxDay: 45,
    demoMode: true,
  });
  const aCrew2 = evaluateAstronautSeries({
    astronautId: 'crew2',
    samples: simProgCrew2,
    maxDay: 45,
    demoMode: true,
  });
  applyCrewR7Banner({ crew1: aCrew1, crew2: aCrew2 });

  const d22 = aCrew1.daily.find((d) => d.day_id === 22)?.raw_tier;
  const d23 = aCrew1.daily.find((d) => d.day_id === 23)?.raw_tier;
  const d24 = aCrew1.daily.find((d) => d.day_id === 24)?.raw_tier;
  const r7Day25 = aCrew2.daily.find((d) => d.day_id === 25)?.crew_banner_r7;

  results.push({
    id: 'AT-5A',
    name: 'Progressive multi-signal simulation (crew1): Watch D22, Act D23, Escalate D24 + R7 on D25',
    spec_ref: 'Guide §7 Expected Table',
    passed: d22 === 'Watch' && d23 === 'Act' && d24 === 'Escalate' && r7Day25 === true,
    expected: 'Watch / Act / Escalate / R7=true',
    actual: `${d22} / ${d23} / ${d24} / R7=${r7Day25}`,
  });

  const simStaggerCrew1 = buildNominalSeries('crew1', 45);
  for (const d of [28, 29, 30]) {
    overrideMetric(simStaggerCrew1, d, 'sleep_timing', 55);
  }
  for (const d of [30, 31, 32]) {
    overrideMetric(simStaggerCrew1, d, 'resting_hr', 72);
    overrideMetric(simStaggerCrew1, d, 'hrv_rmssd', 30);
    overrideMetric(simStaggerCrew1, d, 'skin_temp_dev', 35.0);
  }
  const bCrew1 = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: simStaggerCrew1,
    maxDay: 45,
    demoMode: true,
  });
  const b30 = bCrew1.daily.find((d) => d.day_id === 30)?.raw_tier;
  const b31 = bCrew1.daily.find((d) => d.day_id === 31)?.raw_tier;
  const b32 = bCrew1.daily.find((d) => d.day_id === 32)?.raw_tier;
  results.push({
    id: 'AT-5B',
    name: 'Staggered threshold onset (crew1): Watch D30, Act D31, Escalate D32',
    spec_ref: 'Guide §7 Expected Table',
    passed: b30 === 'Watch' && b31 === 'Act' && b32 === 'Escalate',
    expected: 'Watch / Act / Escalate',
    actual: `${b30} / ${b31} / ${b32}`,
  });

  const simWatchOnlyCrew1 = buildNominalSeries('crew1', 45);
  for (const d of [20, 21, 22]) {
    overrideMetric(simWatchOnlyCrew1, d, 'sleep_timing', 55);
  }
  const wCrew1 = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: simWatchOnlyCrew1,
    maxDay: 45,
    demoMode: true,
  });
  const w22 = wCrew1.daily.find((d) => d.day_id === 22)?.raw_tier;
  const wHasActOrEsc = wCrew1.daily.some((d) => d.raw_tier === 'Act' || d.raw_tier === 'Escalate');
  results.push({
    id: 'AT-5C',
    name: 'Transient drift simulation (crew1): Watch D22 only, zero Act or Escalate',
    spec_ref: 'Guide §7 Expected Table',
    passed: w22 === 'Watch' && !wHasActOrEsc,
    expected: 'Watch on D22, no Act/Escalate',
    actual: `D22=${w22}, actOrEsc=${wHasActOrEsc}`,
  });

  const aCrew3 = evaluateAstronautSeries({
    astronautId: 'crew3',
    samples: buildNominalSeries('crew3', 45),
    maxDay: 45,
    demoMode: true,
  });
  const aCrew4 = evaluateAstronautSeries({
    astronautId: 'crew4',
    samples: buildNominalSeries('crew4', 45),
    maxDay: 45,
    demoMode: true,
  });
  const c34Alerts = aCrew3.alerts.length + aCrew4.alerts.length;
  results.push({
    id: 'AT-5D',
    name: 'Nominal steady crew (crew3 & crew4): Normal baseline, zero alerts',
    spec_ref: 'Guide §7 Expected Table',
    passed: c34Alerts === 0,
    expected: '0 alerts',
    actual: `${c34Alerts} alerts`,
  });

  // T10: Sleep timing onset missing -> Insufficient (SQ-3)
  const sqOnsetMissing = evaluateSampleQuality(
    makeSample(20, 'sleep_timing', 12.4, { onset_present: false, offset_present: true })
  );
  results.push({
    id: 'AT-6',
    name: 'Sleep timing with missing onset yields Insufficient (SQ-3)',
    spec_ref: 'Spec §9 T10',
    passed: sqOnsetMissing.confidence === 'Insufficient' && sqOnsetMissing.reason_codes.includes('SQ_3_ONSET_OR_OFFSET_MISSING'),
    expected: 'Insufficient (SQ_3)',
    actual: `${sqOnsetMissing.confidence} (${sqOnsetMissing.reason_codes.join(',')})`,
  });

  // AT-7: Behavioral Health Spec rules (Watch 3d, logged 0 valid, planned event exclusion, 3+ missing streak reset, Safety Yes)
  const mkJournal = (day: number, mood: number, social: number, extra: Partial<JournalEntry> = {}): JournalEntry => ({
    id: `bh-t-${day}`,
    astronaut_id: 'test_bh',
    day_id: day,
    timestamp: new Date(Date.UTC(2026, 9, day)).toISOString(),
    wellbeing: mood,
    fatigue: 2,
    mood,
    stress: 2,
    concentration: 4,
    motivation: 4,
    social_isolation: 2,
    social_contacts: social,
    safety_flag_yes: false,
    planned_event: 'None',
    checkin_status: 'Completed',
    sleep_notes: '',
    discomfort_notes: '',
    exercise_notes: '',
    general_notes: '',
    source_mode: 'MANUAL_ENTRY',
    synced: true,
    ...extra,
  });

  const bhEntries: JournalEntry[] = [];
  for (let d = 1; d <= 14; d++) bhEntries.push(mkJournal(d, 4, 4));
  // Days 15-17: 3 days of 0 contacts (valid zero, 100% drop -> Watch on D17, High confidence)
  for (let d = 15; d <= 17; d++) bhEntries.push(mkJournal(d, 4, 0));
  // Day 18: Planned EVA event excluded -> no alert
  bhEntries.push(mkJournal(18, 2, 0, { planned_event: 'EVA Day' }));
  // Days 19-21: Check-in missing -> D21 = 3rd consecutive missing -> Insufficient + alerts suppressed + streak reset
  // Day 22: Safety flag Yes -> Escalate
  bhEntries.push(mkJournal(22, 3, 2, { safety_flag_yes: true }));

  const bhRes = evaluateBehavioralSeries({
    astronautId: 'test_bh',
    journal: bhEntries,
    dailyEvaluations: [],
    exercise: [],
    maxDay: 22,
  });
  const bhD17 = bhRes.daily.find((d) => d.day_id === 17);
  const bhD18 = bhRes.daily.find((d) => d.day_id === 18);
  const bhD21 = bhRes.daily.find((d) => d.day_id === 21);
  const bhD22 = bhRes.daily.find((d) => d.day_id === 22);
  results.push({
    id: 'AT-7',
    name: 'Behavioral Health Spec: logged 0 valid (D17 Watch), planned event excluded (D18), 3d missing reset (D21), Safety Yes (D22 Escalate)',
    spec_ref: 'Kruti §1 / BMed2',
    passed:
      bhD17?.tier === 'Watch' &&
      bhD17?.confidence === 'High' &&
      bhD18?.status_label === 'Planned Event Excluded' &&
      bhD18?.tier === 'None' &&
      bhD21?.confidence === 'Insufficient' &&
      bhD21?.alerts_suppressed === true &&
      bhD21?.social_drop_streak === 0 &&
      bhD22?.tier === 'Escalate',
    expected: 'D17 Watch(High), D18 Excluded, D21 Insuff/Reset, D22 Escalate',
    actual: `D17=${bhD17?.tier}(${bhD17?.confidence}), D18=${bhD18?.status_label}, D21=${bhD21?.confidence}/s=${bhD21?.social_drop_streak}, D22=${bhD22?.tier}`,
  });

  // AT-8: MSL RAD Sol-to-Earth-day & Phase Cumulative Dose Calculator
  const radWorked = computePhaseCumulativeRadiation({
    transitOutEarthDays: 180,
    surfaceSols: 143,
    transitBackEarthDays: 0,
  });
  const radRoundTrip = computePhaseCumulativeRadiation({
    transitOutEarthDays: 180,
    surfaceSols: 500 / 1.0275, // 500 Earth days on surface
    transitBackEarthDays: 180,
  });
  results.push({
    id: 'AT-8',
    name: 'MSL RAD Phase Dose Calculator: 180d + 143 sols ≈ 425.2 mSv; 860d round trip ≈ 982 mSv',
    spec_ref: 'Kruti §2 / Zeitlin & Hassler',
    passed:
      Math.abs(radWorked.totalCumulativeMsv - 425.2) <= 0.3 &&
      Math.abs(radRoundTrip.totalCumulativeMsv - 982.4) <= 0.5 &&
      radRoundTrip.exceedsCareerEffectiveLimit === true,
    expected: '425.2 mSv / ~982.4 mSv (>600 mSv)',
    actual: `${radWorked.totalCumulativeMsv} mSv / ${radRoundTrip.totalCumulativeMsv} mSv`,
  });

  return results;
}
