import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileSpreadsheet,
  KeyRound,
  Play,
  Printer,
  Radio,
  RefreshCw,
  Send,
  Unplug,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  AcceptanceTestResult,
  AlertRecord,
  AstronautProfile,
  DailyEvaluation,
  EarthCohortConfig,
  EarthMetricStats,
  IngestionRecordInput,
  InputMode,
  MetricId,
  PipelineMetricId,
  PipelineTelemetryMeta,
  ScenarioId,
  SignalBaseline,
  SyncQueueItem,
  UserRole,
  WearableAdapterDescriptor,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import { buildAiAnalysisContext, generateDeterministicResponse } from '../engine/deterministicAi';
import { runAcceptanceTests } from '../engine/detection';
import type { FaultInjectionType } from '../engine/csvLoader';
import { UI_SCENARIO_PRESETS } from '../engine/pipeline';
import { createWebhookAdapterTemplate, probeBleHeartRateDevice } from '../engine/sensorAdapter';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { TierIndicator } from '../components/StatusHelpers';
import type { LiveSyncControlsProps } from '../components/LiveSyncStrip';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

type ReportType =
  | 'daily'
  | 'weekly'
  | 'mission'
  | 'earth-comparison'
  | 'cardiovascular'
  | 'sleep'
  | 'alerts';

export const ReportsView: React.FC<{
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  alerts: AlertRecord[];
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  isOffline: boolean;
}> = ({
  profile,
  currentDay,
  dailyList,
  baselines,
  alerts,
  earthCohort,
  earthStats,
  isOffline,
}) => {
  const [reportType, setReportType] = useState<ReportType>('weekly');
  const [aiSummary, setAiSummary] = useState<{ text: string; mode: string } | null>(null);
  const [loadingAi, setLoadingAi] = useState(false);

  const upToDay = dailyList.filter((d) => d.day_id <= currentDay);
  const slice =
    reportType === 'daily'
      ? upToDay.slice(-1)
      : reportType === 'weekly' || reportType === 'earth-comparison'
      ? upToDay.slice(-7)
      : upToDay;

  const missingSignalsCount = slice.reduce(
    (acc, d) =>
      acc +
      (Object.keys(d.signals) as MetricId[]).filter((m) => !d.signals[m].quality.eligible).length,
    0
  );

  const exportCsv = () => {
    const header = [
      'astronaut_id',
      'day_id',
      'date',
      'shown_tier',
      'scored_signals',
      'resting_hr_bpm',
      'hrv_rmssd_ms',
      'sleep_duration_h',
      'sleep_timing_min',
      'skin_temp_c',
    ].join(',');
    const rows = slice.map((d) =>
      [
        profile.id,
        d.day_id,
        d.date_label,
        d.shown_tier,
        d.scored_signal_count,
        d.signals.resting_hr.raw_value ?? '',
        d.signals.hrv_rmssd.raw_value ?? '',
        d.signals.sleep_duration.raw_value ?? '',
        d.signals.sleep_timing.raw_value ?? '',
        d.signals.skin_temp_dev.raw_value ?? '',
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeromed_${profile.id}_${reportType}_day${currentDay}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const generateAiReportSummary = async () => {
    setLoadingAi(true);
    const ctx = buildAiAnalysisContext(profile, baselines, dailyList, currentDay, earthCohort, earthStats);
    const prompt = `Generate a structured, non-diagnostic ${reportType} report summary highlighting changes from personal baseline, Earth synthetic comparison caveats, and any missing/low-quality readings.`;

    if (!isOffline) {
      try {
        const res = await fetch('/api/ai/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: prompt, context: ctx }),
        });
        const data = await res.json();
        if (data.mode === 'gemini' && data.text) {
          setAiSummary({ text: data.text, mode: 'AI-Generated Summary (Gemini)' });
          setLoadingAi(false);
          return;
        }
      } catch {
        // fallback below
      }
    }
    const det = generateDeterministicResponse(prompt, ctx);
    setAiSummary({ text: det.answer, mode: 'AI-Style Deterministic Summary (Offline Fallback)' });
    setLoadingAi(false);
  };

  const reportAlerts = alerts.filter((a) => a.day_id <= currentDay);

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Mission Health Reports
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Printable mission summaries, grounded AI narrative, and CSV export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={generateAiReportSummary}
            disabled={loadingAi}
            className="hud-btn-indigo inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600/90 hover:bg-indigo-500 border border-indigo-400/45 text-white text-xs font-medium"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>{loadingAi ? 'Generating...' : 'Attach AI Summary'}</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="hud-btn-emerald inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0D131F]/80 backdrop-blur-md text-xs font-medium text-slate-200"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="hud-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0D131F]/80 backdrop-blur-md text-xs font-medium text-slate-200"
          >
            <Printer className="w-3.5 h-3.5 text-cyan-400" />
            <span>Print / PDF</span>
          </button>
        </div>
      </div>
      </HudStaggerItem>

      {/* Report Type Selector */}
      <HudStaggerItem className="no-print">
        <JellySegmentedControl
          layoutId="reports-type-selector"
          ariaLabel="Report type selector"
          value={reportType}
          onChange={(rt) => setReportType(rt)}
          options={[
            { id: 'daily', label: 'Daily' },
            { id: 'weekly', label: 'Weekly' },
            { id: 'mission', label: 'Full Mission' },
            { id: 'earth-comparison', label: 'Astronaut vs Earth' },
            { id: 'cardiovascular', label: 'Cardiovascular' },
            { id: 'sleep', label: 'Sleep & Circadian' },
            { id: 'alerts', label: 'Alert History' },
          ]}
          className="w-full md:w-auto"
        />
      </HudStaggerItem>

      {/* Printable Report Surface */}
      <HudStaggerItem>
      <article className="oc-surface rounded-lg p-6 space-y-5 print-only-light">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/70 pb-4">
          <div>
            <h2 className="font-display text-lg font-semibold">
              AEROMED · {reportType.toUpperCase()} HEALTH REPORT
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              {getCrewNumberLabel(profile.id)} · {profile.name} ({profile.callsign}) · {profile.missionName} · {slice.length}d ending Day {currentDay}
            </p>
          </div>
          <div className="text-right text-xs font-mono text-slate-400">
            <div>Generated {new Date().toISOString().slice(0, 19)}Z</div>
            <div>Missing/Ineligible Signals: {missingSignalsCount}</div>
          </div>
        </div>

        {/* AI Summary Block */}
        {aiSummary && (
          <div className="bg-indigo-500/8 border border-indigo-500/30 rounded-md p-4 space-y-1.5">
            <div className="text-xs font-mono font-medium text-indigo-300">{aiSummary.mode}</div>
            <p className="text-xs whitespace-pre-wrap leading-relaxed">{aiSummary.text}</p>
          </div>
        )}

        {/* Primary Metric Chart */}
        {reportType !== 'alerts' && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold">
              {reportType === 'sleep' ? 'Sleep Duration Trend' : 'Resting Heart Rate Trend'}
            </h3>
            <TelemetryChart
              metricId={reportType === 'sleep' ? 'sleep_duration' : 'resting_hr'}
              daily={slice}
              baseline={baselines[reportType === 'sleep' ? 'sleep_duration' : 'resting_hr']}
              earthStats={earthStats[reportType === 'sleep' ? 'sleep_duration' : 'resting_hr']}
              showEarthBand
              height={210}
            />
          </div>
        )}

        {/* Summary Table */}
        {reportType === 'alerts' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-800/80 text-slate-400">
                <tr>
                  <th className="py-2 px-2 font-medium">Day</th>
                  <th className="py-2 px-2 font-medium">Rule</th>
                  <th className="py-2 px-2 font-medium">Tier</th>
                  <th className="py-2 px-2 font-medium">Observed Change</th>
                  <th className="py-2 px-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {reportAlerts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2 px-2 font-mono">D{a.day_id}</td>
                    <td className="py-2 px-2 font-mono">{a.rule_id}</td>
                    <td className="py-2 px-2">
                      <TierIndicator tier={a.tier} compact />
                    </td>
                    <td className="py-2 px-2 font-mono">{a.observed_change}</td>
                    <td className="py-2 px-2">{a.review_status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-slate-800/80 text-slate-400">
                <tr>
                  <th className="py-2 px-2 font-medium">Signal</th>
                  <th className="py-2 px-2 text-right font-medium">Window Mean</th>
                  <th className="py-2 px-2 text-right font-medium">Personal Baseline</th>
                  <th className="py-2 px-2 text-right font-medium">Earth Synthetic Med</th>
                  <th className="py-2 px-2 font-medium">Baseline Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {(Object.keys(ENGINE_CONFIG.metrics) as MetricId[]).map((m) => {
                  const spec = ENGINE_CONFIG.metrics[m];
                  const vals = slice
                    .map((d) => d.signals[m].raw_value)
                    .filter((v): v is number => v !== null);
                  const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
                  return (
                    <tr key={m}>
                      <td className="py-2 px-2 font-sans">{spec.label}</td>
                      <td className="py-2 px-2 text-right">
                        {mean !== null ? `${mean.toFixed(spec.precision)} ${spec.unit}` : 'N/A'}
                      </td>
                      <td className="py-2 px-2 text-right">
                        {baselines[m].raw_median_display !== null
                          ? `${baselines[m].raw_median_display?.toFixed(spec.precision)} ${spec.unit}`
                          : baselines[m].status}
                      </td>
                      <td className="py-2 px-2 text-right">
                        {earthStats[m].median} {spec.unit}
                      </td>
                      <td className="py-2 px-2">{baselines[m].status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-3 border-t border-slate-800/70 text-xs text-slate-400 space-y-1">
          <div className="font-medium text-slate-300">Scope &amp; Limitations</div>
          <p>{ENGINE_CONFIG.disclaimer}</p>
          <p>
            Earth comparison uses synthetic cohort &ldquo;{earthCohort.name}&rdquo; (N={earthCohort.sampleSizeN}). Peripheral skin temperature is not equivalent to core body temperature.
          </p>
        </div>
      </article>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};

export const SettingsView: React.FC<{
  astronautId: string;
  inputMode: InputMode;
  onChangeInputMode: (mode: InputMode) => void;
  scenario: ScenarioId;
  onChangeScenario: (s: ScenarioId) => void;
  fault: FaultInjectionType;
  onChangeFault: (f: FaultInjectionType) => void;
  userRole: UserRole;
  onChangeRole: (r: UserRole) => void;
  dayCycleMinutes: number;
  onChangeDayCycle: (min: number) => void;
  demoMode: boolean;
  onToggleDemoMode: () => void;
  liveSync: LiveSyncControlsProps;
  rebaselineDay: number | undefined;
  onTriggerRebaseline: () => void;
  syncQueue: SyncQueueItem[];
  onSyncNow: () => void;
  pipelineMeta: PipelineTelemetryMeta;
  adapters: WearableAdapterDescriptor[];
  onRefreshTelemetryState: () => Promise<void>;
}> = ({
  astronautId,
  inputMode,
  onChangeInputMode,
  scenario,
  onChangeScenario,
  fault,
  onChangeFault,
  userRole,
  onChangeRole,
  dayCycleMinutes,
  onChangeDayCycle,
  demoMode,
  onToggleDemoMode,
  liveSync,
  syncQueue,
  onSyncNow,
  pipelineMeta,
  adapters,
  onRefreshTelemetryState,
}) => {
  const [testResults, setTestResults] = useState<AcceptanceTestResult[] | null>(null);
  const [showEngDiagnostics, setShowEngDiagnostics] = useState(false);
  const [issuedApiKey, setIssuedApiKey] = useState<string | null>(null);
  const [webhookDeviceId, setWebhookDeviceId] = useState('garmin_bridge_01');
  const [testMetric, setTestMetric] = useState<PipelineMetricId>('resting_hr');
  const [testUnitOverride, setTestUnitOverride] = useState('');
  const [testQualityPass, setTestQualityPass] = useState(true);
  const [deviceFeedback, setDeviceFeedback] = useState<string | null>(null);

  const handleRunTests = () => {
    setTestResults(runAcceptanceTests());
  };

  const handleAuthorizeWebhook = async () => {
    setDeviceFeedback(null);
    try {
      const res = await fetch('/api/devices/authorize-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider_id: 'authorized-webhook',
          device_id: webhookDeviceId,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setIssuedApiKey(data.apiKey);
        setDeviceFeedback(
          `Authorized webhook token issued for "${data.device_id}". Hardware remains AWAITING PUSH until valid readings arrive.`
        );
        await onRefreshTelemetryState();
      } else {
        setDeviceFeedback(data.error || 'Failed to issue webhook token.');
      }
    } catch (err) {
      setDeviceFeedback(err instanceof Error ? err.message : 'Network error.');
    }
  };

  const handleDisconnectDevices = async () => {
    setDeviceFeedback(null);
    try {
      await fetch('/api/devices/disconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setIssuedApiKey(null);
      setDeviceFeedback('All device adapters disconnected. Status is Disconnected.');
      await onRefreshTelemetryState();
    } catch {
      setDeviceFeedback('Unable to disconnect device adapters cleanly.');
    }
  };

  const handleProbeBle = async () => {
    const res = await probeBleHeartRateDevice();
    setDeviceFeedback(res.message);
  };

  const handleTestDeviceIngest = async () => {
    setDeviceFeedback(null);
    const sample: IngestionRecordInput = createWebhookAdapterTemplate(
      astronautId,
      webhookDeviceId,
      testMetric
    );
    if (testUnitOverride.trim()) {
      sample.unit = testUnitOverride.trim();
    }
    sample.quality_pass = testQualityPass;

    try {
      const res = await fetch('/api/telemetry/ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(issuedApiKey ? { 'X-Device-Api-Key': issuedApiKey } : {}),
        },
        body: JSON.stringify({ items: [sample], demoMode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeviceFeedback(
          `Rejected (${res.status}): ${data.error || data.rejected?.[0]?.reasons?.join('; ') || 'Validation error'}`
        );
      } else {
        setDeviceFeedback(
          `Accepted ${data.acceptedCount} · Duplicates skipped ${data.duplicatesSkipped?.length || 0} · Rejected ${data.rejected?.length || 0}`
        );
        await onRefreshTelemetryState();
      }
    } catch (err) {
      setDeviceFeedback(err instanceof Error ? err.message : 'Network error sending test sensor payload.');
    }
  };

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
      <div className="border-b border-slate-800/80 pb-4">
        <h1 className="text-xl sm:text-2xl font-semibold text-slate-100">
          Mission Setup &amp; Telemetry Pipeline
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure data input modes, spaceflight circadian clock, wearable hardware bridges, role scoping, and offline sync queue.
        </p>
      </div>
      </HudStaggerItem>

      {/* 1. Live Telemetry Simulation Mode */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Data Input Mode</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Telemetry passes through the unified validation, timestamp/unit normalization, quality gate, persistence, and baseline comparison pipeline.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-md border border-amber-400/45 bg-amber-500/15 text-xs font-medium text-amber-200">
            Live Telemetry Sim
          </span>
        </div>

        {/* Mode-specific controls */}
        {inputMode === 'LIVE_SIMULATION' && (
          <div className="bg-[#090D16] border border-amber-500/30 rounded-md p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-amber-300 font-mono">
                  SIMULATED LIVE MISSION MODE · ALL GENERATED READINGS LABELED SIMULATED
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Streams timestamped HR, HRV, skin temp, sleep, and activity through <span className="font-mono text-slate-300">POST /api/telemetry/ingest</span> and SSE with strict separation from hardware wearable records.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={liveSync.simPreset}
                  onChange={(e) => liveSync.onChangeSimPreset(e.target.value as typeof liveSync.simPreset)}
                  className="bg-[#0D131F] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
                  aria-label="Predefined simulation scenario"
                >
                  {UI_SCENARIO_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <select
                  value={liveSync.simIntervalMs}
                  onChange={(e) => liveSync.onChangeSimInterval(Number(e.target.value))}
                  className="bg-[#0D131F] border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
                  aria-label="Simulation speed"
                >
                  <option value={4000}>Speed: 0.5x (4s)</option>
                  <option value={2000}>Speed: 1x (2s)</option>
                  <option value={1000}>Speed: 2x (1s)</option>
                  <option value={500}>Speed: 4x (0.5s)</option>
                </select>
                {liveSync.simStatus === 'IDLE' && (
                  <button
                    type="button"
                    onClick={liveSync.onStartSim}
                    className="hud-btn-amber px-3 py-1.5 rounded-md bg-amber-600/90 hover:bg-amber-500 border border-amber-400/50 text-white text-xs font-medium"
                  >
                    Start Simulation
                  </button>
                )}
                {liveSync.simStatus === 'RUNNING' && (
                  <button
                    type="button"
                    onClick={liveSync.onPauseSim}
                    className="hud-btn-primary px-3 py-1.5 rounded-md bg-sky-600/90 hover:bg-sky-500 border border-sky-400/50 text-white text-xs font-medium"
                  >
                    Pause
                  </button>
                )}
                {liveSync.simStatus === 'PAUSED' && (
                  <button
                    type="button"
                    onClick={liveSync.onResumeSim}
                    className="hud-btn-emerald px-3 py-1.5 rounded-md bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-400/50 text-white text-xs font-medium"
                  >
                    Resume
                  </button>
                )}
                <button
                  type="button"
                  onClick={liveSync.onResetSim}
                  className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0D131F]/80 text-xs text-slate-200"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs font-mono text-slate-400">
              <span>State: <span className="text-amber-300">{liveSync.simStatus}</span></span>
              <span>Server Records: <span className="text-slate-200">{pipelineMeta.totalStoredOnServer}</span></span>
              <span>Transport: <span className="text-slate-200">{pipelineMeta.transportStatus}</span></span>
              <span>Last Sync: <span className="text-slate-200">{pipelineMeta.lastSyncAt || 'None'}</span></span>
            </div>
          </div>
        )}

        {inputMode === 'DEVICE_INTEGRATION' && (
          <div className="bg-[#090D16]/80 border border-slate-800/80 rounded-md p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 text-xs font-medium text-slate-100">
                  <Radio className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    Wearable Sensor Adapters · Status:{' '}
                    <span className={pipelineMeta.deviceStatus === 'CONNECTED_AUTHORIZED' ? 'text-emerald-300 font-mono' : 'text-amber-300 font-mono'}>
                      {pipelineMeta.deviceStatus}
                    </span>
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Truthfully reports Disconnected until an authorized wearable SDK, BLE GATT device, or authenticated HTTPS sensor bridge pushes valid data.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleProbeBle}
                  className="hud-btn-subtle px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#0D131F]/80 text-xs text-slate-200"
                >
                  Probe Browser BLE
                </button>
                <button
                  type="button"
                  onClick={handleDisconnectDevices}
                  className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#0D131F]/80 text-xs text-slate-300"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect All</span>
                </button>
              </div>
            </div>

            <MobileAccordion title="Wearable Hardware Adapters" badge={`${adapters.length} adapters`}>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {adapters.map((ad) => (
                  <div key={ad.provider_id} className="bg-[#0D131F]/80 border border-slate-800/80 rounded p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200">{ad.name}</span>
                      <span
                        className={`font-mono text-[11px] ${
                          ad.status === 'CONNECTED_AUTHORIZED'
                            ? 'text-emerald-300'
                            : ad.status === 'AWAITING_DEVICE_PUSH'
                            ? 'text-cyan-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {ad.status}
                      </span>
                    </div>
                    <div className="text-slate-500">{ad.protocol}</div>
                    <div className="text-slate-400">{ad.note}</div>
                  </div>
                ))}
              </div>
            </MobileAccordion>

            {/* Authorized Webhook Pairing */}
            <div className="pt-3 border-t border-slate-800/80 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-200">
                  Authorized Wearable Bridge (`POST /api/telemetry/ingest`)
                </span>
                <button
                  type="button"
                  onClick={handleAuthorizeWebhook}
                  className="hud-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-cyan-400/45 bg-cyan-500/15 hover:bg-cyan-500/24 text-cyan-200 font-medium"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Issue Scoped Device Token</span>
                </button>
              </div>

              {issuedApiKey && (
                <div className="font-mono bg-[#0D131F] border border-cyan-500/30 rounded px-3 py-2 text-cyan-200 break-all">
                  X-Device-Api-Key: {issuedApiKey}
                </div>
              )}

              {deviceFeedback && (
                <div className="font-mono text-xs text-cyan-200 bg-[#0D131F] border border-slate-800 rounded px-3 py-2">
                  {deviceFeedback}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Simulation Scenario, Fault Injection & Circadian Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2">
          <div>
            <label className="block text-slate-400 mb-1">Dataset / Scenario Partition</label>
            <select
              value={scenario}
              onChange={(e) => onChangeScenario(e.target.value as ScenarioId)}
              className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-2 text-slate-100"
            >
              <option value="SIM">Simulated Live Mission Stream (SIMULATED)</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Fault Injection</label>
            <select
              value={fault}
              onChange={(e) => onChangeFault(e.target.value as FaultInjectionType)}
              className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-2 text-slate-100"
            >
              <option value="NONE">None (Clean Series)</option>
              <option value="MISSING_GAPS">Missing Days + 3-Day Gap (Resets Streaks)</option>
              <option value="SPIKE_INVALID_QUALITY">+4 SD Spike with quality_pass=false</option>
              <option value="ROUNDED_HR_SCALE_UNAVAIL">Rounded HR (MAD=0 → SCALE_UNAVAILABLE)</option>
              <option value="FLAT_SERIES">Flat Skin Temp Series (MAD=0)</option>
              <option value="INSUFFICIENT_BASELINE">&lt;7 Eligible Baseline Days (INSUFFICIENT_DATA)</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Circadian Period</label>
            <select
              value={dayCycleMinutes}
              onChange={(e) => onChangeDayCycle(Number(e.target.value))}
              className="w-full bg-[#090D16] border border-slate-800 rounded-md px-2.5 py-2 text-slate-100"
            >
              <option value={1440}>Earth Day (1440 min)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/70 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={demoMode}
              onChange={onToggleDemoMode}
              className="accent-cyan-400"
            />
            <span>Demo Mode Notice (&ldquo;DEMO MODE: synthetic data, not a medical device&rdquo;)</span>
          </label>
        </div>
      </section>
      </HudStaggerItem>

      {/* Role View & Offline Sync Queue */}
      <HudStaggerItem>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="oc-surface rounded-lg p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-100">
            Access Perspective &amp; API Scoping
          </h2>
          <p className="text-xs text-slate-400">
            Crew Member locks both the UI and backend telemetry queries (<span className="font-mono text-slate-300">X-Aeromed-Role</span>) to a single astronaut profile.
          </p>
          <JellySegmentedControl
            layoutId="settings-rbac-role"
            ariaLabel="Role-based access control selector"
            value={userRole}
            onChange={(r) => onChangeRole(r)}
            options={[
              { id: 'CREW_MEDICAL_OFFICER', label: 'Crew Medical Officer (CMO)' },
              { id: 'CREW_MEMBER', label: 'Crew Member (Isolated)' },
              { id: 'MISSION_RESEARCHER', label: 'Mission Researcher' },
            ]}
            className="w-full md:w-auto"
          />
        </section>

        <MobileAccordion
          title="Store-and-Forward Sync Queue"
          badge={`${syncQueue.filter((q) => q.status === 'PENDING').length} pending`}
        >
          <section className="oc-surface rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-100">
                Store-and-Forward Sync Queue ({syncQueue.filter((q) => q.status === 'PENDING').length} pending)
              </h2>
              <button
                type="button"
                onClick={onSyncNow}
                className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#090D16]/80 text-xs text-slate-200"
              >
                <Download className="w-3.5 h-3.5 text-cyan-400" />
                <span>Flush Queue</span>
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs font-mono">
              {syncQueue.length === 0 ? (
                <p className="font-sans text-slate-400">
                  No queued records. Store-and-forward queue automatically buffers telemetry whenever the ground link is offline.
                </p>
              ) : (
                syncQueue.slice(0, 8).map((q) => (
                  <div
                    key={q.id}
                    className="flex items-center justify-between bg-[#090D16]/80 border border-slate-800/80 rounded-md px-3 py-1.5"
                  >
                    <span className="text-slate-300">
                      {q.type} · {q.astronaut_id}
                    </span>
                    <span className={q.status === 'SYNCED' ? 'text-emerald-400' : 'text-amber-300'}>
                      {q.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </MobileAccordion>
      </div>
      </HudStaggerItem>

      {/* Collapsible Engineering & Pipeline Verification Diagnostics */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Wrench className="w-4 h-4 text-slate-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-200">
                Engineering &amp; Pipeline Diagnostics (Internal)
              </h2>
              <p className="text-xs text-slate-400">
                Deterministic clinical rule suite (AT-1A..AT-8) and synthetic wearable webhook payload tester.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowEngDiagnostics((v) => !v)}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#090D16]/80 text-xs text-slate-200"
          >
            <span>{showEngDiagnostics ? 'Hide Diagnostics' : 'Open Diagnostics'}</span>
            {showEngDiagnostics ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {showEngDiagnostics && (
          <div className="pt-4 border-t border-slate-800/80 space-y-5">
            {/* Webhook Payload Simulator */}
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-200">
                  Wearable Ingestion Endpoint Tester (`POST /api/telemetry/ingest`)
                </span>
                <button
                  type="button"
                  onClick={handleAuthorizeWebhook}
                  className="hud-btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-700 bg-[#090D16] text-sky-300"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>Issue Test Token</span>
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
                <div>
                  <label className="block text-slate-400 mb-1">Device ID</label>
                  <input
                    type="text"
                    value={webhookDeviceId}
                    onChange={(e) => setWebhookDeviceId(e.target.value)}
                    className="w-full bg-[#090D16] border border-slate-800 rounded px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Metric</label>
                  <select
                    value={testMetric}
                    onChange={(e) => setTestMetric(e.target.value as PipelineMetricId)}
                    className="w-full bg-[#090D16] border border-slate-800 rounded px-2.5 py-1.5 text-slate-100"
                  >
                    <option value="resting_hr">resting_hr (bpm)</option>
                    <option value="hrv_rmssd">hrv_rmssd (ms)</option>
                    <option value="sleep_duration">sleep_duration (h)</option>
                    <option value="sleep_timing">sleep_timing (min)</option>
                    <option value="skin_temp_dev">skin_temp_dev (°C)</option>
                    <option value="activity">activity (min)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Unit Override</label>
                  <input
                    type="text"
                    placeholder="default (e.g. °F)"
                    value={testUnitOverride}
                    onChange={(e) => setTestUnitOverride(e.target.value)}
                    className="w-full bg-[#090D16] border border-slate-800 rounded px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={testQualityPass}
                      onChange={(e) => setTestQualityPass(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    <span>quality_pass</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleTestDeviceIngest}
                    className="hud-btn-emerald ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-400/45 text-white font-medium"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Push Payload</span>
                  </button>
                </div>
              </div>
              {deviceFeedback && (
                <div className="font-mono text-xs text-cyan-200 bg-[#090D16] border border-slate-800 rounded px-3 py-2">
                  {deviceFeedback}
                </div>
              )}
            </div>

            {/* Acceptance Suite */}
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-200">
                    CSE Acceptance Tests (Guide v1.3 §8 &amp; Data-Quality v1.0)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Verifies baseline rules, MAD=0 safety, spike exclusion, 3-of-5 gate, and alert sequences.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRunTests}
                  className="hud-btn-emerald inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-400/45 text-white text-xs font-medium"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Run Suite</span>
                </button>
              </div>

              {testResults && (
                <div className="space-y-2">
                  <div className="text-xs font-mono text-emerald-300">
                    Passed {testResults.filter((t) => t.passed).length} / {testResults.length} deterministic tests
                  </div>
                  <div className="divide-y divide-slate-800/70 border border-slate-800/80 rounded-md overflow-hidden">
                    {testResults.map((t) => (
                      <div key={t.id} className="p-3 bg-[#090D16]/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          {t.passed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                          )}
                          <span className="font-mono text-slate-400">{t.id}</span>
                          <span className="text-slate-100 font-medium">{t.name}</span>
                        </div>
                        <div className="font-mono text-xs text-slate-400">
                          {t.spec_ref} · <span className="text-slate-200">{t.actual}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};
