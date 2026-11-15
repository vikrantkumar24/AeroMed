import { ENGINE_CONFIG } from './config.ts';
import type {
  AlertRecord,
  BehavioralDayResult,
  BehavioralEvaluationResult,
  DailyEvaluation,
  ExerciseRecord,
  JournalEntry,
  PlannedBehavioralEvent,
  RadiationPhaseSummary,
  TierLevel,
} from '../types/aeromed.ts';

function median(vals: number[]): number {
  if (vals.length === 0) return NaN;
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Evaluates Kruti's Behavioral Health Spec (Section 1):
 * - 3 daily PROPOSED questions (Mood 1-5, Safety item Yes/No, Voluntary conversations 10+ min count)
 * - Days 1-14 personal baseline (excluding missing and planned-event days)
 * - Missing-data rules (missing != low mood / 0 contacts; 3+ consecutive missing resets streaks)
 * - Planned events excluded from trigger counts ("Normal, flagged; no alert from that day")
 * - Logged 0 conversations is valid (High confidence)
 * - Watch (3d), Act (5d + cross-signal), Escalate (7d + cross-signal OR Safety Yes exception)
 */
export function evaluateBehavioralSeries(opts: {
  astronautId: string;
  journal: JournalEntry[];
  dailyEvaluations: DailyEvaluation[];
  exercise: ExerciseRecord[];
  maxDay: number;
}): BehavioralEvaluationResult {
  const { astronautId, journal, dailyEvaluations, exercise, maxDay } = opts;

  // Map latest journal entry per day_id
  const byDay = new Map<number, JournalEntry>();
  for (const j of journal) {
    if (j.astronaut_id !== astronautId) continue;
    byDay.set(j.day_id, j);
  }

  // Build baseline over Days 1..14 using completed, non-planned-event check-ins
  const baselineMoods: number[] = [];
  const baselineContacts: number[] = [];
  for (let d = 1; d <= 14; d++) {
    const entry = byDay.get(d);
    if (!entry || entry.checkin_status === 'Missed') continue;
    const planned: PlannedBehavioralEvent = entry.planned_event || 'None';
    if (planned !== 'None') continue;
    if (typeof entry.mood === 'number' && Number.isFinite(entry.mood)) {
      baselineMoods.push(entry.mood);
    }
    if (typeof entry.social_contacts === 'number' && Number.isFinite(entry.social_contacts)) {
      baselineContacts.push(entry.social_contacts);
    }
  }

  const baselineEligibleDays = Math.min(baselineMoods.length, baselineContacts.length);
  const baselineReady = baselineEligibleDays >= ENGINE_CONFIG.baseline.minEligibleDays;
  const baselineMood = baselineMoods.length > 0 ? median(baselineMoods) : null;
  const baselineContactsMean =
    baselineContacts.length > 0
      ? baselineContacts.reduce((a, b) => a + b, 0) / baselineContacts.length
      : null;

  const daily: BehavioralDayResult[] = [];
  const behavioralAlerts: AlertRecord[] = [];

  let consecutiveMissing = 0;
  let moodDropStreak = 0;
  let socialDropStreak = 0;

  for (let day = 1; day <= maxDay; day++) {
    const entry = byDay.get(day);
    const planned: PlannedBehavioralEvent = entry?.planned_event || 'None';
    const isMissing = !entry || entry.checkin_status === 'Missed';

    if (isMissing) {
      consecutiveMissing++;
      const suppressed = consecutiveMissing >= ENGINE_CONFIG.behavioral.thresholds.missingSuppressionStreak;
      if (suppressed) {
        moodDropStreak = 0;
        socialDropStreak = 0;
      }

      daily.push({
        day_id: day,
        status_label: 'Check-in Missing',
        mood: null,
        social_contacts: null,
        safety_flag_yes: false,
        planned_event: 'None',
        confidence: suppressed ? 'Insufficient' : 'Reduced',
        alerts_suppressed: suppressed,
        warning_text: suppressed
          ? '3+ consecutive days missing ("check-in missing"): streaks reset to 0 and behavioral alerts suppressed.'
          : 'Check-in not done today — not treated as low mood or zero social contact.',
        tier: 'None',
        reasons: [],
        recommended_action: null,
        private_psych_conference_ref: null,
        mood_drop_streak: moodDropStreak,
        social_drop_streak: socialDropStreak,
        other_signals_off_baseline: [],
        other_signals_in_act: [],
      });
      continue;
    }

    // Valid check-in resets missing run
    consecutiveMissing = 0;
    const moodVal = entry.mood;
    const contactsVal =
      typeof entry.social_contacts === 'number' && Number.isFinite(entry.social_contacts)
        ? entry.social_contacts
        : null;
    const safetyYes = entry.safety_flag_yes === true;

    // Planned event rule: excluded from trigger counts; safety item still checked as red flag if Yes
    if (planned !== 'None' && !safetyYes) {
      daily.push({
        day_id: day,
        status_label: 'Planned Event Excluded',
        mood: moodVal,
        social_contacts: contactsVal,
        safety_flag_yes: false,
        planned_event: planned,
        confidence: 'High',
        alerts_suppressed: true,
        warning_text: `Planned event (${planned}) active: Normal, flagged; excluded from trigger counts and no alert raised from this day.`,
        tier: 'None',
        reasons: [`Planned event exclusion (${planned})`],
        recommended_action: null,
        private_psych_conference_ref: null,
        mood_drop_streak: moodDropStreak,
        social_drop_streak: socialDropStreak,
        other_signals_off_baseline: [],
        other_signals_in_act: [],
      });
      continue;
    }

    if (day <= 14 && !safetyYes) {
      daily.push({
        day_id: day,
        status_label: 'Baseline Collecting',
        mood: moodVal,
        social_contacts: contactsVal,
        safety_flag_yes: false,
        planned_event: planned,
        confidence: 'High',
        alerts_suppressed: false,
        warning_text: null,
        tier: 'None',
        reasons: [],
        recommended_action: null,
        private_psych_conference_ref: null,
        mood_drop_streak: 0,
        social_drop_streak: 0,
        other_signals_off_baseline: [],
        other_signals_in_act: [],
      });
      continue;
    }

    // Evaluate drops relative to Days 1..14 baseline
    const moodLow =
      baselineReady &&
      baselineMood !== null &&
      moodVal <= baselineMood - ENGINE_CONFIG.behavioral.thresholds.moodDropPoints;

    const socialLow =
      baselineReady &&
      baselineContactsMean !== null &&
      baselineContactsMean > 0 &&
      contactsVal !== null &&
      contactsVal <= baselineContactsMean * (1 - ENGINE_CONFIG.behavioral.thresholds.socialDropFraction);

    moodDropStreak = moodLow ? moodDropStreak + 1 : 0;
    socialDropStreak = socialLow ? socialDropStreak + 1 : 0;

    // Cross-signals from physiological evaluation & exercise logs
    const physDay = dailyEvaluations.find((d) => d.day_id === day);
    const exDay = exercise.find((e) => e.day_id === day);

    const otherSignalsOffBaseline: string[] = [];
    const otherSignalsInAct: string[] = [];

    const sleepDurC = physDay?.signals.sleep_duration.concern_c ?? null;
    const sleepTimC = physDay?.signals.sleep_timing.concern_c ?? null;
    const sleepTimingDrifting = sleepTimC !== null && sleepTimC >= 1.5;
    const sleepDisrupted =
      (sleepDurC !== null && sleepDurC >= 1.5) ||
      (sleepTimC !== null && sleepTimC >= 1.5) ||
      Boolean(physDay?.active_rules.some((r) => r.rule_id === 'R4' || r.rule_id === 'R5' || r.rule_id === 'R5b'));

    if (sleepDurC !== null && sleepDurC >= 1.5) otherSignalsOffBaseline.push('Sleep Duration');
    if (sleepTimingDrifting) otherSignalsOffBaseline.push('Sleep Timing');
    if (exDay && (exDay.adherence_status === 'Missed' || exDay.adherence_status === 'Partial')) {
      otherSignalsOffBaseline.push(`Exercise (${exDay.adherence_status})`);
    }

    if (physDay?.active_rules.some((r) => r.tier === 'Act' && (r.rule_id === 'R4' || r.rule_id === 'R5b'))) {
      otherSignalsInAct.push('Sleep / Circadian (Act)');
    } else if (sleepDurC !== null && sleepDurC >= 2.0) {
      otherSignalsInAct.push('Sleep Duration (Act-level)');
    }
    if (physDay?.active_rules.some((r) => r.tier === 'Act' && (r.rule_id === 'R2' || r.rule_id === 'R6'))) {
      otherSignalsInAct.push('Cardiovascular / Recovery (Act)');
    } else if (exDay && exDay.adherence_status === 'Missed') {
      otherSignalsInAct.push('Exercise Missed');
    }

    let tier: TierLevel = 'None';
    const reasons: string[] = [];

    // Escalate checks
    const escalMood =
      moodDropStreak >= ENGINE_CONFIG.behavioral.thresholds.escalateDays &&
      otherSignalsInAct.length >= 2;
    const escalSocial =
      socialDropStreak >= ENGINE_CONFIG.behavioral.thresholds.escalateDays &&
      moodLow &&
      sleepDisrupted;

    if (safetyYes) {
      tier = 'Escalate';
      reasons.push(
        'Safety item answered Yes ("Did you feel hopeless or unable to cope today?") — red-flag exception requiring clinician sign-off.'
      );
    }
    if (escalMood) {
      tier = 'Escalate';
      reasons.push(
        `Mood ≥1 pt below baseline (${baselineMood?.toFixed(1)}) for ${moodDropStreak} consecutive days with ≥2 signals in Act (${otherSignalsInAct.join(', ')}).`
      );
    }
    if (escalSocial) {
      tier = 'Escalate';
      reasons.push(
        `Voluntary conversations ≥40% below baseline (${baselineContactsMean?.toFixed(1)}/d) for ${socialDropStreak} days with low mood and disrupted sleep.`
      );
    }

    // Act checks (if not already Escalate)
    if (tier === 'None') {
      const actMood =
        moodDropStreak >= ENGINE_CONFIG.behavioral.thresholds.actDays &&
        otherSignalsOffBaseline.length >= 1;
      const actSocial =
        socialDropStreak >= ENGINE_CONFIG.behavioral.thresholds.actDays &&
        (moodDropStreak >= ENGINE_CONFIG.behavioral.thresholds.watchDays || sleepTimingDrifting);

      if (actMood) {
        tier = 'Act';
        reasons.push(
          `Mood ≥1 pt below baseline for ${moodDropStreak} days AND ${otherSignalsOffBaseline.join(', ')} off baseline (PROPOSED).`
        );
      }
      if (actSocial) {
        tier = 'Act';
        reasons.push(
          `Social contact ≥40% below baseline for ${socialDropStreak} days with mood/sleep timing shift (PROPOSED).`
        );
      }
    }

    // Watch checks (if not Act or Escalate)
    if (tier === 'None') {
      if (moodDropStreak >= ENGINE_CONFIG.behavioral.thresholds.watchDays) {
        tier = 'Watch';
        reasons.push(
          `Mood ≥1 pt below personal baseline (${baselineMood?.toFixed(1)}) for ${moodDropStreak} days in a row (PROPOSED).`
        );
      }
      if (socialDropStreak >= ENGINE_CONFIG.behavioral.thresholds.watchDays) {
        tier = 'Watch';
        reasons.push(
          `Voluntary conversations (10+ min) ≥40% below personal baseline (${baselineContactsMean?.toFixed(1)}/d) for ${socialDropStreak} days in a row (PROPOSED).`
        );
      }
    }

    const recommendedAction =
      tier !== 'None' ? ENGINE_CONFIG.behavioral.actions[tier] : null;
    const privatePsychRef =
      tier === 'Escalate' ? 'NASA-STD-3001 Vol 1 Rev C (2023) [V1 3004], [V1 3055]' : null;

    if (tier !== 'None') {
      const ruleId = safetyYes
        ? 'BH_SAFETY'
        : tier === 'Escalate'
        ? 'BH_ESCALATE'
        : tier === 'Act'
        ? 'BH_ACT'
        : 'BH_WATCH';
      const meta = ENGINE_CONFIG.ruleMeta[ruleId];
      behavioralAlerts.push({
        id: `${astronautId}-d${day}-${ruleId}`,
        astronaut_id: astronautId,
        day_id: day,
        detected_at: entry.timestamp,
        rule_id: ruleId,
        tier,
        title: `${ruleId} · ${meta.message}`,
        category: 'Behavioral health',
        observed_change: `Mood ${moodVal}/5 (base ${baselineMood?.toFixed(1) ?? '—'}) · Conversations (10+ min): ${contactsVal ?? 'N/A'} (base ${baselineContactsMean?.toFixed(1) ?? '—'})${safetyYes ? ' · Safety item: YES' : ''}`,
        comparison_baseline: `Personal Days 1–14 check-in baseline (${baselineEligibleDays} eligible days; thresholds PROPOSED)`,
        reason_for_flagging: reasons.join(' '),
        data_quality: 'High',
        suggested_next_step: recommendedAction || meta.action,
        review_status: 'Unacknowledged',
        reviewer_note: '',
        triggering_signals: [],
        scores_snapshot: {},
        is_red_flag: safetyYes,
      });
    }

    daily.push({
      day_id: day,
      status_label: 'Evaluated',
      mood: moodVal,
      social_contacts: contactsVal,
      safety_flag_yes: safetyYes,
      planned_event: planned,
      confidence: 'High', // Note: logged 0 conversations stays High confidence
      alerts_suppressed: false,
      warning_text:
        contactsVal === 0
          ? 'Logged 0 voluntary conversations — recorded as valid zero (High confidence).'
          : null,
      tier,
      reasons,
      recommended_action: recommendedAction,
      private_psych_conference_ref: privatePsychRef,
      mood_drop_streak: moodDropStreak,
      social_drop_streak: socialDropStreak,
      other_signals_off_baseline: otherSignalsOffBaseline,
      other_signals_in_act: otherSignalsInAct,
    });
  }

  return {
    baseline_mood: baselineMood,
    baseline_social_contacts: baselineContactsMean,
    baseline_eligible_days: baselineEligibleDays,
    baseline_ready: baselineReady,
    daily,
    latest: daily[daily.length - 1],
    behavioral_alerts: behavioralAlerts,
  };
}

/**
 * Radiation Check & MSL RAD Phase Rules (Kruti Section 2):
 * - Earth days = sols * 1.0275 (1 Mars sol = 24h 39m)
 * - Cumulative dose (mSv) = sum over phases of (dose rate * Earth days in phase)
 * - Transit out/back: 1.84 +/- 0.3 mSv/day
 * - Mars surface: 0.64 +/- 0.12 mSv/day (0.21 +/- 0.04 mGy/day absorbed)
 */
export function computePhaseCumulativeRadiation(params: {
  transitOutEarthDays: number;
  surfaceSols: number;
  transitBackEarthDays: number;
}): RadiationPhaseSummary {
  const { solToEarthDaysFactor, phases, nasaStd3001RevC } = ENGINE_CONFIG.radiation;
  const tOutDays = Math.max(0, params.transitOutEarthDays);
  const surfSols = Math.max(0, params.surfaceSols);
  const tBackDays = Math.max(0, params.transitBackEarthDays);

  const surfaceEarthDays = surfSols * solToEarthDaysFactor;
  const transitOutMsv = tOutDays * phases.transitOut.doseRateMsvPerDay;
  const surfaceMsv = surfaceEarthDays * phases.marsSurface.doseRateMsvPerDay;
  const surfaceMgy = surfaceEarthDays * phases.marsSurface.absorbedRateMgyPerDay;
  const transitBackMsv = tBackDays * phases.transitBack.doseRateMsvPerDay;
  const totalCumulativeMsv = transitOutMsv + surfaceMsv + transitBackMsv;
  const totalEarthDays = tOutDays + surfaceEarthDays + tBackDays;

  return {
    transitOutEarthDays: Number(tOutDays.toFixed(2)),
    surfaceSols: Number(surfSols.toFixed(1)),
    surfaceEarthDays: Number(surfaceEarthDays.toFixed(2)),
    transitBackEarthDays: Number(tBackDays.toFixed(2)),
    totalEarthDays: Number(totalEarthDays.toFixed(2)),
    transitOutMsv: Number(transitOutMsv.toFixed(1)),
    surfaceMsv: Number(surfaceMsv.toFixed(1)),
    surfaceMgy: Number(surfaceMgy.toFixed(1)),
    transitBackMsv: Number(transitBackMsv.toFixed(1)),
    totalCumulativeMsv: Number(totalCumulativeMsv.toFixed(1)),
    exceedsFreeSpaceVehicleLimit:
      tOutDays + tBackDays > 0 &&
      phases.transitOut.doseRateMsvPerDay > nasaStd3001RevC.freeSpaceVehicleDesignLimitMsvPerDay,
    exceedsCareerEffectiveLimit:
      totalCumulativeMsv > nasaStd3001RevC.careerEffectiveDoseLimitMsv,
  };
}

export interface RadiationExposureSummary {
  status: 'Approximate Log';
  latestRateMsv: number;
  cumulativeMsv: number;
  phase: string;
  summaryText: string;
}

export function evaluateRadiationExposure(
  records: import('../types/aeromed.ts').RadiationRecord[],
  currentDay: number
): RadiationExposureSummary {
  const upToDay = records.filter((r) => r.day_id <= currentDay);
  const latest = upToDay[upToDay.length - 1];
  const latestRateMsv = latest?.daily_dose_msv ?? 0;
  const cumulativeMsv = latest?.cumulative_dose_msv ?? 0;
  const phase = latest?.phase || 'Transit';

  return {
    status: 'Approximate Log',
    latestRateMsv,
    cumulativeMsv,
    phase,
    summaryText: `Approximate cumulative dose ${cumulativeMsv.toFixed(1)} mSv (${phase} phase, Earth days; informational context only — not an alert).`,
  };
}

