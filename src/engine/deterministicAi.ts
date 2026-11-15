import { ENGINE_CONFIG } from './config.ts';
import { analyzeMultiSignalPatterns } from './patternCorrelator.ts';
import {
  extractMissionReplayEvents,
  type ReplayEvent,
  type ReplayPeriodPreset,
  type ReplayRiskCategoryFilter,
} from './replayEngine.ts';
import type {
  AlertRecord,
  AstronautProfile,
  DailyEvaluation,
  EarthCohortConfig,
  EarthMetricStats,
  ExerciseRecord,
  InputMode,
  MetricId,
  QualityConfidence,
  RuleTriggerDetail,
  ScenarioId,
  SignalBaseline,
  TierLevel,
} from '../types/aeromed.ts';

export interface ReplaySelectionContext {
  periodPreset: ReplayPeriodPreset;
  startDay: number;
  endDay: number;
  signalFilter: MetricId | 'all';
  riskCategoryFilter: ReplayRiskCategoryFilter;
}

export interface EvidenceRow {
  metric: string;
  value: string;
  baselineDiff: string;
  period: string;
  timestamp: string;
  quality: string;
}

export interface MedicalOfficerReportPayload {
  title: string;
  generatedAt: string;
  astronautId: string;
  astronautName: string;
  callsign: string;
  missionName: string;
  missionDay: number;
  markdown: string;
  json: Record<string, unknown>;
}

export interface AiAnalysisContext {
  astronaut: {
    id: string;
    name: string;
    callsign: string;
    roleTitle: string;
    missionName: string;
    ageGroup: string;
    currentDay: number;
    inputMode: InputMode;
    scenario: ScenarioId;
  };
  currentRisk: {
    shown_tier: TierLevel;
    raw_tier: TierLevel;
    hysteresis_hold_days: number;
    scored_signal_count: number;
    overall_confidence: QualityConfidence;
    data_quality_warning: boolean;
    active_rules: Array<{
      rule_id: string;
      tier: TierLevel;
      category: string;
      message: string;
      streak: number;
      required_streak: number;
      triggering_signals: MetricId[];
    }>;
  };
  baselines: Record<
    MetricId,
    {
      status: string;
      raw_median: number | null;
      unit: string;
      mad: number | null;
      eligible_days: number;
      window_days: [number, number];
      frozen: boolean;
    }
  >;
  activityBaselineMin: number | null;
  last7Days: Array<{
    day_id: number;
    date_label: string;
    shown_tier: TierLevel;
    scored_signal_count: number;
    overall_confidence: QualityConfidence;
    active_rules: string[];
    activity_min: number | null;
    activity_status: string | null;
    activity_timestamp: string | null;
    metrics: Record<
      MetricId,
      {
        raw_value: number | null;
        raw_diff: number | null;
        concern_c: number | null;
        quality: QualityConfidence;
        source_mode: string;
        timestamp: string;
        no_score_reason: string | null;
      }
    >;
  }>;
  alerts: Array<{
    id: string;
    day_id: number;
    rule_id: string;
    tier: TierLevel;
    title: string;
    category: string;
    observed_change: string;
    comparison_baseline: string;
    reason_for_flagging: string;
    data_quality: QualityConfidence;
    suggested_next_step: string;
    review_status: string;
    detected_at: string;
    triggering_signals: MetricId[];
    scores_snapshot: Partial<Record<MetricId, number>>;
    is_red_flag?: boolean;
  }>;
  replayContext: {
    periodPreset: ReplayPeriodPreset;
    startDay: number;
    endDay: number;
    signalFilter: MetricId | 'all';
    riskCategoryFilter: ReplayRiskCategoryFilter;
    events: ReplayEvent[];
  };
  multiSignalPattern: {
    title: string;
    strengthLabel: string;
    durationDays: number;
    startDay: number | null;
    endDay: number;
    signalsInvolved: string[];
    qualitySummary: string;
    explanation: string;
  };
  earthCohort: {
    name: string;
    isSynthetic: boolean;
    sampleSizeN: number;
    sensorType: string;
    sleepSchedule: string;
    ageGroup: string;
    stats: Record<MetricId, { median: number; iqr_low: number; iqr_high: number; unit: string }>;
    preMissionReference: {
      resting_hr: number;
      hrv_rmssd_ms: number;
      sleep_duration_h: number;
      skin_temp_c: number;
    };
  };
  missingOrOutdatedCount: number;
}

const METRIC_IDS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

function computeActivityBaseline(exercise: ExerciseRecord[]): number | null {
  const vals = exercise
    .filter((e) => e.day_id >= 1 && e.day_id <= 14 && e.adherence_status !== 'Insufficient Wear')
    .map((e) => e.aerobic_min + e.resistance_min);
  if (vals.length < 3) return null;
  const sorted = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildAiAnalysisContext(
  profile: AstronautProfile,
  baselines: Record<MetricId, SignalBaseline>,
  dailyList: DailyEvaluation[],
  currentDay: number,
  earthCohort: EarthCohortConfig,
  earthStats: Record<MetricId, EarthMetricStats>,
  extras?: {
    alerts?: AlertRecord[];
    exercise?: ExerciseRecord[];
    inputMode?: InputMode;
    scenario?: ScenarioId;
    replaySelection?: ReplaySelectionContext;
  }
): AiAnalysisContext {
  const alerts = (extras?.alerts || [])
    .filter((a) => a.day_id <= currentDay)
    .sort((a, b) => b.day_id - a.day_id);
  const exercise = extras?.exercise || [];
  const inputMode = extras?.inputMode || 'LIVE_SIMULATION';
  const scenario = extras?.scenario || 'SIM';

  const exerciseByDay = new Map<number, ExerciseRecord>();
  for (const ex of exercise) {
    if (ex.day_id <= currentDay) {
      exerciseByDay.set(ex.day_id, ex);
    }
  }

  const visibleDays = dailyList.filter((d) => d.day_id <= currentDay);
  const currentEval = visibleDays[visibleDays.length - 1];
  const windowDays = visibleDays.slice(-7);
  let missingCount = 0;

  const last7Days = windowDays.map((d) => {
    const metrics = {} as AiAnalysisContext['last7Days'][number]['metrics'];
    for (const m of METRIC_IDS) {
      const s = d.signals[m];
      if (!s.quality.eligible) missingCount++;
      metrics[m] = {
        raw_value: s.raw_value !== null ? Number(s.raw_value.toFixed(2)) : null,
        raw_diff: s.raw_diff !== null ? Number(s.raw_diff.toFixed(2)) : null,
        concern_c: s.concern_c !== null ? Number(s.concern_c.toFixed(2)) : null,
        quality: s.quality.confidence,
        source_mode: s.source_mode,
        timestamp: s.timestamp,
        no_score_reason: s.no_score_reason,
      };
    }
    const ex = exerciseByDay.get(d.day_id);
    return {
      day_id: d.day_id,
      date_label: d.date_label,
      shown_tier: d.shown_tier,
      scored_signal_count: d.scored_signal_count,
      overall_confidence: d.overall_confidence,
      active_rules: d.active_rules.map((r) => `${r.rule_id} (${r.message})`),
      activity_min: ex ? ex.aerobic_min + ex.resistance_min : null,
      activity_status: ex ? `${ex.adherence_status} · ${ex.equipment}` : null,
      activity_timestamp: ex ? ex.timestamp : null,
      metrics,
    };
  });

  const baseSummary = {} as AiAnalysisContext['baselines'];
  for (const m of METRIC_IDS) {
    baseSummary[m] = {
      status: baselines[m].status,
      raw_median:
        baselines[m].raw_median_display !== null
          ? Number((baselines[m].raw_median_display as number).toFixed(2))
          : null,
      unit: ENGINE_CONFIG.metrics[m].unit,
      mad: baselines[m].mad !== null ? Number((baselines[m].mad as number).toFixed(3)) : null,
      eligible_days: baselines[m].eligible_days,
      window_days: baselines[m].window_days,
      frozen: baselines[m].frozen,
    };
  }

  const earthSummary = {} as AiAnalysisContext['earthCohort']['stats'];
  for (const m of Object.keys(earthStats) as MetricId[]) {
    earthSummary[m] = {
      median: earthStats[m].median,
      iqr_low: earthStats[m].iqr_low,
      iqr_high: earthStats[m].iqr_high,
      unit: earthStats[m].unit,
    };
  }

  const replaySel: ReplaySelectionContext = extras?.replaySelection || {
    periodPreset: 'full',
    startDay: 1,
    endDay: Math.max(currentDay, 45),
    signalFilter: 'all',
    riskCategoryFilter: 'all',
  };

  const replayResult = extractMissionReplayEvents({
    profile,
    dailyList: visibleDays,
    baselines,
    alerts,
    startDay: replaySel.startDay,
    endDay: Math.min(replaySel.endDay, Math.max(currentDay, replaySel.startDay)),
    currentDay,
    signalFilter: replaySel.signalFilter,
    riskCategoryFilter: replaySel.riskCategoryFilter,
  });

  const patternAnalysis = analyzeMultiSignalPatterns({
    profile,
    currentDay,
    dailyList: visibleDays,
    baselines,
    exercise,
    windowDays: 10,
  });

  return {
    astronaut: {
      id: profile.id,
      name: profile.name,
      callsign: profile.callsign,
      roleTitle: profile.roleTitle,
      missionName: profile.missionName,
      ageGroup: profile.ageGroup,
      currentDay,
      inputMode,
      scenario,
    },
    currentRisk: {
      shown_tier: currentEval?.shown_tier || 'None',
      raw_tier: currentEval?.raw_tier || 'None',
      hysteresis_hold_days: currentEval?.hysteresis_hold_days || 0,
      scored_signal_count: currentEval?.scored_signal_count || 0,
      overall_confidence: currentEval?.overall_confidence || 'Insufficient',
      data_quality_warning: Boolean(currentEval?.data_quality_warning),
      active_rules: (currentEval?.active_rules || []).map((r: RuleTriggerDetail) => ({
        rule_id: r.rule_id,
        tier: r.tier,
        category: r.category,
        message: r.message,
        streak: r.streak,
        required_streak: r.required_streak,
        triggering_signals: r.triggering_signals,
      })),
    },
    baselines: baseSummary,
    activityBaselineMin: computeActivityBaseline(exercise),
    last7Days,
    alerts: alerts.map((a) => ({
      id: a.id,
      day_id: a.day_id,
      rule_id: a.rule_id,
      tier: a.tier,
      title: a.title,
      category: a.category,
      observed_change: a.observed_change,
      comparison_baseline: a.comparison_baseline,
      reason_for_flagging: a.reason_for_flagging,
      data_quality: a.data_quality,
      suggested_next_step: a.suggested_next_step,
      review_status: a.review_status,
      detected_at: a.detected_at,
      triggering_signals: a.triggering_signals,
      scores_snapshot: a.scores_snapshot,
      is_red_flag: a.is_red_flag,
    })),
    replayContext: {
      ...replaySel,
      events: replayResult.filteredEvents,
    },
    multiSignalPattern: {
      title: patternAnalysis.detectedPattern.title,
      strengthLabel: patternAnalysis.detectedPattern.strengthLabel,
      durationDays: patternAnalysis.detectedPattern.durationDays,
      startDay: patternAnalysis.detectedPattern.startDay,
      endDay: patternAnalysis.detectedPattern.endDay,
      signalsInvolved: patternAnalysis.detectedPattern.signalsInvolved,
      qualitySummary: patternAnalysis.detectedPattern.qualitySummary,
      explanation: patternAnalysis.detectedPattern.explanation,
    },
    earthCohort: {
      name: earthCohort.name,
      isSynthetic: earthCohort.isSynthetic,
      sampleSizeN: earthCohort.sampleSizeN,
      sensorType: earthCohort.sensorType,
      sleepSchedule: earthCohort.sleepSchedule,
      ageGroup: earthCohort.ageGroup,
      stats: earthSummary,
      preMissionReference: { ...profile.preMissionSummary },
    },
    missingOrOutdatedCount: missingCount,
  };
}

export function buildEvidenceRowsFromContext(ctx: AiAnalysisContext): EvidenceRow[] {
  const days = ctx.last7Days;
  const latest = days[days.length - 1];
  const daySpan = days.length > 0 ? `D${days[0].day_id}–D${days[days.length - 1].day_id}` : `D${ctx.astronaut.currentDay}`;
  if (!latest) return [];

  const rows: EvidenceRow[] = METRIC_IDS.map((m) => {
    const spec = ENGINE_CONFIG.metrics[m];
    const sig = latest.metrics[m];
    const base = ctx.baselines[m];
    const value =
      sig.raw_value !== null ? `${sig.raw_value.toFixed(spec.precision)} ${spec.unit}` : 'UNAVAILABLE';
    const diffStr =
      sig.raw_diff !== null
        ? `${sig.raw_diff >= 0 ? '+' : ''}${sig.raw_diff.toFixed(spec.precision)} ${spec.unit} (base ${base.raw_median?.toFixed(spec.precision) ?? 'N/A'}${sig.concern_c !== null ? `, c=${sig.concern_c.toFixed(2)}` : ''})`
        : sig.no_score_reason || `Baseline ${base.status}`;
    return {
      metric: spec.shortLabel,
      value,
      baselineDiff: diffStr,
      period: `Day ${latest.day_id} (${daySpan})`,
      timestamp: sig.timestamp || `${latest.date_label}T08:00:00Z`,
      quality: `${sig.quality} (${sig.source_mode})`,
    };
  });

  if (latest.activity_min !== null || ctx.activityBaselineMin !== null) {
    const actVal = latest.activity_min !== null ? `${Math.round(latest.activity_min)} min` : 'UNAVAILABLE';
    const actDiff =
      latest.activity_min !== null && ctx.activityBaselineMin !== null
        ? `${latest.activity_min - ctx.activityBaselineMin >= 0 ? '+' : ''}${Math.round(latest.activity_min - ctx.activityBaselineMin)} min (base ${Math.round(ctx.activityBaselineMin)} min)`
        : latest.activity_status || 'Adherence log unavailable';
    rows.push({
      metric: 'Activity',
      value: actVal,
      baselineDiff: actDiff,
      period: `Day ${latest.day_id} (${daySpan})`,
      timestamp: latest.activity_timestamp || `${latest.date_label}T17:00:00Z`,
      quality: latest.activity_status || 'Unavailable',
    });
  }

  return rows;
}

export function buildMedicalOfficerReport(ctx: AiAnalysisContext): MedicalOfficerReportPayload {
  const generatedAt = new Date().toISOString();
  const days = ctx.last7Days;
  const latest = days[days.length - 1];
  const daySpan = days.length > 0 ? `Days ${days[0].day_id}–${days[days.length - 1].day_id}` : `Day ${ctx.astronaut.currentDay}`;
  const evidence = buildEvidenceRowsFromContext(ctx);
  const activeAlerts = ctx.alerts.filter((a) => a.day_id === ctx.astronaut.currentDay);
  const priorAlerts = ctx.alerts.filter((a) => a.day_id < ctx.astronaut.currentDay).slice(0, 8);
  const importantEvents = ctx.replayContext.events.slice(-8);

  const lines: string[] = [
    `AEROMED — CREW MEDICAL OFFICER ANALYTICAL REPORT`,
    `Generated: ${generatedAt}`,
    `Scope Notice: Analytical trend support summary only. Not a medical diagnosis; does not prescribe treatment or replace CMO review.`,
    ``,
    `1. ASTRONAUT & MISSION CONTEXT`,
    `- Astronaut: ${ctx.astronaut.name} (${ctx.astronaut.callsign} / ID: ${ctx.astronaut.id}) · Role: ${ctx.astronaut.roleTitle}`,
    `- Mission: ${ctx.astronaut.missionName} · Mission Day: ${ctx.astronaut.currentDay}`,
    `- Operating Mode: ${ctx.astronaut.inputMode} · Scenario: ${ctx.astronaut.scenario}`,
    `- Current Risk Tier: ${ctx.currentRisk.shown_tier} (Raw: ${ctx.currentRisk.raw_tier}, Hysteresis hold: ${ctx.currentRisk.hysteresis_hold_days}d)`,
    `- Scored Signals: ${ctx.currentRisk.scored_signal_count}/5 · Overall Confidence: ${ctx.currentRisk.overall_confidence}`,
    ``,
    `2. LATEST MEASUREMENTS & 7-DAY PERSONAL BASELINE COMPARISON (${daySpan})`,
    ...evidence.map(
      (ev) =>
        `- ${ev.metric}: ${ev.value} | Diff vs D1–14 baseline: ${ev.baselineDiff} | Quality: ${ev.quality} | Timestamp: ${ev.timestamp}`
    ),
    `- Peripheral skin temp note: Device/site-specific peripheral thermistor only; NOT core body temperature.`,
    ``,
    `3. MULTI-SIGNAL PATTERN INTELLIGENCE`,
    `- Pattern: ${ctx.multiSignalPattern.title} (${ctx.multiSignalPattern.strengthLabel})`,
    `- Detail: ${ctx.multiSignalPattern.explanation}`,
    ``,
    `4. ACTIVE & RECENT ALERTS`,
    ...(activeAlerts.length > 0
      ? activeAlerts.map(
          (a) =>
            `- [ACTIVE Day ${a.day_id}] ${a.rule_id} (${a.tier}) · ${a.title} · Signals: ${a.triggering_signals.join(', ') || 'Manual'} · Quality: ${a.data_quality} · Detected: ${a.detected_at}\n  Reason: ${a.reason_for_flagging}\n  Guidance: ${a.suggested_next_step}`
        )
      : [`- No new alert records generated on Day ${ctx.astronaut.currentDay}.`]),
    ...(priorAlerts.length > 0
      ? [
          `- Recent prior alerts (${priorAlerts.length}):`,
          ...priorAlerts.map(
            (a) =>
              `  * Day ${a.day_id} [${a.rule_id} / ${a.tier} / ${a.review_status}] ${a.observed_change} (Timestamp: ${a.detected_at})`
          ),
        ]
      : []),
    ``,
    `5. DATA QUALITY NOTES`,
    `- Missing / insufficient-quality signal readings in ${daySpan}: ${ctx.missingOrOutdatedCount}`,
    `- Gate status: ${ctx.currentRisk.data_quality_warning ? 'Fewer than 3/5 signals scored — automated Act/E1 paused and tier capped at Watch per Data-Quality v1.0.' : '3/5 or more signals met eligibility requirements on the latest day.'}`,
    ``,
    `6. IMPORTANT MISSION EVENTS (Replay Window D${ctx.replayContext.startDay}–D${ctx.replayContext.endDay})`,
    ...(importantEvents.length > 0
      ? importantEvents.map(
          (e) =>
            `- Day ${e.day_id} (${e.date_label}) [${e.tier} · Quality ${e.quality}]: ${e.title} — ${e.detail}`
        )
      : [`- No milestone transitions recorded in the selected Mission Replay range.`]),
    ``,
    `7. EARTH COHORT CONTEXT (NON-DIAGNOSTIC)`,
    `- Reference Group: ${ctx.earthCohort.name} (${ctx.earthCohort.isSynthetic ? 'SYNTHETIC MODEL' : 'EXTERNAL COHORT'}, N=${ctx.earthCohort.sampleSizeN}) — kept strictly separate from D1–14 mission baseline.`,
    `- Source Latest Evaluation Date: ${latest ? `${latest.date_label} (Day ${latest.day_id})` : 'Unavailable'}`,
  ];

  return {
    title: `CMO Report · ${ctx.astronaut.callsign} · Day ${ctx.astronaut.currentDay}`,
    generatedAt,
    astronautId: ctx.astronaut.id,
    astronautName: ctx.astronaut.name,
    callsign: ctx.astronaut.callsign,
    missionName: ctx.astronaut.missionName,
    missionDay: ctx.astronaut.currentDay,
    markdown: lines.join('\n'),
    json: {
      reportType: 'AEROMED_CMO_HANDOFF',
      generatedAt,
      disclaimer:
        'Analytical support report only. Not a certified medical device; does not diagnose disease or override CMO procedures.',
      astronaut: ctx.astronaut,
      currentRisk: ctx.currentRisk,
      measurements: evidence,
      multiSignalPattern: ctx.multiSignalPattern,
      activeAlerts,
      priorAlerts,
      replayEvents: importantEvents,
      dataQuality: {
        missingOrInsufficientIn7d: ctx.missingOrOutdatedCount,
        dataQualityWarning: ctx.currentRisk.data_quality_warning,
        overallConfidence: ctx.currentRisk.overall_confidence,
      },
      earthContext: {
        name: ctx.earthCohort.name,
        isSynthetic: ctx.earthCohort.isSynthetic,
        sampleSizeN: ctx.earthCohort.sampleSizeN,
      },
    },
  };
}

function formatRuleExplanation(ctx: AiAnalysisContext, targetAlert?: AiAnalysisContext['alerts'][number]): string {
  const activeRule = ctx.currentRisk.active_rules[0];
  const latestDay = ctx.last7Days[ctx.last7Days.length - 1];
  const alert = targetAlert || ctx.alerts.find((a) => a.day_id === ctx.astronaut.currentDay) || ctx.alerts[0];

  if (!activeRule && !alert) {
    return [
      `No Alert Triggered (${ctx.astronaut.name} · ${ctx.astronaut.callsign} · Day ${ctx.astronaut.currentDay})`,
      ``,
      `- Current status: ${ctx.currentRisk.shown_tier === 'None' ? 'Within Baseline' : ctx.currentRisk.shown_tier} (${ctx.currentRisk.scored_signal_count}/5 signals scored, ${ctx.currentRisk.overall_confidence} quality).`,
      `- Reason: ${ctx.astronaut.currentDay < 15 ? `Still collecting the 14-day personal baseline (Day ${ctx.astronaut.currentDay}/14).` : 'All monitored vitals stayed within personal threshold bounds without sustained multi-day drift.'}`,
      `- Note: Consult the Crew Medical Officer if symptoms occur regardless of wearable status.`,
    ].join('\n');
  }

  const explainDay = alert ? alert.day_id : ctx.astronaut.currentDay;
  const evalDay = ctx.last7Days.find((d) => d.day_id === explainDay) || latestDay;
  const ruleLabel = alert
    ? `${alert.rule_id} · ${alert.title} (${alert.tier})`
    : `${activeRule!.rule_id} · ${activeRule!.message} (${activeRule!.tier}, ${activeRule!.streak}/${activeRule!.required_streak}d streak)`;

  const sigList = alert?.triggering_signals?.length
    ? alert.triggering_signals
    : activeRule?.triggering_signals || [];

  const contribLines =
    sigList.length > 0
      ? sigList.map((m) => {
          const spec = ENGINE_CONFIG.metrics[m];
          const daySig = evalDay?.metrics[m];
          const valStr =
            daySig?.raw_value !== null && daySig?.raw_value !== undefined
              ? `${daySig.raw_value.toFixed(spec.precision)} ${spec.unit}`
              : 'Unavailable';
          const baseStr =
            ctx.baselines[m].raw_median !== null
              ? `${ctx.baselines[m].raw_median} ${spec.unit}`
              : 'N/A';
          const diffStr =
            daySig?.raw_diff !== null && daySig?.raw_diff !== undefined
              ? `${daySig.raw_diff >= 0 ? '+' : ''}${daySig.raw_diff.toFixed(spec.precision)} ${spec.unit} vs ${baseStr} baseline`
              : `baseline shift recorded (base ${baseStr})`;
          return `- ${spec.shortLabel}: ${valStr} (${diffStr})`;
        })
      : [`- ${alert?.observed_change || activeRule?.message || 'Cross-signal threshold met.'}`];

  const isHistoricalNote =
    alert && alert.day_id !== ctx.astronaut.currentDay && !activeRule
      ? `Note: No rule is active today (Day ${ctx.astronaut.currentDay}); showing the latest alert from Day ${alert.day_id}.`
      : null;

  return [
    `Why This Alert Fired (${ctx.astronaut.callsign} · Day ${explainDay})`,
    ...(isHistoricalNote ? [`${isHistoricalNote}`] : []),
    ``,
    `Triggered Rule`,
    `- ${ruleLabel}`,
    ``,
    `Key Signals`,
    ...contribLines,
    `- Confidence: ${alert?.data_quality ?? ctx.currentRisk.overall_confidence} (${evalDay?.scored_signal_count ?? ctx.currentRisk.scored_signal_count}/5 signals valid)`,
    ``,
    `Recommended Action`,
    `- ${alert?.suggested_next_step || ENGINE_CONFIG.ruleMeta[activeRule!.rule_id as keyof typeof ENGINE_CONFIG.ruleMeta]?.action || 'Review trend and consult the Crew Medical Officer.'}`,
    ``,
    `Note: Threshold-based trend explanation only — not a medical diagnosis. Open "Inspect evidence" below for full timestamps.`,
  ].join('\n');
}

export function generateDeterministicResponse(
  question: string,
  ctx: AiAnalysisContext
): {
  answer: string;
  basis: string;
  evidenceRows: EvidenceRow[];
  generatedReport?: MedicalOfficerReportPayload;
} {
  const q = question.toLowerCase();
  const days = ctx.last7Days;
  const latest = days[days.length - 1];
  const daySpan =
    days.length > 0 ? `Days ${days[0].day_id}–${days[days.length - 1].day_id}` : `Day ${ctx.astronaut.currentDay}`;
  const basis = `${daySpan} · ${ctx.alerts.length} alert(s) · ${ctx.earthCohort.name}`;
  const evidenceRows = buildEvidenceRowsFromContext(ctx);

  if (!latest) {
    return {
      answer: `No telemetry recorded yet through Day ${ctx.astronaut.currentDay} for ${ctx.astronaut.name}. Start Live Simulation or connect a wearable device to populate trends.`,
      basis,
      evidenceRows,
    };
  }

  const avg = (metric: MetricId): number | null => {
    const vals = days.map((d) => d.metrics[metric].raw_value).filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };

  const maxConcern = (metric: MetricId): number | null => {
    const vals = days.map((d) => d.metrics[metric].concern_c).filter((v): v is number => v !== null);
    if (vals.length === 0) return null;
    return Math.max(...vals);
  };

  const hrAvg = avg('resting_hr');
  const hrvAvg = avg('hrv_rmssd');
  const sleepAvg = avg('sleep_duration');
  const timingAvg = avg('sleep_timing');
  const tempAvg = avg('skin_temp_dev');

  // Suggested Question: Generate a medical-officer report
  if (q.includes('report') || q.includes('officer') || q.includes('handoff') || q.includes('cmo')) {
    const report = buildMedicalOfficerReport(ctx);
    return {
      answer: [
        `Medical-Officer Handoff Ready (${ctx.astronaut.callsign} · Day ${ctx.astronaut.currentDay})`,
        ``,
        `- Tier: ${ctx.currentRisk.shown_tier === 'None' ? 'Within Baseline' : ctx.currentRisk.shown_tier} (${ctx.currentRisk.scored_signal_count}/5 signals · ${ctx.currentRisk.overall_confidence} quality)`,
        `- Pattern: ${ctx.multiSignalPattern.title} (${ctx.multiSignalPattern.strengthLabel})`,
        `- Alerts included: ${ctx.alerts.length} record(s)`,
        `- Use the Report tab on the right (or buttons above) to preview, print, or export as .txt / JSON.`,
      ].join('\n'),
      basis,
      evidenceRows,
      generatedReport: report,
    };
  }

  // Suggested Question: Why was this alert generated?
  if (
    (q.includes('why') && (q.includes('alert') || q.includes('rule') || q.includes('flag') || q.includes('tier'))) ||
    q.includes('alert generated') ||
    q.includes('explain alert') ||
    q.includes('alert fire')
  ) {
    return {
      answer: formatRuleExplanation(ctx),
      basis,
      evidenceRows,
    };
  }

  // Suggested Question: Important mission health events
  if (
    q.includes('important health events') ||
    q.includes('mission events') ||
    q.includes('health events') ||
    q.includes('timeline') ||
    q.includes('replay')
  ) {
    const events = ctx.replayContext.events;
    if (events.length === 0) {
      return {
        answer: `No major baseline, quality, or alert transitions recorded between Day ${ctx.replayContext.startDay} and Day ${ctx.replayContext.endDay}.`,
        basis,
        evidenceRows,
      };
    }
    const listText = events
      .slice(-6)
      .map((e) => `- Day ${e.day_id} (${e.tier}): ${e.title} — ${e.detail}`)
      .join('\n');
    return {
      answer: [
        `Key Mission Health Events (${ctx.astronaut.callsign} · D${ctx.replayContext.startDay}–D${ctx.replayContext.endDay})`,
        ``,
        listText,
        ``,
        `Note: Events reflect logged rule transitions without clinical interpretation.`,
      ].join('\n'),
      basis,
      evidenceRows,
    };
  }

  // Suggested Question: Which measurements moved away from baseline?
  if (
    q.includes('moved away') ||
    q.includes('away from baseline') ||
    q.includes('which measurements') ||
    q.includes('need attention')
  ) {
    const shifted = METRIC_IDS.filter(
      (m) => latest.metrics[m].concern_c !== null && (latest.metrics[m].concern_c as number) >= 1.0
    );
    const missing = METRIC_IDS.filter(
      (m) => latest.metrics[m].raw_value === null || latest.metrics[m].quality === 'Insufficient'
    );

    const lines: string[] = [
      `Measurements Off Personal Baseline (${ctx.astronaut.callsign} · Day ${latest.day_id})`,
      ``,
    ];
    if (shifted.length > 0) {
      for (const m of shifted) {
        const spec = ENGINE_CONFIG.metrics[m];
        const sig = latest.metrics[m];
        const diffStr =
          sig.raw_diff !== null
            ? `${sig.raw_diff >= 0 ? '+' : ''}${sig.raw_diff.toFixed(spec.precision)} ${spec.unit}`
            : 'shifted';
        lines.push(
          `- ${spec.shortLabel}: ${sig.raw_value?.toFixed(spec.precision)} ${spec.unit} (${diffStr} vs baseline ${ctx.baselines[m].raw_median ?? 'N/A'} ${spec.unit})`
        );
      }
    } else {
      lines.push(
        ctx.astronaut.currentDay < 15
          ? `- Day ${ctx.astronaut.currentDay}/14 is still in baseline collection; deviation scoring starts Day 15.`
          : `- All scored wearable vitals on Day ${latest.day_id} remain close to personal baseline.`
      );
    }

    if (latest.activity_min !== null && ctx.activityBaselineMin !== null) {
      const pct = Math.round(((latest.activity_min - ctx.activityBaselineMin) / ctx.activityBaselineMin) * 100);
      lines.push(
        `- Exercise: ${Math.round(latest.activity_min)} min (${pct >= 0 ? '+' : ''}${pct}% vs ${Math.round(ctx.activityBaselineMin)} min typical)`
      );
    }
    if (missing.length > 0) {
      lines.push(
        `- Unavailable today: ${missing.map((m) => ENGINE_CONFIG.metrics[m].shortLabel).join(', ')} (excluded from alerts; never treated as healthy)`
      );
    }

    lines.push(``, `Pattern Context`, `- ${ctx.multiSignalPattern.title}: ${ctx.multiSignalPattern.explanation}`);
    return {
      answer: lines.join('\n'),
      basis,
      evidenceRows,
    };
  }

  // Suggested Question: Current health status / summary
  if (
    q.includes('current health status') ||
    q.includes('explain the current') ||
    q.includes('current status') ||
    q.includes('health summary')
  ) {
    const statusLine =
      ctx.currentRisk.shown_tier === 'Escalate'
        ? `Escalate — Crew Medical Officer review needed right away.`
        : ctx.currentRisk.shown_tier === 'Act'
        ? `Act — Sustained multi-day shift; follow rest and countermeasure protocol.`
        : ctx.currentRisk.shown_tier === 'Watch'
        ? `Watch — Mild early shift or low data quality; keep observing.`
        : `Nominal — All scored vitals are within your personal baseline.`;

    const shiftedMetrics = METRIC_IDS.filter(
      (m) => latest.metrics[m].concern_c !== null && (latest.metrics[m].concern_c as number) >= 1.25
    );
    const missingMetrics = METRIC_IDS.filter(
      (m) => latest.metrics[m].raw_value === null || latest.metrics[m].quality === 'Insufficient'
    );
    const activeRule = ctx.currentRisk.active_rules[0];
    const nextStep = activeRule
      ? ENGINE_CONFIG.ruleMeta[activeRule.rule_id as keyof typeof ENGINE_CONFIG.ruleMeta]?.action ||
        'Review trend and consult the Crew Medical Officer.'
      : ctx.currentRisk.shown_tier === 'Watch'
      ? 'Re-check at next sync and keep normal hydration, exercise, and sleep windows.'
      : 'Continue routine flight schedule and countermeasure protocol.';

    const attentionLines: string[] = [];
    if (ctx.currentRisk.active_rules.length > 0) {
      for (const r of ctx.currentRisk.active_rules) {
        attentionLines.push(`- Active alert (${r.rule_id}): ${r.message} (${r.streak}/${r.required_streak}d)`);
      }
    }
    for (const m of shiftedMetrics) {
      const spec = ENGINE_CONFIG.metrics[m];
      const sig = latest.metrics[m];
      const baseVal = ctx.baselines[m].raw_median;
      const diffStr =
        sig.raw_diff !== null
          ? `${sig.raw_diff >= 0 ? '+' : ''}${sig.raw_diff.toFixed(spec.precision)} ${spec.unit}`
          : 'shifted';
      attentionLines.push(
        `- ${spec.shortLabel}: ${sig.raw_value?.toFixed(spec.precision)} ${spec.unit} (${diffStr} vs ${baseVal ?? 'N/A'} ${spec.unit} baseline)`
      );
    }
    if (missingMetrics.length > 0) {
      attentionLines.push(
        `- Missing/low quality: ${missingMetrics.map((m) => ENGINE_CONFIG.metrics[m].shortLabel).join(', ')} (not assumed healthy)`
      );
    }

    const lines: string[] = [
      `Health Summary · ${ctx.astronaut.name} (${ctx.astronaut.callsign}) · Day ${ctx.astronaut.currentDay}`,
      ``,
      `Status`,
      `- ${statusLine}`,
    ];

    if (attentionLines.length > 0) {
      lines.push(``, `Needs Attention`, ...attentionLines);
    } else {
      lines.push(`- ${ctx.astronaut.currentDay < 15 ? `Building personal baseline (Day ${ctx.astronaut.currentDay}/14); no alerts active.` : 'No shifted vitals or active alerts today.'}`);
    }

    lines.push(
      ``,
      `Next Step`,
      `- ${nextStep}`,
      ``,
      `Note: Non-diagnostic trend check only${shiftedMetrics.includes('skin_temp_dev') ? '; wrist skin temp is peripheral, not core temp' : ''}. Open "Inspect evidence" for all 5 vitals.`
    );

    return {
      answer: lines.join('\n'),
      basis,
      evidenceRows,
    };
  }

  // Data quality query
  if (q.includes('missing') || q.includes('outdated') || q.includes('quality')) {
    const issues: string[] = [];
    for (const d of days) {
      for (const m of METRIC_IDS) {
        if (d.metrics[m].quality === 'Insufficient' || d.metrics[m].raw_value === null) {
          issues.push(`Day ${d.day_id} ${ENGINE_CONFIG.metrics[m].shortLabel}`);
        }
      }
    }
    if (issues.length === 0) {
      return {
        answer: [
          `Data Quality Check (${daySpan} · ${ctx.astronaut.callsign})`,
          ``,
          `- All 5 wearable signals passed quality checks on Day ${latest.day_id} (${latest.overall_confidence} confidence).`,
          `- Zero missing readings across this 7-day window.`,
        ].join('\n'),
        basis,
        evidenceRows,
      };
    }
    return {
      answer: [
        `Data Quality Check (${daySpan} · ${ctx.astronaut.callsign})`,
        ``,
        `- Found ${issues.length} missing or low-quality reading(s): ${issues.slice(0, 6).join(', ')}.`,
        `- Rule: Missing readings are never filled in or assumed healthy, and multi-day streaks reset on gaps.`,
      ].join('\n'),
      basis,
      evidenceRows,
    };
  }

  // Earth comparison query
  if (q.includes('earth') || q.includes('cohort') || q.includes('compare')) {
    return {
      answer: [
        `Earth Reference Comparison (${ctx.astronaut.callsign} · ${daySpan})`,
        ``,
        `- Resting HR: ${hrAvg?.toFixed(1) ?? '—'} bpm 7d mean vs ${ctx.baselines.resting_hr.raw_median ?? '—'} bpm personal baseline (Earth median ${ctx.earthCohort.stats.resting_hr.median} bpm)`,
        `- HRV (RMSSD): ${hrvAvg?.toFixed(1) ?? '—'} ms 7d mean vs ${ctx.baselines.hrv_rmssd.raw_median ?? '—'} ms personal baseline (Earth median ${ctx.earthCohort.stats.hrv_rmssd.median} ms)`,
        `- Sleep Duration: ${sleepAvg?.toFixed(1) ?? '—'} h 7d mean vs ${ctx.baselines.sleep_duration.raw_median ?? '—'} h personal baseline (Earth median ${ctx.earthCohort.stats.sleep_duration.median} h)`,
        ``,
        `Note: Earth cohort (${ctx.earthCohort.name}) is for context only — personal in-flight baseline always drives alerts.`,
      ].join('\n'),
      basis,
      evidenceRows,
    };
  }

  if (q.includes('heart') || q.includes('hrv')) {
    const curHr = latest.metrics.resting_hr;
    const curHrv = latest.metrics.hrv_rmssd;
    return {
      answer: [
        `Cardiovascular & HRV Summary (${ctx.astronaut.callsign} · ${daySpan})`,
        ``,
        `- Resting HR: ${curHr.raw_value?.toFixed(1) ?? '—'} bpm today (${hrAvg?.toFixed(1) ?? '—'} bpm 7d avg vs ${ctx.baselines.resting_hr.raw_median ?? '—'} bpm baseline)`,
        `- HRV (RMSSD): ${curHrv.raw_value?.toFixed(1) ?? '—'} ms today (${hrvAvg?.toFixed(1) ?? '—'} ms 7d avg vs ${ctx.baselines.hrv_rmssd.raw_median ?? '—'} ms baseline)`,
        `- Note: HRV naturally fluctuates with sleep, workload, and sensor noise; it is not diagnostic on its own.`,
      ].join('\n'),
      basis,
      evidenceRows,
    };
  }

  if (q.includes('sleep') || q.includes('circadian')) {
    const curDur = latest.metrics.sleep_duration;
    const curTim = latest.metrics.sleep_timing;
    return {
      answer: [
        `Sleep & Circadian Summary (${ctx.astronaut.callsign} · ${daySpan})`,
        ``,
        `- Sleep Duration: ${curDur.raw_value?.toFixed(2) ?? '—'} h today (${sleepAvg?.toFixed(2) ?? '—'} h 7d avg vs ${ctx.baselines.sleep_duration.raw_median ?? '—'} h baseline)`,
        `- Timing Drift: ${curTim.raw_value !== null ? `${curTim.raw_value >= 0 ? '+' : ''}${curTim.raw_value.toFixed(0)}` : '—'} min today (${timingAvg !== null ? `${timingAvg >= 0 ? '+' : ''}${timingAvg.toFixed(0)}` : '—'} min 7d avg)`,
        `- Note: Actigraphy estimates sleep duration and timing; it does not classify clinical sleep stages.`,
      ].join('\n'),
      basis,
      evidenceRows,
    };
  }

  if (q.includes('temp') || q.includes('skin')) {
    const curTemp = latest.metrics.skin_temp_dev;
    return {
      answer: [
        `Peripheral Skin Temperature (${ctx.astronaut.callsign} · ${daySpan})`,
        ``,
        `- Latest Deviation: ${curTemp.raw_value !== null ? `${curTemp.raw_value >= 0 ? '+' : ''}${curTemp.raw_value.toFixed(2)}` : '—'} °C (${tempAvg !== null ? `${tempAvg >= 0 ? '+' : ''}${tempAvg.toFixed(2)}` : '—'} °C 7d avg)`,
        `- Reminder: Wrist skin temperature is a supplementary peripheral reading and is NOT equivalent to core body temperature or clinical fever.`,
      ].join('\n'),
      basis,
      evidenceRows,
    };
  }

  // Default: "What changed this week?" — concise astronaut-only highlights
  const shiftedMetrics = METRIC_IDS.filter(
    (m) => (maxConcern(m) ?? 0) >= 1.25 || (latest.metrics[m].concern_c ?? 0) >= 1.25
  );
  const recentAlerts = ctx.alerts.filter((a) => a.day_id >= (days[0]?.day_id ?? 1) && a.day_id <= latest.day_id);

  const statusNote =
    ctx.currentRisk.shown_tier === 'Escalate'
      ? 'Escalate — Medical officer review needed right away.'
      : ctx.currentRisk.shown_tier === 'Act'
      ? 'Act — Multi-day shift detected; follow recovery guidance.'
      : ctx.currentRisk.shown_tier === 'Watch'
      ? 'Watch — Mild early shift or data gap; keep observing.'
      : 'Nominal — All monitored vitals are steady within personal baseline.';

  const highlightLines: string[] = [];

  if (ctx.currentRisk.active_rules.length > 0) {
    for (const r of ctx.currentRisk.active_rules) {
      highlightLines.push(`- Alert (${r.rule_id}): ${r.message} (${r.streak}/${r.required_streak}d)`);
    }
  } else if (recentAlerts.length > 0) {
    highlightLines.push(
      `- Recent alert: Day ${recentAlerts[0].day_id} ${recentAlerts[0].rule_id} (${recentAlerts[0].tier}) — ${recentAlerts[0].observed_change}`
    );
  }

  for (const m of shiftedMetrics) {
    const spec = ENGINE_CONFIG.metrics[m];
    const sig = latest.metrics[m];
    const baseVal = ctx.baselines[m].raw_median;
    const diffStr =
      sig.raw_diff !== null
        ? `${sig.raw_diff >= 0 ? '+' : ''}${sig.raw_diff.toFixed(spec.precision)} ${spec.unit}`
        : 'shifted';
    highlightLines.push(
      `- ${spec.shortLabel}: ${sig.raw_value?.toFixed(spec.precision) ?? '—'} ${spec.unit} today (${diffStr} vs ${baseVal ?? 'N/A'} ${spec.unit} baseline)`
    );
  }

  if (
    ctx.multiSignalPattern.strengthLabel !== 'Normal' &&
    ctx.multiSignalPattern.strengthLabel !== 'Low' &&
    highlightLines.length === 0
  ) {
    highlightLines.push(`- Pattern: ${ctx.multiSignalPattern.title} — ${ctx.multiSignalPattern.explanation}`);
  }

  if (ctx.missingOrOutdatedCount > 0) {
    highlightLines.push(`- Data gap: ${ctx.missingOrOutdatedCount} missing/low-quality reading(s) in ${days.length}d (excluded from scoring)`);
  }

  const activeRule = ctx.currentRisk.active_rules[0];
  const focusStep = activeRule
    ? ENGINE_CONFIG.ruleMeta[activeRule.rule_id as keyof typeof ENGINE_CONFIG.ruleMeta]?.action ||
      'Follow rest/recovery guidance and consult the Crew Medical Officer.'
    : ctx.currentRisk.shown_tier === 'Watch'
    ? 'Keep monitoring over the next 24 hours; maintain sleep and hydration targets.'
    : 'Continue normal mission schedule and standard exercise countermeasures.';

  const lines: string[] = [
    `Key Highlights · ${ctx.astronaut.name} (${ctx.astronaut.callsign}) · Day ${ctx.astronaut.currentDay}`,
    ``,
    `Status`,
    `- ${statusNote}`,
  ];

  if (highlightLines.length > 0) {
    lines.push(``, `Important Changes`, ...highlightLines);
  } else {
    lines.push(
      `- ${ctx.astronaut.currentDay < 15 ? `Building your 14-day personal baseline (Day ${ctx.astronaut.currentDay}/14).` : `No alerts, elevated signals, or data gaps in the last ${days.length} days.`}`
    );
  }

  lines.push(``, `Focus`, `- ${focusStep}`);

  return {
    answer: lines.join('\n'),
    basis,
    evidenceRows,
  };
}
