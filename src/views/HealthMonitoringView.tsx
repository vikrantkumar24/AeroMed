import React, { useState } from 'react';
import { PlusCircle } from 'lucide-react';
import type {
  DailyEvaluation,
  MetricId,
  SignalBaseline,
} from '../types/aeromed';
import { ENGINE_CONFIG } from '../engine/config';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { BaselineBadge, QualityText, SourceModeText } from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

interface HealthMonitoringViewProps {
  astronautId: string;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  onAddManualMeasurement: (entry: {
    day_id: number;
    metric_id: MetricId;
    raw_value: number;
    quality_pass: boolean;
  }) => void;
}

const METRICS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

export const HealthMonitoringView: React.FC<HealthMonitoringViewProps> = ({
  currentDay,
  dailyList,
  baselines,
  onAddManualMeasurement,
}) => {
  const [selectedMetric, setSelectedMetric] = useState<MetricId>('resting_hr');
  const [rangeFilter, setRangeFilter] = useState<'7d' | '14d' | 'baseline' | 'all'>('all');
  const [showRolling, setShowRolling] = useState(true);

  const [manualDay, setManualDay] = useState<number>(currentDay);
  const [manualMetric, setManualMetric] = useState<MetricId>('resting_hr');
  const [manualValue, setManualValue] = useState<string>('64.5');
  const [manualQuality, setManualQuality] = useState<boolean>(true);
  const [formMsg, setFormMsg] = useState<string>('');

  const upToCurrent = dailyList.filter((d) => d.day_id <= currentDay);
  const filteredDaily =
    rangeFilter === '7d'
      ? upToCurrent.slice(-7)
      : rangeFilter === '14d'
      ? upToCurrent.slice(-14)
      : rangeFilter === 'baseline'
      ? upToCurrent.filter((d) => d.day_id <= 14)
      : upToCurrent;

  const spec = ENGINE_CONFIG.metrics[selectedMetric];
  const base = baselines[selectedMetric];

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(manualValue);
    if (!Number.isFinite(num)) {
      setFormMsg('Enter a finite numeric reading.');
      return;
    }
    if (manualMetric === 'hrv_rmssd' && num <= 0) {
      setFormMsg('HRV RMSSD must be strictly greater than 0 ms.');
      return;
    }
    onAddManualMeasurement({
      day_id: manualDay,
      metric_id: manualMetric,
      raw_value: num,
      quality_pass: manualQuality,
    });
    setFormMsg(`Saved MANUAL ENTRY for Day ${manualDay} (${ENGINE_CONFIG.metrics[manualMetric].shortLabel}: ${num}).`);
  };

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Signal Audit &amp; Manual Entry
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Scored wearable signals, baseline anchors, and quality tags.
          </p>
        </div>

        {/* Date range segmented control */}
        <JellySegmentedControl
          layoutId="monitoring-range-filter"
          ariaLabel="Signal audit range filter"
          size="xs"
          value={rangeFilter}
          onChange={(r) => setRangeFilter(r)}
          options={[
            { id: 'all', label: 'Mission' },
            { id: '14d', label: '14d' },
            { id: '7d', label: '7d' },
            { id: 'baseline', label: 'D1–14' },
          ]}
        />
      </div>
      </HudStaggerItem>

      {/* Metric Switcher */}
      <HudStaggerItem>
      <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2.5 md:gap-2">
        <JellySegmentedControl
          layoutId="monitoring-metric-tabs"
          ariaLabel="Signal audit metric selector"
          value={selectedMetric}
          onChange={(m) => setSelectedMetric(m)}
          options={METRICS.map((m) => ({
            id: m,
            label: ENGINE_CONFIG.metrics[m].label,
          }))}
          className="w-full md:w-auto"
        />

        <label className="md:ml-auto inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showRolling}
            onChange={(e) => setShowRolling(e.target.checked)}
            className="accent-cyan-400"
          />
          <span>28d rolling (display only)</span>
        </label>
      </div>
      </HudStaggerItem>

      {/* Interactive Chart + Baseline Metadata */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">{spec.label}</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {spec.method} · Bad direction: {spec.badDirection}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
            <BaselineBadge status={base.status} collectingDay={base.collecting_day} />
            <span className="text-slate-300">
              Med{' '}
              <span className="font-medium text-slate-100">
                {base.raw_median_display !== null
                  ? `${base.raw_median_display.toFixed(spec.precision)} ${spec.unit}`
                  : 'N/A'}
              </span>
            </span>
            <span className="text-slate-400">
              MAD <span className="font-medium text-slate-200">{base.mad !== null ? base.mad.toFixed(3) : 'N/A'}</span>
            </span>
          </div>
        </div>

        <TelemetryChart
          metricId={selectedMetric}
          daily={filteredDaily}
          baseline={base}
          showRolling28d={showRolling}
          selectedDay={currentDay}
          height={265}
        />
      </section>
      </HudStaggerItem>

      {/* Manual Measurement Entry */}
      <HudStaggerItem>
      <MobileAccordion title="Log Manual Reading" badge="Manual">
        <section className="oc-surface rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Log Manual Reading
            </h3>
            <span className="text-xs font-mono text-indigo-300">MANUAL ENTRY</span>
          </div>

          <form onSubmit={handleManualSubmit} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Mission Day</label>
              <input
                type="number"
                min={1}
                max={60}
                value={manualDay}
                onChange={(e) => setManualDay(Number(e.target.value))}
                className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Signal</label>
              <select
                value={manualMetric}
                onChange={(e) => setManualMetric(e.target.value as MetricId)}
                className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                {METRICS.map((m) => (
                  <option key={m} value={m}>
                    {ENGINE_CONFIG.metrics[m].shortLabel} ({ENGINE_CONFIG.metrics[m].unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Value ({ENGINE_CONFIG.metrics[manualMetric].unit})
              </label>
              <input
                type="number"
                step="0.01"
                value={manualValue}
                onChange={(e) => setManualValue(e.target.value)}
                className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Quality</label>
              <select
                value={manualQuality ? 'true' : 'false'}
                onChange={(e) => setManualQuality(e.target.value === 'true')}
                className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="true">Eligible</option>
                <option value="false">Exclude</option>
              </select>
            </div>
            <button
              type="submit"
              className="hud-btn-indigo px-4 py-1.5 rounded-md bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-400/45 text-white text-xs font-medium"
            >
              Save Reading
            </button>
          </form>
          {formMsg && <p className="text-xs text-cyan-300 font-mono">{formMsg}</p>}
        </section>
      </MobileAccordion>
      </HudStaggerItem>

      {/* Daily Telemetry Audit Table */}
      <HudStaggerItem>
      <MobileAccordion title={`Daily Audit (${spec.shortLabel})`} badge={`${filteredDaily.length} days`}>
        <section className="oc-surface rounded-lg overflow-hidden">
          <div className="px-4 md:px-5 py-3 border-b border-slate-800/70 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              Daily Audit ({spec.shortLabel})
            </h3>
            <span className="text-xs font-mono text-slate-400">{filteredDaily.length} days</span>
          </div>
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#090D16] text-slate-400 border-b border-slate-800/80 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Day</th>
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 text-right font-medium">Value</th>
                  <th className="py-2.5 px-3 text-right font-medium">Diff</th>
                  <th className="py-2.5 px-3 text-right font-medium">Score M</th>
                  <th className="py-2.5 px-3 text-right font-medium">Concern c</th>
                  <th className="py-2.5 px-3 font-medium">Quality</th>
                  <th className="py-2.5 px-3 font-medium">Source</th>
                  <th className="py-2.5 px-3 font-medium">Tier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {[...filteredDaily].reverse().map((d) => {
                  const s = d.signals[selectedMetric];
                  return (
                    <tr key={d.day_id} className="hover:bg-slate-800/25">
                      <td className="py-2 px-3 text-slate-200">D{d.day_id}</td>
                      <td className="py-2 px-3 text-slate-400">{d.date_label}</td>
                      <td className="py-2 px-3 text-right text-slate-100">
                        {s.raw_value !== null ? `${s.raw_value.toFixed(spec.precision)} ${spec.unit}` : 'MISSING'}
                      </td>
                      <td className="py-2 px-3 text-right text-cyan-300">
                        {s.raw_diff !== null
                          ? `${s.raw_diff >= 0 ? '+' : ''}${s.raw_diff.toFixed(spec.precision)} ${spec.unit}${
                              base.raw_median_display !== null
                                ? ` (vs ${base.raw_median_display.toFixed(spec.precision)} ${spec.unit})`
                                : ''
                            }`
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-300">
                        {s.score_m !== null ? s.score_m.toFixed(2) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">
                        {s.concern_c !== null ? s.concern_c.toFixed(2) : 'None'}
                      </td>
                      <td className="py-2 px-3">
                        <QualityText confidence={s.quality.confidence} />
                      </td>
                      <td className="py-2 px-3">
                        <SourceModeText mode={s.source_mode} />
                      </td>
                      <td className="py-2 px-3 text-slate-200">{d.shown_tier}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </MobileAccordion>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};
