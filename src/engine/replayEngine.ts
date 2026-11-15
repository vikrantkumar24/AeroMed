import { ENGINE_CONFIG } from './config.ts';
import type {
  AlertRecord,
  AstronautProfile,
  DailyEvaluation,
  MetricId,
  QualityConfidence,
  RiskCategory,
  SignalBaseline,
  TierLevel,
} from '../types/aeromed.ts';

export type ReplayPeriodPreset = 'full' | 'baseline' | 'monitoring' | 'custom';

export type ReplayEventKind =
  | 'baseline_formed'
  | 'first_deviation'
  | 'quality_change'
  | 'watch_activated'
  | 'act_activated'
  | 'e1_escalated'
  | 'e4_red_flag'
  | 'recovery';

export type ReplayRiskCategoryFilter =
  | 'all'
  | RiskCategory
  | 'Cross-signal'
  | 'Crew-level'
  | 'Manual Red Flag';

export interface ReplayEvent {
  id: string;
  day_id: number;
  date_label: string;
  kind: ReplayEventKind;
  title: string;
  detail: string;
  tier: TierLevel;
  signals: MetricId[];
  categories: string[];
  quality: QualityConfidence;
}

export interface ReplayAnalysisResult {
  startDay: number;
  endDay: number;
  events: ReplayEvent[];
  filteredEvents: ReplayEvent[];
  windowDaily: DailyEvaluation[];
  activeDayAlerts: AlertRecord[];
  periodSummary: {
    totalDays: number;
    baselineReadyCount: number;
    watchDays: number;
    actDays: number;
    escalateDays: number;
    reducedOrInsufficientDays: number;
  };
}

const METRIC_IDS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

const TIER_RANK: Record<TierLevel, number> = {
  None: 0,
  Watch: 1,
  Act: 2,
  Escalate: 3,
};

export const REPLAY_PERIOD_PRESETS: Array<{
  id: ReplayPeriodPreset;
  label: string;
  startDay: number;
  endDay: number;
}> = [
  { id: 'full', label: 'Full Mission (D1–D45)', startDay: 1, endDay: 45 },
  { id: 'baseline', label: 'Baseline Formation (D1–D14)', startDay: 1, endDay: 14 },
  { id: 'monitoring', label: 'Post-Baseline Monitoring (D15–D45)', startDay: 15, endDay: 45 },
];

function ruleCategoryForMetric(m: MetricId): RiskCategory {
  if (m === 'resting_hr' || m === 'hrv_rmssd') return 'Cardiovascular';
  if (m === 'sleep_duration' || m === 'sleep_timing') return 'Sleep and circadian';
  return 'Immune / possible illness';
}

export function extractMissionReplayEvents(opts: {
  profile: AstronautProfile;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  alerts: AlertRecord[];
  startDay: number;
  endDay: number;
  currentDay: number;
  signalFilter: MetricId | 'all';
  riskCategoryFilter: ReplayRiskCategoryFilter;
}): ReplayAnalysisResult {
  const {
    profile,
    dailyList,
    baselines,
    alerts,
    startDay,
    endDay,
    currentDay,
    signalFilter,
    riskCategoryFilter,
  } = opts;

  const clampedStart = Math.max(1, Math.min(startDay, endDay));
  const clampedEnd = Math.max(clampedStart, endDay);

  const fullOrdered = [...dailyList].sort((a, b) => a.day_id - b.day_id);
  const windowDaily = fullOrdered.filter(
    (d) => d.day_id >= clampedStart && d.day_id <= clampedEnd
  );

  const events: ReplayEvent[] = [];
  let baselineMilestoneEmitted = false;
  let firstDeviationEmitted = false;
  let prevTier: TierLevel = 'None';
  let prevQuality: QualityConfidence | null = null;
  let prevE1 = false;

  for (const d of fullOrdered) {
    // 1. Baseline formation completion (Day 14 -> Day 15 anchor freeze)
    if (d.day_id === 14 && !baselineMilestoneEmitted) {
      baselineMilestoneEmitted = true;
      const readyMetrics = METRIC_IDS.filter((m) => baselines[m]?.status === 'READY');
      const insuffMetrics = METRIC_IDS.filter(
        (m) => baselines[m]?.status === 'INSUFFICIENT_DATA' || baselines[m]?.status === 'SCALE_UNAVAILABLE'
      );
      events.push({
        id: `rep-base-${d.day_id}`,
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'baseline_formed',
        title:
          readyMetrics.length > 0
            ? `Personal Baseline Established (${readyMetrics.length}/5 READY)`
            : 'Personal Baseline Window Closed (Insufficient/Unavailable)',
        detail:
          insuffMetrics.length > 0
            ? `Frozen 14-day anchor for ${profile.callsign}. Ready: ${readyMetrics.map((m) => ENGINE_CONFIG.metrics[m].shortLabel).join(', ') || 'None'}. Excluded/Unavailable: ${insuffMetrics.map((m) => ENGINE_CONFIG.metrics[m].shortLabel).join(', ')}.`
            : `All 5 personal median/MAD anchors frozen from Days 1–14.`,
        tier: d.shown_tier,
        signals: METRIC_IDS,
        categories: ['Cross-signal'],
        quality: d.overall_confidence,
      });
    }

    // 2. First detected physiological deviation from baseline (>= 1.5 concern score on D15+)
    if (d.day_id >= 15 && !firstDeviationEmitted) {
      const shifted = METRIC_IDS.filter(
        (m) =>
          d.signals[m].quality.eligible &&
          d.signals[m].concern_c !== null &&
          (d.signals[m].concern_c as number) >= 1.5
      );
      if (shifted.length > 0) {
        firstDeviationEmitted = true;
        const cats = Array.from(new Set(shifted.map(ruleCategoryForMetric)));
        const details = shifted
          .map((m) => {
            const s = d.signals[m];
            const spec = ENGINE_CONFIG.metrics[m];
            return `${spec.shortLabel} ${s.raw_value?.toFixed(spec.precision)} ${spec.unit} (c=${s.concern_c?.toFixed(2)})`;
          })
          .join(', ');
        events.push({
          id: `rep-dev-${d.day_id}`,
          day_id: d.day_id,
          date_label: d.date_label,
          kind: 'first_deviation',
          title: `First Post-Baseline Deviation (${shifted.length} signal${shifted.length > 1 ? 's' : ''})`,
          detail: details,
          tier: d.shown_tier,
          signals: shifted,
          categories: cats,
          quality: d.overall_confidence,
        });
      }
    }

    // 3. Explicit E4 Red-Flag events present in alert records for this day
    const dayE4 = alerts.filter((a) => a.day_id === d.day_id && a.rule_id === 'E4');
    for (const e4 of dayE4) {
      events.push({
        id: `rep-e4-${e4.id}`,
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'e4_red_flag',
        title: 'Red-Flag E4 Triggered (Manual Escalation)',
        detail: e4.observed_change,
        tier: 'Escalate',
        signals: e4.triggering_signals,
        categories: ['Manual Red Flag'],
        quality: d.overall_confidence,
      });
    }

    // 4. Data-quality transitions (after Day 14, or drops below High confidence)
    if (
      d.day_id >= 15 &&
      prevQuality !== null &&
      d.overall_confidence !== prevQuality &&
      (d.overall_confidence !== 'High' || prevQuality === 'Insufficient')
    ) {
      const degradedSignals = METRIC_IDS.filter((m) => d.signals[m].quality.confidence !== 'High');
      events.push({
        id: `rep-qual-${d.day_id}`,
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'quality_change',
        title:
          d.overall_confidence === 'High'
            ? 'Data Quality Restored to High'
            : `Data Quality Changed: ${prevQuality} → ${d.overall_confidence} (${d.scored_signal_count}/5 scored)`,
        detail:
          d.data_quality_warning
            ? 'Fewer than 3/5 signals eligible — automated Act/E1 paused and tier capped at Watch.'
            : `Affected signal(s): ${degradedSignals.map((m) => ENGINE_CONFIG.metrics[m].shortLabel).join(', ') || 'None'}.`,
        tier: d.shown_tier,
        signals: degradedSignals,
        categories: Array.from(new Set(degradedSignals.map(ruleCategoryForMetric))),
        quality: d.overall_confidence,
      });
    }
    prevQuality = d.overall_confidence;

    // 5. E1 Escalate activation when documented 2-day Act condition is actually met
    const hasE1 = d.active_rules.some((r) => r.rule_id === 'E1');
    if (hasE1 && !prevE1) {
      const e1Rule = d.active_rules.find((r) => r.rule_id === 'E1')!;
      events.push({
        id: `rep-e1-${d.day_id}`,
        day_id: d.day_id,
        date_label: d.date_label,
        kind: 'e1_escalated',
        title: 'Escalate E1 Activated (Sustained Act ≥ 2 Days)',
        detail: e1Rule.message,
        tier: 'Escalate',
        signals: e1Rule.triggering_signals,
        categories: [e1Rule.category, ...e1Rule.triggering_signals.map(ruleCategoryForMetric)],
        quality: d.overall_confidence,
      });
    }
    prevE1 = hasE1;

    // 6. Tier transitions: Watch, Act, and Recovery (after 2 consecutive days below trigger)
    if (d.day_id >= 15) {
      if (TIER_RANK[d.shown_tier] > TIER_RANK[prevTier]) {
        const trigSignals = Array.from(
          new Set(d.active_rules.flatMap((r) => r.triggering_signals))
        );
        const cats = Array.from(new Set(d.active_rules.map((r) => r.category)));
        const ruleSummary = d.active_rules.map((r) => `${r.rule_id} (${r.message})`).join('; ');
        if (d.shown_tier === 'Watch') {
          events.push({
            id: `rep-watch-${d.day_id}`,
            day_id: d.day_id,
            date_label: d.date_label,
            kind: 'watch_activated',
            title: 'Watch Tier Activated',
            detail: ruleSummary || 'Fewer than 3/5 scored signals (data-quality Watch cap).',
            tier: 'Watch',
            signals: trigSignals,
            categories: cats.length > 0 ? cats : ['Cross-signal'],
            quality: d.overall_confidence,
          });
        } else if (d.shown_tier === 'Act') {
          events.push({
            id: `rep-act-${d.day_id}`,
            day_id: d.day_id,
            date_label: d.date_label,
            kind: 'act_activated',
            title: 'Act Tier Activated',
            detail: ruleSummary || 'Multi-day personal baseline shift across >=3 scored signals.',
            tier: 'Act',
            signals: trigSignals,
            categories: cats.length > 0 ? cats : ['Cross-signal'],
            quality: d.overall_confidence,
          });
        }
      } else if (TIER_RANK[d.shown_tier] < TIER_RANK[prevTier]) {
        events.push({
          id: `rep-rec-${d.day_id}`,
          day_id: d.day_id,
          date_label: d.date_label,
          kind: 'recovery',
          title: `Tier Dropped: ${prevTier} → ${d.shown_tier}`,
          detail: `Completed 2 consecutive days below prior ${prevTier} trigger (hysteresis satisfied).`,
          tier: d.shown_tier,
          signals: METRIC_IDS,
          categories: ['Cross-signal'],
          quality: d.overall_confidence,
        });
      }
      prevTier = d.shown_tier;
    }
  }

  // Filter events strictly to the selected start..end mission period & user signal/risk filters
  const filteredEvents = events.filter((evt) => {
    if (evt.day_id < clampedStart || evt.day_id > clampedEnd) return false;
    if (signalFilter !== 'all' && evt.signals.length > 0 && !evt.signals.includes(signalFilter)) {
      return false;
    }
    if (
      riskCategoryFilter !== 'all' &&
      evt.categories.length > 0 &&
      !evt.categories.includes(riskCategoryFilter)
    ) {
      return false;
    }
    return true;
  });

  const activeDayAlerts = alerts.filter((a) => {
    if (a.day_id !== currentDay) return false;
    if (
      signalFilter !== 'all' &&
      a.triggering_signals.length > 0 &&
      !a.triggering_signals.includes(signalFilter)
    ) {
      return false;
    }
    if (riskCategoryFilter !== 'all' && a.category !== riskCategoryFilter) {
      return false;
    }
    return true;
  });

  const baselineReadyCount = METRIC_IDS.filter((m) => baselines[m]?.status === 'READY').length;

  return {
    startDay: clampedStart,
    endDay: clampedEnd,
    events: events.filter((e) => e.day_id >= clampedStart && e.day_id <= clampedEnd),
    filteredEvents,
    windowDaily,
    activeDayAlerts,
    periodSummary: {
      totalDays: windowDaily.length,
      baselineReadyCount,
      watchDays: windowDaily.filter((d) => d.shown_tier === 'Watch').length,
      actDays: windowDaily.filter((d) => d.shown_tier === 'Act').length,
      escalateDays: windowDaily.filter((d) => d.shown_tier === 'Escalate').length,
      reducedOrInsufficientDays: windowDaily.filter((d) => d.overall_confidence !== 'High').length,
    },
  };
}
