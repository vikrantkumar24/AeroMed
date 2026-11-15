import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  HeartPulse,
  Moon,
  Printer,
  ShieldAlert,
  Bone,
  History,
} from 'lucide-react';
import type {
  AlertRecord,
  AstronautProfile,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  EarthMetricStats,
  ExerciseRecord,
  ImmuneRecord,
  InputMode,
  MetricId,
  QualityConfidence,
  RiskCategory,
  RuleId,
  RuleTriggerDetail,
  SignalBaseline,
  TierLevel,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import { analyzeMultiSignalPatterns } from '../engine/patternCorrelator';
import { QualityText, SourceModeText, TierIndicator } from './StatusHelpers';
import { TelemetryChart } from './charts/TelemetryChart';
import { SleepTimelineChart } from './charts/SleepTimelineChart';
import { JellySegmentedControl, MobileAccordion } from './HudMotion';
import {
  TWIN_CATEGORIES,
  type TwinCategoryId,
  type TwinMetricKey,
  type TwinTelemetrySnapshot,
} from '../three/twinModel';

export interface TwinCategoryDrilldownProps {
  categoryId: TwinCategoryId;
  onSelectCategory: (cat: TwinCategoryId) => void;
  onBackToOverview: () => void;
  profile: AstronautProfile;
  currentDay: number;
  onChangeDay: (day: number) => void;
  dailyList: DailyEvaluation[];
  currentEval?: DailyEvaluation;
  baselines: Record<MetricId, SignalBaseline>;
  earthStats: Record<MetricId, EarthMetricStats>;
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  alerts: AlertRecord[];
  snapshot: TwinTelemetrySnapshot;
  inputMode: InputMode;
  onSelectMetricOnTwin: (metric: TwinMetricKey) => void;
  onTriggerRedFlag?: () => void;
  onOpenPacket?: (alert: AlertRecord) => void;
  onViewCategoryHistory: (category: RiskCategory, primarySignal: MetricId | 'all') => void;
}

type TrendWindowDays = 7 | 14 | 28;

function categoryIcon(catId: TwinCategoryId) {
  switch (catId) {
    case 'cardiovascular':
      return <HeartPulse className="w-4 h-4 text-sky-300" />;
    case 'sleep':
      return <Moon className="w-4 h-4 text-indigo-300" />;
    case 'bone':
      return <Bone className="w-4 h-4 text-emerald-300" />;
    case 'immune':
      return <ShieldAlert className="w-4 h-4 text-amber-300" />;
  }
}

function defaultChartMetricForCategory(catId: TwinCategoryId): MetricId {
  if (catId === 'cardiovascular') return 'resting_hr';
  if (catId === 'sleep') return 'sleep_duration';
  if (catId === 'bone') return 'hrv_rmssd';
  return 'hrv_rmssd';
}

function chartMetricOptionsForCategory(catId: TwinCategoryId): Array<{ id: MetricId; label: string }> {
  if (catId === 'cardiovascular') {
    return [
      { id: 'resting_hr', label: 'Resting HR (bpm)' },
      { id: 'hrv_rmssd', label: 'HRV RMSSD (ms)' },
      { id: 'sleep_duration', label: 'Sleep Context (h)' },
    ];
  }
  if (catId === 'sleep') {
    return [
      { id: 'sleep_duration', label: 'Sleep Duration (h)' },
      { id: 'sleep_timing', label: 'Sleep Timing (min)' },
      { id: 'hrv_rmssd', label: 'HRV Context (ms)' },
    ];
  }
  if (catId === 'bone') {
    return [
      { id: 'hrv_rmssd', label: 'HRV Recovery (ms)' },
      { id: 'resting_hr', label: 'Resting HR (bpm)' },
      { id: 'sleep_duration', label: 'Sleep Recovery (h)' },
    ];
  }
  return [
    { id: 'hrv_rmssd', label: 'HRV RMSSD (ms)' },
    { id: 'resting_hr', label: 'Resting HR (bpm)' },
    { id: 'sleep_duration', label: 'Sleep Duration (h)' },
    { id: 'skin_temp_dev', label: 'Skin Temp Suppl. (°C)' },
  ];
}

function computeRolling28Mean(
  dailyList: DailyEvaluation[],
  currentDay: number,
  metricId: MetricId
): { mean: number | null; count: number } {
  const slice = dailyList.filter((d) => d.day_id <= currentDay && d.day_id > Math.max(0, currentDay - 28));
  const vals = slice
    .map((d) => d.signals[metricId])
    .filter((s) => s && s.quality.eligible && s.raw_value !== null && Number.isFinite(s.raw_value))
    .map((s) => s.raw_value as number);
  if (vals.length === 0) return { mean: null, count: 0 };
  return {
    mean: vals.reduce((a, b) => a + b, 0) / vals.length,
    count: vals.length,
  };
}

function countConsecutiveElevated(
  dailyList: DailyEvaluation[],
  currentDay: number,
  metricId: MetricId
): number {
  const upTo = dailyList.filter((d) => d.day_id <= currentDay).sort((a, b) => b.day_id - a.day_id);
  let streak = 0;
  for (const d of upTo) {
    const c = d.signals[metricId]?.concern_c;
    if (c !== null && c !== undefined && c >= 1.5) streak += 1;
    else break;
  }
  return streak;
}

function formatModeBadge(mode: InputMode): { label: string; cls: string } {
  if (mode === 'LIVE_SIMULATION') {
    return { label: 'SIMULATED LIVE', cls: 'border-sky-400/40 bg-sky-500/12 text-sky-200' };
  }
  return { label: 'DEVICE MODE', cls: 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200' };
}

const TIER_RANK: Record<TierLevel, number> = {
  None: 0,
  Watch: 1,
  Act: 2,
  Escalate: 3,
};

const PLAIN_SIGNAL_NAME: Record<MetricId, string> = {
  resting_hr: 'Resting HR',
  hrv_rmssd: 'HRV',
  sleep_duration: 'Sleep duration',
  sleep_timing: 'Sleep timing',
  skin_temp_dev: 'skin temperature',
};

function ruleMatchesBodyArea(
  rule: RuleTriggerDetail,
  categoryId: TwinCategoryId,
  actRulesToday: RuleTriggerDetail[]
): boolean {
  const categoryMeta = TWIN_CATEGORIES.find((c) => c.id === categoryId);
  if (!categoryMeta) return false;

  if (rule.category === categoryMeta.riskCategory) {
    return true;
  }

  if (rule.rule_id === 'E1') {
    return actRulesToday.some((actRule) => ruleMatchesBodyArea(actRule, categoryId, []));
  }

  if (rule.rule_id === 'R1' || rule.rule_id === 'R1b') {
    const sigs = rule.triggering_signals;
    if (categoryId === 'cardiovascular') {
      return sigs.includes('resting_hr') || sigs.includes('hrv_rmssd');
    }
    if (categoryId === 'sleep') {
      return sigs.includes('sleep_duration') || sigs.includes('sleep_timing');
    }
    if (categoryId === 'immune') {
      return sigs.includes('skin_temp_dev');
    }
  }

  return false;
}

function cleanPlainEnglishText(text: string): string {
  return text
    .replace(/\s*\((?:PROPOSED|NASA[^)]*|CMO)\)/gi, '')
    .replace(/\s*\/\s*Crew Medical Officer/gi, ' or crew medical officer')
    .replace(/\bCMO\b/g, 'crew medical officer')
    .replace(/\bHR\/HRV\/sleep\/temperature\b/gi, 'resting HR, HRV, sleep and temperature')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function formatRuleActionBullets(ruleId: RuleId): string[] {
  const meta = ENGINE_CONFIG.ruleMeta[ruleId];
  if (!meta) return [];

  if (ruleId === 'E1') {
    const cleaned = cleanPlainEnglishText(meta.action).replace(/\.$/, '');
    return [
      'Contact the crew medical officer / ground now.',
      cleaned ? `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}.` : 'Send the escalation packet to ground medical support.',
    ].slice(0, 3);
  }

  if (ruleId === 'E4') {
    const cleanedAction = cleanPlainEnglishText(meta.action);
    const sentences = cleanedAction
      .split(/\.\s+/)
      .map((s) => s.replace(/\.$/, '').trim())
      .filter(Boolean);
    const bullets = [
      'Contact the crew medical officer / ground now.',
      ...sentences.map((s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`),
    ];
    return bullets.slice(0, 3);
  }

  const cleaned = cleanPlainEnglishText(meta.action);
  // Split into plain-English short bullets using ';' first, then sentence/clause splits if still 1 long sentence
  let parts = cleaned
    .split(/;\s+|\.\s+/)
    .map((p) => p.replace(/\.$/, '').trim())
    .filter(Boolean);

  if (parts.length === 1) {
    const colonSplit = parts[0].split(/:\s+/);
    if (colonSplit.length === 2) {
      const [prefix, rest] = colonSplit;
      const items = rest
        .split(/,\s+(?:and\s+)?|\s+and\s+/i)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length >= 2) {
        parts = [
          `${prefix}, ${items[0]}`,
          ...items.slice(1),
        ];
      }
    } else {
      const commaParts = parts[0]
        .split(/,\s+(?:and\s+)?/i)
        .map((s) => s.trim())
        .filter(Boolean);
      if (commaParts.length >= 2 && commaParts.length <= 3) {
        parts = commaParts;
      }
    }
  }

  return parts
    .slice(0, 3)
    .map((p) => {
      const clean = p.replace(/^and\s+/i, '').trim();
      return `${clean.charAt(0).toUpperCase()}${clean.slice(1)}.`;
    });
}

function formatSignalList(signals: MetricId[]): string {
  const names = signals.map((s, idx) => {
    const label = PLAIN_SIGNAL_NAME[s] || s;
    if (idx === 0 && label === 'skin temperature') return 'Skin temperature';
    return label;
  });
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function formatRuleWhyLine(
  rule: RuleTriggerDetail,
  actRulesToday: RuleTriggerDetail[],
  e4Alert?: AlertRecord
): string {
  if (rule.rule_id === 'E4') {
    const obs = e4Alert?.observed_change?.trim();
    if (obs && obs.startsWith('Reported red-flag symptoms:')) {
      return obs;
    }
    return 'Emergency red-flag symptoms reported today.';
  }

  const sigList = formatSignalList(rule.triggering_signals);
  let daysCount = rule.streak;
  if (rule.rule_id === 'E1' && actRulesToday.length > 0) {
    daysCount = Math.max(...actRulesToday.map((r) => r.streak), rule.streak);
  }

  if (sigList) {
    return `${sigList} outside your normal for ${daysCount} ${daysCount === 1 ? 'day' : 'days'}.`;
  }
  return `Readings outside your normal for ${daysCount} ${daysCount === 1 ? 'day' : 'days'}.`;
}

function tierBadgeStyle(tier: TierLevel): string {
  switch (tier) {
    case 'Escalate':
      return 'bg-red-500/15 border-red-400/50 text-red-200';
    case 'Act':
      return 'bg-orange-500/15 border-orange-400/50 text-orange-200';
    case 'Watch':
      return 'bg-amber-500/15 border-amber-400/50 text-amber-200';
    default:
      return 'bg-slate-800/85 border-slate-600/60 text-slate-300';
  }
}

export const TwinCategoryDrilldown: React.FC<TwinCategoryDrilldownProps> = ({
  categoryId,
  onSelectCategory,
  onBackToOverview,
  profile,
  currentDay,
  onChangeDay,
  dailyList,
  currentEval,
  baselines,
  earthStats,
  exercise,
  bone,
  immune,
  alerts,
  snapshot,
  inputMode,
  onSelectMetricOnTwin,
  onOpenPacket,
  onViewCategoryHistory,
}) => {
  const categoryMeta = TWIN_CATEGORIES.find((c) => c.id === categoryId) || TWIN_CATEGORIES[0];
  const [trendWindow, setTrendWindow] = useState<TrendWindowDays>(14);
  const [chartMetric, setChartMetric] = useState<MetricId>(() => defaultChartMetricForCategory(categoryId));
  const [showRolling28d, setShowRolling28d] = useState<boolean>(true);
  const [inspectedDay, setInspectedDay] = useState<number>(currentDay);
  const [reportText, setReportText] = useState<string | null>(null);

  useEffect(() => {
    setChartMetric(defaultChartMetricForCategory(categoryId));
    setReportText(null);
  }, [categoryId]);

  useEffect(() => {
    setInspectedDay(currentDay);
  }, [currentDay]);

  const upToCurrent = useMemo(
    () => dailyList.filter((d) => d.day_id <= currentDay),
    [dailyList, currentDay]
  );

  const windowDaily = useMemo(
    () => upToCurrent.slice(-trendWindow),
    [upToCurrent, trendWindow]
  );

  const windowExercise = useMemo(
    () =>
      exercise
        .filter((e) => e.day_id <= currentDay && e.day_id >= Math.max(1, currentDay - trendWindow + 1))
        .sort((a, b) => a.day_id - b.day_id),
    [exercise, currentDay, trendWindow]
  );

  const multiSignal = useMemo(
    () =>
      analyzeMultiSignalPatterns({
        profile,
        currentDay,
        dailyList,
        baselines,
        exercise,
        windowDays: Math.min(14, trendWindow),
      }),
    [profile, currentDay, dailyList, baselines, exercise, trendWindow]
  );

  // Quality & missing days audit for active chartMetric in selected window
  const qualityAudit = useMemo(() => {
    const total = windowDaily.length;
    let high = 0;
    let reduced = 0;
    let missing = 0;
    for (const d of windowDaily) {
      const sig = d.signals[chartMetric];
      if (!sig || !sig.quality.eligible || sig.raw_value === null) {
        missing += 1;
      } else if (sig.quality.confidence === 'High') {
        high += 1;
      } else if (sig.quality.confidence === 'Reduced') {
        reduced += 1;
      } else {
        missing += 1;
      }
    }
    const sleepMissing = windowDaily.filter(
      (d) => !d.signals.sleep_duration?.quality.eligible || d.signals.sleep_duration?.raw_value === null
    ).length;
    return { total, high, reduced, missing, sleepMissing };
  }, [windowDaily, chartMetric]);

  const inspectedEval = useMemo(
    () => dailyList.find((d) => d.day_id === inspectedDay) || currentEval,
    [dailyList, inspectedDay, currentEval]
  );
  const inspectedSig = inspectedEval?.signals[chartMetric];
  const inspectedEx = useMemo(
    () => exercise.find((e) => e.day_id === inspectedDay),
    [exercise, inspectedDay]
  );

  const categoryAlerts = useMemo(
    () =>
      alerts
        .filter(
          (a) =>
            a.day_id <= currentDay &&
            (a.category === categoryMeta.riskCategory || a.rule_id === 'E4' || a.rule_id === 'E1')
        )
        .sort((a, b) => b.day_id - a.day_id),
    [alerts, currentDay, categoryMeta.riskCategory]
  );

  const e4Alert = useMemo(
    () => alerts.find((a) => a.rule_id === 'E4' || a.is_red_flag),
    [alerts]
  );

  const activeRulesToday = useMemo(
    () => currentEval?.active_rules ?? [],
    [currentEval]
  );

  const actRulesToday = useMemo(
    () => activeRulesToday.filter((r) => r.tier === 'Act'),
    [activeRulesToday]
  );

  const hasAnyAlertToday = useMemo(
    () => Boolean(e4Alert) || activeRulesToday.length > 0,
    [e4Alert, activeRulesToday]
  );

  const activeRuleForArea: RuleTriggerDetail | null = useMemo(() => {
    if (e4Alert) {
      return {
        rule_id: 'E4',
        tier: 'Escalate',
        category: 'Manual Red Flag',
        message: ENGINE_CONFIG.ruleMeta.E4.message,
        streak: 1,
        required_streak: 1,
        triggering_signals: [],
        concern_scores: {},
      };
    }
    if (activeRulesToday.length === 0) return null;

    const highestTierRank = Math.max(...activeRulesToday.map((r) => TIER_RANK[r.tier]));
    const highestTierRules = activeRulesToday.filter((r) => TIER_RANK[r.tier] === highestTierRank);
    const matching = highestTierRules.filter((r) =>
      ruleMatchesBodyArea(r, categoryId, actRulesToday)
    );
    if (matching.length === 0) return null;

    return matching[0];
  }, [e4Alert, activeRulesToday, actRulesToday, categoryId]);

  const categoryTier: TierLevel = activeRuleForArea ? activeRuleForArea.tier : 'None';

  const actionsForCategory = useMemo(
    () => ENGINE_CONFIG.actionLibrary.filter((item) => item.category === categoryMeta.riskCategory),
    [categoryMeta.riskCategory]
  );

  const currentActions = useMemo(
    () => actionsForCategory.filter((item) => item.tier === categoryTier),
    [actionsForCategory, categoryTier]
  );

  const actionBullets = useMemo(
    () => (activeRuleForArea ? formatRuleActionBullets(activeRuleForArea.rule_id) : []),
    [activeRuleForArea]
  );

  const actionWhyLine = useMemo(
    () => (activeRuleForArea ? formatRuleWhyLine(activeRuleForArea, actRulesToday, e4Alert) : ''),
    [activeRuleForArea, actRulesToday, e4Alert]
  );

  const escalateAlertForPacket: AlertRecord | undefined = useMemo(() => {
    if (categoryTier !== 'Escalate' || !activeRuleForArea) return undefined;
    if (e4Alert) return e4Alert;

    const existing = alerts.find(
      (a) => a.day_id === currentDay && a.rule_id === activeRuleForArea.rule_id
    );
    if (existing) return existing;

    return {
      id: `${profile.id}-d${currentDay}-${activeRuleForArea.rule_id}`,
      astronaut_id: profile.id,
      day_id: currentDay,
      detected_at: new Date().toISOString(),
      rule_id: activeRuleForArea.rule_id,
      tier: 'Escalate',
      title: `${activeRuleForArea.rule_id} · ${ENGINE_CONFIG.ruleMeta[activeRuleForArea.rule_id].message}`,
      category: activeRuleForArea.category,
      observed_change: actionWhyLine,
      comparison_baseline: 'Personal 14-day baseline',
      reason_for_flagging: `Rule ${activeRuleForArea.rule_id} active on Day ${currentDay}.`,
      data_quality: currentEval?.overall_confidence || 'High',
      suggested_next_step: ENGINE_CONFIG.ruleMeta[activeRuleForArea.rule_id].action,
      review_status: 'Unacknowledged',
      reviewer_note: '',
      triggering_signals: activeRuleForArea.triggering_signals,
      scores_snapshot: activeRuleForArea.concern_scores,
    };
  }, [
    categoryTier,
    activeRuleForArea,
    e4Alert,
    alerts,
    currentDay,
    profile.id,
    actionWhyLine,
    currentEval,
  ]);

  // Rolling 28-day mean for chartMetric (explicitly separate from frozen D1-14 baseline)
  const rolling28 = useMemo(
    () => computeRolling28Mean(dailyList, currentDay, chartMetric),
    [dailyList, currentDay, chartMetric]
  );

  // Grounded "What the data suggests" synthesis
  const dataSuggestion = useMemo(() => {
    const hrSig = currentEval?.signals.resting_hr;
    const hrvSig = currentEval?.signals.hrv_rmssd;
    const sdSig = currentEval?.signals.sleep_duration;
    const stSig = currentEval?.signals.sleep_timing;
    const tempSig = currentEval?.signals.skin_temp_dev;
    const exToday = exercise.find((e) => e.day_id === currentDay);

    if (categoryId === 'cardiovascular') {
      const hrValid = hrSig?.quality.eligible && hrSig?.raw_value !== null;
      const hrvValid = hrvSig?.quality.eligible && hrvSig?.raw_value !== null;
      if (!hrValid && !hrvValid) {
        return {
          headline: 'Insufficient cardiovascular telemetry on Day ' + currentDay,
          bullets: [
            'Both Resting Heart Rate and HRV (RMSSD) are missing or failed quality checks on the selected day.',
            'No baseline comparison or trend inference is generated without valid measurements.',
          ],
          caution: 'Non-diagnostic trend monitor: wearable PPG/ECG metrics cannot diagnose cardiac arrhythmias or pathology.',
        };
      }
      const hrStreak = countConsecutiveElevated(dailyList, currentDay, 'resting_hr');
      const hrvStreak = countConsecutiveElevated(dailyList, currentDay, 'hrv_rmssd');
      const bullets: string[] = [];
      if (hrValid) {
        const hrBase = baselines.resting_hr?.raw_median_display;
        const diffTxt =
          hrSig!.raw_diff !== null
            ? `${hrSig!.raw_diff >= 0 ? '+' : ''}${hrSig!.raw_diff.toFixed(1)} bpm vs. ${hrBase !== null && hrBase !== undefined ? `${hrBase.toFixed(1)} bpm` : 'D1–14'} baseline`
            : 'baseline still collecting';
        bullets.push(
          `Resting HR is ${hrSig!.raw_value!.toFixed(1)} bpm (${diffTxt})${hrStreak >= 2 ? ` — persistent shift over ${hrStreak} consecutive days.` : '.'}`
        );
      } else {
        bullets.push('Resting HR is unavailable today (quality check insufficient).');
      }
      if (hrvValid) {
        const hrvBase = baselines.hrv_rmssd?.raw_median_display;
        const diffTxt =
          hrvSig!.raw_diff !== null
            ? `${hrvSig!.raw_diff >= 0 ? '+' : ''}${hrvSig!.raw_diff.toFixed(1)} ms vs. ${hrvBase !== null && hrvBase !== undefined ? `${hrvBase.toFixed(1)} ms` : 'D1–14'} baseline`
            : 'baseline still collecting';
        bullets.push(
          `HRV (RMSSD) is ${hrvSig!.raw_value!.toFixed(1)} ms (${diffTxt})${hrvStreak >= 2 ? ` — sustained shift for ${hrvStreak} days.` : '.'}`
        );
      } else {
        bullets.push('HRV (RMSSD) is unavailable today (artifact/NN-interval gate not met).');
      }
      if (sdSig?.quality.eligible && sdSig.raw_value !== null) {
        const sdBase = baselines.sleep_duration?.raw_median_display;
        bullets.push(
          `Sleep context: ${sdSig.raw_value.toFixed(2)} h recorded${sdSig.raw_diff !== null ? ` (${sdSig.raw_diff >= 0 ? '+' : ''}${sdSig.raw_diff.toFixed(2)} h vs. ${sdBase !== null && sdBase !== undefined ? `${sdBase.toFixed(2)} h ` : ''}baseline)` : ''}.`
        );
      }
      if (exToday) {
        bullets.push(
          `Activity context: ${exToday.aerobic_min + exToday.resistance_min} min (${exToday.equipment}, ${exToday.adherence_status}).`
        );
      }
      return {
        headline:
          hrStreak >= 2 || hrvStreak >= 2
            ? 'Multi-day autonomic / cardiovascular drift observed relative to personal baseline'
            : (hrSig?.concern_c ?? 0) >= 1.5 || (hrvSig?.concern_c ?? 0) >= 1.5
            ? 'Single-day cardiovascular metric shift — verify persistence over next mission cycle'
            : 'Cardiovascular metrics remain broadly consistent with personal baseline',
        bullets,
        caution: 'Visual orientation and trend monitoring only — not clinical cardiac imaging or diagnostic ECG.',
      };
    }

    if (categoryId === 'sleep') {
      const sdValid = sdSig?.quality.eligible && sdSig?.raw_value !== null;
      const stValid = stSig?.quality.eligible && stSig?.raw_value !== null;
      if (!sdValid && !stValid) {
        return {
          headline: 'Insufficient sleep telemetry for Day ' + currentDay,
          bullets: [
            `Sleep actigraphy missing or excluded on Day ${currentDay}. ${qualityAudit.sleepMissing} missing night(s) in the ${trendWindow}-day window.`,
            'Wait for valid nocturnal sleep onset/offset coverage before adjusting circadian guidance.',
          ],
          caution: 'Wearable actigraphy estimates sleep window and onset consistency; it does not provide clinical polysomnography.',
        };
      }
      const sdStreak = countConsecutiveElevated(dailyList, currentDay, 'sleep_duration');
      const stStreak = countConsecutiveElevated(dailyList, currentDay, 'sleep_timing');
      const bullets: string[] = [];
      if (sdValid) {
        const sdBase = baselines.sleep_duration?.raw_median_display;
        bullets.push(
          `Sleep duration: ${sdSig!.raw_value!.toFixed(2)} h vs. ${profile.plannedSleepHours.toFixed(1)} h target${sdSig!.raw_diff !== null ? ` (${sdSig!.raw_diff >= 0 ? '+' : ''}${sdSig!.raw_diff.toFixed(2)} h vs. ${sdBase !== null && sdBase !== undefined ? `${sdBase.toFixed(2)} h ` : ''}personal baseline)` : ''}.`
        );
      }
      if (stValid) {
        bullets.push(
          `Circular sleep timing residual: ${stSig!.raw_value! >= 0 ? '+' : ''}${stSig!.raw_value!.toFixed(0)} min relative to ${profile.plannedSleepStartUtc} UTC schedule.`
        );
      }
      bullets.push(
        `Missing sleep nights in current ${trendWindow}d window: ${qualityAudit.sleepMissing}/${windowDaily.length}.`
      );
      if (hrvSig?.quality.eligible && hrvSig.raw_value !== null) {
        const hrvBase = baselines.hrv_rmssd?.raw_median_display;
        bullets.push(
          `Autonomic context: HRV ${hrvSig.raw_value.toFixed(1)} ms${hrvSig.raw_diff !== null ? ` (${hrvSig.raw_diff >= 0 ? '+' : ''}${hrvSig.raw_diff.toFixed(1)} ms vs. ${hrvBase !== null && hrvBase !== undefined ? `${hrvBase.toFixed(1)} ms ` : ''}baseline)` : ''}.`
        );
      }
      return {
        headline:
          sdStreak >= 2 || stStreak >= 2
            ? 'Repeated sleep duration or circadian timing drift relative to schedule'
            : (sdSig?.concern_c ?? 0) >= 1.5 || (stSig?.concern_c ?? 0) >= 1.5
            ? 'Transient sleep window shift detected on Day ' + currentDay
            : 'Sleep duration and circadian timing align closely with mission baseline',
        bullets,
        caution: 'Stage confidence reflects actigraphy quality gating, not laboratory EEG sleep staging.',
      };
    }

    if (categoryId === 'bone') {
      const completed = windowExercise.filter((e) => e.adherence_status === 'Completed').length;
      const missed = windowExercise.filter((e) => e.adherence_status === 'Missed').length;
      const avgRes =
        windowExercise.length > 0
          ? windowExercise.reduce((s, e) => s + e.resistance_min, 0) / windowExercise.length
          : null;
      const avgAer =
        windowExercise.length > 0
          ? windowExercise.reduce((s, e) => s + e.aerobic_min, 0) / windowExercise.length
          : null;
      const recentBone = bone.filter((b) => b.day_id <= currentDay).slice(-1)[0];
      const bullets: string[] = [];
      if (windowExercise.length === 0) {
        bullets.push('No exercise countermeasure sessions logged in the selected window.');
      } else {
        bullets.push(
          `Countermeasure adherence (${trendWindow}d window): ${completed}/${windowExercise.length} completed, ${missed} missed.`
        );
        bullets.push(
          `Mean session load: ${avgRes !== null ? avgRes.toFixed(0) : '—'} min resistance (ARED) · ${avgAer !== null ? avgAer.toFixed(0) : '—'} min aerobic (CEVIS/T2).`
        );
      }
      if (recentBone) {
        bullets.push(
          `Latest manual musculoskeletal log (D${recentBone.day_id}): ${recentBone.region} discomfort ${recentBone.discomfort_score}/10 (${recentBone.mobility_status}).`
        );
      } else {
        bullets.push('No manual joint/muscle discomfort logs recorded up to Day ' + currentDay + '.');
      }
      return {
        headline:
          missed >= 2
            ? 'Reduced countermeasure adherence — review ARED / aerobic scheduling'
            : windowExercise.length === 0
            ? 'Insufficient activity logs to evaluate countermeasure adherence'
            : 'Exercise countermeasure adherence is tracked within schedule',
        bullets,
        caution:
          'CRITICAL BOUNDARY: Wearable activity and ARED logs cannot measure bone mineral density (BMD), muscle mass, or strength in-flight (DEXA is ground/post-flight only).',
      };
    }

    // Immune / possible illness
    const bullets: string[] = [multiSignal.detectedPattern.explanation];
    if (tempSig?.quality.eligible && tempSig.raw_value !== null) {
      bullets.push(
        `Peripheral wrist skin temperature deviation (supplementary): ${tempSig.raw_value >= 0 ? '+' : ''}${tempSig.raw_value.toFixed(2)} °C (not core body temperature or clinical fever).`
      );
    } else {
      bullets.push('Supplementary peripheral skin temperature is unavailable or excluded on Day ' + currentDay + '.');
    }
    const recentImm = immune.filter((i) => i.day_id <= currentDay).slice(-1)[0];
    if (recentImm) {
      bullets.push(
        `Latest manual symptom/lab entry (D${recentImm.day_id}): ${recentImm.severity}${recentImm.symptoms.length ? ` — ${recentImm.symptoms.join(', ')}` : ''}.`
      );
    } else {
      bullets.push('No manual illness symptom or lab entry logged up to Day ' + currentDay + '.');
    }
    return {
      headline: multiSignal.detectedPattern.title,
      bullets,
      caution:
        'Nonspecific physiological changes cannot confirm immune status or diagnose infection. No unvalidated composite "immune score" is generated.',
    };
  }, [
    categoryId,
    currentDay,
    currentEval,
    dailyList,
    exercise,
    bone,
    immune,
    profile,
    qualityAudit.sleepMissing,
    trendWindow,
    windowDaily.length,
    windowExercise,
    multiSignal,
  ]);

  // Generate actual report from stored data
  const handleGenerateReport = () => {
    const modeInfo = formatModeBadge(inputMode);
    const lines: string[] = [
      `AEROMED — ${categoryMeta.label.toUpperCase()} HEALTH REPORT`,
      `Generated: ${new Date().toISOString()}`,
      `Astronaut: ${profile.name} (${profile.callsign}) | ID: ${profile.id}`,
      `Mission: ${profile.missionId} (${profile.missionName}) | Day ${currentDay} (${currentEval?.date_label || 'N/A'})`,
      `Operating Mode: ${modeInfo.label}`,
      `Category Risk Tier: ${categoryTier}`,
      `------------------------------------------------------------`,
      `1. PERSONAL BASELINE & CURRENT READINGS (Day ${currentDay})`,
    ];

    const relevantMetrics = chartMetricOptionsForCategory(categoryId).map((m) => m.id);
    for (const m of relevantMetrics) {
      const spec = ENGINE_CONFIG.metrics[m];
      const sig = currentEval?.signals[m];
      const base = baselines[m];
      const r28 = computeRolling28Mean(dailyList, currentDay, m);
      const valStr =
        sig?.raw_value !== null && sig?.raw_value !== undefined
          ? `${sig.raw_value.toFixed(spec.precision)} ${spec.unit}`
          : 'UNAVAILABLE';
      const baseStr =
        base?.raw_median_display !== null && base?.raw_median_display !== undefined
          ? `${base.raw_median_display.toFixed(spec.precision)} ${spec.unit} (${base.status})`
          : `${base?.status || 'COLLECTING'}`;
      const r28Str =
        r28.mean !== null ? `${r28.mean.toFixed(spec.precision)} ${spec.unit} (${r28.count}d)` : 'Insufficient';
      lines.push(
        `  - ${spec.label}: Current=${valStr} | Personal Base=${baseStr} | 28d Rolling=${r28Str} | Quality=${sig?.quality.confidence || 'Insufficient'}`
      );
    }

    if (categoryId === 'bone') {
      lines.push(
        `  - Exercise Logs (${trendWindow}d window): ${windowExercise.filter((e) => e.adherence_status === 'Completed').length}/${windowExercise.length} completed`,
        `  - Bone Mineral Density (DEXA): NOT MEASURED IN-FLIGHT`
      );
    }

    lines.push(
      `------------------------------------------------------------`,
      `2. DATA INTERPRETATION (${trendWindow}-Day Window)`,
      `  Headline: ${dataSuggestion.headline}`
    );
    dataSuggestion.bullets.forEach((b) => lines.push(`  * ${b}`));
    lines.push(`  Boundary: ${dataSuggestion.caution}`);

    lines.push(
      `------------------------------------------------------------`,
      `3. DATA QUALITY & CONFIDENCE`,
      `  Selected Signal (${ENGINE_CONFIG.metrics[chartMetric].shortLabel}): High=${qualityAudit.high}d, Reduced=${qualityAudit.reduced}d, Missing/Excluded=${qualityAudit.missing}d (out of ${qualityAudit.total}d)`,
      `  Day ${currentDay} Scored Core Signals: ${currentEval?.scored_signal_count ?? 0}/5`
    );

    lines.push(
      `------------------------------------------------------------`,
      `4. CATEGORY ALERTS UP TO DAY ${currentDay}`
    );
    if (categoryAlerts.length === 0) {
      lines.push(`  No category-specific alerts recorded through Day ${currentDay}.`);
    } else {
      categoryAlerts.slice(0, 6).forEach((al) => {
        lines.push(`  - D${al.day_id} [${al.tier}/${al.rule_id}] ${al.title}: ${al.observed_change}`);
      });
    }

    lines.push(
      `------------------------------------------------------------`,
      `5. WHAT TO DO NOW`,
      ...(activeRuleForArea
        ? [
            `  - [${activeRuleForArea.tier} · ${activeRuleForArea.rule_id}] ${actionBullets.join(' ')}`,
            `  - Why: ${actionWhyLine}`,
          ]
        : [
            hasAnyAlertToday
              ? '  - Nothing to do for this area today.'
              : '  - All signals within your normal. No action needed.',
          ]),
      `------------------------------------------------------------`,
      `NOTE: Research trend-monitoring prototype only; not a certified medical device and does not diagnose disease.`
    );

    setReportText(lines.join('\n'));
  };

  const handleDownloadReport = () => {
    if (!reportText) return;
    const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeromed-${profile.id}-${categoryId}-day${currentDay}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const modeBadge = formatModeBadge(inputMode);
  const chartOptions = chartMetricOptionsForCategory(categoryId);

  // Build SVG ECG-like rhythm strip path synced cleanly to actual resting_hr (for Cardiovascular visual orientation)
  const hrVal =
    currentEval?.signals.resting_hr?.quality.eligible &&
    currentEval.signals.resting_hr.raw_value !== null
      ? currentEval.signals.resting_hr.raw_value
      : null;

  const rhythmBeatCount = hrVal ? Math.max(2, Math.min(6, Math.round(hrVal / 24))) : 0;
  const rhythmPath = useMemo(() => {
    if (rhythmBeatCount === 0) return '';
    const totalW = 360;
    const step = totalW / rhythmBeatCount;
    let d = 'M 0 22';
    for (let i = 0; i < rhythmBeatCount; i++) {
      const x0 = i * step;
      d += ` L ${(x0 + step * 0.25).toFixed(1)} 22`;
      d += ` L ${(x0 + step * 0.34).toFixed(1)} 18`;
      d += ` L ${(x0 + step * 0.4).toFixed(1)} 25`;
      d += ` L ${(x0 + step * 0.45).toFixed(1)} 4`;
      d += ` L ${(x0 + step * 0.51).toFixed(1)} 36`;
      d += ` L ${(x0 + step * 0.57).toFixed(1)} 22`;
      d += ` L ${(x0 + step * 0.72).toFixed(1)} 17`;
      d += ` L ${(x0 + step * 0.82).toFixed(1)} 22`;
    }
    d += ` L ${totalW} 22`;
    return d;
  }, [rhythmBeatCount]);

  // Helper to render a standardized measurement card
  const renderMetricTile = (params: {
    title: string;
    value: string;
    unit?: string;
    baselineText: string;
    deltaText: string;
    confidence: QualityConfidence;
    timestamp?: string;
    sourceMode?: DailyEvaluation['signals'][MetricId]['source_mode'] | null;
    active?: boolean;
    onClick?: () => void;
    note?: string;
  }) => (
    <button
      type="button"
      onClick={params.onClick}
      className={`text-left rounded-lg p-3.5 border transition-all duration-150 active:scale-[0.985] ${
        params.active
          ? 'bg-sky-500/12 border-sky-400/55 shadow-[0_0_18px_-6px_rgba(56,189,248,0.45)]'
          : 'bg-[#080C15]/75 border-slate-800/80 hover:border-sky-400/35 hover:bg-[#0c1322]/85'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-300 truncate">{params.title}</span>
        <QualityText confidence={params.confidence} />
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="font-mono tabular-nums text-2xl font-semibold text-slate-100">
          {params.value}
        </span>
        {params.unit && params.value !== 'Unavailable' && params.value !== 'No log' && (
          <span className="font-mono text-xs text-slate-400">{params.unit}</span>
        )}
      </div>
      <div className="mt-1.5 text-[11px] font-mono tabular-nums text-sky-300 truncate">
        {params.deltaText}
      </div>
      <div className="mt-1 text-[11px] font-mono text-slate-500 truncate">
        Base {params.baselineText}
      </div>
      <div className="mt-2 pt-2 border-t border-slate-800/70 flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500">
        <span className="truncate">
          {params.timestamp ? `${params.timestamp.slice(0, 16).replace('T', ' ')}Z` : 'No timestamp'}
        </span>
        {params.sourceMode && <SourceModeText mode={params.sourceMode} />}
      </div>
      {params.note && <div className="mt-1.5 text-[11px] text-slate-400">{params.note}</div>}
    </button>
  );

  const hrSig = currentEval?.signals.resting_hr;
  const hrvSig = currentEval?.signals.hrv_rmssd;
  const sdSig = currentEval?.signals.sleep_duration;
  const stSig = currentEval?.signals.sleep_timing;
  const tempSig = currentEval?.signals.skin_temp_dev;
  const exToday = exercise.find((e) => e.day_id === currentDay);

  return (
    <div key={categoryId} className="space-y-4">
      {/* 1. Header, Back Navigation, and Direct Category Switcher */}
      <div>
        <div className="oc-surface rounded-lg p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackToOverview}
              className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/85 bg-[#080C15]/80 text-xs font-medium text-slate-200"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-sky-300" />
              <span>Complete Digital Twin</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-2 py-0.5 rounded border font-mono text-[10px] font-medium ${modeBadge.cls}`}>
                {modeBadge.label}
              </span>
              <TierIndicator tier={categoryTier} compact />
            </div>
          </div>

          {/* Switch directly between all 4 health categories without returning to overview */}
          <div className="pt-1 border-t border-slate-800/75 overflow-x-auto oc-scroll-tabs">
            <JellySegmentedControl
              layoutId="drilldown-category-switch"
              size="sm"
              ariaLabel="Twin Category Drill-Down Switcher"
              value={categoryId}
              onChange={(id) => onSelectCategory(id)}
              options={TWIN_CATEGORIES.map((cat) => ({
                id: cat.id,
                label: cat.label,
              }))}
            />
          </div>

          <div className="flex items-start gap-3 pt-1">
            <div className="p-2 rounded-md bg-sky-500/10 border border-sky-400/25 shrink-0 mt-0.5">
              {categoryIcon(categoryId)}
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                {categoryMeta.label} — Detailed Health Drill-Down
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                {categoryMeta.summary} Showing {profile.name} <span className="font-mono text-sky-300">({getCrewNumberLabel(profile.id)})</span> through Mission Day {currentDay}.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Visual Focus & Anatomical Orientation Strip */}
      <div>
        <section className="oc-surface rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-mono text-sky-300">
            Active 3D Region · {categoryMeta.regionLabel}
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Visual orientation only — not medical imaging
          </span>
        </div>

        {categoryId === 'cardiovascular' && (
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-200">
                Heart Rate Cadence Orientation
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {hrVal !== null
                  ? `3D thoracic pulse synced to valid Resting HR (${hrVal.toFixed(1)} bpm).`
                  : 'Resting HR unavailable on Day ' + currentDay + ' — pulse cadence paused.'}
              </div>
            </div>
            {hrVal !== null ? (
              <svg viewBox="0 0 360 42" className="w-full sm:w-64 h-10 shrink-0" aria-label="Heart rate cadence schematic">
                <path d={rhythmPath} fill="none" stroke="#38BDF8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <div className="px-3 py-1.5 rounded border border-slate-800 text-[11px] font-mono text-slate-500">
                Signal Missing
              </div>
            )}
          </div>
        )}

        {categoryId === 'sleep' && (
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-300">
              Planned Window: <span className="font-mono text-emerald-300">{profile.plannedSleepStartUtc} UTC · {profile.plannedSleepHours.toFixed(1)} h</span>
            </span>
            <span className="font-mono text-slate-400">
              Missing nights in {trendWindow}d window: <span className="text-slate-200">{qualityAudit.sleepMissing}/{windowDaily.length}</span>
            </span>
          </div>
        )}

        {categoryId === 'bone' && (
          <div className="bg-amber-500/8 border border-amber-500/30 rounded-md p-3 text-xs text-amber-100 leading-relaxed">
            <span className="font-semibold">Measurement Boundary:</span> Direct Bone Mineral Density (DEXA), muscle cross-sectional mass, and maximal strength are{' '}
            <span className="font-mono font-semibold text-amber-200">NOT MEASURED IN-FLIGHT</span>. This view tracks exercise countermeasure adherence (ARED, CEVIS, T2), manual discomfort/mobility logs, and recovery context only.
          </div>
        )}

        {categoryId === 'immune' && (
          <div className="bg-amber-500/8 border border-amber-500/30 rounded-md p-3 text-xs text-amber-100 leading-relaxed">
            <span className="font-semibold">Scientific Guardrail:</span> Peripheral skin temperature, HR, HRV, sleep, and activity shifts are{' '}
            <span className="font-semibold">nonspecific</span>. They cannot confirm immune status or diagnose infection, and no unvalidated composite immune score is calculated.
          </div>
        )}
      </section>
      </div>

      {/* 3. Key Measurements Grid */}
      <div>
        <section className="oc-surface rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Key Measurements (Day {currentDay})
          </h3>
          <span className="text-[11px] font-mono text-slate-500">Click metric to focus chart</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {categoryId === 'cardiovascular' && (
            <>
              {renderMetricTile({
                title: 'Resting Heart Rate',
                value: hrSig?.quality.eligible && hrSig.raw_value !== null ? hrSig.raw_value.toFixed(1) : 'Unavailable',
                unit: 'bpm',
                baselineText: baselines.resting_hr?.raw_median_display !== null ? `${baselines.resting_hr.raw_median_display.toFixed(1)} bpm` : 'Collecting',
                deltaText:
                  hrSig?.raw_diff !== null && hrSig?.raw_diff !== undefined && baselines.resting_hr?.raw_median_display !== null
                    ? `${hrSig.raw_diff >= 0 ? '+' : ''}${hrSig.raw_diff.toFixed(1)} bpm vs ${baselines.resting_hr.raw_median_display.toFixed(1)} bpm base`
                    : 'No baseline diff',
                confidence: hrSig?.quality.confidence ?? 'Insufficient',
                timestamp: hrSig?.timestamp,
                sourceMode: hrSig?.source_mode,
                active: chartMetric === 'resting_hr',
                onClick: () => {
                  setChartMetric('resting_hr');
                  onSelectMetricOnTwin('resting_hr');
                },
              })}
              {renderMetricTile({
                title: 'HRV (RMSSD)',
                value: hrvSig?.quality.eligible && hrvSig.raw_value !== null ? hrvSig.raw_value.toFixed(1) : 'Unavailable',
                unit: 'ms',
                baselineText: baselines.hrv_rmssd?.raw_median_display !== null ? `${baselines.hrv_rmssd.raw_median_display.toFixed(1)} ms` : 'Collecting',
                deltaText:
                  hrvSig?.raw_diff !== null && hrvSig?.raw_diff !== undefined && baselines.hrv_rmssd?.raw_median_display !== null
                    ? `${hrvSig.raw_diff >= 0 ? '+' : ''}${hrvSig.raw_diff.toFixed(1)} ms vs ${baselines.hrv_rmssd.raw_median_display.toFixed(1)} ms base`
                    : 'No baseline diff',
                confidence: hrvSig?.quality.confidence ?? 'Insufficient',
                timestamp: hrvSig?.timestamp,
                sourceMode: hrvSig?.source_mode,
                active: chartMetric === 'hrv_rmssd',
                onClick: () => {
                  setChartMetric('hrv_rmssd');
                  onSelectMetricOnTwin('hrv_rmssd');
                },
              })}
              {renderMetricTile({
                title: 'Exercise / Activity Context',
                value: exToday ? `${exToday.aerobic_min + exToday.resistance_min}` : 'No log',
                unit: 'min',
                baselineText: exToday ? `${exToday.equipment} · ${exToday.adherence_status}` : 'Scheduled daily',
                deltaText: exToday ? `${exToday.aerobic_min}m aerobic · ${exToday.resistance_min}m resistance` : 'Missing session log',
                confidence: snapshot.indicators.activity.confidence,
                timestamp: exToday?.timestamp,
                sourceMode: exToday?.source_mode,
                onClick: () => onSelectMetricOnTwin('activity'),
              })}
              {renderMetricTile({
                title: 'Sleep Duration Context',
                value: sdSig?.quality.eligible && sdSig.raw_value !== null ? sdSig.raw_value.toFixed(2) : 'Unavailable',
                unit: 'h',
                baselineText: baselines.sleep_duration?.raw_median_display !== null ? `${baselines.sleep_duration.raw_median_display.toFixed(2)} h` : `Plan ${profile.plannedSleepHours} h`,
                deltaText:
                  sdSig?.raw_diff !== null && sdSig?.raw_diff !== undefined && baselines.sleep_duration?.raw_median_display !== null
                    ? `${sdSig.raw_diff >= 0 ? '+' : ''}${sdSig.raw_diff.toFixed(2)} h vs ${baselines.sleep_duration.raw_median_display.toFixed(2)} h base`
                    : 'No baseline diff',
                confidence: sdSig?.quality.confidence ?? 'Insufficient',
                timestamp: sdSig?.timestamp,
                sourceMode: sdSig?.source_mode,
                active: chartMetric === 'sleep_duration',
                onClick: () => {
                  setChartMetric('sleep_duration');
                  onSelectMetricOnTwin('sleep_duration');
                },
              })}
            </>
          )}

          {categoryId === 'sleep' && (
            <>
              {renderMetricTile({
                title: 'Sleep Duration',
                value: sdSig?.quality.eligible && sdSig.raw_value !== null ? sdSig.raw_value.toFixed(2) : 'Unavailable',
                unit: 'h',
                baselineText: baselines.sleep_duration?.raw_median_display !== null ? `${baselines.sleep_duration.raw_median_display.toFixed(2)} h` : `Plan ${profile.plannedSleepHours} h`,
                deltaText:
                  sdSig?.raw_diff !== null && sdSig?.raw_diff !== undefined && baselines.sleep_duration?.raw_median_display !== null
                    ? `${sdSig.raw_diff >= 0 ? '+' : ''}${sdSig.raw_diff.toFixed(2)} h vs ${baselines.sleep_duration.raw_median_display.toFixed(2)} h base`
                    : 'No baseline diff',
                confidence: sdSig?.quality.confidence ?? 'Insufficient',
                timestamp: sdSig?.timestamp,
                sourceMode: sdSig?.source_mode,
                active: chartMetric === 'sleep_duration',
                onClick: () => {
                  setChartMetric('sleep_duration');
                  onSelectMetricOnTwin('sleep_duration');
                },
              })}
              {renderMetricTile({
                title: 'Sleep Timing & Consistency',
                value: stSig?.quality.eligible && stSig.raw_value !== null ? `${stSig.raw_value >= 0 ? '+' : ''}${stSig.raw_value.toFixed(0)}` : 'Unavailable',
                unit: 'min',
                baselineText:
                  baselines.sleep_timing?.raw_median_display !== null
                    ? `${baselines.sleep_timing.raw_median_display >= 0 ? '+' : ''}${baselines.sleep_timing.raw_median_display.toFixed(0)} min (${profile.plannedSleepStartUtc} UTC)`
                    : `${profile.plannedSleepStartUtc} UTC target`,
                deltaText:
                  stSig?.raw_diff !== null && stSig?.raw_diff !== undefined && baselines.sleep_timing?.raw_median_display !== null
                    ? `${stSig.raw_diff >= 0 ? '+' : ''}${stSig.raw_diff.toFixed(0)} min vs ${baselines.sleep_timing.raw_median_display >= 0 ? '+' : ''}${baselines.sleep_timing.raw_median_display.toFixed(0)} min base`
                    : 'No baseline diff',
                confidence: stSig?.quality.confidence ?? 'Insufficient',
                timestamp: stSig?.timestamp,
                sourceMode: stSig?.source_mode,
                active: chartMetric === 'sleep_timing',
                onClick: () => {
                  setChartMetric('sleep_timing');
                  onSelectMetricOnTwin('sleep_timing');
                },
              })}
              {renderMetricTile({
                title: 'Sleep Stage Confidence & Gaps',
                value: `${windowDaily.length - qualityAudit.sleepMissing}/${windowDaily.length}`,
                unit: 'nights',
                baselineText: `${trendWindow}-day window coverage`,
                deltaText: `${qualityAudit.sleepMissing} missing/excluded night(s)`,
                confidence: sdSig?.quality.confidence ?? 'Insufficient',
                timestamp: sdSig?.timestamp,
                sourceMode: sdSig?.source_mode,
                note: 'Wearable actigraphy only (no clinical PSG).',
              })}
              {renderMetricTile({
                title: 'HRV / HR Autonomic Context',
                value: hrvSig?.quality.eligible && hrvSig.raw_value !== null ? hrvSig.raw_value.toFixed(1) : 'Unavailable',
                unit: 'ms',
                baselineText: baselines.hrv_rmssd?.raw_median_display !== null ? `${baselines.hrv_rmssd.raw_median_display.toFixed(1)} ms` : 'Collecting',
                deltaText: hrSig?.quality.eligible && hrSig.raw_value !== null ? `Resting HR ${hrSig.raw_value.toFixed(1)} bpm` : 'Resting HR unavailable',
                confidence: hrvSig?.quality.confidence ?? 'Insufficient',
                timestamp: hrvSig?.timestamp,
                sourceMode: hrvSig?.source_mode,
                active: chartMetric === 'hrv_rmssd',
                onClick: () => {
                  setChartMetric('hrv_rmssd');
                  onSelectMetricOnTwin('hrv_rmssd');
                },
              })}
            </>
          )}

          {categoryId === 'bone' && (
            <>
              {renderMetricTile({
                title: 'Daily Exercise Volume',
                value: exToday ? `${exToday.aerobic_min + exToday.resistance_min}` : 'No log',
                unit: 'min',
                baselineText: exToday ? `${exToday.equipment}` : 'Daily countermeasure',
                deltaText: exToday ? `${exToday.adherence_status} · ${exToday.wear_hours.toFixed(1)}h wear` : 'No session logged today',
                confidence: snapshot.indicators.activity.confidence,
                timestamp: exToday?.timestamp,
                sourceMode: exToday?.source_mode,
                onClick: () => onSelectMetricOnTwin('activity'),
              })}
              {renderMetricTile({
                title: 'Aerobic vs Resistance Split',
                value: exToday ? `${exToday.resistance_min}/${exToday.aerobic_min}` : 'No log',
                unit: 'm R/A',
                baselineText: 'ARED Resistance / CEVIS Aerobic',
                deltaText: `${windowExercise.filter((e) => e.adherence_status === 'Completed').length}/${windowExercise.length} sessions completed (${trendWindow}d)`,
                confidence: snapshot.indicators.activity.confidence,
                timestamp: exToday?.timestamp,
                sourceMode: exToday?.source_mode,
              })}
              {renderMetricTile({
                title: 'Discomfort & Mobility Log',
                value: bone.filter((b) => b.day_id <= currentDay).slice(-1)[0]
                  ? `${bone.filter((b) => b.day_id <= currentDay).slice(-1)[0].discomfort_score}/10`
                  : 'No log',
                unit: '',
                baselineText: 'Manual crew wellness check-in',
                deltaText: bone.filter((b) => b.day_id <= currentDay).slice(-1)[0]
                  ? `${bone.filter((b) => b.day_id <= currentDay).slice(-1)[0].region} · ${bone.filter((b) => b.day_id <= currentDay).slice(-1)[0].mobility_status}`
                  : 'No discomfort reported',
                confidence: 'High',
              })}
              {renderMetricTile({
                title: 'Direct BMD / Muscle Mass (DEXA)',
                value: 'NOT MEASURED',
                unit: '',
                baselineText: 'Ground / Post-flight only',
                deltaText: 'Wearable activity cannot measure BMD',
                confidence: 'Insufficient',
                note: 'In-flight monitoring tracks adherence only.',
              })}
            </>
          )}

          {categoryId === 'immune' && (
            <>
              {renderMetricTile({
                title: 'Resting HR & HRV Trend',
                value: hrSig?.quality.eligible && hrSig.raw_value !== null ? hrSig.raw_value.toFixed(1) : 'Unavailable',
                unit: 'bpm',
                baselineText:
                  baselines.resting_hr?.raw_median_display !== null
                    ? `${baselines.resting_hr.raw_median_display.toFixed(1)} bpm · HRV ${hrvSig?.quality.eligible && hrvSig.raw_value !== null ? `${hrvSig.raw_value.toFixed(1)} ms` : 'unavailable'}`
                    : hrvSig?.quality.eligible && hrvSig.raw_value !== null
                    ? `HRV ${hrvSig.raw_value.toFixed(1)} ms`
                    : 'HRV unavailable',
                deltaText:
                  hrSig?.raw_diff !== null && hrSig?.raw_diff !== undefined && baselines.resting_hr?.raw_median_display !== null
                    ? `HR ${hrSig.raw_diff >= 0 ? '+' : ''}${hrSig.raw_diff.toFixed(1)} bpm vs ${baselines.resting_hr.raw_median_display.toFixed(1)} bpm base`
                    : 'No baseline diff',
                confidence: hrSig?.quality.confidence ?? 'Insufficient',
                timestamp: hrSig?.timestamp,
                sourceMode: hrSig?.source_mode,
                active: chartMetric === 'hrv_rmssd' || chartMetric === 'resting_hr',
                onClick: () => setChartMetric('hrv_rmssd'),
              })}
              {renderMetricTile({
                title: 'Skin Temp (Peripheral Suppl.)',
                value: tempSig?.quality.eligible && tempSig.raw_value !== null ? `${tempSig.raw_value.toFixed(2)}` : 'Unavailable',
                unit: '°C',
                baselineText: baselines.skin_temp_dev?.raw_median_display !== null ? `${baselines.skin_temp_dev.raw_median_display.toFixed(2)} °C` : 'Collecting',
                deltaText:
                  tempSig?.raw_diff !== null && tempSig?.raw_diff !== undefined && baselines.skin_temp_dev?.raw_median_display !== null
                    ? `${tempSig.raw_diff >= 0 ? '+' : ''}${tempSig.raw_diff.toFixed(2)} °C vs ${baselines.skin_temp_dev.raw_median_display.toFixed(2)} °C base`
                    : 'Not core body temp',
                confidence: tempSig?.quality.confidence ?? 'Insufficient',
                timestamp: tempSig?.timestamp,
                sourceMode: tempSig?.source_mode,
                active: chartMetric === 'skin_temp_dev',
                onClick: () => {
                  setChartMetric('skin_temp_dev');
                  onSelectMetricOnTwin('skin_temp_dev');
                },
              })}
              {renderMetricTile({
                title: 'Sleep & Activity Context',
                value: sdSig?.quality.eligible && sdSig.raw_value !== null ? sdSig.raw_value.toFixed(2) : 'Unavailable',
                unit: 'h',
                baselineText: baselines.sleep_duration?.raw_median_display !== null ? `${baselines.sleep_duration.raw_median_display.toFixed(2)} h` : 'Collecting',
                deltaText:
                  sdSig?.raw_diff !== null && sdSig?.raw_diff !== undefined && baselines.sleep_duration?.raw_median_display !== null
                    ? `${sdSig.raw_diff >= 0 ? '+' : ''}${sdSig.raw_diff.toFixed(2)} h vs ${baselines.sleep_duration.raw_median_display.toFixed(2)} h base`
                    : 'No baseline diff',
                confidence: sdSig?.quality.confidence ?? 'Insufficient',
                timestamp: sdSig?.timestamp,
                sourceMode: sdSig?.source_mode,
                active: chartMetric === 'sleep_duration',
                onClick: () => setChartMetric('sleep_duration'),
              })}
              {renderMetricTile({
                title: 'Symptom / Lab Logs (Manual)',
                value: immune.filter((i) => i.day_id <= currentDay).slice(-1)[0]?.severity || 'None',
                unit: '',
                baselineText: 'Manual crew symptom report',
                deltaText: immune.filter((i) => i.day_id <= currentDay).slice(-1)[0]?.symptoms.join(', ') || 'No active symptoms logged',
                confidence: 'High',
                note: 'No invented immune score.',
              })}
            </>
          )}
        </div>
      </section>
      </div>

      {/* 4. Personal Baseline vs 28-Day Rolling Reference Comparison */}
      <div>
        <MobileAccordion
          title="Personal Baseline vs. 28-Day Rolling Reference"
          subtitle={ENGINE_CONFIG.metrics[chartMetric].label}
        >
        <section className="oc-surface rounded-lg p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Personal Baseline vs. 28-Day Rolling Reference
          </h3>
          <span className="text-[11px] font-mono text-slate-400">
            {ENGINE_CONFIG.metrics[chartMetric].label}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs font-mono">
          <div className="bg-[#080C15] border border-slate-800/80 rounded p-3">
            <div className="text-slate-500 font-sans">Day {currentDay} Reading</div>
            <div className="text-base font-semibold text-sky-300 mt-1 tabular-nums">
              {currentEval?.signals[chartMetric]?.quality.eligible &&
              currentEval.signals[chartMetric].raw_value !== null
                ? `${currentEval.signals[chartMetric].raw_value!.toFixed(ENGINE_CONFIG.metrics[chartMetric].precision)} ${ENGINE_CONFIG.metrics[chartMetric].unit}`
                : 'Unavailable'}
            </div>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded p-3">
            <div className="text-slate-500 font-sans">Frozen Personal Baseline (D1–14)</div>
            <div className="text-base font-semibold text-emerald-300 mt-1 tabular-nums">
              {baselines[chartMetric]?.raw_median_display !== null
                ? `${baselines[chartMetric].raw_median_display.toFixed(ENGINE_CONFIG.metrics[chartMetric].precision)} ${ENGINE_CONFIG.metrics[chartMetric].unit}`
                : baselines[chartMetric]?.status || 'Collecting'}
            </div>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded p-3">
            <div className="text-slate-500 font-sans">28-Day Rolling Mean (Separate)</div>
            <div className="text-base font-semibold text-slate-200 mt-1 tabular-nums">
              {rolling28.mean !== null
                ? `${rolling28.mean.toFixed(ENGINE_CONFIG.metrics[chartMetric].precision)} ${ENGINE_CONFIG.metrics[chartMetric].unit} (${rolling28.count}d)`
                : 'Insufficient'}
            </div>
          </div>
        </div>
      </section>
      </MobileAccordion>
      </div>

      {/* 5. Interactive Historical Trends + Clickable Day Record Inspector */}
      <div>
        <MobileAccordion
          title="Interactive Historical Trends & Day Inspector"
          subtitle={`${trendWindow}d window · ${ENGINE_CONFIG.metrics[chartMetric].shortLabel}`}
        >
        <section className="oc-surface rounded-lg p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="overflow-x-auto max-w-full oc-scroll-tabs">
            <JellySegmentedControl
              layoutId="drilldown-chart-metric"
              size="xs"
              ariaLabel="Drilldown Chart Metric"
              value={chartMetric}
              onChange={(m) => setChartMetric(m)}
              options={chartOptions.map((opt) => ({
                id: opt.id,
                label: opt.label,
              }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showRolling28d}
                onChange={(e) => setShowRolling28d(e.target.checked)}
                className="accent-sky-400"
              />
              <span>28d Ref</span>
            </label>
            <JellySegmentedControl
              layoutId="drilldown-trend-window"
              size="xs"
              ariaLabel="Trend Window Days"
              value={String(trendWindow) as '7' | '14' | '28'}
              onChange={(v) => setTrendWindow(Number(v) as TrendWindowDays)}
              options={[
                { id: '7', label: <span className="font-mono">7d</span> },
                { id: '14', label: <span className="font-mono">14d</span> },
                { id: '28', label: <span className="font-mono">28d</span> },
              ]}
            />
          </div>
        </div>

        <TelemetryChart
          metricId={chartMetric}
          daily={windowDaily}
          baseline={baselines[chartMetric]}
          earthStats={earthStats[chartMetric]}
          showEarthBand={false}
          showRolling28d={showRolling28d}
          selectedDay={inspectedDay}
          onSelectDay={(d) => {
            setInspectedDay(d);
            onChangeDay(d);
          }}
          height={216}
        />

        {/* Sleep Timeline Chart inside Sleep & Circadian Drill-Down */}
        {categoryId === 'sleep' && windowDaily.length > 0 && (
          <div className="pt-2 border-t border-slate-800/75">
            <SleepTimelineChart
              daily={windowDaily}
              plannedStartUtc={profile.plannedSleepStartUtc}
              plannedHours={profile.plannedSleepHours}
              dayCycleMinutes={1440}
            />
          </div>
        )}

        {/* Daily Exercise Breakdown inside Bone & Musculoskeletal Drill-Down */}
        {categoryId === 'bone' && (
          <div className="pt-2 border-t border-slate-800/75 space-y-2">
            <div className="text-xs font-medium text-slate-300">
              Daily Aerobic vs. Resistance Adherence ({trendWindow}d Window)
            </div>
            {windowExercise.length === 0 ? (
              <div className="text-xs text-slate-500">No exercise records in selected window.</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                {windowExercise.slice(-10).reverse().map((ex) => (
                  <div
                    key={ex.id}
                    className="bg-[#080C15] border border-slate-800/80 rounded px-3 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-mono text-slate-200">
                        D{ex.day_id} · {ex.equipment}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {ex.resistance_min}m resistance · {ex.aerobic_min}m aerobic
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] ${
                        ex.adherence_status === 'Completed'
                          ? 'text-emerald-300'
                          : ex.adherence_status === 'Missed'
                          ? 'text-red-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {ex.adherence_status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Multi-Signal Deviation Comparison inside Immune / Possible Illness Drill-Down */}
        {categoryId === 'immune' && (
          <div className="pt-2 border-t border-slate-800/75 space-y-2">
            <div className="text-xs font-medium text-slate-300">
              Synchronized Multi-Signal Co-Evolution ({multiSignal.windowDays}d Window)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {multiSignal.signals.map((sig) => (
                <div
                  key={sig.id}
                  className="bg-[#080C15] border border-slate-800/80 rounded px-3 py-2 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 font-medium truncate">{sig.shortLabel}</div>
                    <div className="font-mono text-[11px] text-slate-400 truncate">
                      {sig.currentValueText} ({sig.deltaText})
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-[11px] ${
                        sig.movementState === 'moving_away'
                          ? 'text-amber-300'
                          : sig.movementState === 'missing'
                          ? 'text-slate-500'
                          : 'text-emerald-300'
                      }`}
                    >
                      {sig.movementState.replace('_', ' ')}
                    </div>
                    <QualityText confidence={sig.quality} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Clickable Day Record Inspector */}
        <div className="bg-[#080C15] border border-slate-800/85 rounded-md p-3 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-sky-300 font-medium">
              Selected Chart Record · Day {inspectedDay} ({inspectedEval?.date_label || '—'})
            </span>
            <QualityText confidence={inspectedSig?.quality.confidence ?? 'Insufficient'} />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2 font-mono text-[11px] pt-1">
            <div>
              <span className="text-slate-500 block">Raw Value</span>
              <span className="text-slate-200">
                {inspectedSig?.raw_value !== null && inspectedSig?.raw_value !== undefined
                  ? `${inspectedSig.raw_value.toFixed(ENGINE_CONFIG.metrics[chartMetric].precision)} ${ENGINE_CONFIG.metrics[chartMetric].unit}`
                  : 'MISSING'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Concern (c)</span>
              <span className="text-slate-200">
                {inspectedSig?.concern_c !== null && inspectedSig?.concern_c !== undefined
                  ? inspectedSig.concern_c.toFixed(2)
                  : 'N/A'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Source</span>
              <span className="text-slate-300">{inspectedSig?.source_mode || 'Unavailable'}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Activity (D{inspectedDay})</span>
              <span className="text-slate-300">
                {inspectedEx ? `${inspectedEx.aerobic_min + inspectedEx.resistance_min} min` : 'None'}
              </span>
            </div>
          </div>
          {inspectedSig && inspectedSig.quality.reason_codes.length > 0 && (
            <div className="text-[11px] font-mono text-amber-300 pt-1">
              Quality Flags: {inspectedSig.quality.reason_codes.join(', ')}
            </div>
          )}
        </div>
      </section>
      </MobileAccordion>
      </div>

      {/* 6. "What the data suggests" (Grounded Non-Diagnostic Explanation) */}
      <div>
        <MobileAccordion
          title="What the Data Suggests"
          subtitle={dataSuggestion.headline}
        >
        <section className="oc-surface rounded-lg p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-sky-300 shrink-0" />
          <h3 className="text-sm font-semibold text-slate-100">What the Data Suggests</h3>
        </div>
        <div className="text-xs font-medium text-sky-200">{dataSuggestion.headline}</div>
        <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
          {dataSuggestion.bullets.map((b, idx) => (
            <li key={idx} className="leading-relaxed">
              {b}
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-slate-400 bg-[#080C15]/80 border border-slate-800/75 rounded p-2.5">
          {dataSuggestion.caution}
        </p>
      </section>
      </MobileAccordion>
      </div>

      {/* 7. Data Quality & Confidence Breakdown */}
      <div>
        <MobileAccordion
          title="Data Quality & Confidence"
          badge={`${currentEval?.scored_signal_count ?? 0}/5 Core`}
        >
        <section className="oc-surface rounded-lg p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">Data Quality & Confidence</h3>
          <span className="font-mono text-xs text-slate-300">
            Core Valid: {currentEval?.scored_signal_count ?? 0}/5
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-center font-mono text-xs">
          <div className="bg-[#080C15] border border-slate-800/80 rounded p-2">
            <div className="text-emerald-300 text-base font-semibold">{qualityAudit.high}</div>
            <div className="text-[10px] text-slate-500">High ({trendWindow}d)</div>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded p-2">
            <div className="text-amber-300 text-base font-semibold">{qualityAudit.reduced}</div>
            <div className="text-[10px] text-slate-500">Reduced ({trendWindow}d)</div>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded p-2">
            <div className="text-slate-300 text-base font-semibold">{qualityAudit.missing}</div>
            <div className="text-[10px] text-slate-500">Missing / Excl.</div>
          </div>
        </div>
        {currentEval?.data_quality_warning && (
          <div className="flex items-center gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded p-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              Fewer than 3 of 5 core signals are valid on Day {currentDay}. Automatic Act & E1 rules are paused; Red-Flag E4 remains active.
            </span>
          </div>
        )}
      </section>
      </MobileAccordion>
      </div>

      {/* 8. Current Risk Tier & Actions (Current Tier Only) */}
      <div>
        <MobileAccordion
          title="Current Risk Tier & Actions"
          badge={categoryTier === 'None' ? 'Normal' : categoryTier.toUpperCase()}
        >
        <section className="oc-surface rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">Current Risk Tier &amp; Actions</h3>
            {categoryTier === 'None' && (
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-semibold tracking-wide ${tierBadgeStyle(
                  categoryTier
                )}`}
              >
                Normal
              </span>
            )}
          </div>

          {categoryTier === 'None' ? (
            <p className="text-xs text-slate-300 leading-relaxed">
              All signals in this area are within your normal. No action needed.
            </p>
          ) : (
            <div className="space-y-3">
              <div
                className={`rounded-lg border p-3.5 space-y-2 ${
                  categoryTier === 'Escalate'
                    ? 'bg-red-500/12 border-red-400/50'
                    : categoryTier === 'Act'
                    ? 'bg-orange-500/12 border-orange-400/50'
                    : 'bg-yellow-500/12 border-yellow-400/50'
                }`}
              >
                <div
                  className={`font-display text-lg font-bold tracking-wider uppercase ${
                    categoryTier === 'Escalate'
                      ? 'text-red-400'
                      : categoryTier === 'Act'
                      ? 'text-orange-400'
                      : 'text-yellow-300'
                  }`}
                >
                  {categoryTier === 'Escalate'
                    ? 'ESCALATE'
                    : categoryTier === 'Act'
                    ? 'ACT'
                    : 'WATCH'}
                </div>

                {currentActions.length > 0 ? (
                  <div className="space-y-1.5">
                    {currentActions.map((item, idx) => (
                      <p key={idx} className="text-xs text-slate-100 leading-relaxed">
                        {item.action}
                      </p>
                    ))}
                  </div>
                ) : categoryTier === 'Escalate' ? (
                  <p className="text-xs text-slate-100 leading-relaxed">
                    {e4Alert ? ENGINE_CONFIG.ruleMeta.E4.action : ENGINE_CONFIG.ruleMeta.E1.action}
                  </p>
                ) : (
                  <p className="text-xs text-slate-100 leading-relaxed">
                    Keep an eye on this area. No specific action for it yet.
                  </p>
                )}
              </div>

              {categoryTier === 'Escalate' && escalateAlertForPacket && onOpenPacket && (
                <div>
                  <button
                    type="button"
                    onClick={() => onOpenPacket(escalateAlertForPacket)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-500 text-xs font-semibold text-white"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Open Escalation Packet</span>
                  </button>
                </div>
              )}

              {actionWhyLine && (
                <p className="text-xs text-slate-400 pt-2 border-t border-slate-800/75 leading-relaxed">
                  {actionWhyLine}
                </p>
              )}
            </div>
          )}
        </section>
        </MobileAccordion>
      </div>

      {/* 9 & 10. Mission History Navigation & Grounded Category Report Generator */}
      <div>
        <MobileAccordion
          title="History & Category Report"
          subtitle={`Generate Day 1–${currentDay} category report`}
        >
        <section className="oc-surface rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">History & Category Report</h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onViewCategoryHistory(
                  categoryMeta.riskCategory,
                  categoryId === 'bone' ? 'all' : defaultChartMetricForCategory(categoryId)
                )
              }
              className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700 bg-[#080C15]/80 text-xs font-medium text-slate-200"
            >
              <History className="w-3.5 h-3.5 text-sky-300" />
              <span>View Mission History</span>
            </button>
            <button
              type="button"
              onClick={handleGenerateReport}
              className="hud-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/45 text-xs font-medium text-sky-100"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Generate {categoryMeta.shortLabel} Report</span>
            </button>
          </div>
        </div>

        {reportText && (
          <div className="bg-[#080C15]/85 border border-slate-800 rounded-md p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs text-emerald-300 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Generated from stored mission records (Day 1–{currentDay})</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-[#0B101B] text-xs text-slate-200"
                >
                  <Download className="w-3 h-3 text-sky-300" />
                  <span>Download .txt</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-[#0B101B] text-xs text-slate-200"
                >
                  <Printer className="w-3 h-3 text-sky-300" />
                  <span>Print</span>
                </button>
              </div>
            </div>
            <pre className="text-[11px] font-mono text-slate-300 whitespace-pre-wrap overflow-x-auto max-h-72 overflow-y-auto leading-relaxed">
              {reportText}
            </pre>
          </div>
        )}
      </section>
      </MobileAccordion>
      </div>
    </div>
  );
};
