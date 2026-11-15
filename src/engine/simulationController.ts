import {
  applyFaultInjection,
  getScenarioDataset,
  type FaultInjectionType,
} from './csvLoader.ts';
import { generateLiveSimBatchForDay, SIM_SCENARIO_PRESETS } from './pipeline.ts';
import type {
  AlertRecord,
  ExerciseRecord,
  IngestionRecordInput,
  InputMode,
  LiveComparisonSummary,
  RawTelemetryInput,
  ScenarioId,
  SimPresetId,
  SyncQueueItem,
  ValidatedPipelineRecord,
} from '../types/aeromed.ts';

const PRESET_IDS = new Set<SimPresetId>(SIM_SCENARIO_PRESETS.map((p) => p.id));

/**
 * Extracts the SimPresetId associated with a simulated record via explicit field
 * or context_id prefix (`live_sim_<preset>_tick_<n>`), returning null if unlabelled.
 */
export function extractSimPresetFromRecord(rec: {
  sim_preset?: SimPresetId;
  context_id?: string;
}): SimPresetId | null {
  if (rec.sim_preset && PRESET_IDS.has(rec.sim_preset)) {
    return rec.sim_preset;
  }
  const ctx = rec.context_id;
  if (!ctx || !ctx.startsWith('live_sim_')) return null;
  const match = /^live_sim_(.+?)_tick_\d+$/.exec(ctx);
  if (match) {
    const candidate = match[1].toUpperCase() as SimPresetId;
    if (PRESET_IDS.has(candidate)) return candidate;
  }
  return null;
}

export function extractSimPresetFromExercise(ex: {
  sim_preset?: SimPresetId;
  notes?: string;
}): SimPresetId | null {
  if (ex.sim_preset && PRESET_IDS.has(ex.sim_preset)) {
    return ex.sim_preset;
  }
  if (!ex.notes) return null;
  for (const id of PRESET_IDS) {
    if (ex.notes.includes(id)) return id;
  }
  return null;
}

/**
 * Computes minimum start day for live simulation streaming (after D1..14 baseline window).
 */
export function getSimMinStartDay(_simPreset: SimPresetId): number {
  return 15;
}

/**
 * Builds backfill batches for `[minStartDay .. targetDay]` whenever an astronaut
 * lacks simulated telemetry for the active preset (e.g., astronaut switch mid-run
 * or starting from an arbitrary day like D24).
 */
export function buildSimBackfillBatch(opts: {
  astronautId: string;
  simPreset: SimPresetId;
  targetDay: number;
  startTick: number;
  existingServerTelemetry?: ValidatedPipelineRecord[];
  pendingQueue?: SyncQueueItem[];
}): { items: IngestionRecordInput[]; nextTick: number } {
  const {
    astronautId,
    simPreset,
    targetDay,
    startTick,
    existingServerTelemetry = [],
    pendingQueue = [],
  } = opts;
  const minStart = getSimMinStartDay(simPreset);
  if (targetDay < minStart) {
    return { items: [], nextTick: startTick };
  }

  const coveredDays = new Set<number>();
  for (const rec of existingServerTelemetry) {
    if (
      rec.astronaut_id === astronautId &&
      rec.source_mode === 'SIMULATED_DATA' &&
      rec.pipeline_metric_id !== 'activity'
    ) {
      const recPreset = extractSimPresetFromRecord(rec);
      if (recPreset === simPreset) {
        coveredDays.add(rec.day_id);
      }
    }
  }

  for (const q of pendingQueue) {
    if (q.status !== 'PENDING' || q.type !== 'TELEMETRY') continue;
    const payload = q.payload as { items?: IngestionRecordInput[] } | undefined;
    for (const rec of payload?.items || []) {
      if (
        rec.astronaut_id === astronautId &&
        rec.source_mode === 'SIMULATED_DATA' &&
        rec.metric_id !== 'activity' &&
        extractSimPresetFromRecord(rec) === simPreset
      ) {
        coveredDays.add(rec.day_id);
      }
    }
  }

  const items: IngestionRecordInput[] = [];
  let tick = startTick;
  for (let d = minStart; d <= targetDay; d++) {
    if (coveredDays.has(d)) continue;
    tick += 1;
    items.push(...generateLiveSimBatchForDay(astronautId, d, tick, simPreset));
  }
  return { items, nextTick: tick };
}

/**
 * Constructs the active telemetry series with strict mode and scenario isolation:
 * - DEVICE_INTEGRATION: zero simulated rows; only REAL_SENSOR + MANUAL_ENTRY.
 * - LIVE_SIMULATION: seeded D1..14 SIM baseline (except Scenario G) + server SIMULATED_DATA matching active simPreset + MANUAL_ENTRY.
 */
export function buildActiveDataset(opts: {
  scenario: ScenarioId;
  inputMode: InputMode;
  simPreset: SimPresetId;
  serverTelemetry: ValidatedPipelineRecord[];
  manualSamples: RawTelemetryInput[];
  selectedAstronautId: string;
  fault: FaultInjectionType;
  maxDay: number;
}): RawTelemetryInput[] {
  const {
    scenario,
    inputMode,
    simPreset,
    serverTelemetry,
    manualSamples,
    selectedAstronautId,
    fault,
    maxDay,
  } = opts;

  let baseRows: RawTelemetryInput[] = [];

  if (inputMode === 'DEVICE_INTEGRATION') {
    // Strictly isolate hardware device mode from simulated CSV scenarios
    baseRows = [];
  } else {
    const activePreset: SimPresetId = scenario === 'D' ? 'SCENARIO_D' : simPreset;
    baseRows = getScenarioDataset(activePreset, 'SIMULATED_DATA').filter(
      (r) => r.day_id <= maxDay
    );
  }

  const mergedMap = new Map<string, RawTelemetryInput>();
  for (const r of baseRows) {
    mergedMap.set(`${r.astronaut_id}:${r.day_id}:${r.metric_id}`, r);
  }

  if (inputMode === 'DEVICE_INTEGRATION') {
    for (const s of serverTelemetry) {
      if (s.pipeline_metric_id === 'activity' || s.source_mode !== 'REAL_SENSOR') continue;
      mergedMap.set(`${s.astronaut_id}:${s.day_id}:${s.metric_id}`, s);
    }
  } else if (inputMode === 'LIVE_SIMULATION') {
    for (const s of serverTelemetry) {
      if (s.pipeline_metric_id === 'activity' || s.source_mode !== 'SIMULATED_DATA') continue;
      const recPreset = extractSimPresetFromRecord(s);
      if (recPreset !== null && recPreset !== simPreset) continue;
      mergedMap.set(`${s.astronaut_id}:${s.day_id}:${s.metric_id}`, s);
    }
  }

  for (const m of manualSamples) {
    if (m.source_mode === 'MANUAL_ENTRY' && (!m.context_mode || m.context_mode === inputMode)) {
      mergedMap.set(`${m.astronaut_id}:${m.day_id}:${m.metric_id}`, m);
    }
  }

  const merged = Array.from(mergedMap.values());
  return applyFaultInjection(merged, selectedAstronautId, fault);
}

/**
 * Merges activity/exercise records with strict mode and scenario isolation so
 * live simulation logs and hardware device logs never contaminate each other.
 */
export function buildMergedExercise(opts: {
  exerciseByCrew: Record<string, ExerciseRecord[]>;
  serverActivity: ExerciseRecord[];
  selectedAstronautId: string;
  inputMode: InputMode;
  simPreset: SimPresetId;
}): ExerciseRecord[] {
  const { exerciseByCrew, serverActivity, selectedAstronautId, inputMode, simPreset } = opts;
  const rawLocal = exerciseByCrew[selectedAstronautId] || [];

  // Only preserve explicit user-entered MANUAL_ENTRY records
  const localManual = rawLocal.filter((e) => e.source_mode === 'MANUAL_ENTRY');

  const serverFiltered = serverActivity.filter((a) => {
    if (a.astronaut_id !== selectedAstronautId) return false;
    if (inputMode === 'DEVICE_INTEGRATION') {
      return a.source_mode === 'REAL_SENSOR';
    }
    if (a.source_mode !== 'SIMULATED_DATA') return false;
    const preset = extractSimPresetFromExercise(a);
    return preset === null || preset === simPreset;
  });

  // Latest per day wins within active mode (server telemetry overrides stale same-day manual if needed, or manual adds new days)
  const byDay = new Map<number, ExerciseRecord>();
  for (const ex of localManual) byDay.set(ex.day_id, ex);
  for (const ex of serverFiltered) byDay.set(ex.day_id, ex);
  return Array.from(byDay.values()).sort((a, b) => a.day_id - b.day_id);
}

/**
 * Prevents evaluating unsimulated future days (e.g., Days 18..45) as multi-week
 * sensor blackouts when in LIVE_SIMULATION or DEVICE_INTEGRATION.
 */
export function computeEffectiveMaxEvalDay(opts: {
  inputMode: InputMode;
  simPreset: SimPresetId;
  currentDay: number;
  maxDay: number;
  crewSamples: RawTelemetryInput[];
}): number {
  const { inputMode, simPreset, currentDay, maxDay, crewSamples } = opts;

  let highestSampleDay = 0;
  for (const s of crewSamples) {
    if (s.day_id > highestSampleDay) highestSampleDay = s.day_id;
  }

  if (inputMode === 'LIVE_SIMULATION') {
    const baselineFloor = 14;
    return Math.min(maxDay, Math.max(1, currentDay, highestSampleDay, baselineFloor));
  }

  // DEVICE_INTEGRATION
  return Math.min(maxDay, Math.max(1, currentDay, highestSampleDay));
}

/**
 * Purges queued offline mutations belonging to simulated telemetry or simulated E4 alerts
 * so resetting or switching scenarios never resurrects discarded simulation data.
 */
export function purgeSimulatedQueueItems(queue: SyncQueueItem[]): SyncQueueItem[] {
  return queue.filter((item) => {
    if (item.type === 'TELEMETRY') {
      const payload = item.payload as { items?: IngestionRecordInput[] } | undefined;
      const records = payload?.items || [];
      if (records.length === 0) return false;
      const allSimulated = records.every((r) => r.source_mode === 'SIMULATED_DATA');
      return !allSimulated;
    }
    if (item.type === 'RED_FLAG') {
      const alert = item.payload as AlertRecord | undefined;
      if (alert?.context_mode === 'LIVE_SIMULATION') {
        return false;
      }
    }
    return true;
  });
}

/**
 * Filters recent server comparisons to the active operating mode so device and sim
 * audit trails do not visually intermingle.
 */
export function filterComparisonsByMode(
  comparisons: LiveComparisonSummary[],
  inputMode: InputMode,
  simPreset?: SimPresetId
): LiveComparisonSummary[] {
  if (inputMode === 'LIVE_SIMULATION') {
    return comparisons.filter(
      (c) =>
        (c.source_label === 'SIMULATED' && (!simPreset || !c.sim_preset || c.sim_preset === simPreset)) ||
        c.source_label === 'MANUAL_ENTRY'
    );
  }
  return comparisons.filter(
    (c) => c.source_label === 'AUTHORIZED_WEARABLE' || c.source_label === 'MANUAL_ENTRY'
  );
}
