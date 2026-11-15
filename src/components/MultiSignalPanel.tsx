import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Info,
  Minus,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type {
  AstronautProfile,
  DailyEvaluation,
  ExerciseRecord,
  MetricId,
  PipelineMetricId,
  SignalBaseline,
} from '../types/aeromed';
import {
  analyzeMultiSignalPatterns,
  type SignalMovementState,
  type SignalPatternState,
} from '../engine/patternCorrelator';
import { QualityText, TierIndicator } from './StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from './HudMotion';

export interface MultiSignalPanelProps {
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  exercise: ExerciseRecord[];
  onSelectDay?: (day: number) => void;
}

const SIGNAL_STROKE: Record<PipelineMetricId, string> = {
  resting_hr: '#38BDF8', // sky
  hrv_rmssd: '#34D399', // emerald
  sleep_duration: '#A78BFA', // violet
  sleep_timing: '#FBBF24', // amber
  activity: '#FB923C', // orange
  skin_temp_dev: '#F472B6', // rose (dashed additional trend)
};

function MovementIndicator({ state, direction }: { state: SignalMovementState; direction: SignalPatternState['direction'] }) {
  if (state === 'moving_away') {
    const Icon = direction === 'down' ? ArrowDownRight : ArrowUpRight;
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-amber-300 whitespace-nowrap">
        <Icon className="w-3.5 h-3.5 shrink-0" />
        <span>Moving Away</span>
      </span>
    );
  }
  if (state === 'improving') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-sky-300 whitespace-nowrap">
        <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
        <span>Improving</span>
      </span>
    );
  }
  if (state === 'missing') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-500 whitespace-nowrap">
        <Minus className="w-3.5 h-3.5 shrink-0" />
        <span>Missing</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-xs text-emerald-300 whitespace-nowrap">
      <Minus className="w-3.5 h-3.5 shrink-0" />
      <span>Stable</span>
    </span>
  );
}

export const MultiSignalPanel: React.FC<MultiSignalPanelProps> = ({
  profile,
  currentDay,
  dailyList,
  baselines,
  exercise,
  onSelectDay,
}) => {
  const [windowDays, setWindowDays] = useState<7 | 10 | 14>(10);
  const [highlightSignal, setHighlightSignal] = useState<PipelineMetricId | null>(null);
  const [showAdditionalTemp, setShowAdditionalTemp] = useState<boolean>(true);
  const [hoverDayIdx, setHoverDayIdx] = useState<number | null>(null);

  const analysis = useMemo(
    () =>
      analyzeMultiSignalPatterns({
        profile,
        currentDay,
        dailyList,
        baselines,
        exercise,
        windowDays,
      }),
    [profile, currentDay, dailyList, baselines, exercise, windowDays]
  );

  const currentDayEval = dailyList.find((d) => d.day_id === currentDay);
  const { detectedPattern, signals, timeline } = analysis;

  // Chart layout math
  const chartSignals = useMemo(
    () => signals.filter((s) => s.isCoreFiveSignal || showAdditionalTemp),
    [signals, showAdditionalTemp]
  );
  const dayAxis = signals[0]?.series.map((p) => p.day_id) || [];

  const allScores = chartSignals.flatMap((s) =>
    s.series.map((p) => (p.eligible && p.deviation_score !== null ? p.deviation_score : null))
  ).filter((v): v is number => v !== null);

  const maxAbs = Math.max(2.5, ...allScores.map((v) => Math.abs(v)));
  const yMin = -Math.min(3.5, Math.ceil(maxAbs * 0.6 * 2) / 2);
  const yMax = Math.min(5, Math.ceil(maxAbs * 2) / 2);

  const W = 720;
  const H = 228;
  const PAD_L = 44;
  const PAD_R = 16;
  const PAD_T = 16;
  const PAD_B = 28;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  const xForIdx = (idx: number) =>
    dayAxis.length <= 1 ? PAD_L + innerW / 2 : PAD_L + (idx / (dayAxis.length - 1)) * innerW;
  const yForVal = (v: number) => {
    const clamped = Math.max(yMin, Math.min(yMax, v));
    return PAD_T + ((yMax - clamped) / (yMax - yMin)) * innerH;
  };

  const activeHoverIdx =
    hoverDayIdx !== null && hoverDayIdx >= 0 && hoverDayIdx < dayAxis.length ? hoverDayIdx : null;
  const hoverDay = activeHoverIdx !== null ? dayAxis[activeHoverIdx] : null;

  return (
    <HudStaggerGroup className="space-y-6">
      {/* 1. Primary Pattern Explanation Card */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-400">
              <span className="text-sky-300 font-medium">Multi-Signal Pattern Engine</span>
              <span className="text-slate-700" aria-hidden="true">·</span>
              <span>{detectedPattern.strengthLabel}</span>
              <span className="text-slate-700" aria-hidden="true">·</span>
              <span>
                D{analysis.windowStartDay}–D{analysis.currentDay}
              </span>
              <span className="text-slate-700" aria-hidden="true">·</span>
              <span className="text-slate-200">
                {detectedPattern.durationDays > 0
                  ? `${detectedPattern.durationDays}d streak (${
                      detectedPattern.startDay === detectedPattern.endDay
                        ? `D${detectedPattern.endDay}`
                        : `D${detectedPattern.startDay}–D${detectedPattern.endDay}`
                    })`
                  : '0d streak'}
              </span>
            </div>

            <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-100">
              {detectedPattern.title}
            </h2>

            <p className="text-sm text-slate-200 leading-relaxed pt-1">
              {detectedPattern.explanation}
            </p>

            {detectedPattern.additionalTempNote && (
              <p className="text-xs text-slate-400 pt-1">
                {detectedPattern.additionalTempNote}
              </p>
            )}
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">Engine Tier:</span>
              <TierIndicator tier={currentDayEval?.shown_tier || 'None'} compact />
            </div>
            <div className="font-mono text-xs text-slate-400 tabular-nums">
              Quality: <span className="text-slate-200">{detectedPattern.qualitySummary}</span>
            </div>
            <div className="font-mono text-xs text-slate-400 tabular-nums">
              Scored wearable signals: <span className="text-slate-200">{currentDayEval?.scored_signal_count ?? 0}/5</span>
            </div>
          </div>
        </div>

        {/* Strict Engine Rule Disclosure */}
        <div className="bg-[#080C15] border border-slate-800/80 rounded-md px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-400">
          <ShieldAlert className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <span>
            {analysis.engineGuardrailNote} This panel surfaces multi-signal trends for review and never generates a medical diagnosis.
          </span>
        </div>
      </section>
      </HudStaggerItem>

      {/* 2. Per-Signal Pattern Status Strip (5 Core Signals + 1 Additional Skin Temp Trend) */}
      <HudStaggerItem>
      <MobileAccordion
        title="Signal Trajectory Breakdown"
        badge={`${analysis.coreChangingCount}/5 shifting`}
      >
      <section className="oc-surface rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Signal Trajectory Breakdown
            </h3>
            <p className="text-xs text-slate-400">
              Click any signal row to isolate its curve on the deviation chart below.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {analysis.coreChangingCount} of 5 core signals moving away on Day {currentDay}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#080C15] text-slate-400 border-b border-slate-800/80">
              <tr>
                <th className="py-2.5 px-4 font-medium">Signal</th>
                <th className="py-2.5 px-3 font-medium">State &amp; Direction</th>
                <th className="py-2.5 px-3 font-medium text-right">Current</th>
                <th className="py-2.5 px-3 font-medium text-right">Personal Base</th>
                <th className="py-2.5 px-3 font-medium">Deviation</th>
                <th className="py-2.5 px-3 font-medium text-right">Duration</th>
                <th className="py-2.5 px-4 font-medium">Quality</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/65">
              {signals.map((sig) => {
                const isSelected = highlightSignal === sig.id;
                const stroke = SIGNAL_STROKE[sig.id];
                return (
                  <tr
                    key={sig.id}
                    onClick={() => setHighlightSignal((cur) => (cur === sig.id ? null : sig.id))}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-sky-400/10' : 'hover:bg-slate-800/25'
                    }`}
                  >
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-2.5 h-0.5 shrink-0 rounded-full"
                          style={{ backgroundColor: stroke }}
                        />
                        <div>
                          <div className="font-medium text-slate-100">{sig.label}</div>
                          <div className="text-[11px] text-slate-500">
                            {sig.isCoreFiveSignal ? 'Core 5 Signal' : 'Additional Trend · Not in 5-signal engine'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <MovementIndicator state={sig.movementState} direction={sig.direction} />
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-100 font-medium whitespace-nowrap">
                      {sig.currentValueText}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {sig.baselineValueText}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-300">
                      {sig.deltaText}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {sig.durationDays > 0 ? `${sig.durationDays}d` : '—'}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <QualityText confidence={sig.quality} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      </MobileAccordion>
      </HudStaggerItem>

      {/* 3. Multi-Line Normalized Deviation Chart */}
      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-sky-300 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Multi-Signal Baseline Deviation
                </h3>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Positive values move away from personal baseline (gaps break lines; never interpolated).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAdditionalTemp((v) => !v)}
                className={`hud-btn-subtle px-2.5 py-1 rounded border text-xs whitespace-nowrap ${
                  showAdditionalTemp
                    ? 'border-pink-400/40 bg-pink-500/12 text-pink-200'
                    : 'border-slate-700/70 bg-[#080C15]/80 text-slate-400 hover:text-slate-200'
                }`}
              >
                {showAdditionalTemp ? 'Skin Temp* Shown' : 'Show Skin Temp*'}
              </button>

              <JellySegmentedControl
                layoutId="multisignal-window"
                ariaLabel="Multi-signal analysis window"
                size="xs"
                value={String(windowDays)}
                onChange={(w) => setWindowDays(Number(w) as 7 | 10 | 14)}
                options={[
                  { id: '7', label: '7d' },
                  { id: '10', label: '10d' },
                  { id: '14', label: '14d' },
                ]}
              />
            </div>
          </div>

          {dayAxis.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-slate-500">
              No mission days in range.
            </div>
          ) : (
            <div className="space-y-3">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="w-full h-auto select-none cursor-crosshair"
                onMouseLeave={() => setHoverDayIdx(null)}
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const relX = ((e.clientX - rect.left) / rect.width) * W;
                  if (dayAxis.length <= 1) {
                    setHoverDayIdx(0);
                    return;
                  }
                  const ratio = Math.max(0, Math.min(1, (relX - PAD_L) / innerW));
                  setHoverDayIdx(Math.round(ratio * (dayAxis.length - 1)));
                }}
                onClick={() => {
                  if (hoverDay !== null && onSelectDay) onSelectDay(hoverDay);
                }}
              >
                {/* Reference horizontal lines */}
                {[0, 1.5, 2.0].map((val) => {
                  if (val < yMin || val > yMax) return null;
                  const y = yForVal(val);
                  return (
                    <g key={val}>
                      <line
                        x1={PAD_L}
                        x2={W - PAD_R}
                        y1={y}
                        y2={y}
                        stroke={val === 0 ? '#334155' : '#1E293B'}
                        strokeDasharray={val === 0 ? undefined : '4 4'}
                        strokeWidth={1}
                      />
                      <text
                        x={PAD_L - 6}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-500 text-[10px] font-mono"
                      >
                        {val === 0 ? '0' : `${val.toFixed(1)}`}
                      </text>
                    </g>
                  );
                })}

                {/* X-axis day ticks */}
                {dayAxis.map((d, idx) => {
                  const step = dayAxis.length > 10 ? 2 : 1;
                  if (idx % step !== 0 && idx !== dayAxis.length - 1) return null;
                  return (
                    <text
                      key={d}
                      x={xForIdx(idx)}
                      y={H - 8}
                      textAnchor="middle"
                      className={`text-[10px] font-mono ${
                        d === currentDay ? 'fill-sky-300 font-semibold' : 'fill-slate-500'
                      }`}
                    >
                      D{d}
                    </text>
                  );
                })}

                {/* Lines breaking on missing/Insufficient */}
                {chartSignals.map((sig) => {
                  const stroke = SIGNAL_STROKE[sig.id];
                  const dimmed = highlightSignal !== null && highlightSignal !== sig.id;
                  const segments: Array<Array<{ x: number; y: number; pt: typeof sig.series[0] }>> = [];
                  let currentSeg: Array<{ x: number; y: number; pt: typeof sig.series[0] }> = [];

                  sig.series.forEach((pt, idx) => {
                    if (pt.eligible && pt.deviation_score !== null) {
                      currentSeg.push({
                        x: xForIdx(idx),
                        y: yForVal(pt.deviation_score),
                        pt,
                      });
                    } else if (currentSeg.length > 0) {
                      segments.push(currentSeg);
                      currentSeg = [];
                    }
                  });
                  if (currentSeg.length > 0) segments.push(currentSeg);

                  return (
                    <g key={sig.id} opacity={dimmed ? 0.22 : 1}>
                      {segments.map((seg, sIdx) => {
                        if (seg.length === 1) {
                          return (
                            <circle
                              key={sIdx}
                              cx={seg[0].x}
                              cy={seg[0].y}
                              r={3}
                              fill={stroke}
                            />
                          );
                        }
                        const dAttr = seg
                          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                          .join(' ');
                        return (
                          <path
                            key={sIdx}
                            d={dAttr}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={sig.id === highlightSignal ? 2.6 : 1.7}
                            strokeDasharray={sig.isCoreFiveSignal ? undefined : '5 4'}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        );
                      })}
                      {segments.flat().map((p) => (
                        <circle
                          key={p.pt.day_id}
                          cx={p.x}
                          cy={p.y}
                          r={p.pt.day_id === currentDay || p.pt.day_id === hoverDay ? 3.5 : 2}
                          fill={stroke}
                        />
                      ))}
                    </g>
                  );
                })}

                {/* Active hover vertical crosshair */}
                {activeHoverIdx !== null && (
                  <line
                    x1={xForIdx(activeHoverIdx)}
                    x2={xForIdx(activeHoverIdx)}
                    y1={PAD_T}
                    y2={H - PAD_B}
                    stroke="#38BDF8"
                    strokeOpacity={0.5}
                    strokeDasharray="3 3"
                  />
                )}
              </svg>

              {/* Compact Legend + Crosshair Readout */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70 text-xs">
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
                  {chartSignals.map((sig) => (
                    <button
                      key={sig.id}
                      type="button"
                      onClick={() => setHighlightSignal((cur) => (cur === sig.id ? null : sig.id))}
                      className={`inline-flex items-center gap-1.5 transition-opacity ${
                        highlightSignal && highlightSignal !== sig.id ? 'opacity-40' : 'opacity-100'
                      }`}
                    >
                      <span
                        className="w-2.5 h-0.5 rounded-full"
                        style={{ backgroundColor: SIGNAL_STROKE[sig.id] }}
                      />
                      <span className="text-slate-300">{sig.shortLabel}</span>
                    </button>
                  ))}
                </div>

                {hoverDay !== null && (
                  <div className="font-mono tabular-nums text-[11px] text-sky-300">
                    D{hoverDay}:{' '}
                    {chartSignals
                      .map((sig) => {
                        const pt = sig.series.find((p) => p.day_id === hoverDay);
                        return `${sig.shortLabel} ${
                          pt && pt.eligible && pt.deviation_score !== null
                            ? pt.deviation_score.toFixed(1)
                            : '—'
                        }`;
                      })
                      .join(' · ')}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </HudStaggerItem>

      {/* 4. Relevant Mission Timeline of Changes */}
      <HudStaggerItem>
      <MobileAccordion
        title={`Mission Timeline of Changes (D${analysis.windowStartDay}–D${currentDay})`}
        badge={`${timeline.length} events`}
      >
      <section className="oc-surface rounded-lg overflow-hidden">
        <div className="px-4 md:px-5 py-3.5 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Mission Timeline of Changes (D{analysis.windowStartDay}–D{currentDay})
          </h3>
          <span className="text-xs text-slate-400">
            Chronological pattern transitions and quality notes
          </span>
        </div>

        {timeline.length === 0 ? (
          <div className="px-4 md:px-5 py-4 flex items-center gap-2 text-xs text-slate-400">
            <Info className="w-4 h-4 text-sky-300 shrink-0" />
            <span>No multi-signal shifts or quality transitions recorded within D{analysis.windowStartDay}–D{currentDay}.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/65">
            {timeline.map((evt) => (
              <div
                key={`${evt.day_id}-${evt.kind}`}
                className="px-4 md:px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-2"
              >
                <div className="flex items-start md:items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectDay?.(evt.day_id)}
                    className="font-mono tabular-nums text-xs font-semibold text-sky-300 hover:text-sky-200 whitespace-nowrap"
                  >
                    Day {evt.day_id}
                  </button>
                  <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                    {evt.date_label}
                  </span>
                  <span className="text-xs text-slate-200">{evt.summary}</span>
                </div>
                <div className="shrink-0">
                  <TierIndicator tier={evt.engineTier} compact />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      </MobileAccordion>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};
