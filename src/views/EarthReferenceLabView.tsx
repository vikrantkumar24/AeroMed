import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Info,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AstronautProfile,
  DailyEvaluation,
  EarthCohortConfig,
  EarthCompareMode,
  EarthMetricStats,
  ExerciseRecord,
  MetricId,
  PipelineMetricId,
  SignalBaseline,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import {
  buildPresetProvenance,
  checkMetricComparability,
  EARTH_COHORT_PRESETS,
  EARTH_SCIENTIFIC_SAFEGUARDS,
  getPreMissionPersonalReference,
  parseImportedEarthCsv,
  SAMPLE_EARTH_CSV_TEMPLATE,
  type ComparabilityLevel,
  type EarthProvenanceMetadata,
  type ImportedEarthDataset,
} from '../engine/earthReference';
import { DistributionChart } from '../components/charts/DistributionChart';
import { TelemetryChart } from '../components/charts/TelemetryChart';
import { BaselineBadge, QualityText } from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

interface EarthReferenceLabViewProps {
  profile: AstronautProfile;
  currentDay: number;
  baselines: Record<MetricId, SignalBaseline>;
  dailyList: DailyEvaluation[];
  exercise: ExerciseRecord[];
  earthCohort: EarthCohortConfig;
  onChangeEarthCohort: (cfg: EarthCohortConfig) => void;
  earthStats: Record<MetricId, EarthMetricStats>;
}

const ALL_SIX_METRICS: PipelineMetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'activity',
  'skin_temp_dev',
];

const WEARABLE_FIVE_METRICS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

function getMetricMeta(m: PipelineMetricId): { label: string; shortLabel: string; unit: string; precision: number } {
  if (m === 'activity') {
    return { label: 'Exercise / Activity', shortLabel: 'Activity', unit: 'min', precision: 0 };
  }
  return ENGINE_CONFIG.metrics[m];
}

function comparabilityTone(level: ComparabilityLevel): string {
  if (level === 'COMPARABLE') return 'text-emerald-300';
  if (level === 'CAUTION') return 'text-amber-300';
  if (level === 'INCOMPATIBLE') return 'text-red-300';
  return 'text-slate-400';
}

export const EarthReferenceLabView: React.FC<EarthReferenceLabViewProps> = ({
  profile,
  currentDay,
  baselines,
  dailyList,
  exercise,
  earthCohort,
  onChangeEarthCohort,
  earthStats,
}) => {
  const [compareMode, setCompareMode] = useState<EarthCompareMode>('combined');
  const [windowMode, setWindowMode] = useState<'current' | '7d_mean'>('current');
  const [focusedMetric, setFocusedMetric] = useState<PipelineMetricId>('resting_hr');
  const [includePreMission, setIncludePreMission] = useState<boolean>(true);
  const [showAllDistributions, setShowAllDistributions] = useState<boolean>(false);
  const [showSafeguards, setShowSafeguards] = useState<boolean>(false);
  const [showImportForm, setShowImportForm] = useState<boolean>(false);

  // Imported external Earth reference dataset (kept completely separate from mission CSV & baselines)
  const [importedDataset, setImportedDataset] = useState<ImportedEarthDataset | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [draftMeta, setDraftMeta] = useState<Omit<EarthProvenanceMetadata, 'id' | 'isSynthetic'>>({
    datasetName: 'External Ground Cohort Reference',
    source: 'Peer-reviewed ambulatory cohort',
    collectionMethod: 'Wrist optical PPG + actigraphy',
    populationDescription: 'Healthy ground adults aged 30–45y (N=312)',
    units: 'bpm, ms, h, min, °C',
    measurementProtocol: 'Resting morning HR, nocturnal RMSSD, actigraphy main sleep, peripheral skin thermistor',
    dateRange: '2025-01 to 2026-03',
    knownLimitations: 'Terrestrial 1g environment; optical wrist PPG differs slightly from clinical 12-lead ECG and peripheral skin temp != core.',
  });

  const upToDay = dailyList.filter((d) => d.day_id <= currentDay);
  const currentEval = upToDay[upToDay.length - 1];
  const last7 = upToDay.slice(-7);

  // Separate Activity Personal Mission Baseline (median D1..14)
  const activityPersonalBaseline = useMemo(() => {
    const vals = exercise
      .filter((e) => e.day_id >= 1 && e.day_id <= 14 && e.adherence_status !== 'Insufficient Wear')
      .map((e) => e.aerobic_min + e.resistance_min);
    if (vals.length < 3) return null;
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }, [exercise]);

  const activeProvenance: EarthProvenanceMetadata = useMemo(
    () => (importedDataset ? importedDataset.provenance : buildPresetProvenance(earthCohort)),
    [importedDataset, earthCohort]
  );

  const getAstronautValue = (m: PipelineMetricId): number | null => {
    if (m === 'activity') {
      if (windowMode === 'current') {
        const rec = exercise.find((e) => e.day_id === currentDay);
        return rec ? rec.aerobic_min + rec.resistance_min : null;
      }
      const vals = exercise
        .filter((e) => e.day_id >= Math.max(1, currentDay - 6) && e.day_id <= currentDay)
        .map((e) => e.aerobic_min + e.resistance_min);
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }

    if (!currentEval) return null;
    if (windowMode === 'current') {
      return currentEval.signals[m]?.raw_value ?? null;
    }
    const vals = last7
      .map((d) => d.signals[m]?.raw_value)
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
    if (vals.length === 0) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };

  const getEarthEntry = (m: PipelineMetricId): EarthMetricStats | null => {
    if (importedDataset) {
      const imp = importedDataset.metrics[m];
      if (!imp) return null;
      return {
        metric_id: (m === 'activity' ? 'resting_hr' : m) as MetricId,
        label: getMetricMeta(m).label,
        unit: imp.unit,
        median: imp.median,
        mean: imp.median,
        iqr_low: imp.iqr_low,
        iqr_high: imp.iqr_high,
        p5: imp.p5,
        p95: imp.p95,
        sd: imp.sd ?? (imp.iqr_high - imp.iqr_low) / 1.35,
        measurement_method: imp.measurement_method,
        data_quality: imp.data_quality,
      };
    }
    if (m === 'activity') return null; // Built-in synthetic datasets do not invent Earth daily exercise minutes
    return earthStats[m];
  };

  const getComparability = (m: PipelineMetricId) => {
    const earthEntry = getEarthEntry(m);
    const imp = importedDataset?.metrics[m];
    return checkMetricComparability({
      metricId: m,
      profile,
      earthUnit: earthEntry?.unit ?? null,
      earthProtocol: imp?.protocol_tag ?? earthEntry?.measurement_method ?? null,
      earthAgeGroup: importedDataset ? undefined : earthCohort.ageGroup,
      hasEarthMetric: Boolean(earthEntry),
    });
  };

  const handleDownloadTemplate = () => {
    const blob = new Blob([SAMPLE_EARTH_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Earth_Cohort_Reference_Template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportEarthFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    const text = await file.text();
    const res = parseImportedEarthCsv(text, {
      ...draftMeta,
      datasetName: draftMeta.datasetName.trim() || file.name,
    });
    if (!res.ok) {
      setImportError(res.error);
      return;
    }
    setImportedDataset(res.dataset);
    setShowImportForm(false);
  };

  const focusedMeta = getMetricMeta(focusedMetric);
  const focusedAstroVal = getAstronautValue(focusedMetric);
  const focusedBaseVal =
    focusedMetric === 'activity'
      ? activityPersonalBaseline
      : baselines[focusedMetric].raw_median_display;
  const focusedPreRef = getPreMissionPersonalReference(profile, focusedMetric);
  const focusedEarth = getEarthEntry(focusedMetric);
  const focusedComp = getComparability(focusedMetric);

  // Activity longitudinal series up to currentDay (when focusedMetric === 'activity')
  const activitySeries = useMemo(() => {
    const byDay = new Map<number, ExerciseRecord>();
    for (const ex of exercise) {
      if (ex.day_id <= currentDay) byDay.set(ex.day_id, ex);
    }
    return upToDay.map((d) => {
      const rec = byDay.get(d.day_id);
      return {
        day_id: d.day_id,
        minutes: rec ? rec.aerobic_min + rec.resistance_min : null,
        adherence: rec?.adherence_status ?? 'Missing',
      };
    });
  }, [exercise, upToDay, currentDay]);

  return (
    <HudStaggerGroup className="space-y-6">
      {/* Header + Window Toggle */}
      <HudStaggerItem>
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 border-b border-slate-800/75 pb-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">
            Earth vs Space Comparison Lab
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {getCrewNumberLabel(profile.id)} · {profile.name} ({profile.callsign}) · Three strictly separated reference groups (never merged)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIncludePreMission((v) => !v)}
            className={`hud-btn-amber px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap backdrop-blur-md ${
              includePreMission
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : 'border-slate-700/70 bg-[#0B101B]/80 text-slate-400 hover:text-slate-200'
            }`}
          >
            {includePreMission ? 'Pre-Mission Ref: Shown' : 'Pre-Mission Ref: Hidden'}
          </button>

          <JellySegmentedControl
            layoutId="earth-window-mode"
            ariaLabel="Comparison window mode"
            value={windowMode}
            onChange={(m) => setWindowMode(m)}
            options={[
              { id: 'current', label: `Day ${currentDay}` },
              { id: '7d_mean', label: '7-Day Mean' },
            ]}
          />
        </div>
      </div>
      </HudStaggerItem>

      {/* Mode Controls & Signal Tabs */}
      <HudStaggerItem>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <JellySegmentedControl
          layoutId="earth-compare-mode"
          ariaLabel="Earth reference comparison mode"
          value={compareMode}
          onChange={(mode) => setCompareMode(mode)}
          options={[
            { id: 'combined', label: '3-Group Comparison' },
            { id: 'personal', label: 'Mission + Pre-Mission' },
            { id: 'earth', label: 'Earth Cohort' },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImportForm((v) => !v)}
            className="hud-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0B101B]/80 backdrop-blur-md text-xs font-medium text-sky-200 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-sky-300" />
            <span>{importedDataset ? 'Replace Imported Earth CSV' : 'Import Earth Reference CSV'}</span>
          </button>

          {importedDataset && (
            <button
              type="button"
              onClick={() => {
                setImportedDataset(null);
                setImportError(null);
              }}
              className="hud-btn-subtle px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0B101B]/80 backdrop-blur-md text-xs text-slate-300 whitespace-nowrap"
            >
              Use Synthetic Cohort
            </button>
          )}
        </div>
      </div>
      </HudStaggerItem>

      {/* Explicit Separation & Synthetic/External Provenance Notice */}
      <div className="border-l-2 border-sky-400/45 pl-3 py-0.5 flex items-start gap-2 text-xs text-slate-400">
        <Info className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="font-medium text-slate-200">Reference Isolation:</strong> Mission baselines (Day 1–14), pre-mission references, and Earth cohorts are never merged.{' '}
          {activeProvenance.isSynthetic
            ? 'Active Earth cohort is a synthetic reference model (strictly separated from mission telemetry).'
            : `Active Earth dataset: ${activeProvenance.datasetName} (${activeProvenance.source}).`}
        </p>
      </div>

      {/* Optional External Earth Dataset Importer + Provenance Form */}
      {showImportForm && (
        <section className="oc-surface rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Import Separate Earth Reference Dataset (CSV)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Provide verified source provenance before loading cohort summary percentiles (`metric_id,median,iqr_low,iqr_high,p5,p95,unit,protocol,notes`).
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15]/80 text-xs text-slate-200 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-sky-300" />
              <span>Sample Earth CSV Template</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Dataset Name</span>
              <input
                type="text"
                value={draftMeta.datasetName}
                onChange={(e) => setDraftMeta({ ...draftMeta, datasetName: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Source</span>
              <input
                type="text"
                value={draftMeta.source}
                onChange={(e) => setDraftMeta({ ...draftMeta, source: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Collection Method</span>
              <input
                type="text"
                value={draftMeta.collectionMethod}
                onChange={(e) => setDraftMeta({ ...draftMeta, collectionMethod: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Population Description</span>
              <input
                type="text"
                value={draftMeta.populationDescription}
                onChange={(e) => setDraftMeta({ ...draftMeta, populationDescription: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Units</span>
              <input
                type="text"
                value={draftMeta.units}
                onChange={(e) => setDraftMeta({ ...draftMeta, units: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Measurement Protocol</span>
              <input
                type="text"
                value={draftMeta.measurementProtocol}
                onChange={(e) => setDraftMeta({ ...draftMeta, measurementProtocol: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Date Range</span>
              <input
                type="text"
                value={draftMeta.dateRange}
                onChange={(e) => setDraftMeta({ ...draftMeta, dateRange: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Known Limitations</span>
              <input
                type="text"
                value={draftMeta.knownLimitations}
                onChange={(e) => setDraftMeta({ ...draftMeta, knownLimitations: e.target.value })}
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="hud-btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-md bg-sky-500/20 hover:bg-sky-500/28 border border-sky-400/40 text-xs font-medium text-sky-100 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Select Earth Reference CSV File</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={handleImportEarthFile} />
            </label>
            <span className="text-xs text-slate-500">
              AeroMed mission telemetry CSVs are automatically rejected by provenance validation.
            </span>
          </div>

          {importError && (
            <div className="flex items-start gap-2 text-xs text-red-200 bg-red-500/10 border border-red-500/30 rounded-md px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}
        </section>
      )}

      {/* Synthetic Earth Cohort Configurator (when using built-in synthetic cohorts) */}
      {compareMode !== 'personal' && !importedDataset && (
        <HudStaggerItem>
        <MobileAccordion
          title="Synthetic Earth Cohort Selector"
          subtitle={`${earthCohort.ageGroup} · ${earthCohort.activityLevel}`}
        >
        <section className="oc-surface rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-100">
              Synthetic Earth Cohort Selector
            </h2>
            <JellySegmentedControl
              layoutId="earth-cohort-presets"
              ariaLabel="Synthetic Earth cohort presets"
              size="xs"
              tone="indigo"
              value={earthCohort.id}
              onChange={(presetId) => {
                const found = EARTH_COHORT_PRESETS.find((p) => p.id === presetId);
                if (found) onChangeEarthCohort(found);
              }}
              options={EARTH_COHORT_PRESETS.map((preset) => ({
                id: preset.id,
                label: `${preset.ageGroup} · ${preset.activityLevel}`,
                tone: 'indigo' as const,
              }))}
              className="w-full md:w-auto"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-400 block">Age Group</span>
              <select
                value={earthCohort.ageGroup}
                onChange={(e) =>
                  onChangeEarthCohort({
                    ...earthCohort,
                    id: 'custom',
                    name: 'Custom Synthetic Terrestrial Cohort',
                    ageGroup: e.target.value as EarthCohortConfig['ageGroup'],
                  })
                }
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              >
                <option value="25-34">25–34 years</option>
                <option value="35-44">35–44 years</option>
                <option value="45-54">45–54 years</option>
                <option value="All Adults (25-54)">All Adults (25–54)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Activity Level</span>
              <select
                value={earthCohort.activityLevel}
                onChange={(e) =>
                  onChangeEarthCohort({
                    ...earthCohort,
                    id: 'custom',
                    name: 'Custom Synthetic Terrestrial Cohort',
                    activityLevel: e.target.value as EarthCohortConfig['activityLevel'],
                  })
                }
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              >
                <option value="Sedentary">Sedentary</option>
                <option value="Moderate Active">Moderate Active</option>
                <option value="High Endurance">High Endurance</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Sleep Schedule</span>
              <select
                value={earthCohort.sleepSchedule}
                onChange={(e) =>
                  onChangeEarthCohort({
                    ...earthCohort,
                    id: 'custom',
                    name: 'Custom Synthetic Terrestrial Cohort',
                    sleepSchedule: e.target.value as EarthCohortConfig['sleepSchedule'],
                  })
                }
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              >
                <option value="Regular Nocturnal (7-8h)">Regular Nocturnal (7–8h)</option>
                <option value="Shift / Irregular">Shift / Irregular</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Measurement Modality</span>
              <select
                value={earthCohort.sensorType}
                onChange={(e) =>
                  onChangeEarthCohort({
                    ...earthCohort,
                    id: 'custom',
                    name: 'Custom Synthetic Terrestrial Cohort',
                    sensorType: e.target.value as EarthCohortConfig['sensorType'],
                  })
                }
                className="w-full bg-[#080C15] border border-slate-800 rounded-md px-2.5 py-1.5 text-slate-100"
              >
                <option value="Optical PPG + Skin Thermistor">Optical PPG + Skin Thermistor</option>
                <option value="ECG Holter + Actigraphy">ECG Holter + Actigraphy</option>
              </select>
            </label>
          </div>
        </section>
        </MobileAccordion>
        </HudStaggerItem>
      )}

      {/* Signal Selection Bar + Side-by-Side Reference Cards */}
      <HudStaggerItem>
      <section className="space-y-4">
        <JellySegmentedControl
          layoutId="earth-signal-tabs"
          ariaLabel="Select comparison metric"
          value={focusedMetric}
          onChange={(m) => setFocusedMetric(m)}
          options={ALL_SIX_METRICS.map((m) => ({
            id: m,
            label: getMetricMeta(m).shortLabel,
          }))}
          className="w-full md:w-auto"
        />

        {/* Side-by-Side Metric Reference Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* Card 1: Current Astronaut Reading */}
          <div className="oc-surface rounded-lg p-4 space-y-1.5">
            <span className="text-xs text-slate-400 block">
              Current Reading ({windowMode === 'current' ? `Day ${currentDay}` : '7-Day Mean'})
            </span>
            <div className="font-mono tabular-nums text-2xl font-semibold text-sky-300">
              {focusedAstroVal !== null
                ? `${focusedAstroVal.toFixed(focusedMeta.precision)} ${focusedMeta.unit}`
                : 'MISSING'}
            </div>
            <div className="text-xs text-slate-400">
              {focusedMetric === 'skin_temp_dev'
                ? 'Peripheral wrist thermistor (not core body temp).'
                : focusedMetric === 'activity'
                ? 'Daily aerobic + resistance countermeasure minutes.'
                : ENGINE_CONFIG.metrics[focusedMetric].method}
            </div>
          </div>

          {/* Card 2: Astronaut Personal Mission Baseline */}
          <div className="oc-surface rounded-lg p-4 space-y-1.5">
            <span className="text-xs text-slate-400 block">
              1. Personal Mission Baseline (D1–14)
            </span>
            <div className="font-mono tabular-nums text-2xl font-semibold text-emerald-300">
              {focusedBaseVal !== null
                ? `${focusedBaseVal.toFixed(focusedMeta.precision)} ${focusedMeta.unit}`
                : focusedMetric === 'activity'
                ? 'Adherence Only'
                : baselines[focusedMetric].status}
            </div>
            <div className="text-xs text-slate-400">
              {focusedAstroVal !== null && focusedBaseVal !== null
                ? `Delta: ${focusedAstroVal - focusedBaseVal >= 0 ? '+' : ''}${(
                    focusedAstroVal - focusedBaseVal
                  ).toFixed(focusedMeta.precision)} ${focusedMeta.unit} vs mission anchor`
                : 'Frozen in-flight anchor remains primary for Watch/Act/Escalate.'}
            </div>
          </div>

          {/* Card 3: Optional Pre-Mission Personal Reference */}
          <div className="oc-surface rounded-lg p-4 space-y-1.5">
            <span className="text-xs text-slate-400 block">
              2. Pre-Mission Reference (Optional)
            </span>
            <div className="font-mono tabular-nums text-2xl font-semibold text-amber-300">
              {!includePreMission
                ? 'Hidden'
                : focusedPreRef.available && focusedPreRef.value !== null
                ? `${focusedPreRef.value.toFixed(focusedMeta.precision)} ${focusedPreRef.unit}`
                : 'Not Logged'}
            </div>
            <div className="text-xs text-slate-400">{focusedPreRef.note}</div>
          </div>

          {/* Card 4: Earth Population Reference (Comparability-Gated) */}
          <div className="oc-surface rounded-lg p-4 space-y-1.5">
            <span className="text-xs text-slate-400 block">
              3. Earth Cohort Reference
            </span>
            <div className="font-mono tabular-nums text-2xl font-semibold text-indigo-300">
              {focusedComp.allowComparison && focusedEarth
                ? `${focusedEarth.median} ${focusedEarth.unit}`
                : focusedComp.label}
            </div>
            <div className={`text-xs ${comparabilityTone(focusedComp.level)}`}>
              {focusedComp.allowComparison && focusedEarth
                ? `IQR ${focusedEarth.iqr_low}–${focusedEarth.iqr_high} · ${focusedComp.label}`
                : focusedComp.reason}
            </div>
          </div>
        </div>
      </section>
      </HudStaggerItem>

      {/* Overlay Trend Chart + Distribution Range */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              {focusedMeta.label} · Trajectory &amp; Reference Bands
            </h2>
            <p className="text-xs text-slate-400">
              {focusedComp.reason}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {focusedMetric !== 'activity' && (
              <BaselineBadge
                status={baselines[focusedMetric].status}
                collectingDay={baselines[focusedMetric].collecting_day}
              />
            )}
            {compareMode !== 'personal' && focusedMetric !== 'activity' && (
              <button
                type="button"
                onClick={() => setShowAllDistributions((v) => !v)}
                className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15]/80 text-xs text-slate-300"
              >
                <span>{showAllDistributions ? 'Single Metric' : 'All 5 Distributions'}</span>
                {showAllDistributions ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>

        {/* Overlay Trend Chart */}
        {focusedMetric === 'activity' ? (
          <div className="bg-[#090D16] border border-slate-800/80 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>Daily Exercise Minutes (ARED / CEVIS / T2 Treadmill)</span>
              <span className="font-mono text-emerald-300">
                {activityPersonalBaseline !== null
                  ? `Mission D1–14 Baseline: ${Math.round(activityPersonalBaseline)} min (80% threshold = ${Math.round(
                      activityPersonalBaseline * 0.8
                    )} min)`
                  : 'Baseline adherence only'}
              </span>
            </div>
            <div className="h-40 flex items-end gap-1 pt-4 border-b border-slate-800/80">
              {activitySeries.map((pt) => {
                const maxBar = Math.max(120, ...(activitySeries.map((x) => x.minutes ?? 0)));
                const hPct = pt.minutes !== null ? Math.max(4, (pt.minutes / maxBar) * 100) : 0;
                const isSelected = pt.day_id === currentDay;
                return (
                  <div
                    key={pt.day_id}
                    className="flex-1 flex flex-col items-center justify-end h-full group"
                    title={`Day ${pt.day_id}: ${pt.minutes !== null ? `${pt.minutes} min` : 'MISSING'} (${pt.adherence})`}
                  >
                    {pt.minutes !== null ? (
                      <div
                        className={`w-full rounded-t transition-colors ${
                          isSelected ? 'bg-sky-400' : 'bg-sky-500/45 group-hover:bg-sky-400/75'
                        }`}
                        style={{ height: `${hPct}%` }}
                      />
                    ) : (
                      <div className="w-full h-0.5 bg-red-500/40" />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[11px] font-mono text-slate-500">
              <span>Day 1</span>
              <span>Day {currentDay}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <TelemetryChart
              metricId={focusedMetric}
              daily={upToDay}
              baseline={baselines[focusedMetric]}
              earthStats={focusedEarth ?? earthStats[focusedMetric]}
              showEarthBand={compareMode !== 'personal' && focusedComp.allowComparison && Boolean(focusedEarth)}
              preMissionRef={includePreMission && focusedPreRef.available ? focusedPreRef.value : null}
              selectedDay={currentDay}
              height={242}
            />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-cyan-400" />
                <span>Astronaut Telemetry</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-emerald-400" />
                <span>Mission Baseline (D1–14)</span>
              </span>
              {includePreMission && focusedPreRef.available && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-amber-400" />
                  <span>Pre-Mission Reference</span>
                </span>
              )}
              {compareMode !== 'personal' && focusedComp.allowComparison && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2 bg-indigo-500/35 border border-indigo-400/50 rounded-xs" />
                  <span>Earth Cohort IQR &amp; Median</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Percentile / Distribution Bar */}
        {compareMode !== 'personal' && focusedMetric !== 'activity' && (
          showAllDistributions ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2">
              {WEARABLE_FIVE_METRICS.map((m) => {
                const eStats = getEarthEntry(m) ?? earthStats[m];
                const comp = getComparability(m);
                const pre = getPreMissionPersonalReference(profile, m);
                return (
                  <DistributionChart
                    key={m}
                    metricId={m}
                    astronautCurrent={getAstronautValue(m)}
                    personalBaseline={compareMode === 'combined' ? baselines[m].raw_median_display : null}
                    preMissionRef={includePreMission && pre.available ? pre.value : null}
                    earthStats={eStats}
                    earthComparable={comp.allowComparison}
                  />
                );
              })}
            </div>
          ) : (
            <DistributionChart
              metricId={focusedMetric}
              astronautCurrent={focusedAstroVal}
              personalBaseline={compareMode === 'combined' ? focusedBaseVal : null}
              preMissionRef={includePreMission && focusedPreRef.available ? focusedPreRef.value : null}
              earthStats={focusedEarth ?? earthStats[focusedMetric]}
              earthComparable={focusedComp.allowComparison}
            />
          )
        )}
      </section>
      </HudStaggerItem>

      {/* Full 6-Signal Comparison Matrix */}
      <HudStaggerItem>
      <MobileAccordion
        title="All 6 Signals · Separated Reference Summary"
        subtitle={windowMode === 'current' ? `Day ${currentDay}` : `Days ${Math.max(1, currentDay - 6)}–${currentDay} Mean`}
      >
      <section className="oc-surface rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            All 6 Signals · Separated Reference Summary
          </h2>
          <span className="text-xs font-mono text-slate-400">
            {windowMode === 'current' ? `Day ${currentDay}` : `Days ${Math.max(1, currentDay - 6)}–${currentDay} Mean`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#080C15] text-slate-400 border-b border-slate-800/80">
              <tr>
                <th className="py-2.5 px-4 font-medium">Signal</th>
                <th className="py-2.5 px-3 text-right font-medium">Astronaut</th>
                <th className="py-2.5 px-3 text-right font-medium">Mission Base (D1–14)</th>
                <th className="py-2.5 px-3 text-right font-medium">Pre-Mission</th>
                <th className="py-2.5 px-3 text-right font-medium">Earth Med (IQR)</th>
                <th className="py-2.5 px-3 font-medium">Comparability</th>
                <th className="py-2.5 px-4 font-medium">Quality</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
              {ALL_SIX_METRICS.map((m) => {
                const meta = getMetricMeta(m);
                const astroVal = getAstronautValue(m);
                const baseVal = m === 'activity' ? activityPersonalBaseline : baselines[m].raw_median_display;
                const pre = getPreMissionPersonalReference(profile, m);
                const earthEntry = getEarthEntry(m);
                const comp = getComparability(m);
                const qual =
                  m === 'activity'
                    ? astroVal !== null
                      ? 'High'
                      : 'Insufficient'
                    : currentEval?.signals[m]?.quality.confidence || 'Insufficient';
                const selected = focusedMetric === m;

                return (
                  <tr
                    key={m}
                    onClick={() => setFocusedMetric(m)}
                    className={`cursor-pointer transition-colors ${
                      selected ? 'bg-sky-400/10' : 'hover:bg-slate-800/25'
                    }`}
                  >
                    <td className="py-3 px-4 font-sans">
                      <div className="font-medium text-slate-100">{meta.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {m === 'skin_temp_dev' ? 'Peripheral thermistor · ' : ''}
                        {meta.unit}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right text-sky-300 font-medium whitespace-nowrap">
                      {astroVal !== null ? `${astroVal.toFixed(meta.precision)} ${meta.unit}` : 'MISSING'}
                    </td>
                    <td className="py-3 px-3 text-right text-emerald-300 whitespace-nowrap">
                      {baseVal !== null
                        ? `${baseVal.toFixed(meta.precision)} ${meta.unit}`
                        : m === 'activity'
                        ? 'Adherence'
                        : baselines[m].status}
                    </td>
                    <td className="py-3 px-3 text-right text-amber-300 whitespace-nowrap">
                      {includePreMission && pre.available && pre.value !== null
                        ? `${pre.value.toFixed(meta.precision)} ${pre.unit}`
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right text-indigo-300 whitespace-nowrap">
                      {comp.allowComparison && earthEntry
                        ? `${earthEntry.median} (${earthEntry.iqr_low}–${earthEntry.iqr_high})`
                        : '—'}
                    </td>
                    <td className={`py-3 px-3 font-sans ${comparabilityTone(comp.level)}`}>
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        {comp.level === 'COMPARABLE' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        {comp.label}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <QualityText confidence={qual} />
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

      {/* Earth Dataset Provenance Metadata Ledger */}
      <HudStaggerItem>
      <MobileAccordion
        title="Active Earth Reference Provenance"
        subtitle={activeProvenance.datasetName}
      >
      <section className="oc-surface rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-sky-300 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100">
              Active Earth Reference Provenance
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-400">
            {activeProvenance.isSynthetic ? 'SYNTHETIC_DEMO_COHORT' : 'IMPORTED_EARTH_DATASET'}
          </span>
        </div>

        <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Dataset Name</dt>
            <dd className="text-slate-200 font-medium mt-0.5">{activeProvenance.datasetName}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Source</dt>
            <dd className="text-slate-200 mt-0.5">{activeProvenance.source}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Collection Method</dt>
            <dd className="text-slate-200 mt-0.5">{activeProvenance.collectionMethod}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Population Description</dt>
            <dd className="text-slate-200 mt-0.5">{activeProvenance.populationDescription}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Units</dt>
            <dd className="text-slate-200 font-mono mt-0.5">{activeProvenance.units}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Measurement Protocol</dt>
            <dd className="text-slate-200 mt-0.5">{activeProvenance.measurementProtocol}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Date Range</dt>
            <dd className="text-slate-200 font-mono mt-0.5">{activeProvenance.dateRange}</dd>
          </div>
          <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-3">
            <dt className="text-slate-500">Known Limitations</dt>
            <dd className="text-slate-300 mt-0.5">{activeProvenance.knownLimitations}</dd>
          </div>
        </dl>
      </section>
      </MobileAccordion>
      </HudStaggerItem>

      {/* Expandable Scientific Safeguards */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSafeguards((v) => !v)}
          className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-800/25 transition-colors"
        >
          <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-100">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Scientific Safeguards &amp; Limitations (10 Protocol Rules)</span>
          </span>
          {showSafeguards ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {showSafeguards && (
          <div className="px-5 pb-5 pt-3 border-t border-slate-800/70">
            <ol className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs text-slate-300 list-decimal list-inside">
              {EARTH_SCIENTIFIC_SAFEGUARDS.map((rule, idx) => (
                <li key={idx} className="leading-relaxed py-1">
                  {rule}
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};
