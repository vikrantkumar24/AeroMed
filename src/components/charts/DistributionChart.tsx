import React from 'react';
import type { EarthMetricStats, MetricId } from '../../types/aeromed';
import { ENGINE_CONFIG } from '../../engine/config';

interface DistributionChartProps {
  metricId: MetricId;
  astronautCurrent: number | null;
  personalBaseline: number | null;
  preMissionRef?: number | null;
  earthStats: EarthMetricStats;
  earthComparable?: boolean;
}

export const DistributionChart: React.FC<DistributionChartProps> = ({
  metricId,
  astronautCurrent,
  personalBaseline,
  preMissionRef = null,
  earthStats,
  earthComparable = true,
}) => {
  const spec = ENGINE_CONFIG.metrics[metricId];
  const vals: number[] = earthComparable ? [earthStats.p5, earthStats.p95] : [];
  if (astronautCurrent !== null && Number.isFinite(astronautCurrent)) vals.push(astronautCurrent);
  if (personalBaseline !== null && Number.isFinite(personalBaseline)) vals.push(personalBaseline);
  if (preMissionRef !== null && Number.isFinite(preMissionRef)) vals.push(preMissionRef);
  if (vals.length === 0) vals.push(0, 1);

  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const pad = Math.max(0.5, (max - min) * 0.15);
  const lo = min - pad;
  const hi = max + pad;

  const pct = (v: number) => Math.max(2, Math.min(98, ((v - lo) / (hi - lo)) * 100));

  return (
    <div className="bg-[#090D16] border border-slate-800/80 rounded-lg p-4">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h4 className="text-sm font-medium text-slate-100">{spec.label}</h4>
          <p className="text-xs text-slate-400">
            {earthComparable ? earthStats.measurement_method : 'Earth distribution suppressed (incompatible unit/protocol)'}
          </p>
        </div>
        <div className="text-right font-mono tabular-nums text-xs text-slate-400 shrink-0">
          {earthComparable ? `IQR ${earthStats.iqr_low}–${earthStats.iqr_high} ${spec.unit}` : 'Earth: Suppressed'}
        </div>
      </div>

      {/* Horizontal distribution range bar */}
      <div className="relative h-10 mt-1 mb-2">
        <div className="absolute top-4.5 left-0 right-0 h-1 bg-slate-800 rounded-full" />

        {earthComparable && (
          <>
            <div
              className="absolute top-4 h-2 bg-indigo-500/25 rounded"
              style={{
                left: `${pct(earthStats.p5)}%`,
                width: `${Math.max(2, pct(earthStats.p95) - pct(earthStats.p5))}%`,
              }}
              title={`Earth 5th–95th percentile: ${earthStats.p5} to ${earthStats.p95} ${spec.unit}`}
            />

            <div
              className="absolute top-3 h-4 bg-indigo-500/40 border border-indigo-400/60 rounded-sm"
              style={{
                left: `${pct(earthStats.iqr_low)}%`,
                width: `${Math.max(2, pct(earthStats.iqr_high) - pct(earthStats.iqr_low))}%`,
              }}
              title={`Earth IQR: ${earthStats.iqr_low} to ${earthStats.iqr_high} ${spec.unit}`}
            />

            <div
              className="absolute top-2 w-0.5 h-6 bg-indigo-300"
              style={{ left: `${pct(earthStats.median)}%` }}
              title={`Earth Cohort Median: ${earthStats.median} ${spec.unit}`}
            />
          </>
        )}

        {preMissionRef !== null && Number.isFinite(preMissionRef) && (
          <div
            className="absolute top-1.5 w-0.5 h-7 bg-amber-400"
            style={{ left: `${pct(preMissionRef)}%` }}
            title={`Pre-Mission Reference: ${preMissionRef.toFixed(spec.precision)} ${spec.unit}`}
          />
        )}

        {personalBaseline !== null && Number.isFinite(personalBaseline) && (
          <div
            className="absolute top-2.5 w-3 h-3 bg-emerald-400 border border-[#080C14] rotate-45 -translate-x-1.5"
            style={{ left: `${pct(personalBaseline)}%` }}
            title={`Personal Mission Baseline: ${personalBaseline.toFixed(spec.precision)} ${spec.unit}`}
          />
        )}

        {astronautCurrent !== null && Number.isFinite(astronautCurrent) && (
          <div
            className="absolute top-2.5 w-3.5 h-3.5 rounded-full bg-cyan-400 border-2 border-[#080C14] -translate-x-1.5"
            style={{ left: `${pct(astronautCurrent)}%` }}
            title={`Astronaut Current: ${astronautCurrent.toFixed(spec.precision)} ${spec.unit}`}
          />
        )}
      </div>

      {/* Numeric Summary Row */}
      <div className="grid grid-cols-4 gap-2 pt-2.5 border-t border-slate-800/70 text-xs font-mono tabular-nums">
        <div>
          <span className="text-slate-500 block font-sans">Current</span>
          <span className="text-cyan-300 font-medium">
            {astronautCurrent !== null ? `${astronautCurrent.toFixed(spec.precision)} ${spec.unit}` : 'MISSING'}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block font-sans">Mission Base</span>
          <span className="text-emerald-300 font-medium">
            {personalBaseline !== null ? `${personalBaseline.toFixed(spec.precision)} ${spec.unit}` : 'Collecting'}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block font-sans">Pre-Mission</span>
          <span className="text-amber-300 font-medium">
            {preMissionRef !== null ? `${preMissionRef.toFixed(spec.precision)} ${spec.unit}` : 'Not Logged'}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block font-sans">Earth Med</span>
          <span className="text-indigo-300 font-medium">
            {earthComparable ? `${earthStats.median} ${spec.unit}` : 'N/A'}
          </span>
        </div>
      </div>
    </div>
  );
};
