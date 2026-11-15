import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildExerciseFromPipelineRecord,
  buildLiveComparisonSummary,
  validateAndNormalizeRecord,
} from './src/engine/pipeline.ts';
import { getScenarioDataset } from './src/engine/csvLoader.ts';
import { REGISTERED_WEARABLE_ADAPTERS } from './src/engine/sensorAdapter.ts';
import { extractSimPresetFromRecord } from './src/engine/simulationController.ts';
import type {
  AlertRecord,
  BoneMusculoskeletalRecord,
  DeviceAdapterStatus,
  ExerciseRecord,
  ImmuneRecord,
  IngestionRecordInput,
  InputMode,
  JournalEntry,
  LiveComparisonSummary,
  QualityConfidence,
  RadiationRecord,
  RawTelemetryInput,
  RejectedIngestionItem,
  ValidatedPipelineRecord,
  WearableAdapterDescriptor,
} from './src/types/aeromed.ts';

dotenv.config();

const app = express();
const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '2mb' }));

// Persistent store path (.data/orbital_care_store.json)
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'orbital_care_store.json');

interface DeviceSessionRecord {
  provider_id: WearableAdapterDescriptor['provider_id'];
  device_id: string;
  token_hash: string;
  created_at: string;
  last_seen_at: string | null;
}

interface DomainRecordsStore {
  journal: JournalEntry[];
  exercise: ExerciseRecord[];
  bone: BoneMusculoskeletalRecord[];
  immune: ImmuneRecord[];
  radiation: RadiationRecord[];
  redFlagAlerts: AlertRecord[];
  alertReviews: Record<string, { status: AlertRecord['review_status']; note: string }>;
  rebaselineByCrew: Record<string, number>;
}

interface PersistedStore {
  telemetryRecords: ValidatedPipelineRecord[];
  activityRecords: ExerciseRecord[];
  syncedMutations: Array<{ id: string; receivedAt: string; type: string; astronaut_id: string }>;
  domainRecords: DomainRecordsStore;
  deviceSessions: DeviceSessionRecord[];
  recentComparisons: LiveComparisonSummary[];
  meta: {
    activeInputMode: InputMode;
    latestMeasurementTimestamp: string | null;
    lastSyncAt: string | null;
    sensorSource: string;
    measurementQuality: QualityConfidence | 'N/A';
    isStale: boolean;
    staleReason?: string;
    deviceStatus: DeviceAdapterStatus;
  };
}

function defaultDomainRecords(): DomainRecordsStore {
  return {
    journal: [],
    exercise: [],
    bone: [],
    immune: [],
    radiation: [],
    redFlagAlerts: [],
    alertReviews: {},
    rebaselineByCrew: {},
  };
}

function defaultStore(): PersistedStore {
  return {
    telemetryRecords: [],
    activityRecords: [],
    syncedMutations: [],
    domainRecords: defaultDomainRecords(),
    deviceSessions: [],
    recentComparisons: [],
    meta: {
      activeInputMode: 'LIVE_SIMULATION',
      latestMeasurementTimestamp: null,
      lastSyncAt: null,
      sensorSource: 'sim_watch_live_stream (STANDBY)',
      measurementQuality: 'N/A',
      isStale: false,
      deviceStatus: 'DISCONNECTED',
    },
  };
}

function loadStore(): PersistedStore {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return defaultStore();
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore>;
    const defaults = defaultStore();
    const rawMode = parsed.meta?.activeInputMode as string | undefined;
    const activeInputMode: InputMode =
      rawMode === 'DEVICE_INTEGRATION' ? 'DEVICE_INTEGRATION' : 'LIVE_SIMULATION';
    const VALID_SOURCE_MODES = new Set(['SIMULATED_DATA', 'MANUAL_ENTRY', 'REAL_SENSOR']);
    const VALID_LABELS = new Set(['SIMULATED', 'AUTHORIZED_WEARABLE', 'MANUAL_ENTRY']);
    const rawSensorSource = parsed.meta?.sensorSource;
    const isKnownSensorSource =
      typeof rawSensorSource === 'string' &&
      (rawSensorSource.startsWith('sim_watch') ||
        rawSensorSource.includes('AUTHORIZED_WEARABLE') ||
        rawSensorSource.includes('No authorized device') ||
        rawSensorSource.includes('manual_entry'));
    const sensorSource = isKnownSensorSource ? rawSensorSource : defaults.meta.sensorSource;

    const telemetryRecords = (parsed.telemetryRecords || []).filter(
      (r) =>
        VALID_SOURCE_MODES.has(r.source_mode) &&
        (!r.input_mode || r.input_mode === 'LIVE_SIMULATION' || r.input_mode === 'DEVICE_INTEGRATION')
    );
    const activityRecords = (parsed.activityRecords || []).filter((r) =>
      VALID_SOURCE_MODES.has(r.source_mode)
    );
    const recentComparisons = (parsed.recentComparisons || []).filter((c) =>
      VALID_LABELS.has(c.source_label)
    );

    return {
      ...defaults,
      ...parsed,
      telemetryRecords,
      activityRecords,
      recentComparisons,
      domainRecords: {
        ...defaultDomainRecords(),
        ...(parsed.domainRecords || {}),
      },
      meta: {
        ...defaults.meta,
        ...(parsed.meta || {}),
        activeInputMode,
        sensorSource,
      },
    };
  } catch {
    return defaultStore();
  }
}

function saveStore(store: PersistedStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

let store: PersistedStore = loadStore();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isAuthorizedDeviceRequest(req: express.Request): { authorized: boolean; deviceSession?: DeviceSessionRecord } {
  const headerKey =
    (req.headers['x-device-api-key'] as string | undefined) ||
    (req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : undefined);

  if (!headerKey) return { authorized: false };

  const envKey = process.env.DEVICE_INGEST_API_KEY;
  if (envKey && headerKey === envKey) {
    return { authorized: true };
  }

  const hashed = hashToken(headerKey);
  const session = store.deviceSessions.find((s) => s.token_hash === hashed);
  if (session) {
    return { authorized: true, deviceSession: session };
  }

  return { authorized: false };
}

function buildAdaptersSnapshot(): WearableAdapterDescriptor[] {
  return REGISTERED_WEARABLE_ADAPTERS.map((adapter) => {
    const activeSession = store.deviceSessions.find((s) => s.provider_id === adapter.provider_id);
    if (!activeSession) {
      return {
        ...adapter,
        status: 'DISCONNECTED',
        attached_device_id: null,
        last_payload_at: null,
      };
    }
    return {
      ...adapter,
      status: activeSession.last_seen_at ? 'CONNECTED_AUTHORIZED' : 'AWAITING_DEVICE_PUSH',
      attached_device_id: activeSession.device_id,
      last_payload_at: activeSession.last_seen_at,
    };
  });
}

// SSE client registry
const sseClients = new Set<express.Response>();

function broadcastSse(eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(`: heartbeat ${new Date().toISOString()}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}, 15000);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'aeromed-telemetry-api',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    realtimeClients: sseClients.size,
    storedTelemetryCount: store.telemetryRecords.length,
    storedActivityCount: store.activityRecords.length,
    storedMutationCount: store.syncedMutations.length,
    deviceStatus: store.meta.deviceStatus,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/telemetry/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  sseClients.add(res);

  res.write(
    `event: connected\ndata: ${JSON.stringify({
      serverTime: new Date().toISOString(),
      meta: store.meta,
      adapters: buildAdaptersSnapshot(),
    })}\n\n`
  );

  req.on('close', () => {
    sseClients.delete(res);
  });
});

app.get('/api/telemetry/state', (req, res) => {
  const roleHeader = typeof req.headers['x-aeromed-role'] === 'string' ? req.headers['x-aeromed-role'] : null;
  const crewHeader = typeof req.headers['x-crew-id'] === 'string' ? req.headers['x-crew-id'] : null;
  const queryCrew = typeof req.query.astronaut_id === 'string' ? req.query.astronaut_id : null;
  // Server-enforced single-crew isolation when Crew Member role is active
  const astronautFilter = roleHeader === 'CREW_MEMBER' && crewHeader ? crewHeader : queryCrew;
  const scenarioFilter = typeof req.query.scenario === 'string' ? req.query.scenario : null;

  const filterFn = <T extends { astronaut_id: string; scenario?: string }>(r: T) => {
    if (astronautFilter && r.astronaut_id !== astronautFilter) return false;
    if (scenarioFilter && r.scenario && r.scenario !== scenarioFilter) return false;
    return true;
  };

  const scopeCrew = <T extends { astronaut_id: string }>(arr: T[]) =>
    astronautFilter ? arr.filter((item) => item.astronaut_id === astronautFilter) : arr;

  res.json({
    ok: true,
    serverTime: new Date().toISOString(),
    scopedToCrewId: roleHeader === 'CREW_MEMBER' ? astronautFilter : null,
    meta: store.meta,
    adapters: buildAdaptersSnapshot(),
    telemetryRecords: store.telemetryRecords.filter(filterFn),
    activityRecords: scopeCrew(store.activityRecords),
    recentComparisons: scopeCrew(store.recentComparisons).slice(0, 20),
    domainRecords: {
      journal: scopeCrew(store.domainRecords.journal),
      exercise: scopeCrew(store.domainRecords.exercise),
      bone: scopeCrew(store.domainRecords.bone),
      immune: scopeCrew(store.domainRecords.immune),
      radiation: scopeCrew(store.domainRecords.radiation),
      redFlagAlerts: scopeCrew(store.domainRecords.redFlagAlerts),
      alertReviews: store.domainRecords.alertReviews,
      rebaselineByCrew: store.domainRecords.rebaselineByCrew,
    },
  });
});

app.post('/api/devices/authorize-webhook', (req, res) => {
  const providerId = String(req.body?.provider_id || 'authorized-webhook') as WearableAdapterDescriptor['provider_id'];
  const deviceId = String(req.body?.device_id || 'ext_wearable_01').trim();

  if (!deviceId) {
    res.status(400).json({ error: 'device_id is required.' });
    return;
  }

  const rawToken = `oc_dev_${crypto.randomBytes(16).toString('hex')}`;
  const session: DeviceSessionRecord = {
    provider_id: providerId,
    device_id: deviceId,
    token_hash: hashToken(rawToken),
    created_at: new Date().toISOString(),
    last_seen_at: null,
  };

  store.deviceSessions = [
    ...store.deviceSessions.filter((s) => s.provider_id !== providerId),
    session,
  ];
  store.meta.deviceStatus = 'AWAITING_DEVICE_PUSH';
  saveStore(store);

  const adapters = buildAdaptersSnapshot();
  broadcastSse('device:status', { meta: store.meta, adapters });

  res.json({
    ok: true,
    provider_id: providerId,
    device_id: deviceId,
    status: 'AWAITING_DEVICE_PUSH',
    apiKey: rawToken,
    note: 'Token issued. No hardware telemetry is marked connected until an authorized sensor payload is received.',
    adapters,
  });
});

app.post('/api/devices/disconnect', (req, res) => {
  const providerId = typeof req.body?.provider_id === 'string' ? req.body.provider_id : null;
  if (providerId) {
    store.deviceSessions = store.deviceSessions.filter((s) => s.provider_id !== providerId);
  } else {
    store.deviceSessions = [];
  }
  const hasAnySeen = store.deviceSessions.some((s) => Boolean(s.last_seen_at));
  store.meta.deviceStatus =
    store.deviceSessions.length === 0
      ? 'DISCONNECTED'
      : hasAnySeen
      ? 'CONNECTED_AUTHORIZED'
      : 'AWAITING_DEVICE_PUSH';
  saveStore(store);

  const adapters = buildAdaptersSnapshot();
  broadcastSse('device:status', { meta: store.meta, adapters });
  res.json({ ok: true, meta: store.meta, adapters });
});

app.post('/api/telemetry/ingest', (req, res) => {
  const rawItems: IngestionRecordInput[] = Array.isArray(req.body?.items)
    ? req.body.items
    : req.body && typeof req.body === 'object' && req.body.metric_id
    ? [req.body as IngestionRecordInput]
    : [];

  if (rawItems.length === 0) {
    res.status(400).json({ error: 'Provide telemetry record or { items: [...] } array.' });
    return;
  }

  const demoMode = req.body?.demoMode !== false;
  const requiresDeviceAuth = rawItems.some(
    (item) => item?.source_mode === 'REAL_SENSOR' || item?.input_mode === 'DEVICE_INTEGRATION'
  );

  let matchedSession: DeviceSessionRecord | undefined;
  if (requiresDeviceAuth) {
    const auth = isAuthorizedDeviceRequest(req);
    if (!auth.authorized) {
      res.status(401).json({
        error: 'Unauthorized REAL_SENSOR / DEVICE_INTEGRATION payload. Provide valid X-Device-Api-Key or Bearer token.',
      });
      return;
    }
    matchedSession = auth.deviceSession;
  }

  const nowIso = new Date().toISOString();
  const existingKeys = new Set(store.telemetryRecords.map((r) => r.dedupe_key));
  const existingIds = new Set(store.telemetryRecords.map((r) => r.id));

  const accepted: ValidatedPipelineRecord[] = [];
  const duplicatesSkipped: string[] = [];
  const rejected: RejectedIngestionItem[] = [];
  const comparisons: LiveComparisonSummary[] = [];

  for (let i = 0; i < rawItems.length; i++) {
    const validation = validateAndNormalizeRecord(rawItems[i], i, nowIso);
    if (!validation.ok) {
      rejected.push(validation.rejection);
      continue;
    }

    const record = validation.record;
    if (existingIds.has(record.id) || existingKeys.has(record.dedupe_key)) {
      duplicatesSkipped.push(record.id);
      continue;
    }

    existingIds.add(record.id);
    existingKeys.add(record.dedupe_key);
    accepted.push(record);

    // For SIMULATED_DATA, keep one latest record per (astronaut_id, day_id, pipeline_metric_id, simPreset)
    // so looped simulation runs don't bloat store.telemetryRecords endlessly while still rejecting exact duplicate keys/ids
    if (record.source_mode === 'SIMULATED_DATA') {
      const recPreset = extractSimPresetFromRecord(record);
      store.telemetryRecords = store.telemetryRecords.filter(
        (existing) =>
          !(
            existing.source_mode === 'SIMULATED_DATA' &&
            existing.astronaut_id === record.astronaut_id &&
            existing.day_id === record.day_id &&
            existing.pipeline_metric_id === record.pipeline_metric_id &&
            extractSimPresetFromRecord(existing) === recPreset
          )
      );
    }
    store.telemetryRecords.push(record);

    if (record.pipeline_metric_id === 'activity') {
      const ex = buildExerciseFromPipelineRecord(record);
      if (ex) {
        const recPreset = extractSimPresetFromRecord(record);
        store.activityRecords = [
          ...store.activityRecords.filter((e) => {
            if (e.astronaut_id === ex.astronaut_id && e.day_id === ex.day_id && e.id === ex.id) {
              return false;
            }
            if (
              ex.source_mode === 'SIMULATED_DATA' &&
              e.source_mode === 'SIMULATED_DATA' &&
              e.astronaut_id === ex.astronaut_id &&
              e.day_id === ex.day_id &&
              (e.sim_preset ?? null) === recPreset
            ) {
              return false;
            }
            return true;
          }),
          ex,
        ];
      }
    }
  }

  // Run baseline comparison & existing risk engine for each accepted record with strict source_mode & scenario isolation
  for (const rec of accepted) {
    let crewCombinedSamples: RawTelemetryInput[] = [];
    if (rec.source_mode === 'REAL_SENSOR') {
      // Strictly isolate authorized REAL_SENSOR hardware telemetry from simulated streams
      crewCombinedSamples = store.telemetryRecords.filter(
        (t) =>
          t.astronaut_id === rec.astronaut_id &&
          t.pipeline_metric_id !== 'activity' &&
          t.source_mode === 'REAL_SENSOR'
      );
    } else if (rec.source_mode === 'SIMULATED_DATA') {
      const recPreset = extractSimPresetFromRecord(rec) ?? 'SCENARIO_A';
      const simBaseline = getScenarioDataset(recPreset, 'SIMULATED_DATA').filter(
        (row) => row.astronaut_id === rec.astronaut_id && row.day_id <= 14
      );
      crewCombinedSamples = [
        ...simBaseline,
        ...store.telemetryRecords.filter((t) => {
          if (
            t.astronaut_id !== rec.astronaut_id ||
            t.pipeline_metric_id === 'activity' ||
            t.source_mode !== 'SIMULATED_DATA'
          ) {
            return false;
          }
          const tPreset = extractSimPresetFromRecord(t);
          return tPreset === null || tPreset === recPreset;
        }),
      ];
    } else {
      crewCombinedSamples = store.telemetryRecords.filter(
        (t) =>
          t.astronaut_id === rec.astronaut_id &&
          t.pipeline_metric_id !== 'activity' &&
          t.source_mode === rec.source_mode
      );
    }

    // Deduplicate per (day_id, metric_id) preferring most recently ingested record
    const latestPerDayMetric = new Map<string, RawTelemetryInput>();
    for (const s of crewCombinedSamples) {
      latestPerDayMetric.set(`${s.day_id}:${s.metric_id}`, s);
    }

    const summary = buildLiveComparisonSummary(
      rec,
      Array.from(latestPerDayMetric.values()),
      demoMode
    );
    comparisons.push(summary);
  }

  if (accepted.length > 0) {
    const latest = accepted[accepted.length - 1];
    const filteredExisting = store.recentComparisons.filter(
      (ex) =>
        !comparisons.some(
          (inc) =>
            inc.astronaut_id === ex.astronaut_id &&
            inc.day_id === ex.day_id &&
            inc.metric_id === ex.metric_id &&
            inc.source_label === ex.source_label &&
            (inc.sim_preset ?? null) === (ex.sim_preset ?? null)
        )
    );
    store.recentComparisons = [...[...comparisons].reverse(), ...filteredExisting].slice(0, 40);
    store.meta.activeInputMode = latest.input_mode;
    store.meta.latestMeasurementTimestamp = latest.timestamp;
    store.meta.lastSyncAt = nowIso;
    store.meta.sensorSource = `${latest.device_id} (${latest.source_label})`;
    store.meta.measurementQuality = latest.quality.confidence;
    store.meta.isStale = latest.is_stale;
    store.meta.staleReason = latest.stale_reason;

    if (matchedSession) {
      matchedSession.last_seen_at = nowIso;
      store.meta.deviceStatus = 'CONNECTED_AUTHORIZED';
    }
  } else if (duplicatesSkipped.length > 0) {
    store.meta.lastSyncAt = nowIso;
  }

  saveStore(store);

  if (accepted.length > 0) {
    broadcastSse('telemetry:ingested', {
      serverTime: nowIso,
      accepted,
      activityAdded: accepted
        .map((r) => buildExerciseFromPipelineRecord(r))
        .filter((e): e is ExerciseRecord => e !== null),
      comparisons,
      meta: store.meta,
      adapters: buildAdaptersSnapshot(),
    });
  }

  res.status(rejected.length > 0 && accepted.length === 0 && duplicatesSkipped.length === 0 ? 400 : 200).json({
    ok: accepted.length > 0 || duplicatesSkipped.length > 0,
    serverTime: nowIso,
    acceptedCount: accepted.length,
    duplicatesSkipped,
    rejected,
    comparisons,
    meta: store.meta,
  });
});

app.post('/api/telemetry/reset', (req, res) => {
  const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'SIMULATED_DATA';
  const astronautId = typeof req.body?.astronaut_id === 'string' ? req.body.astronaut_id : null;
  const requestSeq = typeof req.body?.requestSeq === 'number' ? req.body.requestSeq : undefined;
  const nowIso = new Date().toISOString();

  const preserveRedFlags = req.body?.preserveRedFlags === true;

  if (mode === 'ALL') {
    store.telemetryRecords = [];
    store.activityRecords = [];
    store.recentComparisons = [];
    if (!preserveRedFlags) {
      store.domainRecords.redFlagAlerts = [];
      store.syncedMutations = store.syncedMutations.filter((m) => m.type !== 'RED_FLAG');
    }
  } else {
    store.telemetryRecords = store.telemetryRecords.filter(
      (r) => !(r.source_mode === 'SIMULATED_DATA' && (!astronautId || r.astronaut_id === astronautId))
    );
    store.activityRecords = store.activityRecords.filter(
      (a) => !(a.source_mode === 'SIMULATED_DATA' && (!astronautId || a.astronaut_id === astronautId))
    );
    store.recentComparisons = store.recentComparisons.filter(
      (c) => !(c.source_label === 'SIMULATED' && (!astronautId || c.astronaut_id === astronautId))
    );
    if (!preserveRedFlags) {
      store.domainRecords.redFlagAlerts = store.domainRecords.redFlagAlerts.filter(
        (f) =>
          !(
            (!f.context_mode || f.context_mode === 'LIVE_SIMULATION') &&
            (!astronautId || f.astronaut_id === astronautId)
          )
      );
      store.syncedMutations = store.syncedMutations.filter(
        (m) => !(m.type === 'RED_FLAG' && (!astronautId || m.astronaut_id === astronautId))
      );
    }
  }

  const latestRemaining =
    store.telemetryRecords.length > 0
      ? store.telemetryRecords[store.telemetryRecords.length - 1]
      : null;

  store.meta.activeInputMode = latestRemaining
    ? latestRemaining.input_mode
    : 'LIVE_SIMULATION';
  store.meta.sensorSource = latestRemaining
    ? `${latestRemaining.device_id} (${latestRemaining.source_label})`
    : 'sim_watch_live_stream (STANDBY)';
  store.meta.latestMeasurementTimestamp = latestRemaining ? latestRemaining.timestamp : null;
  store.meta.measurementQuality = latestRemaining ? latestRemaining.quality.confidence : 'N/A';
  store.meta.isStale = latestRemaining ? latestRemaining.is_stale : false;
  store.meta.staleReason = latestRemaining ? latestRemaining.stale_reason : undefined;
  store.meta.lastSyncAt = nowIso;

  saveStore(store);
  broadcastSse('telemetry:reset', {
    serverTime: nowIso,
    mode,
    astronautId,
    requestSeq,
    meta: store.meta,
  });

  res.json({ ok: true, serverTime: nowIso, requestSeq, meta: store.meta });
});

function upsertById<T extends { id: string }>(arr: T[], rec: T): T[] {
  return [...arr.filter((existing) => existing.id !== rec.id), rec];
}

app.post('/api/sync', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const processedIds: string[] = [];
  const duplicatesSkipped: string[] = [];
  const seen = new Set(store.syncedMutations.map((m) => m.id));
  const nowIso = new Date().toISOString();

  for (const item of items) {
    if (!item || typeof item.id !== 'string') continue;
    if (seen.has(item.id)) {
      duplicatesSkipped.push(item.id);
      continue;
    }

    seen.add(item.id);
    const type = String(item.type || 'UNKNOWN');
    const astronautId = String(item.astronaut_id || 'unknown');
    const payload = item.payload as Record<string, unknown> | undefined;

    if (payload && typeof payload === 'object') {
      if (type === 'JOURNAL' && typeof payload.id === 'string') {
        store.domainRecords.journal = upsertById(
          store.domainRecords.journal,
          { ...(payload as unknown as JournalEntry), synced: true }
        );
      } else if (type === 'EXERCISE' && typeof payload.id === 'string') {
        store.domainRecords.exercise = upsertById(
          store.domainRecords.exercise,
          payload as unknown as ExerciseRecord
        );
      } else if (type === 'BONE' && typeof payload.id === 'string') {
        store.domainRecords.bone = upsertById(
          store.domainRecords.bone,
          payload as unknown as BoneMusculoskeletalRecord
        );
      } else if (type === 'IMMUNE' && typeof payload.id === 'string') {
        store.domainRecords.immune = upsertById(
          store.domainRecords.immune,
          payload as unknown as ImmuneRecord
        );
      } else if (type === 'RADIATION' && typeof payload.id === 'string') {
        store.domainRecords.radiation = upsertById(
          store.domainRecords.radiation,
          payload as unknown as RadiationRecord
        );
      } else if (type === 'RED_FLAG' && typeof payload.id === 'string') {
        store.domainRecords.redFlagAlerts = upsertById(
          store.domainRecords.redFlagAlerts,
          payload as unknown as AlertRecord
        );
      } else if (type === 'ALERT_ACK' && typeof payload.id === 'string') {
        store.domainRecords.alertReviews[payload.id] = {
          status: (payload.status as AlertRecord['review_status']) || 'Acknowledged',
          note: String(payload.note || ''),
        };
      } else if (type === 'REBASELINE' && typeof payload.startDay === 'number') {
        store.domainRecords.rebaselineByCrew[astronautId] = payload.startDay;
      }
    }

    store.syncedMutations.push({
      id: item.id,
      receivedAt: nowIso,
      type,
      astronaut_id: astronautId,
    });
    processedIds.push(item.id);
  }

  store.meta.lastSyncAt = nowIso;
  saveStore(store);

  broadcastSse('sync:completed', {
    syncedAt: nowIso,
    processedIds,
    duplicatesSkipped,
    totalStoredOnServer: store.syncedMutations.length + store.telemetryRecords.length,
  });

  res.json({
    ok: true,
    syncedAt: nowIso,
    processedIds,
    duplicatesSkipped,
    totalStoredOnServer: store.syncedMutations.length + store.telemetryRecords.length,
  });
});

app.post('/api/ai/analyze', async (req, res) => {
  const { question, context, history } = req.body || {};
  if (!question || typeof question !== 'string') {
    res.status(400).json({ error: 'Question is required.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    res.json({
      mode: 'deterministic_fallback',
      reason: 'GEMINI_API_KEY not configured; using deterministic onboard Notes Assistant.',
      text: null,
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const systemInstruction = `You are NOTES ASSISTANT inside AeroMed (Astronaut Health Monitoring Platform — analytical prototype). Summaries only. Alerts come from fixed rules, never from AI.
STRICT RULES:
1. Use ONLY the provided JSON telemetry context (astronaut, currentRisk, baselines, activityBaselineMin, last7Days, alerts, replayContext, multiSignalPattern, earthCohort). NEVER invent readings, lab values, events, timestamps, or reference statistics.
2. NEVER diagnose disease, prescribe treatment, or override Crew Medical Officer / mission medical procedures. Explicitly frame findings as analytical observations ("pattern consistent with", "deviation from personal baseline").
3. For general health summaries or "what changed" questions, keep output concise and astronaut-focused — show ONLY important findings in short sections ("Status", "Important Changes" or "Needs Attention", and "Next Step"):
   - Lead with current readiness tier (Nominal / Watch / Act / Escalate) and mission day.
   - Mention ONLY vitals that actually shifted away from personal baseline, active alerts, or missing/low-quality readings. Omit normal/unchanged vitals and raw ISO timestamps (the UI has an "Inspect evidence" table for full raw metrics).
   - End with one clear recommended next step.
4. When the user explicitly asks for exact measurements, alert breakdown, or a Medical-Officer report, include exact values, units, baseline diffs, quality status, and timestamps.
5. If any requested measurement or activity log is missing/null/unavailable, say so explicitly — never estimate or substitute zero.
6. Whenever discussing temperature, clarify that peripheral wrist skin temperature is NOT core body temperature, and note that Earth cohorts are context only (never diagnostic thresholds).`;

    const priorTurns = Array.isArray(history)
      ? history
          .slice(-6)
          .filter(
            (h): h is { role: 'user' | 'assistant'; text: string } =>
              Boolean(h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
          )
          .map((h) => `${h.role === 'user' ? 'User' : 'Notes Assistant'}: ${h.text.slice(0, 800)}`)
          .join('\n')
      : '';

    const promptBody = [
      `Grounded Mission Telemetry & Replay Context:\n${JSON.stringify(context, null, 2)}`,
      priorTurns ? `Recent Conversation History:\n${priorTurns}` : null,
      `Current Question: ${question}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini request timed out after 25s')), 25000)
    );

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: promptBody,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
      timeoutPromise,
    ]);

    res.json({
      mode: 'gemini',
      model: 'gemini-4-hydrogen',
      text: response.text || null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini request failed';
    res.json({
      mode: 'deterministic_fallback',
      reason: message,
      text: null,
    });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AeroMed server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
