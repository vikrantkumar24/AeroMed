import React, { useState } from 'react';
import type { DailyEvaluation, EarthMetricStats, MetricId, SignalBaseline } from '../../types/aeromed';
import { ENGINE_CONFIG } from '../../engine/config';

interface TelemetryChartProps {
  metricId: MetricId;
  daily: DailyEvaluation[];
  baseline: SignalBaseline;
  earthStats?: EarthMetricStats;
  showEarthBand?: boolean;
  showRolling28d?: boolean;
  preMissionRef?: number | null;
  selectedDay?: number;
  onSelectDay?: (day: number) => void;
  height?: number;
  compact?: boolean;
}

export const TelemetryChart: React.FC<TelemetryChartProps> = ({
  metricId,
  daily,
  baseline,
  earthStats,
  showEarthBand = false,
  showRolling28d = false,
  preMissionRef = null,
  selectedDay,
  onSelectDay,
  height = 236,
  compact = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const spec = ENGINE_CONFIG.metrics[metricId];

  const width = compact ? 520 : 760;
  const pad = compact
    ? { top: 18, right: 14, bottom: 24, left: 42 }
    : { top: 22, right: 20, bottom: 32, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  if (daily.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center border border-slate-800/80 rounded-lg bg-[#090D16] text-sm text-slate-400">
        No telemetry records in the selected window.
      </div>
    );
  }

  const values: number[] = [];
  let hasMissing = false;
  daily.forEach((d) => {
    const s = d.signals[metricId];
    const v = s?.raw_value;
    if (v !== null && v !== undefined && Number.isFinite(v) && s?.quality.eligible) {
      values.push(v);
    } else {
      hasMissing = true;
    }
  });
  if (baseline.raw_median_display !== null && Number.isFinite(baseline.raw_median_display)) {
    values.push(baseline.raw_median_display);
  }
  if (baseline.median !== null && baseline.mad !== null && baseline.mad > 0) {
    const upper =
      metricId === 'hrv_rmssd'
        ? Math.exp(baseline.median + baseline.mad / 0.6745)
        : baseline.median + baseline.mad / 0.6745;
    const lower =
      metricId === 'hrv_rmssd'
        ? Math.exp(baseline.median - baseline.mad / 0.6745)
        : baseline.median - baseline.mad / 0.6745;
    if (Number.isFinite(upper)) values.push(upper);
    if (Number.isFinite(lower)) values.push(lower);
  }
  if (showEarthBand && earthStats) {
    values.push(earthStats.iqr_low, earthStats.iqr_high, earthStats.median);
  }
  if (preMissionRef !== null && preMissionRef !== undefined && Number.isFinite(preMissionRef)) {
    values.push(preMissionRef);
  }

  const rawMin = values.length > 0 ? Math.min(...values) : 0;
  const rawMax = values.length > 0 ? Math.max(...values) : 10;
  const span = Math.max(0.5, rawMax - rawMin);
  const yMin = rawMin - span * 0.16;
  const yMax = rawMax + span * 0.16;

  const xForIdx = (i: number) =>
    daily.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (daily.length - 1)) * plotW;
  const yForVal = (v: number) => pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  // Segmented SVG paths so missing/ineligible days never interpolate across gaps
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let currentSeg: Array<{ x: number; y: number }> = [];

  daily.forEach((d, i) => {
    const s = d.signals[metricId];
    if (s && s.raw_value !== null && s.quality.eligible) {
      currentSeg.push({ x: xForIdx(i), y: yForVal(s.raw_value) });
    } else {
      if (currentSeg.length > 0) {
        segments.push(currentSeg);
        currentSeg = [];
      }
    }
  });
  if (currentSeg.length > 0) segments.push(currentSeg);

  const rollingPath = showRolling28d
    ? daily
        .map((d, i) => {
          const r = d.rolling_28d[metricId];
          if (!r || !r.ready || !Number.isFinite(r.median)) return null;
          return { x: xForIdx(i), y: yForVal(r.median) };
        })
        .filter((p): p is { x: number; y: number } => p !== null)
    : [];

  const baselineY =
    baseline.raw_median_display !== null && Number.isFinite(baseline.raw_median_display)
      ? yForVal(baseline.raw_median_display)
      : null;

  let bandTopY: number | null = null;
  let bandBotY: number | null = null;
  if (baseline.median !== null && baseline.mad !== null && baseline.mad > 0) {
    const upper =
      metricId === 'hrv_rmssd'
        ? Math.exp(baseline.median + baseline.mad / 0.6745)
        : baseline.median + baseline.mad / 0.6745;
    const lower =
      metricId === 'hrv_rmssd'
        ? Math.exp(baseline.median - baseline.mad / 0.6745)
        : baseline.median - baseline.mad / 0.6745;
    bandTopY = yForVal(Math.min(yMax, upper));
    bandBotY = yForVal(Math.max(yMin, lower));
  }

  const baselineIndices = daily
    .map((d, i) => (d.day_id >= baseline.window_days[0] && d.day_id <= baseline.window_days[1] ? i : -1))
    .filter((i) => i >= 0);

  const activeHover = hoverIdx !== null ? daily[hoverIdx] : null;
  const hoverSignal = activeHover ? activeHover.signals[metricId] : null;

  const yTicks = compact
    ? [0, 0.5, 1].map((t) => yMin + t * (yMax - yMin))
    : [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin));

  return (
    <div className="relative w-full select-none">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible cursor-crosshair"
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Unit label above Y-axis */}
        <text
          x={pad.left - 6}
          y={11}
          textAnchor="end"
          className="fill-slate-400 text-[10px] font-mono"
        >
          {spec.unit}
        </text>

        {/* Horizontal grid lines */}
        {yTicks.map((val, idx) => {
          const y = yForVal(val);
          return (
            <g key={idx}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#172031"
                strokeWidth={1}
                strokeDasharray={idx === 0 ? undefined : '2 3'}
              />
              <text
                x={pad.left - 6}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono tabular-nums"
              >
                {val.toFixed(metricId === 'sleep_timing' ? 0 : 1)}
              </text>
            </g>
          );
        })}

        {/* Baseline collection window highlight (Days 1..14) */}
        {baselineIndices.length > 1 && (
          <rect
            x={xForIdx(baselineIndices[0])}
            y={pad.top}
            width={Math.max(
              4,
              xForIdx(baselineIndices[baselineIndices.length - 1]) - xForIdx(baselineIndices[0])
            )}
            height={plotH}
            fill="#10B981"
            fillOpacity={0.05}
          />
        )}

        {/* Earth IQR band */}
        {showEarthBand && earthStats && (
          <g>
            <rect
              x={pad.left}
              y={yForVal(Math.min(yMax, earthStats.iqr_high))}
              width={plotW}
              height={Math.max(
                2,
                yForVal(Math.max(yMin, earthStats.iqr_low)) -
                  yForVal(Math.min(yMax, earthStats.iqr_high))
              )}
              fill="#6366F1"
              fillOpacity={0.09}
            />
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yForVal(earthStats.median)}
              y2={yForVal(earthStats.median)}
              stroke="#818CF8"
              strokeWidth={1.2}
              strokeDasharray="5 4"
            />
          </g>
        )}

        {/* Personal Normal Range (D1..14 MAD Band & Median) */}
        {bandTopY !== null && bandBotY !== null && (
          <rect
            x={pad.left}
            y={bandTopY}
            width={plotW}
            height={Math.max(2, bandBotY - bandTopY)}
            fill="#10B981"
            fillOpacity={0.14}
          />
        )}
        {baselineY !== null && (
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={baselineY}
            y2={baselineY}
            stroke="#10B981"
            strokeWidth={1.25}
            strokeDasharray="4 4"
          />
        )}

        {/* Optional Pre-Mission Personal Reference Line */}
        {preMissionRef !== null && preMissionRef !== undefined && Number.isFinite(preMissionRef) && (
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={yForVal(preMissionRef)}
            y2={yForVal(preMissionRef)}
            stroke="#F59E0B"
            strokeWidth={1.2}
            strokeDasharray="2 4"
          />
        )}

        {/* Rolling 28-day display-only curve */}
        {rollingPath.length > 1 && (
          <path
            d={rollingPath.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
            fill="none"
            stroke="#94A3B8"
            strokeWidth={1.2}
            strokeDasharray="3 3"
          />
        )}

        {/* Primary Signal Segmented Lines */}
        {segments.map((seg, sIdx) =>
          seg.length > 1 ? (
            <path
              key={sIdx}
              d={seg.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
              fill="none"
              stroke="#22D3EE"
              strokeWidth={1.9}
              strokeLinejoin="round"
            />
          ) : null
        )}

        {/* Day Points & Current Day Marker */}
        {daily.map((d, i) => {
          const s = d.signals[metricId];
          const x = xForIdx(i);
          const isSelected = selectedDay === d.day_id;

          if (!s || s.raw_value === null || !s.quality.eligible) {
            return (
              <g key={d.day_id}>
                {isSelected && (
                  <g>
                    <line
                      x1={x}
                      x2={x}
                      y1={pad.top}
                      y2={pad.top + plotH}
                      stroke="#38BDF8"
                      strokeWidth={1.6}
                      strokeDasharray="3 2"
                    />
                    <text
                      x={x}
                      y={pad.top - 5}
                      textAnchor="middle"
                      className="fill-sky-300 text-[9px] font-mono font-semibold"
                    >
                      D{d.day_id}
                    </text>
                  </g>
                )}
                <line
                  x1={x}
                  x2={x}
                  y1={pad.top}
                  y2={pad.top + plotH}
                  stroke="#334155"
                  strokeWidth={1}
                  strokeDasharray="2 4"
                  opacity={0.35}
                />
                <circle
                  cx={x}
                  cy={pad.top + plotH - 6}
                  r={isSelected ? 4 : 2.6}
                  fill="#080C14"
                  stroke={isSelected ? '#38BDF8' : '#64748B'}
                  strokeWidth={1.25}
                  strokeDasharray="2 1"
                />
              </g>
            );
          }

          const y = yForVal(s.raw_value);
          const tierColor =
            d.shown_tier === 'Escalate'
              ? '#EF4444'
              : d.shown_tier === 'Act'
              ? '#F97316'
              : d.shown_tier === 'Watch'
              ? '#F59E0B'
              : '#22D3EE';

          return (
            <g key={d.day_id}>
              {isSelected && (
                <g>
                  <line
                    x1={x}
                    x2={x}
                    y1={pad.top}
                    y2={pad.top + plotH}
                    stroke="#38BDF8"
                    strokeWidth={1.6}
                    opacity={0.85}
                  />
                  <text
                    x={x}
                    y={pad.top - 5}
                    textAnchor="middle"
                    className="fill-sky-300 text-[9px] font-mono font-semibold"
                  >
                    D{d.day_id}
                  </text>
                  <circle
                    cx={x}
                    cy={y}
                    r={6.5}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth={1.5}
                    opacity={0.8}
                  />
                </g>
              )}
              <circle
                cx={x}
                cy={y}
                r={hoverIdx === i || isSelected ? 4.4 : d.shown_tier !== 'None' ? 3.2 : compact ? 2.0 : 2.5}
                fill={tierColor}
                stroke="#080C14"
                strokeWidth={1.1}
              />
            </g>
          );
        })}

        {/* Hover Crosshair */}
        {hoverIdx !== null && (
          <line
            x1={xForIdx(hoverIdx)}
            x2={xForIdx(hoverIdx)}
            y1={pad.top}
            y2={pad.top + plotH}
            stroke="#94A3B8"
            strokeWidth={1}
            strokeDasharray="2 2"
          />
        )}

        {/* X Axis Day Labels */}
        {daily.map((d, i) => {
          if (compact) {
            const showTick =
              d.day_id === 1 ||
              d.day_id === 14 ||
              d.day_id === 30 ||
              d.day_id === 45 ||
              i === daily.length - 1;
            if (!showTick) return null;
          } else {
            const step = daily.length > 25 ? 5 : daily.length > 12 ? 3 : 1;
            if (i !== 0 && i !== daily.length - 1 && d.day_id % step !== 0) return null;
          }
          return (
            <text
              key={d.day_id}
              x={xForIdx(i)}
              y={height - 7}
              textAnchor="middle"
              className="fill-slate-500 text-[10px] font-mono tabular-nums"
            >
              D{d.day_id}
            </text>
          );
        })}

        {/* Invisible Hover Hit Targets */}
        {daily.map((d, i) => {
          const sliceW = plotW / Math.max(1, daily.length);
          return (
            <rect
              key={`hit-${d.day_id}`}
              x={xForIdx(i) - sliceW / 2}
              y={pad.top}
              width={sliceW}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
              onClick={() => onSelectDay?.(d.day_id)}
            />
          );
        })}
      </svg>

      {/* Legend & Fixed-Height Hover Readout */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 min-h-[24px] text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
            <span>Series ({spec.unit})</span>
          </span>
          {baselineY !== null && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2 rounded-[2px] bg-emerald-500/25 border border-emerald-400/60 inline-block" />
              <span>
                Normal (D1–14: {baseline.raw_median_display?.toFixed(spec.precision)})
              </span>
            </span>
          )}
          {selectedDay !== undefined && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-0.5 h-3 bg-sky-400 inline-block" />
              <span>Today (D{selectedDay})</span>
            </span>
          )}
          {!compact && showEarthBand && earthStats && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t border-dashed border-indigo-400 inline-block" />
              <span>Earth Med ({earthStats.median})</span>
            </span>
          )}
          {!compact && showRolling28d && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t border-dashed border-slate-400 inline-block" />
              <span>28d Rolling</span>
            </span>
          )}
          {!compact && hasMissing && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full border border-dashed border-slate-500 inline-block" />
              <span>Missing</span>
            </span>
          )}
        </div>

        <div className="font-mono tabular-nums text-[11px] text-slate-300">
          {activeHover && hoverSignal ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0D131F] border border-slate-800">
              <span className="text-cyan-300">D{activeHover.day_id}</span>
              <span className="text-slate-500">·</span>
              <span>
                {hoverSignal.raw_value !== null && hoverSignal.quality.eligible
                  ? `${hoverSignal.raw_value.toFixed(spec.precision)} ${spec.unit}`
                  : 'MISSING'}
              </span>
              <span className="text-slate-500">·</span>
              <span>c={hoverSignal.concern_c !== null ? hoverSignal.concern_c.toFixed(1) : '—'}</span>
            </span>
          ) : (
            !compact && <span className="text-slate-500">Hover or click any day to inspect</span>
          )}
        </div>
      </div>
    </div>
  );
};
