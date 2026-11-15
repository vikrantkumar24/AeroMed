import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import type {
  AstronautProfile,
  DailyEvaluation,
  EarthMetricStats,
  ExerciseRecord,
  MetricId,
  SignalBaseline,
} from '../types/aeromed';
import { ENGINE_CONFIG } from '../engine/config';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { SleepTimelineChart } from '../components/charts/SleepTimelineChart';
import {
  BaselineBadge,
  QualityText,
  SIGNAL_PLAIN_ENGLISH_TOOLTIPS,
  SourceModeText,
  TermTooltip,
} from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

export const CardiovascularView: React.FC<{
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  earthStats: Record<MetricId, EarthMetricStats>;
  exercise: ExerciseRecord[];
}> = ({ profile, currentDay, dailyList, baselines, earthStats, exercise }) => {
  const [showTech, setShowTech] = useState(false);
  const [activeChart, setActiveChart] = useState<'resting_hr' | 'hrv_rmssd'>('resting_hr');
  const [showEarthOverlay, setShowEarthOverlay] = useState(false);

  const visible = dailyList.filter((d) => d.day_id <= currentDay);
  const latest = visible[visible.length - 1];
  const validHrs = visible
    .map((d) => d.signals.resting_hr.raw_value)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const avgHr = validHrs.length ? validHrs.reduce((a, b) => a + b, 0) / validHrs.length : null;
  const minHr = validHrs.length ? Math.min(...validHrs) : null;
  const maxHr = validHrs.length ? Math.max(...validHrs) : null;
  const todayEx = exercise.find((e) => e.day_id === currentDay);

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Cardiovascular Health
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              <TermTooltip
                term="Resting HR"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.resting_hr}
              />{' '}
              and{' '}
              <TermTooltip
                term="HRV (RMSSD)"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.hrv_rmssd}
              />{' '}
              vs. {profile.callsign}&apos;s personal baseline.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowTech((v) => !v)}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/80 bg-[#0D131F]/70 backdrop-blur-md text-xs text-slate-200"
          >
            <span>{showTech ? 'Hide Technical Details' : 'Technical Details'}</span>
            {showTech ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </HudStaggerItem>

      {/* Essential Summary Strip */}
      <HudStaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3 font-mono tabular-nums">
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">
              <TermTooltip
                term="Resting Heart Rate"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.resting_hr}
              />
            </span>
            <span className="text-2xl font-semibold text-slate-100 mt-1 block">
              {latest?.signals.resting_hr.raw_value?.toFixed(1) ?? 'MISSING'}{' '}
              <span className="text-xs text-slate-400 font-normal">bpm</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-1">
              {latest?.signals.resting_hr.raw_diff !== null && latest?.signals.resting_hr.raw_diff !== undefined
                ? `Δ ${latest.signals.resting_hr.raw_diff >= 0 ? '+' : ''}${latest.signals.resting_hr.raw_diff.toFixed(1)} bpm vs ${baselines.resting_hr.raw_median_display?.toFixed(1) ?? '—'} bpm base · `
                : ''}
              Avg {avgHr?.toFixed(1) ?? '—'} · {minHr?.toFixed(0) ?? '—'}–{maxHr?.toFixed(0) ?? '—'} bpm
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">
              <TermTooltip
                term="HRV (RMSSD)"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.hrv_rmssd}
              />
            </span>
            <span className="text-2xl font-semibold text-slate-100 mt-1 block">
              {latest?.signals.hrv_rmssd.raw_value?.toFixed(1) ?? 'MISSING'}{' '}
              <span className="text-xs text-slate-400 font-normal">ms</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-1">
              {latest?.signals.hrv_rmssd.raw_diff !== null && latest?.signals.hrv_rmssd.raw_diff !== undefined
                ? `Δ ${latest.signals.hrv_rmssd.raw_diff >= 0 ? '+' : ''}${latest.signals.hrv_rmssd.raw_diff.toFixed(1)} ms vs `
                : 'Base '}
              {baselines.hrv_rmssd.raw_median_display?.toFixed(1) ?? 'Collecting'} ms base
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">Baseline HR</span>
            <span className="text-2xl font-semibold text-emerald-300 mt-1 block">
              {baselines.resting_hr.raw_median_display?.toFixed(1) ?? '—'}{' '}
              <span className="text-xs text-slate-400 font-normal">bpm</span>
            </span>
            <div className="mt-1">
              <BaselineBadge status={baselines.resting_hr.status} collectingDay={baselines.resting_hr.collecting_day} />
            </div>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">Day {currentDay} Activity</span>
            <span className="text-lg font-semibold text-slate-100 mt-1 block">
              {todayEx ? `${todayEx.aerobic_min}m / ${todayEx.resistance_min}m` : 'Rest / Unlogged'}
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-1">
              {todayEx ? `${todayEx.equipment} · ${todayEx.adherence_status}` : 'Aerobic / Resistance'}
            </span>
          </div>
        </div>
      </HudStaggerItem>

      {showTech && (
        <HudStaggerItem>
          <div className="oc-surface rounded-lg grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800/70 text-xs font-mono tabular-nums">
            <div className="p-3.5">
              <span className="font-sans text-slate-500 block">Log-Transformed HRV</span>
              <span className="text-slate-200 mt-0.5 block">
                ln(RMSSD) = {latest?.signals.hrv_rmssd.transformed_value?.toFixed(3) ?? '—'} (MAD:{' '}
                {baselines.hrv_rmssd.mad?.toFixed(3) ?? '—'})
              </span>
            </div>
            <div className="p-3.5">
              <span className="font-sans text-slate-500 block">Day {currentDay} Concern (c)</span>
              <span className="text-slate-200 mt-0.5 block">
                HR c={latest?.signals.resting_hr.concern_c?.toFixed(2) ?? 'None'} · HRV c=
                {latest?.signals.hrv_rmssd.concern_c?.toFixed(2) ?? 'None'}
              </span>
            </div>
            <div className="p-3.5">
              <span className="font-sans text-slate-500 block">Method</span>
              <span className="font-sans text-slate-300 mt-0.5 block">{ENGINE_CONFIG.metrics.hrv_rmssd.method}</span>
            </div>
          </div>
        </HudStaggerItem>
      )}

      {/* Interactive Chart */}
      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <JellySegmentedControl
              layoutId="cardio-chart-metric"
              size="sm"
              ariaLabel="Cardiovascular Chart Signal"
              value={activeChart}
              onChange={setActiveChart}
              options={[
                { id: 'resting_hr', label: 'Resting HR (bpm)' },
                { id: 'hrv_rmssd', label: 'HRV · RMSSD (ms)' },
              ]}
            />

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={showEarthOverlay}
                onChange={(e) => setShowEarthOverlay(e.target.checked)}
                className="accent-indigo-400"
              />
              <span>Overlay Synthetic Earth IQR</span>
            </label>
          </div>

          <TelemetryChart
            metricId={activeChart}
            daily={visible}
            baseline={baselines[activeChart]}
            earthStats={earthStats[activeChart]}
            showEarthBand={showEarthOverlay}
            selectedDay={currentDay}
            height={250}
          />
        </section>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};

export const SleepCircadianView: React.FC<{
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  earthStats: Record<MetricId, EarthMetricStats>;
  dayCycleMinutes: number;
}> = ({ profile, currentDay, dailyList, baselines, earthStats, dayCycleMinutes }) => {
  const [showTrendCharts, setShowTrendCharts] = useState(false);
  const visible = dailyList.filter((d) => d.day_id <= currentDay);
  const latest = visible[visible.length - 1];
  const last5Valid = visible.slice(-5).filter((d) => d.signals.sleep_timing.quality.eligible).length;

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Sleep &amp; Circadian Rhythm
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Duration and timing vs. planned schedule. Sleep staging (REM/Deep) is not claimed without polysomnography.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowTrendCharts((v) => !v)}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/80 bg-[#0D131F]/70 backdrop-blur-md text-xs text-slate-200"
          >
            <span>{showTrendCharts ? 'Hide Detailed Charts' : 'Duration & Drift Charts'}</span>
            {showTrendCharts ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3 font-mono tabular-nums">
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">
              <TermTooltip
                term="Sleep Duration"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.sleep_duration}
              />
            </span>
            <span className="text-2xl font-semibold text-slate-100 mt-1 block">
              {latest?.signals.sleep_duration.raw_value?.toFixed(2) ?? 'MISSING'}{' '}
              <span className="text-xs text-slate-400 font-normal">h</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-1">
              {latest?.signals.sleep_duration.raw_diff !== null && latest?.signals.sleep_duration.raw_diff !== undefined
                ? `Δ ${latest.signals.sleep_duration.raw_diff >= 0 ? '+' : ''}${latest.signals.sleep_duration.raw_diff.toFixed(2)} h vs `
                : 'Base '}
              {baselines.sleep_duration.raw_median_display?.toFixed(2) ?? 'Collecting'} h base
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">
              <TermTooltip
                term="Sleep Timing"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.sleep_timing}
              />
            </span>
            <span className="text-2xl font-semibold text-slate-100 mt-1 block">
              {latest?.signals.sleep_timing.raw_value !== null && latest?.signals.sleep_timing.raw_value !== undefined
                ? `${latest.signals.sleep_timing.raw_value >= 0 ? '+' : ''}${latest.signals.sleep_timing.raw_value.toFixed(0)}`
                : 'MISSING'}{' '}
              <span className="text-xs text-slate-400 font-normal">min</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-1">
              {latest?.signals.sleep_timing.raw_diff !== null && latest?.signals.sleep_timing.raw_diff !== undefined
                ? `Δ ${latest.signals.sleep_timing.raw_diff >= 0 ? '+' : ''}${latest.signals.sleep_timing.raw_diff.toFixed(0)} min vs `
                : 'Base '}
              {baselines.sleep_timing.raw_median_display !== null
                ? `${baselines.sleep_timing.raw_median_display >= 0 ? '+' : ''}${baselines.sleep_timing.raw_median_display.toFixed(0)} min base`
                : 'Collecting'}
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">5-Night Consistency</span>
            <span className="text-2xl font-semibold text-slate-100 mt-1 block">{last5Valid}/5</span>
            <span className="text-xs font-sans text-slate-500 block mt-0.5">
              {last5Valid >= 3 ? 'Meets ≥3/5 valid nights' : 'Below 3/5 threshold'}
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">Mission Cycle</span>
            <span className="text-2xl font-semibold text-cyan-300 mt-1 block">
              {dayCycleMinutes} <span className="text-xs text-slate-400 font-normal">min</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-0.5">
              Earth Day (24h 00m)
            </span>
          </div>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5">
          <SleepTimelineChart
            daily={visible}
            plannedStartUtc={profile.plannedSleepStartUtc}
            plannedHours={profile.plannedSleepHours}
            dayCycleMinutes={dayCycleMinutes}
          />
        </section>
      </HudStaggerItem>

      {showTrendCharts && (
        <HudStaggerItem>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <section className="oc-surface rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Sleep Duration (hours)</h3>
              <TelemetryChart
                metricId="sleep_duration"
                daily={visible}
                baseline={baselines.sleep_duration}
                earthStats={earthStats.sleep_duration}
                showEarthBand
                selectedDay={currentDay}
                height={220}
              />
            </section>
            <section className="oc-surface rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Sleep Timing Residual (min)</h3>
              <TelemetryChart
                metricId="sleep_timing"
                daily={visible}
                baseline={baselines.sleep_timing}
                earthStats={earthStats.sleep_timing}
                showEarthBand
                selectedDay={currentDay}
                height={220}
              />
            </section>
          </div>
        </HudStaggerItem>
      )}
    </HudStaggerGroup>
  );
};

export const TemperatureView: React.FC<{
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  earthStats: Record<MetricId, EarthMetricStats>;
}> = ({ currentDay, dailyList, baselines, earthStats }) => {
  const visible = dailyList.filter((d) => d.day_id <= currentDay);
  const latest = visible[visible.length - 1]?.signals.skin_temp_dev;

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Peripheral Skin Temperature
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Nightly wrist thermistor trend vs. personal baseline.
          </p>
        </div>
      </HudStaggerItem>

      {/* Explicit Core vs Skin Warning */}
      <HudStaggerItem>
        <div className="bg-amber-500/8 backdrop-blur-md border border-amber-500/30 rounded-lg px-4 py-3 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-100/90 leading-relaxed">
            <strong className="font-medium">Peripheral Skin Temperature ≠ Core Body Temperature:</strong> Reflects local blood flow and cabin thermal conditions; never indicates internal core temperature or confirms fever.
          </p>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3 font-mono tabular-nums">
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">
              <TermTooltip
                term="Skin Temp (Nightly)"
                explanation={SIGNAL_PLAIN_ENGLISH_TOOLTIPS.skin_temp_dev}
              />
            </span>
            <span className="text-2xl font-semibold text-slate-100 mt-1 block">
              {latest?.raw_value?.toFixed(2) ?? 'MISSING'} <span className="text-xs text-slate-400 font-normal">°C</span>
            </span>
          </div>
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">Personal Baseline</span>
            <span className="text-2xl font-semibold text-emerald-300 mt-1 block">
              {baselines.skin_temp_dev.raw_median_display?.toFixed(2) ?? '—'}{' '}
              <span className="text-xs text-slate-400 font-normal">°C</span>
            </span>
          </div>
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">Change vs Baseline</span>
            <span className="text-2xl font-semibold text-cyan-300 mt-1 block">
              {latest?.raw_diff !== null && latest?.raw_diff !== undefined
                ? `${latest.raw_diff >= 0 ? '+' : ''}${latest.raw_diff.toFixed(2)}`
                : 'N/A'}{' '}
              <span className="text-xs text-slate-400 font-normal">°C</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-1">
              vs {baselines.skin_temp_dev.raw_median_display?.toFixed(2) ?? '—'} °C personal base
            </span>
          </div>
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">Earth Synthetic Median</span>
            <span className="text-2xl font-semibold text-indigo-300 mt-1 block">
              {earthStats.skin_temp_dev.median} <span className="text-xs text-slate-400 font-normal">°C</span>
            </span>
          </div>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Nightly Skin Temperature Trend (°C)
          </h3>
          <TelemetryChart
            metricId="skin_temp_dev"
            daily={visible}
            baseline={baselines.skin_temp_dev}
            earthStats={earthStats.skin_temp_dev}
            showEarthBand
            selectedDay={currentDay}
            height={250}
          />
        </section>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};

export const PhysicalActivityView: React.FC<{
  astronautId: string;
  currentDay: number;
  exercise: ExerciseRecord[];
  onAddExercise: (rec: Omit<ExerciseRecord, 'id' | 'timestamp'>) => void;
}> = ({ astronautId, currentDay, exercise, onAddExercise }) => {
  const [aerobic, setAerobic] = useState(30);
  const [resistance, setResistance] = useState(45);
  const [wearHours, setWearHours] = useState(22);
  const [equipment, setEquipment] = useState<ExerciseRecord['equipment']>('ARED');
  const [notes, setNotes] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const status: ExerciseRecord['adherence_status'] =
      wearHours < 16 ? 'Insufficient Wear' : aerobic + resistance >= 45 ? 'Completed' : 'Partial';
    onAddExercise({
      astronaut_id: astronautId,
      day_id: currentDay,
      aerobic_min: aerobic,
      resistance_min: resistance,
      wear_hours: wearHours,
      invalid_minutes_ratio: wearHours < 16 ? 0.3 : 0.04,
      equipment,
      adherence_status: status,
      notes: notes || 'Logged via activity countermeasure panel.',
      source_mode: 'MANUAL_ENTRY',
    });
    setNotes('');
  };

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Activity &amp; Recovery Countermeasures
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 max-w-3xl">
            NASA-STD-3001 Rev C 4.6.2 [V1 4024] &amp; 4.1.3 [V1 4003]: strength and aerobic targets are ≥80% pre-mission baseline (4.3.4 sets no 150 min/d cutoff; any minute target is{' '}
            <span className="font-mono text-amber-300">PROPOSED</span>). Missing logs stay unknown, never zero.
          </p>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Log Day {currentDay} Session
          </h3>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Aerobic (min)</label>
              <input
                type="number"
                min={0}
                max={180}
                value={aerobic}
                onChange={(e) => setAerobic(Number(e.target.value))}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Resistance (min)</label>
              <input
                type="number"
                min={0}
                max={180}
                value={resistance}
                onChange={(e) => setResistance(Number(e.target.value))}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Wear Hours</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={24}
                value={wearHours}
                onChange={(e) => setWearHours(Number(e.target.value))}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Equipment</label>
              <select
                value={equipment}
                onChange={(e) => setEquipment(e.target.value as ExerciseRecord['equipment'])}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="ARED">ARED</option>
                <option value="CEVIS">CEVIS</option>
                <option value="T2 Treadmill">T2 Treadmill</option>
                <option value="Cycle Ergometer">Cycle Ergometer</option>
              </select>
            </div>
            <button
              type="submit"
              className="hud-btn-primary px-4 py-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 border border-cyan-400/35 text-white text-xs font-medium"
            >
              Log Session
            </button>
          </form>
        </section>
      </HudStaggerItem>

      <HudStaggerItem>
        <MobileAccordion title="Recorded Sessions" badge={`${exercise.length} logs`}>
          <section className="oc-surface rounded-lg overflow-hidden">
            <div className="px-4 md:px-5 py-3 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Recorded Sessions</h3>
              <span className="text-xs font-mono text-slate-400">
                Wear: High ≥20h · Reduced ≥16h · Insufficient &lt;16h
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#090D16]/75 text-slate-400 border-b border-slate-800/80">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Day</th>
                    <th className="py-2.5 px-3 font-medium">Equipment</th>
                    <th className="py-2.5 px-3 text-right font-medium">Aerobic</th>
                    <th className="py-2.5 px-3 text-right font-medium">Resistance</th>
                    <th className="py-2.5 px-3 text-right font-medium">Wear</th>
                    <th className="py-2.5 px-3 font-medium">Quality</th>
                    <th className="py-2.5 px-3 font-medium">Adherence</th>
                    <th className="py-2.5 px-3 font-medium">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                  {[...exercise].reverse().map((ex) => {
                    const wearQual =
                      ex.wear_hours >= 20 ? 'High' : ex.wear_hours >= 16 ? 'Reduced' : 'Insufficient';
                    return (
                      <tr key={ex.id}>
                        <td className="py-2.5 px-3 text-slate-200">D{ex.day_id}</td>
                        <td className="py-2.5 px-3 font-sans text-slate-200">{ex.equipment}</td>
                        <td className="py-2.5 px-3 text-right">{ex.aerobic_min} min</td>
                        <td className="py-2.5 px-3 text-right">{ex.resistance_min} min</td>
                        <td className="py-2.5 px-3 text-right">{ex.wear_hours.toFixed(1)} h</td>
                        <td className="py-2.5 px-3">
                          <QualityText confidence={wearQual} />
                        </td>
                        <td className="py-2.5 px-3 font-sans text-slate-300">{ex.adherence_status}</td>
                        <td className="py-2.5 px-3">
                          <SourceModeText mode={ex.source_mode} />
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
    </HudStaggerGroup>
  );
};
