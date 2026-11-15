import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Radio } from 'lucide-react';
import { ASTRONAUT_PROFILES, ENGINE_CONFIG } from './engine/config';
import {
  buildSeededDomainLogs,
  getScenarioDataset,
  type FaultInjectionType,
} from './engine/csvLoader';
import {
  applyCrewR7Banner,
  evaluateAstronautSeries,
  type AstronautEvaluationResult,
} from './engine/detection';
import {
  buildExerciseFromPipelineRecord,
  buildLiveComparisonSummary,
  generateLiveSimBatchForDay,
  SIM_SCENARIO_PRESETS,
  validateAndNormalizeRecord,
} from './engine/pipeline';
import {
  buildActiveDataset,
  buildMergedExercise,
  buildSimBackfillBatch,
  computeEffectiveMaxEvalDay,
  extractSimPresetFromExercise,
  extractSimPresetFromRecord,
  filterComparisonsByMode,
  getSimMinStartDay,
  purgeSimulatedQueueItems,
} from './engine/simulationController';
import { REGISTERED_WEARABLE_ADAPTERS } from './engine/sensorAdapter';
import { evaluateBehavioralSeries } from './engine/behavioralAndRadiation';
import { computeEarthReferenceStats, EARTH_COHORT_PRESETS } from './engine/earthReference';
import type { ReplaySelectionContext } from './engine/deterministicAi';
import type {
  AlertRecord,
  BehavioralEvaluationResult,
  BoneMusculoskeletalRecord,
  ConnectionTransportStatus,
  DeviceAdapterStatus,
  EarthCohortConfig,
  ExerciseRecord,
  HealthTab,
  ImmuneRecord,
  IngestionRecordInput,
  InputMode,
  IntelligenceTab,
  JournalEntry,
  LiveComparisonSummary,
  MetricId,
  NavSection,
  OtherHealthSubTab,
  PipelineMetricId,
  PipelineTelemetryMeta,
  RadiationRecord,
  RawTelemetryInput,
  ReportsAiTab,
  ReportsSectionTab,
  RiskCategory,
  ScenarioId,
  SimPresetId,
  SimStatus,
  SyncQueueItem,
  TierLevel,
  UserRole,
  ValidatedPipelineRecord,
  WearableAdapterDescriptor,
} from './types/aeromed';
import type { TwinCategoryId } from './three/twinModel';
import type { LiveSyncControlsProps } from './components/LiveSyncStrip';
import { SidebarNav, TopBar } from './components/TopBar';
import { CrewAssistantFab } from './components/CrewAssistantFab';
import { MinimalOrbitalLoader } from './components/HudMotion';
import { EscalationPacketModal, RedFlagModal } from './components/EscalationPacketModal';
import { MissionOverviewView } from './views/MissionOverviewView';
import { HealthSectionView } from './views/HealthSectionView';
import { RadiationView, WellbeingView } from './views/ClinicalDomainViews';
import { DigitalTwinView } from './views/DigitalTwinView';
import { MissionReplayView } from './views/MissionReplayView';
import { MissionSimulatorView } from './views/MissionSimulatorView';
import { EarthReferenceLabView } from './views/EarthReferenceLabView';
import type { CopilotChatMessage } from './views/OrbitalIntelligenceView';
import { MissionIntelligenceView, ReportsWorkspaceView } from './views/ReportsAndAiSectionView';
import { SettingsView } from './views/ReportsAndSettingsViews';

const STORAGE_KEY_PREFIX = 'orbital_care_v2_';

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveStored<T>(key: string, val: T): void {
  try {
    localStorage.setItem(STORAGE_KEY_PREFIX + key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [healthTab, setHealthTab] = useState<HealthTab>('cardiovascular');
  const [otherSubTab, setOtherSubTab] = useState<OtherHealthSubTab>('bone');
  const [intelligenceTab, setIntelligenceTab] = useState<IntelligenceTab>('ai');
  const [reportsSectionTab, setReportsSectionTab] = useState<ReportsSectionTab>('history');
  const [pendingTwinCategory, setPendingTwinCategory] = useState<TwinCategoryId | null>(null);
  const [pendingReplayFilter, setPendingReplayFilter] = useState<{
    signal: MetricId | 'all';
    category: RiskCategory;
  } | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [initialSyncLoaded, setInitialSyncLoaded] = useState(false);

  const [selectedAstronautId, setSelectedAstronautId] = useState<string>('crew1');
  const [userRole, setUserRole] = useState<UserRole>('CREW_MEDICAL_OFFICER');
  const [inputMode, setInputMode] = useState<InputMode>('LIVE_SIMULATION');
  const [scenario, setScenario] = useState<ScenarioId>('SIM');
  const [fault, setFault] = useState<FaultInjectionType>('NONE');
  const [currentDay, setCurrentDay] = useState<number>(20);
  const maxDay = 45;
  const [replaySelection, setReplaySelection] = useState<ReplaySelectionContext>({
    periodPreset: 'full',
    startDay: 1,
    endDay: 45,
    signalFilter: 'all',
    riskCategoryFilter: 'all',
  });
  const [demoMode, setDemoMode] = useState<boolean>(true);
  const [dayCycleMinutes] = useState<number>(1440);
  const [simStatus, setSimStatus] = useState<SimStatus>('IDLE');
  const simRunning = simStatus === 'RUNNING';
  const [demoPlaying, setDemoPlaying] = useState<boolean>(false);
  const demoPlayingRef = useRef<boolean>(false);
  demoPlayingRef.current = demoPlaying;
  const [simPreset, setSimPreset] = useState<SimPresetId>('SCENARIO_A');
  const [simIntervalMs, setSimIntervalMs] = useState<number>(2000);
  const [rebaselineDay, setRebaselineDay] = useState<number | undefined>(undefined);
  const simTickRef = useRef<number>(1);
  const simSessionRef = useRef<number>(1);
  const simAbortRef = useRef<AbortController | null>(null);
  const simServerQueueRef = useRef<Promise<void>>(Promise.resolve());
  const refreshAbortRef = useRef<AbortController | null>(null);
  const refreshSeqRef = useRef<number>(0);
  const isUnmountedRef = useRef<boolean>(false);
  const simStatusRef = useRef<SimStatus>(simStatus);
  simStatusRef.current = simStatus;
  const selectedAstronautIdRef = useRef<string>(selectedAstronautId);
  selectedAstronautIdRef.current = selectedAstronautId;
  const userRoleRef = useRef<UserRole>(userRole);
  userRoleRef.current = userRole;
  const simPresetRef = useRef<SimPresetId>(simPreset);
  simPresetRef.current = simPreset;
  const inputModeRef = useRef<InputMode>(inputMode);
  inputModeRef.current = inputMode;
  const scenarioRef = useRef<ScenarioId>(scenario);
  scenarioRef.current = scenario;
  const currentDayRef = useRef<number>(currentDay);
  currentDayRef.current = currentDay;

  // Real-Time Server Telemetry, SSE Transport & Wearable Adapter State
  const [serverTelemetry, setServerTelemetry] = useState<ValidatedPipelineRecord[]>([]);
  const [serverActivity, setServerActivity] = useState<ExerciseRecord[]>([]);
  const [recentComparisons, setRecentComparisons] = useState<LiveComparisonSummary[]>([]);
  const [adapters, setAdapters] = useState<WearableAdapterDescriptor[]>(REGISTERED_WEARABLE_ADAPTERS);
  const [transportStatus, setTransportStatus] = useState<ConnectionTransportStatus>('DISCONNECTED');
  const [deviceStatus, setDeviceStatus] = useState<DeviceAdapterStatus>('DISCONNECTED');
  const [latestMeasurementTs, setLatestMeasurementTs] = useState<string | null>(null);
  const [latestSensorSource, setLatestSensorSource] = useState<string>('sim_watch_live_stream (STANDBY)');
  const [latestQuality, setLatestQuality] = useState<PipelineTelemetryMeta['measurementQuality']>('N/A');
  const [latestIsStale, setLatestIsStale] = useState<boolean>(false);
  const [latestStaleReason, setLatestStaleReason] = useState<string | undefined>(undefined);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [totalStoredOnServer, setTotalStoredOnServer] = useState<number>(0);
  const [lastBatchStats, setLastBatchStats] = useState<PipelineTelemetryMeta['lastBatchStats']>(undefined);
  const [lastUpdatedMetrics, setLastUpdatedMetrics] = useState<PipelineMetricId[]>([]);

  // Offline-first & Sync State
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const isOfflineRef = useRef<boolean>(isOffline);
  isOfflineRef.current = isOffline;
  const demoModeRef = useRef<boolean>(demoMode);
  demoModeRef.current = demoMode;
  const serverTelemetryRef = useRef<ValidatedPipelineRecord[]>(serverTelemetry);
  serverTelemetryRef.current = serverTelemetry;
  const serverActivityRef = useRef<ExerciseRecord[]>(serverActivity);
  serverActivityRef.current = serverActivity;
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(() =>
    loadStored<string | null>('last_sync_at', null)
  );
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>(() =>
    loadStored<SyncQueueItem[]>('sync_queue', [])
  );
  const syncQueueRef = useRef<SyncQueueItem[]>(syncQueue);
  syncQueueRef.current = syncQueue;

  // Manual overrides & domain records per astronaut
  const [manualSamples, setManualSamples] = useState<RawTelemetryInput[]>(() =>
    loadStored<RawTelemetryInput[]>('manual_samples', [])
  );
  const [redFlagAlerts, setRedFlagAlerts] = useState<AlertRecord[]>(() =>
    loadStored<AlertRecord[]>('red_flags', [])
  );
  const [alertReviews, setAlertReviews] = useState<
    Record<string, { status: AlertRecord['review_status']; note: string }>
  >(() => loadStored('alert_reviews', {}));

  const [journalByCrew, setJournalByCrew] = useState<Record<string, JournalEntry[]>>(() => {
    const seeded: Record<string, JournalEntry[]> = {};
    ASTRONAUT_PROFILES.forEach((p) => {
      seeded[p.id] = buildSeededDomainLogs(p.id).journal;
    });
    return loadStored('journal_by_crew', seeded);
  });

  const [exerciseByCrew, setExerciseByCrew] = useState<Record<string, ExerciseRecord[]>>(() => {
    const seeded: Record<string, ExerciseRecord[]> = {};
    ASTRONAUT_PROFILES.forEach((p) => {
      seeded[p.id] = buildSeededDomainLogs(p.id).exercise;
    });
    return loadStored('exercise_by_crew', seeded);
  });

  const [boneByCrew, setBoneByCrew] = useState<Record<string, BoneMusculoskeletalRecord[]>>(() => {
    const seeded: Record<string, BoneMusculoskeletalRecord[]> = {};
    ASTRONAUT_PROFILES.forEach((p) => {
      seeded[p.id] = buildSeededDomainLogs(p.id).bone;
    });
    return loadStored('bone_by_crew', seeded);
  });

  const [immuneByCrew, setImmuneByCrew] = useState<Record<string, ImmuneRecord[]>>(() => {
    const seeded: Record<string, ImmuneRecord[]> = {};
    ASTRONAUT_PROFILES.forEach((p) => {
      seeded[p.id] = buildSeededDomainLogs(p.id).immune;
    });
    return loadStored('immune_by_crew', seeded);
  });

  const [radiationByCrew, setRadiationByCrew] = useState<Record<string, RadiationRecord[]>>(() => {
    const seeded: Record<string, RadiationRecord[]> = {};
    ASTRONAUT_PROFILES.forEach((p) => {
      seeded[p.id] = buildSeededDomainLogs(p.id).radiation;
    });
    return loadStored('radiation_by_crew', seeded);
  });

  const [earthCohort, setEarthCohort] = useState<EarthCohortConfig>(EARTH_COHORT_PRESETS[0]);
  const [redFlagModalOpen, setRedFlagModalOpen] = useState(false);
  const [packetAlert, setPacketAlert] = useState<AlertRecord | null>(null);
  const [completedCheckins, setCompletedCheckins] = useState<Record<string, boolean>>(() =>
    loadStored<Record<string, boolean>>('completed_checkins', {})
  );
  const [focusCheckinSignal, setFocusCheckinSignal] = useState(0);
  const [pendingFocusAlertHistory, setPendingFocusAlertHistory] = useState(false);
  const [copilotMessagesByContext, setCopilotMessagesByContext] = useState<
    Record<string, CopilotChatMessage[]>
  >({});

  // Persist local state safely for offline-first resilience
  useEffect(() => saveStored('manual_samples', manualSamples), [manualSamples]);
  useEffect(() => saveStored('red_flags', redFlagAlerts), [redFlagAlerts]);
  useEffect(() => saveStored('alert_reviews', alertReviews), [alertReviews]);
  useEffect(() => saveStored('journal_by_crew', journalByCrew), [journalByCrew]);
  useEffect(() => saveStored('exercise_by_crew', exerciseByCrew), [exerciseByCrew]);
  useEffect(() => saveStored('bone_by_crew', boneByCrew), [boneByCrew]);
  useEffect(() => saveStored('immune_by_crew', immuneByCrew), [immuneByCrew]);
  useEffect(() => saveStored('radiation_by_crew', radiationByCrew), [radiationByCrew]);
  useEffect(() => saveStored('sync_queue', syncQueue), [syncQueue]);
  useEffect(() => saveStored('last_sync_at', lastSyncAt), [lastSyncAt]);
  useEffect(() => saveStored('completed_checkins', completedCheckins), [completedCheckins]);

  useEffect(() => {
    setTotalStoredOnServer(serverTelemetry.length + serverActivity.length);
  }, [serverTelemetry.length, serverActivity.length]);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
      if (simAbortRef.current) {
        simAbortRef.current.abort();
        simAbortRef.current = null;
      }
      if (refreshAbortRef.current) {
        refreshAbortRef.current.abort();
        refreshAbortRef.current = null;
      }
    };
  }, []);

  const applyServerMeta = useCallback((meta: {
    latestMeasurementTimestamp?: string | null;
    lastSyncAt?: string | null;
    sensorSource?: string;
    measurementQuality?: PipelineTelemetryMeta['measurementQuality'];
    isStale?: boolean;
    staleReason?: string;
    deviceStatus?: DeviceAdapterStatus;
  }) => {
    if (meta.latestMeasurementTimestamp !== undefined) setLatestMeasurementTs(meta.latestMeasurementTimestamp);
    if (meta.lastSyncAt) setLastSyncAt(meta.lastSyncAt);
    if (meta.sensorSource) {
      setLatestSensorSource(meta.sensorSource);
    }
    if (meta.measurementQuality) setLatestQuality(meta.measurementQuality);
    if (meta.isStale !== undefined) setLatestIsStale(meta.isStale);
    setLatestStaleReason(meta.staleReason);
    if (meta.deviceStatus) setDeviceStatus(meta.deviceStatus);
  }, []);

  const refreshTelemetryState = useCallback(async () => {
    if (isOfflineRef.current) return;
    if (refreshAbortRef.current) {
      refreshAbortRef.current.abort();
    }
    const controller = new AbortController();
    refreshAbortRef.current = controller;
    const seq = ++refreshSeqRef.current;

    try {
      const res = await fetch('/api/telemetry/state', {
        signal: controller.signal,
        headers: {
          'X-Aeromed-Role': userRoleRef.current,
          'X-Crew-Id': selectedAstronautIdRef.current,
        },
      });
      if (!res.ok) throw new Error(`Telemetry state fetch failed (${res.status})`);
      const data = await res.json();
      if (isUnmountedRef.current || seq !== refreshSeqRef.current || isOfflineRef.current) {
        return;
      }
      const nextTelemetry: ValidatedPipelineRecord[] = data.telemetryRecords || [];
      const nextActivity: ExerciseRecord[] = data.activityRecords || [];
      serverTelemetryRef.current = nextTelemetry;
      serverActivityRef.current = nextActivity;
      setServerTelemetry(nextTelemetry);
      setServerActivity(nextActivity);
      setRecentComparisons(data.recentComparisons || []);
      if (Array.isArray(data.adapters)) setAdapters(data.adapters);
      if (data.meta) applyServerMeta(data.meta);

      const dr = data.domainRecords;
      if (dr && typeof dr === 'object') {
        const mergeByCrew = <T extends { id: string; astronaut_id: string }>(
          prevMap: Record<string, T[]>,
          incoming: T[] | undefined
        ): Record<string, T[]> => {
          if (!Array.isArray(incoming) || incoming.length === 0) return prevMap;
          const next = { ...prevMap };
          for (const rec of incoming) {
            const existing = next[rec.astronaut_id] || [];
            if (!existing.some((e) => e.id === rec.id)) {
              next[rec.astronaut_id] = [...existing, rec];
            }
          }
          return next;
        };

        setJournalByCrew((prev) => mergeByCrew(prev, dr.journal));
        setExerciseByCrew((prev) => mergeByCrew(prev, dr.exercise));
        setBoneByCrew((prev) => mergeByCrew(prev, dr.bone));
        setImmuneByCrew((prev) => mergeByCrew(prev, dr.immune));
        setRadiationByCrew((prev) => mergeByCrew(prev, dr.radiation));
        if (Array.isArray(dr.redFlagAlerts) && dr.redFlagAlerts.length > 0) {
          setRedFlagAlerts((prev) => {
            const byId = new Map(prev.map((a) => [a.id, a]));
            for (const al of dr.redFlagAlerts as AlertRecord[]) {
              byId.set(al.id, al);
            }
            return Array.from(byId.values());
          });
        }
        if (dr.alertReviews && typeof dr.alertReviews === 'object') {
          setAlertReviews((prev) => ({ ...dr.alertReviews, ...prev }));
        }
      }

      setPipelineError(null);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' || isUnmountedRef.current || isOfflineRef.current) {
        return;
      }
      setPipelineError(err instanceof Error ? err.message : 'Unable to reach telemetry backend.');
      setTransportStatus('ERROR');
    } finally {
      if (refreshAbortRef.current === controller) {
        refreshAbortRef.current = null;
      }
    }
  }, [applyServerMeta]);

  // Initial server telemetry state sync & Live Simulation backfill
  useEffect(() => {
    let active = true;

    const bootGuard = window.setTimeout(() => {
      if (active) setInitialSyncLoaded(true);
    }, 1500);

    void Promise.resolve(refreshTelemetryState())
      .then(() => {
        if (!active || inputModeRef.current !== 'LIVE_SIMULATION') return;
        const allItems: IngestionRecordInput[] = [];
        let tick = simTickRef.current;
        for (const prof of ASTRONAUT_PROFILES) {
          const { items, nextTick } = buildSimBackfillBatch({
            astronautId: prof.id,
            simPreset: simPresetRef.current,
            targetDay: currentDayRef.current,
            startTick: tick,
            existingServerTelemetry: serverTelemetryRef.current,
            pendingQueue: syncQueueRef.current,
          });
          tick = nextTick;
          allItems.push(...items);
        }
        simTickRef.current = tick;
        if (allItems.length > 0) {
          void ingestBatchThroughPipeline(allItems, {
            sessionToken: simSessionRef.current,
            targetAstronautId: selectedAstronautIdRef.current,
            isSimulated: true,
          });
        }
      })
      .finally(() => {
        if (active) setInitialSyncLoaded(true);
      });
    return () => {
      active = false;
      window.clearTimeout(bootGuard);
    };
  }, []);

  useEffect(() => {
    refreshTelemetryState();
  }, [userRole, refreshTelemetryState]);

  // Real-time Server-Sent Events (SSE) subscription + configurable polling fallback
  useEffect(() => {
    if (isOffline) {
      setTransportStatus('OFFLINE_QUEUED');
      return;
    }

    let closed = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const es = new EventSource('/api/telemetry/stream');

    const startPollingFallback = () => {
      if (pollTimer) return;
      setTransportStatus('POLLING_FALLBACK');
      pollTimer = setInterval(() => {
        if (!closed) refreshTelemetryState();
      }, 5000);
    };

    const stopPollingFallback = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    es.addEventListener('connected', (evt) => {
      if (closed) return;
      stopPollingFallback();
      setTransportStatus('CONNECTED_SSE');
      setPipelineError(null);
      try {
        const payload = JSON.parse((evt as MessageEvent).data);
        if (payload.meta) applyServerMeta(payload.meta);
        if (Array.isArray(payload.adapters)) setAdapters(payload.adapters);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('telemetry:ingested', (evt) => {
      if (closed) return;
      try {
        const payload = JSON.parse((evt as MessageEvent).data);
        const incoming: ValidatedPipelineRecord[] = payload.accepted || [];
        const incomingEx: ExerciseRecord[] = payload.activityAdded || [];
        const incomingComps: LiveComparisonSummary[] = payload.comparisons || [];

        if (incoming.length > 0) {
          setServerTelemetry((prev) => {
            const next = prev.filter((existing) => {
              if (existing.source_mode !== 'SIMULATED_DATA') return true;
              const existingPreset = extractSimPresetFromRecord(existing);
              return !incoming.some(
                (inc) =>
                  inc.source_mode === 'SIMULATED_DATA' &&
                  inc.astronaut_id === existing.astronaut_id &&
                  inc.day_id === existing.day_id &&
                  inc.pipeline_metric_id === existing.pipeline_metric_id &&
                  extractSimPresetFromRecord(inc) === existingPreset
              );
            });
            const byId = new Map(next.map((r) => [r.id, r]));
            for (const rec of incoming) byId.set(rec.id, rec);
            const merged = Array.from(byId.values());
            serverTelemetryRef.current = merged;
            return merged;
          });
        }
        if (incomingEx.length > 0) {
          setServerActivity((prev) => {
            const next = prev.filter((existing) => {
              if (existing.source_mode !== 'SIMULATED_DATA') return true;
              const existingPreset = extractSimPresetFromExercise(existing);
              return !incomingEx.some(
                (inc) =>
                  inc.source_mode === 'SIMULATED_DATA' &&
                  inc.astronaut_id === existing.astronaut_id &&
                  inc.day_id === existing.day_id &&
                  (inc.sim_preset ?? null) === existingPreset
              );
            });
            const byId = new Map(next.map((r) => [r.id, r]));
            for (const ex of incomingEx) byId.set(ex.id, ex);
            const merged = Array.from(byId.values());
            serverActivityRef.current = merged;
            return merged;
          });
        }
        if (incoming.length > 0 || incomingEx.length > 0) {
          const updated = new Set<PipelineMetricId>(incoming.map((r) => r.pipeline_metric_id));
          if (incomingEx.length > 0) updated.add('activity');
          setLastUpdatedMetrics(Array.from(updated));
        }
        if (incomingComps.length > 0) {
          setRecentComparisons((prev) => {
            const filtered = prev.filter(
              (ex) =>
                !incomingComps.some(
                  (inc) =>
                    inc.astronaut_id === ex.astronaut_id &&
                    inc.day_id === ex.day_id &&
                    inc.metric_id === ex.metric_id &&
                    inc.source_label === ex.source_label &&
                    (inc.sim_preset ?? null) === (ex.sim_preset ?? null)
                )
            );
            return [...[...incomingComps].reverse(), ...filtered].slice(0, 40);
          });
        }
        if (payload.meta) applyServerMeta(payload.meta);
        if (Array.isArray(payload.adapters)) setAdapters(payload.adapters);
        setPipelineError(null);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('telemetry:reset', (evt) => {
      if (closed) return;
      try {
        const payload = JSON.parse((evt as MessageEvent).data);
        if (
          typeof payload?.requestSeq === 'number' &&
          payload.requestSeq < simSessionRef.current
        ) {
          return;
        }
        const mode = payload?.mode || 'SIMULATED_DATA';
        const astroId = payload?.astronautId || null;

        if (mode === 'ALL') {
          serverTelemetryRef.current = [];
          serverActivityRef.current = [];
          setServerTelemetry([]);
          setServerActivity([]);
          setRecentComparisons([]);
          if (!payload?.preserveRedFlags) {
            setRedFlagAlerts([]);
          }
        } else {
          setServerTelemetry((prev) => {
            const next = prev.filter(
              (r) => !(r.source_mode === 'SIMULATED_DATA' && (!astroId || r.astronaut_id === astroId))
            );
            serverTelemetryRef.current = next;
            return next;
          });
          setServerActivity((prev) => {
            const next = prev.filter(
              (a) => !(a.source_mode === 'SIMULATED_DATA' && (!astroId || a.astronaut_id === astroId))
            );
            serverActivityRef.current = next;
            return next;
          });
          setRecentComparisons((prev) =>
            prev.filter(
              (c) => !(c.source_label === 'SIMULATED' && (!astroId || c.astronaut_id === astroId))
            )
          );
          if (!payload?.preserveRedFlags) {
            setRedFlagAlerts((prev) =>
              prev.filter(
                (f) =>
                  !(
                    (!f.context_mode || f.context_mode === 'LIVE_SIMULATION') &&
                    (!astroId || f.astronaut_id === astroId)
                  )
              )
            );
          }
        }
        setLastBatchStats(undefined);
        setLastUpdatedMetrics([]);
        if (payload.meta) applyServerMeta(payload.meta);
      } catch {
        // ignore
      }
    });

    es.addEventListener('device:status', (evt) => {
      if (closed) return;
      try {
        const payload = JSON.parse((evt as MessageEvent).data);
        if (payload.meta) applyServerMeta(payload.meta);
        if (Array.isArray(payload.adapters)) setAdapters(payload.adapters);
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      if (!closed) {
        startPollingFallback();
      }
    };

    return () => {
      closed = true;
      es.close();
      stopPollingFallback();
    };
  }, [isOffline, applyServerMeta, refreshTelemetryState]);

  const cancelInFlightSimRequests = useCallback(() => {
    simSessionRef.current += 1;
    if (simAbortRef.current) {
      simAbortRef.current.abort();
      simAbortRef.current = null;
    }
    return simSessionRef.current;
  }, []);

  const enqueueSimServerOp = useCallback((op: () => Promise<void>) => {
    const run = simServerQueueRef.current.then(op, op);
    simServerQueueRef.current = run;
    return run;
  }, []);

  // Validate locally through exact shared pipeline rules when offline (or fallback),
  // updating local views in lockstep while keeping raw payload queued for reconnect sync.
  const applyLocalValidatedBatch = useCallback(
    (items: IngestionRecordInput[], demoFlag: boolean) => {
      const nowIso = new Date().toISOString();
      const accepted: ValidatedPipelineRecord[] = [];
      const activityAdded: ExerciseRecord[] = [];
      const comparisons: LiveComparisonSummary[] = [];
      let rejectedCount = 0;
      let dupCount = 0;
      const existingIds = new Set(serverTelemetryRef.current.map((r) => r.id));
      const existingKeys = new Set(serverTelemetryRef.current.map((r) => r.dedupe_key));

      items.forEach((raw, idx) => {
        const res = validateAndNormalizeRecord(raw, idx, nowIso);
        if (!res.ok) {
          rejectedCount += 1;
          return;
        }
        const rec = res.record;
        if (existingIds.has(rec.id) || existingKeys.has(rec.dedupe_key)) {
          dupCount += 1;
          return;
        }
        existingIds.add(rec.id);
        existingKeys.add(rec.dedupe_key);
        accepted.push(rec);
        const ex = buildExerciseFromPipelineRecord(rec);
        if (ex) activityAdded.push(ex);
      });

      if (accepted.length > 0) {
        // Merge telemetry identically to server store before evaluating comparisons
        const filteredTelemetry = serverTelemetryRef.current.filter((existing) => {
          if (existing.source_mode !== 'SIMULATED_DATA') return true;
          const existingPreset = extractSimPresetFromRecord(existing);
          return !accepted.some(
            (inc) =>
              inc.source_mode === 'SIMULATED_DATA' &&
              inc.astronaut_id === existing.astronaut_id &&
              inc.day_id === existing.day_id &&
              inc.pipeline_metric_id === existing.pipeline_metric_id &&
              extractSimPresetFromRecord(inc) === existingPreset
          );
        });
        const mergedTelemetry = [...filteredTelemetry, ...accepted];
        serverTelemetryRef.current = mergedTelemetry;
        setServerTelemetry(mergedTelemetry);

        if (activityAdded.length > 0) {
          const filteredEx = serverActivityRef.current.filter((existing) => {
            if (existing.source_mode !== 'SIMULATED_DATA') return true;
            const existingPreset = extractSimPresetFromExercise(existing);
            return !activityAdded.some(
              (inc) =>
                inc.source_mode === 'SIMULATED_DATA' &&
                inc.astronaut_id === existing.astronaut_id &&
                inc.day_id === existing.day_id &&
                (inc.sim_preset ?? null) === existingPreset
            );
          });
          const mergedEx = [...filteredEx, ...activityAdded];
          serverActivityRef.current = mergedEx;
          setServerActivity(mergedEx);
        }

        // Build LiveComparisonSummary on the latest accepted day/metrics
        for (const rec of accepted) {
          const recPreset = extractSimPresetFromRecord(rec) ?? 'SCENARIO_A';
          const simBaseline =
            rec.source_mode === 'SIMULATED_DATA'
              ? getScenarioDataset(recPreset, 'SIMULATED_DATA').filter(
                  (r) => r.astronaut_id === rec.astronaut_id && r.day_id <= 14
                )
              : [];
          const crewRows = [
            ...simBaseline,
            ...mergedTelemetry.filter((t) => {
              if (
                t.astronaut_id !== rec.astronaut_id ||
                t.pipeline_metric_id === 'activity' ||
                t.source_mode !== rec.source_mode
              ) {
                return false;
              }
              if (rec.source_mode === 'SIMULATED_DATA' && recPreset !== null) {
                return extractSimPresetFromRecord(t) === recPreset;
              }
              return true;
            }),
          ];
          const dedupedByDayMetric = new Map<string, RawTelemetryInput>();
          for (const s of crewRows) {
            dedupedByDayMetric.set(`${s.day_id}:${s.metric_id}`, s);
          }
          comparisons.push(
            buildLiveComparisonSummary(rec, Array.from(dedupedByDayMetric.values()), demoFlag)
          );
        }

        if (comparisons.length > 0) {
          setRecentComparisons((prev) => {
            const filtered = prev.filter(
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
            return [...[...comparisons].reverse(), ...filtered].slice(0, 40);
          });
        }

        const latest = accepted[accepted.length - 1];
        const updated = new Set<PipelineMetricId>(accepted.map((r) => r.pipeline_metric_id));
        if (activityAdded.length > 0) updated.add('activity');
        setLastUpdatedMetrics(Array.from(updated));
        setLatestMeasurementTs(latest.timestamp);
        setLatestSensorSource(`${latest.device_id} (${latest.source_label} · OFFLINE QUEUED)`);
        setLatestQuality(latest.quality.confidence);
        setLatestIsStale(latest.is_stale);
        setLatestStaleReason(latest.stale_reason);
      }

      setLastBatchStats({
        accepted: accepted.length,
        duplicatesSkipped: dupCount,
        rejected: rejectedCount,
        timestamp: nowIso,
      });
    },
    []
  );

  // Queue or send readings through unified backend ingestion pipeline
  const ingestBatchThroughPipeline = useCallback(
    async (
      items: IngestionRecordInput[],
      opts?: { sessionToken?: number; targetAstronautId?: string; isSimulated?: boolean }
    ) => {
      if (items.length === 0) return;
      const isSimBatch = opts?.isSimulated ?? items.every((i) => i.source_mode === 'SIMULATED_DATA');
      const sessionToken = opts?.sessionToken ?? simSessionRef.current;
      const targetAstroId = opts?.targetAstronautId ?? selectedAstronautIdRef.current;
      const currentDemoMode = demoModeRef.current;

      if (isSimBatch && sessionToken !== simSessionRef.current) {
        return;
      }

      if (isOfflineRef.current) {
        applyLocalValidatedBatch(items, currentDemoMode);
        const queued: SyncQueueItem = {
          id: `telemetry-${targetAstroId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'TELEMETRY',
          astronaut_id: targetAstroId,
          payload: { items, demoMode: currentDemoMode },
          created_at: new Date().toISOString(),
          attempts: 0,
          status: 'PENDING',
        };
        setSyncQueue((prev) => [queued, ...prev]);
        return;
      }

      const executeNetworkIngest = async () => {
        if (isUnmountedRef.current) return;
        if (isSimBatch && sessionToken !== simSessionRef.current) {
          return;
        }
        if (isOfflineRef.current) {
          applyLocalValidatedBatch(items, currentDemoMode);
          const queued: SyncQueueItem = {
            id: `telemetry-${targetAstroId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'TELEMETRY',
            astronaut_id: targetAstroId,
            payload: { items, demoMode: currentDemoMode },
            created_at: new Date().toISOString(),
            attempts: 0,
            status: 'PENDING',
          };
          setSyncQueue((prev) => [queued, ...prev]);
          return;
        }

        let controller: AbortController | null = null;
        if (isSimBatch) {
          controller = new AbortController();
          simAbortRef.current = controller;
        }

        try {
          const res = await fetch('/api/telemetry/ingest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items, demoMode: currentDemoMode }),
            signal: controller?.signal,
          });
          const data = await res.json();
          if (isUnmountedRef.current || (isSimBatch && sessionToken !== simSessionRef.current)) {
            return;
          }
          if (!res.ok) {
            setPipelineError(
              data.error || data.rejected?.[0]?.reasons?.join('; ') || 'Telemetry ingestion failed.'
            );
            return;
          }
          setPipelineError(null);
          if (data.serverTime) setLastSyncAt(data.serverTime);
          setLastBatchStats({
            accepted: data.acceptedCount ?? 0,
            duplicatesSkipped: data.duplicatesSkipped?.length ?? 0,
            rejected: data.rejected?.length ?? 0,
            timestamp: data.serverTime || new Date().toISOString(),
          });
        } catch (err) {
          if (
            (err as Error)?.name === 'AbortError' ||
            isUnmountedRef.current ||
            (isSimBatch && sessionToken !== simSessionRef.current)
          ) {
            return;
          }
          setPipelineError(
            err instanceof Error ? err.message : 'Backend ingestion unreachable; reading queued.'
          );
          applyLocalValidatedBatch(items, currentDemoMode);
          const queued: SyncQueueItem = {
            id: `telemetry-${targetAstroId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            type: 'TELEMETRY',
            astronaut_id: targetAstroId,
            payload: { items, demoMode: currentDemoMode },
            created_at: new Date().toISOString(),
            attempts: 0,
            status: 'PENDING',
          };
          setSyncQueue((prev) => [queued, ...prev]);
        } finally {
          if (controller && simAbortRef.current === controller) {
            simAbortRef.current = null;
          }
        }
      };

      if (isSimBatch) {
        await enqueueSimServerOp(executeNetworkIngest);
      } else {
        await executeNetworkIngest();
      }
    },
    [applyLocalValidatedBatch, enqueueSimServerOp]
  );

  // Live simulation interval — uses refs so mode/demo/offline toggles never silently restart timers
  useEffect(() => {
    if (simStatus !== 'RUNNING') return;
    const timer = setInterval(() => {
      if (simStatusRef.current !== 'RUNNING' || inputModeRef.current !== 'LIVE_SIMULATION') {
        return;
      }
      const preset = simPresetRef.current;
      const astroId = selectedAstronautIdRef.current;
      const sessionToken = simSessionRef.current;
      const minStart = getSimMinStartDay(preset);
      const prevDay = currentDayRef.current;
      const nextDay = prevDay >= maxDay ? minStart : prevDay + 1;
      currentDayRef.current = nextDay;
      setCurrentDay(nextDay);
      simTickRef.current += 1;
      const batch = generateLiveSimBatchForDay(astroId, nextDay, simTickRef.current, preset);
      void ingestBatchThroughPipeline(batch, {
        sessionToken,
        targetAstronautId: astroId,
        isSimulated: true,
      });
    }, simIntervalMs);
    return () => clearInterval(timer);
  }, [simStatus, simIntervalMs, ingestBatchThroughPipeline]);

  // Queue and attempt idempotent sync for domain mutations (journal, alerts, exercise, etc.)
  const enqueueAndSync = useCallback(
    async (type: SyncQueueItem['type'], astronautId: string, payload: unknown) => {
      const item: SyncQueueItem = {
        id: `${type}-${astronautId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        astronaut_id: astronautId,
        payload,
        created_at: new Date().toISOString(),
        attempts: 0,
        status: 'PENDING',
      };
      setSyncQueue((prev) => [item, ...prev]);

      if (!isOffline) {
        try {
          const res = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [item] }),
          });
          if (res.ok) {
            const data = await res.json();
            setLastSyncAt(data.syncedAt);
            setPipelineError(null);
            setSyncQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, status: 'SYNCED', attempts: 1 } : q))
            );
          } else {
            setPipelineError(`Sync failed (${res.status}). Item remains pending in offline queue.`);
          }
        } catch {
          setPipelineError('Network unavailable during sync. Item retained in offline queue.');
        }
      }
    },
    [isOffline]
  );

  const syncInFlightRef = useRef<boolean>(false);
  const handleSyncNow = useCallback(async () => {
    if (isOfflineRef.current || syncInFlightRef.current) return;
    const pending = syncQueueRef.current.filter((q) => q.status === 'PENDING');
    if (pending.length === 0) return;

    syncInFlightRef.current = true;
    try {
      const telemetryItems = pending.filter((q) => q.type === 'TELEMETRY');
      const otherItems = pending.filter((q) => q.type !== 'TELEMETRY');
      const syncedIds = new Set<string>();

      // Flush queued telemetry readings through /api/telemetry/ingest preserving original timestamps & preventing duplicates
      for (const q of telemetryItems) {
        if (isOfflineRef.current || isUnmountedRef.current) break;
        try {
          const body = q.payload as { items: IngestionRecordInput[]; demoMode?: boolean };
          const res = await fetch('/api/telemetry/ingest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.serverTime) setLastSyncAt(data.serverTime);
            syncedIds.add(q.id);
          }
        } catch {
          // leave pending
        }
      }

      if (otherItems.length > 0 && !isOfflineRef.current && !isUnmountedRef.current) {
        try {
          const res = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: otherItems }),
          });
          if (res.ok) {
            const data = await res.json();
            for (const id of [...(data.processedIds || []), ...(data.duplicatesSkipped || [])]) {
              syncedIds.add(id);
            }
            setLastSyncAt(data.syncedAt);
          }
        } catch {
          // leave pending
        }
      }

      if (syncedIds.size > 0 && !isUnmountedRef.current) {
        setPipelineError(null);
        setSyncQueue((prev) =>
          prev.map((q) => (syncedIds.has(q.id) ? { ...q, status: 'SYNCED', attempts: q.attempts + 1 } : q))
        );
        await refreshTelemetryState();
      }
    } finally {
      syncInFlightRef.current = false;
    }
  }, [refreshTelemetryState]);

  // Automatically flush offline queue when link transitions from offline back to nominal
  const wasOfflineRef = useRef<boolean>(isOffline);
  const handleSyncNowRef = useRef(handleSyncNow);
  handleSyncNowRef.current = handleSyncNow;
  useEffect(() => {
    const wasOffline = wasOfflineRef.current;
    wasOfflineRef.current = isOffline;
    if (wasOffline && !isOffline && syncQueue.some((q) => q.status === 'PENDING')) {
      void handleSyncNowRef.current();
    }
  }, [isOffline, syncQueue]);

  const pushSimTickNow = useCallback(
    (
      targetDay: number,
      opts?: {
        astronautId?: string;
        preset?: SimPresetId;
        sessionToken?: number;
        backfillPriorDays?: boolean;
      }
    ) => {
      const astroId = opts?.astronautId ?? selectedAstronautIdRef.current;
      const preset = opts?.preset ?? simPresetRef.current;
      const sessionToken = opts?.sessionToken ?? simSessionRef.current;

      if (opts?.backfillPriorDays) {
        const { items, nextTick } = buildSimBackfillBatch({
          astronautId: astroId,
          simPreset: preset,
          targetDay,
          startTick: simTickRef.current,
          existingServerTelemetry: serverTelemetryRef.current,
          pendingQueue: syncQueueRef.current,
        });
        simTickRef.current = nextTick;
        if (items.length > 0) {
          void ingestBatchThroughPipeline(items, {
            sessionToken,
            targetAstronautId: astroId,
            isSimulated: true,
          });
        }
        return;
      }

      simTickRef.current += 1;
      const batch = generateLiveSimBatchForDay(astroId, targetDay, simTickRef.current, preset);
      void ingestBatchThroughPipeline(batch, {
        sessionToken,
        targetAstronautId: astroId,
        isSimulated: true,
      });
    },
    [ingestBatchThroughPipeline]
  );

  const handleChangeDay = useCallback(
    (rawDay: number) => {
      const clamped = Math.max(1, Math.min(maxDay, Math.round(rawDay)));
      currentDayRef.current = clamped;
      setCurrentDay(clamped);

      if (
        inputModeRef.current === 'LIVE_SIMULATION' &&
        clamped >= getSimMinStartDay(simPresetRef.current)
      ) {
        const sessionToken = simSessionRef.current;
        const astroId = selectedAstronautIdRef.current;
        const preset = simPresetRef.current;
        const allItems: IngestionRecordInput[] = [];
        let tick = simTickRef.current;
        for (const prof of ASTRONAUT_PROFILES) {
          const { items, nextTick } = buildSimBackfillBatch({
            astronautId: prof.id,
            simPreset: preset,
            targetDay: clamped,
            startTick: tick,
            existingServerTelemetry: serverTelemetryRef.current,
            pendingQueue: syncQueueRef.current,
          });
          tick = nextTick;
          allItems.push(...items);
        }
        simTickRef.current = tick;
        if (allItems.length > 0) {
          void ingestBatchThroughPipeline(allItems, {
            sessionToken,
            targetAstronautId: astroId,
            isSimulated: true,
          });
        }
      }
    },
    [ingestBatchThroughPipeline]
  );

  const handleChangeInputMode = (nextMode: InputMode) => {
    const sessionToken = cancelInFlightSimRequests();
    setInputMode(nextMode);
    inputModeRef.current = nextMode;
    setRebaselineDay(undefined);

    if (nextMode === 'LIVE_SIMULATION') {
      simStatusRef.current = 'IDLE';
      setSimStatus('IDLE');
      setScenario('SIM');
      scenarioRef.current = 'SIM';
      const preset = simPresetRef.current;
      const minStart = getSimMinStartDay(preset);
      const targetDay =
        currentDayRef.current < minStart
          ? minStart
          : currentDayRef.current;
      currentDayRef.current = targetDay;
      setCurrentDay(targetDay);
      setLatestSensorSource('sim_watch_live_stream (STANDBY)');
      const allItems: IngestionRecordInput[] = [];
      let tick = simTickRef.current;
      for (const prof of ASTRONAUT_PROFILES) {
        const { items, nextTick } = buildSimBackfillBatch({
          astronautId: prof.id,
          simPreset: preset,
          targetDay,
          startTick: tick,
          existingServerTelemetry: serverTelemetryRef.current,
          pendingQueue: syncQueueRef.current,
        });
        tick = nextTick;
        allItems.push(...items);
      }
      simTickRef.current = tick;
      if (allItems.length > 0) {
        void ingestBatchThroughPipeline(allItems, {
          sessionToken,
          targetAstronautId: selectedAstronautIdRef.current,
          isSimulated: true,
        });
      }
    } else {
      simStatusRef.current = 'IDLE';
      setSimStatus('IDLE');
      if (deviceStatus !== 'CONNECTED_AUTHORIZED') {
        setLatestSensorSource('No authorized device paired');
      }
    }
  };

  const handleStartSim = () => {
    if (simStatusRef.current === 'RUNNING' && inputModeRef.current === 'LIVE_SIMULATION') {
      return;
    }
    if (inputModeRef.current !== 'LIVE_SIMULATION') {
      setInputMode('LIVE_SIMULATION');
      inputModeRef.current = 'LIVE_SIMULATION';
      setScenario('SIM');
      scenarioRef.current = 'SIM';
    }
    const preset = simPresetRef.current;
    const minStart = getSimMinStartDay(preset);
    const startDay =
      currentDayRef.current < minStart || currentDayRef.current >= maxDay
        ? minStart
        : currentDayRef.current;
    currentDayRef.current = startDay;
    setCurrentDay(startDay);
    simStatusRef.current = 'RUNNING';
    setSimStatus('RUNNING');
    pushSimTickNow(startDay, {
      backfillPriorDays: true,
      sessionToken: simSessionRef.current,
    });
  };

  const handlePauseSim = useCallback(() => {
    if (simStatusRef.current !== 'RUNNING') return;
    simStatusRef.current = 'PAUSED';
    setSimStatus('PAUSED');
    cancelInFlightSimRequests();
  }, [cancelInFlightSimRequests]);

  const handleResumeSim = () => {
    if (simStatusRef.current === 'RUNNING' && inputModeRef.current === 'LIVE_SIMULATION') {
      return;
    }
    if (inputModeRef.current !== 'LIVE_SIMULATION') {
      setInputMode('LIVE_SIMULATION');
      inputModeRef.current = 'LIVE_SIMULATION';
      setScenario('SIM');
      scenarioRef.current = 'SIM';
    }
    const preset = simPresetRef.current;
    const minStart = getSimMinStartDay(preset);
    const resumeDay =
      currentDayRef.current < minStart || currentDayRef.current >= maxDay
        ? minStart
        : currentDayRef.current;
    currentDayRef.current = resumeDay;
    setCurrentDay(resumeDay);
    simStatusRef.current = 'RUNNING';
    setSimStatus('RUNNING');
    pushSimTickNow(resumeDay, {
      backfillPriorDays: true,
      sessionToken: simSessionRef.current,
    });
  };

  const handleStopSim = () => {
    simStatusRef.current = 'IDLE';
    setSimStatus('IDLE');
    cancelInFlightSimRequests();
  };

  const handleToggleSim = () => {
    if (simStatusRef.current === 'RUNNING') {
      handlePauseSim();
    } else if (simStatusRef.current === 'PAUSED') {
      handleResumeSim();
    } else {
      handleStartSim();
    }
  };

  const handleStepSimDay = () => {
    if (inputModeRef.current !== 'LIVE_SIMULATION') {
      setInputMode('LIVE_SIMULATION');
      inputModeRef.current = 'LIVE_SIMULATION';
      setScenario('SIM');
      scenarioRef.current = 'SIM';
    }
    simStatusRef.current = 'PAUSED';
    setSimStatus('PAUSED');
    const sessionToken = cancelInFlightSimRequests();
    const preset = simPresetRef.current;
    const wrapDay = getSimMinStartDay(preset);
    const nextDay = currentDayRef.current >= maxDay ? wrapDay : currentDayRef.current + 1;
    currentDayRef.current = nextDay;
    setCurrentDay(nextDay);
    pushSimTickNow(nextDay, { backfillPriorDays: true, sessionToken });
  };

  const handleResetSim = async () => {
    const sessionToken = cancelInFlightSimRequests();
    simStatusRef.current = 'IDLE';
    setSimStatus('IDLE');
    setFault('NONE');
    setRebaselineDay(undefined);
    setLastBatchStats(undefined);
    setLastUpdatedMetrics([]);
    setPipelineError(null);
    setSyncQueue((prev) => purgeSimulatedQueueItems(prev));
    setRedFlagAlerts((prev) =>
      prev.filter((a) => {
        const mode = a.context_mode || 'LIVE_SIMULATION';
        return mode !== inputModeRef.current;
      })
    );

    if (inputModeRef.current === 'LIVE_SIMULATION') {
      const desc = SIM_SCENARIO_PRESETS.find((p) => p.id === simPresetRef.current);
      const resetDay = desc?.defaultStartDay ?? 20;
      currentDayRef.current = resetDay;
      setCurrentDay(resetDay);
      const nextTelemetry = serverTelemetryRef.current.filter(
        (r) => r.source_mode !== 'SIMULATED_DATA'
      );
      const nextActivity = serverActivityRef.current.filter(
        (a) => a.source_mode !== 'SIMULATED_DATA'
      );
      serverTelemetryRef.current = nextTelemetry;
      serverActivityRef.current = nextActivity;
      setServerTelemetry(nextTelemetry);
      setServerActivity(nextActivity);
      setRecentComparisons((prev) => prev.filter((c) => c.source_label !== 'SIMULATED'));
      setLatestMeasurementTs(null);
      setLatestQuality('N/A');
      setLatestIsStale(false);
      setLatestStaleReason(undefined);
      setLatestSensorSource('sim_watch_live_stream (STANDBY)');

      if (!isOfflineRef.current) {
        await enqueueSimServerOp(async () => {
          if (isUnmountedRef.current || isOfflineRef.current) return;
          try {
            await fetch('/api/telemetry/reset', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mode: 'SIMULATED_DATA',
                keepLiveSimMode: true,
                requestSeq: sessionToken,
              }),
            });
          } catch {
            // ignore network errors during reset
          }
        });
        if (sessionToken === simSessionRef.current && !isOfflineRef.current) {
          await refreshTelemetryState();
        }
      }
    } else {
      currentDayRef.current = 20;
      setCurrentDay(20);
      if (!isOfflineRef.current) {
        await enqueueSimServerOp(async () => {
          if (isUnmountedRef.current || isOfflineRef.current) return;
          try {
            await fetch('/api/telemetry/reset', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                mode: 'ALL',
                requestSeq: sessionToken,
              }),
            });
          } catch {
            // ignore network errors during reset
          }
        });
      }
    }
  };

  // Top-bar "Play demo": steps day forward from 20 to 25, one day every 3 seconds, then stops
  useEffect(() => {
    if (!demoPlaying) return;
    const timer = window.setInterval(() => {
      const prev = currentDayRef.current;
      if (prev >= 25) {
        demoPlayingRef.current = false;
        setDemoPlaying(false);
        return;
      }
      const next = Math.min(25, prev + 1);
      handleChangeDay(next);
      if (next >= 25) {
        demoPlayingRef.current = false;
        setDemoPlaying(false);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [demoPlaying, handleChangeDay]);

  const handlePlayDemo = useCallback(() => {
    if (demoPlayingRef.current) {
      demoPlayingRef.current = false;
      setDemoPlaying(false);
      return;
    }
    simStatusRef.current = 'IDLE';
    setSimStatus('IDLE');
    if (inputModeRef.current !== 'LIVE_SIMULATION') {
      setInputMode('LIVE_SIMULATION');
      inputModeRef.current = 'LIVE_SIMULATION';
      setScenario('SIM');
      scenarioRef.current = 'SIM';
    }
    if (currentDayRef.current < 20 || currentDayRef.current >= 25) {
      handleChangeDay(20);
    }
    demoPlayingRef.current = true;
    setDemoPlaying(true);
  }, [handleChangeDay]);

  const handleResetDemo = useCallback(async () => {
    demoPlayingRef.current = false;
    setDemoPlaying(false);
    const sessionToken = cancelInFlightSimRequests();
    simStatusRef.current = 'IDLE';
    setSimStatus('IDLE');
    setFault('NONE');
    setRebaselineDay(undefined);
    setLastBatchStats(undefined);
    setLastUpdatedMetrics([]);
    setPipelineError(null);
    setRedFlagAlerts([]);
    setSyncQueue((prev) => purgeSimulatedQueueItems(prev));

    setInputMode('LIVE_SIMULATION');
    inputModeRef.current = 'LIVE_SIMULATION';
    setScenario('SIM');
    scenarioRef.current = 'SIM';
    setSimPreset('SCENARIO_A');
    simPresetRef.current = 'SCENARIO_A';
    currentDayRef.current = 20;
    setCurrentDay(20);

    const nextTelemetry = serverTelemetryRef.current.filter(
      (r) => r.source_mode !== 'SIMULATED_DATA'
    );
    const nextActivity = serverActivityRef.current.filter(
      (a) => a.source_mode !== 'SIMULATED_DATA'
    );
    serverTelemetryRef.current = nextTelemetry;
    serverActivityRef.current = nextActivity;
    setServerTelemetry(nextTelemetry);
    setServerActivity(nextActivity);
    setRecentComparisons((prev) => prev.filter((c) => c.source_label !== 'SIMULATED'));
    setLatestMeasurementTs(null);
    setLatestQuality('N/A');
    setLatestIsStale(false);
    setLatestStaleReason(undefined);
    setLatestSensorSource('sim_watch_live_stream (STANDBY)');

    if (!isOfflineRef.current) {
      await enqueueSimServerOp(async () => {
        if (isUnmountedRef.current || sessionToken !== simSessionRef.current || isOfflineRef.current) {
          return;
        }
        try {
          await fetch('/api/telemetry/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'SIMULATED_DATA',
              keepLiveSimMode: true,
              preserveRedFlags: false,
              requestSeq: sessionToken,
            }),
          });
        } catch {
          // ignore network errors during reset
        }
      });
    }

    if (isUnmountedRef.current || sessionToken !== simSessionRef.current) {
      return;
    }

    const allItems: IngestionRecordInput[] = [];
    let tick = simTickRef.current;
    for (const prof of ASTRONAUT_PROFILES) {
      const { items, nextTick } = buildSimBackfillBatch({
        astronautId: prof.id,
        simPreset: 'SCENARIO_A',
        targetDay: 20,
        startTick: tick,
        existingServerTelemetry: serverTelemetryRef.current,
        pendingQueue: syncQueueRef.current,
      });
      tick = nextTick;
      allItems.push(...items);
    }
    simTickRef.current = tick;
    if (allItems.length > 0) {
      await ingestBatchThroughPipeline(allItems, {
        sessionToken,
        targetAstronautId: selectedAstronautIdRef.current,
        isSimulated: true,
      });
    }
  }, [cancelInFlightSimRequests, enqueueSimServerOp, ingestBatchThroughPipeline]);

  const handleSelectSimScenario = async (presetId: SimPresetId) => {
    const desc = SIM_SCENARIO_PRESETS.find((p) => p.id === presetId);
    const targetDay = desc?.defaultStartDay ?? 20;
    const sessionToken = cancelInFlightSimRequests();

    simStatusRef.current = 'IDLE';
    setSimStatus('IDLE');
    setFault('NONE');
    setRebaselineDay(undefined);
    setLastBatchStats(undefined);
    setLastUpdatedMetrics([]);
    setPipelineError(null);
    setInputMode('LIVE_SIMULATION');
    inputModeRef.current = 'LIVE_SIMULATION';
    setScenario('SIM');
    scenarioRef.current = 'SIM';
    setSimPreset(presetId);
    simPresetRef.current = presetId;
    currentDayRef.current = targetDay;
    setCurrentDay(targetDay);
    setSyncQueue((prev) => purgeSimulatedQueueItems(prev));
    const clearedTelemetry = serverTelemetryRef.current.filter(
      (r) => r.source_mode !== 'SIMULATED_DATA'
    );
    const clearedActivity = serverActivityRef.current.filter(
      (a) => a.source_mode !== 'SIMULATED_DATA'
    );
    serverTelemetryRef.current = clearedTelemetry;
    serverActivityRef.current = clearedActivity;
    setServerTelemetry(clearedTelemetry);
    setServerActivity(clearedActivity);
    setRecentComparisons((prev) => prev.filter((c) => c.source_label !== 'SIMULATED'));
    setLatestMeasurementTs(null);
    setLatestQuality('N/A');
    setLatestIsStale(false);
    setLatestStaleReason(undefined);
    setLatestSensorSource('sim_watch_live_stream (STANDBY)');

    if (!isOfflineRef.current) {
      await enqueueSimServerOp(async () => {
        if (isUnmountedRef.current || sessionToken !== simSessionRef.current || isOfflineRef.current) {
          return;
        }
        try {
          await fetch('/api/telemetry/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'SIMULATED_DATA',
              keepLiveSimMode: true,
              preserveRedFlags: true,
              requestSeq: sessionToken,
            }),
          });
        } catch {
          // ignore reset error if offline/unavailable
        }
      });
    }

    if (isUnmountedRef.current || sessionToken !== simSessionRef.current) {
      return;
    }

    const allItems: IngestionRecordInput[] = [];
    let tick = simTickRef.current;
    for (const prof of ASTRONAUT_PROFILES) {
      const { items, nextTick } = buildSimBackfillBatch({
        astronautId: prof.id,
        simPreset: presetId,
        targetDay,
        startTick: tick,
        existingServerTelemetry: serverTelemetryRef.current,
        pendingQueue: syncQueueRef.current,
      });
      tick = nextTick;
      allItems.push(...items);
    }
    simTickRef.current = tick;
    if (allItems.length > 0) {
      await ingestBatchThroughPipeline(allItems, {
        sessionToken,
        targetAstronautId: selectedAstronautIdRef.current,
        isSimulated: true,
      });
    }
  };

  // Build active dataset with strict mode & scenario isolation
  const activeDataset = useMemo(
    () =>
      buildActiveDataset({
        scenario,
        inputMode,
        simPreset,
        serverTelemetry,
        manualSamples,
        selectedAstronautId,
        fault,
        maxDay,
      }),
    [scenario, inputMode, simPreset, serverTelemetry, manualSamples, selectedAstronautId, fault]
  );

  // Merge server-ingested activity records with manual exercise records per crew member
  const mergedExerciseByCrew = useMemo(() => {
    const map: Record<string, ExerciseRecord[]> = {};
    for (const prof of ASTRONAUT_PROFILES) {
      map[prof.id] = buildMergedExercise({
        exerciseByCrew,
        serverActivity,
        selectedAstronautId: prof.id,
        inputMode,
        simPreset,
      });
    }
    return map;
  }, [exerciseByCrew, serverActivity, inputMode, simPreset]);

  const mergedExerciseForActive = mergedExerciseByCrew[selectedAstronautId] || [];

  // Evaluate all crew in dataset so R7 crew banner and crew readiness roster stay accurate at currentDay
  const evaluationsByCrew = useMemo(() => {
    const map: Record<string, AstronautEvaluationResult> = {};
    for (const prof of ASTRONAUT_PROFILES) {
      const crewRows = activeDataset.filter((s) => s.astronaut_id === prof.id);
      if (crewRows.length > 0 || prof.id === selectedAstronautId) {
        const effectiveMaxDay = computeEffectiveMaxEvalDay({
          inputMode,
          simPreset,
          currentDay,
          maxDay,
          crewSamples: crewRows,
        });
        const defaultSourceMode =
          inputMode === 'DEVICE_INTEGRATION' ? 'REAL_SENSOR' : 'SIMULATED_DATA';
        map[prof.id] = evaluateAstronautSeries({
          astronautId: prof.id,
          samples: crewRows,
          maxDay: effectiveMaxDay,
          demoMode,
          rebaselineTriggerDay: prof.id === selectedAstronautId ? rebaselineDay : undefined,
          missionStartDateIso: prof.missionStartDate,
          defaultSourceMode,
        });
      }
    }
    applyCrewR7Banner(map);
    return map;
  }, [activeDataset, demoMode, rebaselineDay, selectedAstronautId, inputMode, simPreset, currentDay]);

  const crewTiers = useMemo(() => {
    const tiers: Record<string, TierLevel> = {};
    for (const prof of ASTRONAUT_PROFILES) {
      const hasRedFlag = redFlagAlerts.some(
        (f) =>
          f.astronaut_id === prof.id &&
          (!f.context_mode || f.context_mode === inputMode)
      );
      if (hasRedFlag) {
        tiers[prof.id] = 'Escalate';
      } else {
        const ev = evaluationsByCrew[prof.id]?.daily.find((d) => d.day_id === currentDay);
        tiers[prof.id] = ev?.shown_tier || 'None';
      }
    }
    return tiers;
  }, [evaluationsByCrew, redFlagAlerts, currentDay, inputMode]);

  const activeProfile =
    ASTRONAUT_PROFILES.find((p) => p.id === selectedAstronautId) || ASTRONAUT_PROFILES[0];
  const activeEval = evaluationsByCrew[selectedAstronautId];

  const earthStats = useMemo(() => computeEarthReferenceStats(earthCohort), [earthCohort]);

  const behavioralByCrew = useMemo(() => {
    const map: Record<string, BehavioralEvaluationResult> = {};
    for (const prof of ASTRONAUT_PROFILES) {
      const crewRows = activeDataset.filter((s) => s.astronaut_id === prof.id);
      const effectiveMaxDay = computeEffectiveMaxEvalDay({
        inputMode,
        simPreset,
        currentDay,
        maxDay,
        crewSamples: crewRows,
      });
      map[prof.id] = evaluateBehavioralSeries({
        astronautId: prof.id,
        journal: journalByCrew[prof.id] || [],
        dailyEvaluations: evaluationsByCrew[prof.id]?.daily || [],
        exercise: mergedExerciseByCrew[prof.id] || [],
        maxDay: effectiveMaxDay,
      });
    }
    return map;
  }, [
    activeDataset,
    inputMode,
    simPreset,
    currentDay,
    journalByCrew,
    evaluationsByCrew,
    mergedExerciseByCrew,
  ]);

  const behavioralEval = behavioralByCrew[selectedAstronautId];

  // Combine deterministic wearable alerts, behavioral alerts, and mode-scoped E4 Red-Flag alerts
  const combinedAlerts = useMemo(() => {
    const baseAlerts = activeEval?.alerts || [];
    const bhAlerts = behavioralEval.behavioral_alerts || [];
    const crewFlags = redFlagAlerts.filter(
      (a) => a.astronaut_id === selectedAstronautId && (!a.context_mode || a.context_mode === inputMode)
    );
    return [...baseAlerts, ...bhAlerts, ...crewFlags]
      .sort((a, b) => a.day_id - b.day_id)
      .map((a) => {
        const rev = alertReviews[a.id];
        return rev ? { ...a, review_status: rev.status, reviewer_note: rev.note } : a;
      });
  }, [activeEval, behavioralEval, redFlagAlerts, selectedAstronautId, inputMode, alertReviews]);

  const currentDayEval = activeEval?.daily.find((d) => d.day_id === currentDay);
  const currentBhDay = behavioralEval.daily.find((d) => d.day_id === currentDay);
  const currentShownTier =
    redFlagAlerts.some(
      (f) =>
        f.astronaut_id === selectedAstronautId &&
        (!f.context_mode || f.context_mode === inputMode)
    ) || currentBhDay?.tier === 'Escalate'
      ? 'Escalate'
      : currentDayEval?.shown_tier || 'None';

  const pendingSyncCount = syncQueue.filter((q) => q.status === 'PENDING').length;

  const modeFilteredComparisons = useMemo(
    () => filterComparisonsByMode(recentComparisons, inputMode, simPreset),
    [recentComparisons, inputMode, simPreset]
  );

  const pipelineMeta: PipelineTelemetryMeta = {
    activeInputMode: inputMode,
    transportStatus,
    latestMeasurementTimestamp: latestMeasurementTs,
    lastSyncAt,
    sensorSource: latestSensorSource,
    measurementQuality: latestQuality,
    isStale: latestIsStale,
    staleReason: latestStaleReason,
    deviceStatus,
    lastError: pipelineError,
    totalStoredOnServer,
    recentComparisons: modeFilteredComparisons,
    lastBatchStats,
    lastUpdatedMetrics,
  };

  const selectAstronautGuarded = useCallback(
    (id: string) => {
      if (userRole === 'CREW_MEMBER' || id === selectedAstronautIdRef.current) return;
      setSelectedAstronautId(id);
      selectedAstronautIdRef.current = id;
      setRebaselineDay(undefined);

      if (inputModeRef.current === 'LIVE_SIMULATION') {
        const sessionToken = cancelInFlightSimRequests();
        const preset = simPresetRef.current;
        const { items, nextTick } = buildSimBackfillBatch({
          astronautId: id,
          simPreset: preset,
          targetDay: currentDayRef.current,
          startTick: simTickRef.current,
          existingServerTelemetry: serverTelemetryRef.current,
          pendingQueue: syncQueueRef.current,
        });
        simTickRef.current = nextTick;
        if (items.length > 0) {
          void ingestBatchThroughPipeline(items, {
            sessionToken,
            targetAstronautId: id,
            isSimulated: true,
          });
        }
      }
    },
    [userRole, cancelInFlightSimRequests, ingestBatchThroughPipeline]
  );

  const liveSyncProps: LiveSyncControlsProps = {
    profiles: ASTRONAUT_PROFILES,
    selectedAstronautId,
    onSelectAstronaut: selectAstronautGuarded,
    rbacLocked: userRole === 'CREW_MEMBER',
    inputMode,
    onChangeInputMode: handleChangeInputMode,
    simStatus,
    simPreset,
    simIntervalMs,
    onStartSim: handleStartSim,
    onPauseSim: handlePauseSim,
    onResumeSim: handleResumeSim,
    onStopSim: handleStopSim,
    onResetSim: handleResetSim,
    onChangeSimInterval: setSimIntervalMs,
    onChangeSimPreset: handleSelectSimScenario,
    currentDay,
    maxDay,
    isOffline,
    pipelineMeta,
    onNavigateSettings: () => setActiveSection('settings'),
  };

  // Handlers
  const handleNavigate = (
    section: NavSection,
    opts?: { healthTab?: HealthTab; otherSubTab?: OtherHealthSubTab; reportsTab?: ReportsAiTab; focusAlertHistory?: boolean }
  ) => {
    setActiveSection(section);
    if (opts?.healthTab) setHealthTab(opts.healthTab);
    if (opts?.otherSubTab) setOtherSubTab(opts.otherSubTab);
    if (opts?.reportsTab === 'patterns' || opts?.reportsTab === 'ai' || opts?.reportsTab === 'insights') {
      setIntelligenceTab(opts.reportsTab);
    } else if (opts?.reportsTab === 'reports' || opts?.reportsTab === 'history') {
      setReportsSectionTab(opts.reportsTab);
    }
    if (opts?.focusAlertHistory) {
      setPendingFocusAlertHistory(true);
    }
  };

  const handleAddManualMeasurement = (entry: {
    day_id: number;
    metric_id: MetricId;
    raw_value: number;
    quality_pass: boolean;
  }) => {
    const nowIso = new Date().toISOString();
    const activeMode = inputModeRef.current;
    const astroId = selectedAstronautIdRef.current;
    const validation = validateAndNormalizeRecord(
      {
        id: `manual-${astroId}-${activeMode.toLowerCase()}-d${entry.day_id}-${entry.metric_id}-${Date.now()}`,
        astronaut_id: astroId,
        scenario: scenarioRef.current,
        day_id: entry.day_id,
        metric_id: entry.metric_id,
        raw_value: entry.raw_value,
        unit: ENGINE_CONFIG.metrics[entry.metric_id].unit,
        timestamp: nowIso,
        protocol_version: 'v1',
        device_id: 'manual_entry_ui',
        context_id: 'manual_override',
        source_mode: 'MANUAL_ENTRY',
        quality_pass: entry.quality_pass,
        exclusion_reason: '',
        review_state: 'manual_entry',
        coverage: 1,
        valid_minutes: 360,
        artifact_ratio: 0,
        valid_nn_intervals: 600,
        ectopy_ratio: 0,
        onset_present: true,
        offset_present: true,
        stage_confidence: 0.9,
      },
      0,
      nowIso
    );
    if (!validation.ok) {
      setPipelineError(validation.rejection.reasons.join('; '));
      return;
    }
    const rec: RawTelemetryInput = {
      ...validation.record,
      metric_id: entry.metric_id,
      context_mode: activeMode,
    };
    setManualSamples((prev) => [
      ...prev.filter(
        (m) =>
          !(
            m.astronaut_id === astroId &&
            m.day_id === entry.day_id &&
            m.metric_id === entry.metric_id &&
            (!m.context_mode || m.context_mode === activeMode)
          )
      ),
      rec,
    ]);
    void ingestBatchThroughPipeline([rec], {
      targetAstronautId: astroId,
      isSimulated: false,
    });
  };

  const handleConfirmRedFlag = (symptoms: string[], note: string) => {
    const nowIso = new Date().toISOString();
    const alert: AlertRecord = {
      id: `E4-${selectedAstronautId}-${Date.now()}`,
      astronaut_id: selectedAstronautId,
      day_id: currentDay,
      detected_at: nowIso,
      rule_id: 'E4',
      tier: 'Escalate',
      title: 'E4 · Contact the crew medical officer now.',
      category: 'Manual Red Flag',
      observed_change: `Reported red-flag symptoms: ${symptoms.join(', ') || 'Immediate manual trigger'}. ${note}`.trim(),
      comparison_baseline: 'Bypassed per Rule E4 (works with no baseline or data)',
      reason_for_flagging: 'Astronaut activated immediate Red-Flag Escalation button (E4).',
      data_quality: currentDayEval?.overall_confidence || 'High',
      suggested_next_step: ENGINE_CONFIG.ruleMeta.E4.action,
      review_status: 'Unacknowledged',
      reviewer_note: note,
      triggering_signals: [],
      scores_snapshot: {},
      is_red_flag: true,
      context_mode: inputMode,
    };
    setRedFlagAlerts((prev) => [...prev, alert]);
    enqueueAndSync('RED_FLAG', selectedAstronautId, alert);
    setPacketAlert(alert);
  };

  const handleAcknowledgeAlert = (
    id: string,
    status: AlertRecord['review_status'],
    note: string
  ) => {
    setAlertReviews((prev) => ({ ...prev, [id]: { status, note } }));
    enqueueAndSync('ALERT_ACK', selectedAstronautId, { id, status, note });
  };

  const isCurrentCheckinCompleted = useMemo(() => {
    const key = `${selectedAstronautId}:${currentDay}`;
    if (completedCheckins[key]) return true;
    const crewJournal = journalByCrew[selectedAstronautId] || [];
    return crewJournal.some(
      (j) =>
        j.day_id === currentDay &&
        j.checkin_status === 'Completed' &&
        !j.id.startsWith(`j-${selectedAstronautId}-`)
    );
  }, [completedCheckins, journalByCrew, selectedAstronautId, currentDay]);

  const handleAddCheckin = useCallback(
    async (entry: Omit<JournalEntry, 'id' | 'timestamp' | 'synced'>): Promise<boolean> => {
      const astroId = entry.astronaut_id || selectedAstronautIdRef.current;
      const dayId = entry.day_id;
      const key = `${astroId}:${dayId}`;

      const alreadyCompletedInJournal = (journalByCrew[astroId] || []).some(
        (j) =>
          j.day_id === dayId &&
          j.checkin_status === 'Completed' &&
          !j.id.startsWith(`j-${astroId}-`)
      );
      if (completedCheckins[key] || alreadyCompletedInJournal) {
        return false;
      }

      const rec: JournalEntry = {
        ...entry,
        astronaut_id: astroId,
        id: `j-user-${astroId}-d${dayId}-${Date.now()}`,
        timestamp: new Date().toISOString(),
        synced: !isOfflineRef.current,
      };

      const item: SyncQueueItem = {
        id: `JOURNAL-${astroId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'JOURNAL',
        astronaut_id: astroId,
        payload: rec,
        created_at: rec.timestamp,
        attempts: 0,
        status: 'PENDING',
      };

      if (!isOfflineRef.current) {
        try {
          const res = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [item] }),
          });
          if (!res.ok) {
            setPipelineError(`Wellness Check-In submission failed (${res.status}). Please retry.`);
            return false;
          }
          const data = await res.json();
          setLastSyncAt(data.syncedAt);
          setPipelineError(null);
          setSyncQueue((prev) => [{ ...item, status: 'SYNCED', attempts: 1 }, ...prev]);
        } catch {
          setPipelineError('Network unavailable during wellness check-in submission.');
          return false;
        }
      } else {
        setSyncQueue((prev) => [item, ...prev]);
      }

      setJournalByCrew((prev) => {
        const existing = prev[astroId] || [];
        const withoutSeededForDay = existing.filter(
          (j) => !(j.day_id === dayId && j.id === `j-${astroId}-${dayId}`)
        );
        return {
          ...prev,
          [astroId]: [...withoutSeededForDay, rec],
        };
      });
      setCompletedCheckins((prev) => ({ ...prev, [key]: true }));
      return true;
    },
    [completedCheckins, journalByCrew]
  );

  const handleAddJournal = (entry: Omit<JournalEntry, 'id' | 'timestamp' | 'synced'>) => {
    const rec: JournalEntry = {
      ...entry,
      id: `j-${Date.now()}`,
      timestamp: new Date().toISOString(),
      synced: !isOffline,
    };
    setJournalByCrew((prev) => ({
      ...prev,
      [selectedAstronautId]: [...(prev[selectedAstronautId] || []), rec],
    }));
    enqueueAndSync('JOURNAL', selectedAstronautId, rec);
  };

  const handleAddExercise = (entry: Omit<ExerciseRecord, 'id' | 'timestamp'>) => {
    const rec: ExerciseRecord = {
      ...entry,
      id: `ex-${Date.now()}`,
      timestamp: new Date().toISOString(),
    };
    setExerciseByCrew((prev) => ({
      ...prev,
      [selectedAstronautId]: [...(prev[selectedAstronautId] || []), rec],
    }));
    enqueueAndSync('EXERCISE', selectedAstronautId, rec);
  };

  const handleAddBone = (entry: Omit<BoneMusculoskeletalRecord, 'id' | 'timestamp'>) => {
    const rec: BoneMusculoskeletalRecord = {
      ...entry,
      id: `bone-${Date.now()}`,
      timestamp: new Date().toISOString(),
    };
    setBoneByCrew((prev) => ({
      ...prev,
      [selectedAstronautId]: [...(prev[selectedAstronautId] || []), rec],
    }));
    enqueueAndSync('BONE', selectedAstronautId, rec);
  };

  const handleAddImmune = (entry: Omit<ImmuneRecord, 'id' | 'timestamp'>) => {
    const rec: ImmuneRecord = {
      ...entry,
      id: `imm-${Date.now()}`,
      timestamp: new Date().toISOString(),
    };
    setImmuneByCrew((prev) => ({
      ...prev,
      [selectedAstronautId]: [...(prev[selectedAstronautId] || []), rec],
    }));
    enqueueAndSync('IMMUNE', selectedAstronautId, rec);
  };

  const handleAddRadiation = (entry: Omit<RadiationRecord, 'id' | 'timestamp'>) => {
    const rec: RadiationRecord = {
      ...entry,
      id: `rad-${Date.now()}`,
      timestamp: new Date().toISOString(),
    };
    setRadiationByCrew((prev) => ({
      ...prev,
      [selectedAstronautId]: [...(prev[selectedAstronautId] || []), rec],
    }));
    enqueueAndSync('RADIATION', selectedAstronautId, rec);
  };

  const handleChangeScenario = (next: ScenarioId) => {
    if (next === 'SIM') {
      handleChangeInputMode('LIVE_SIMULATION');
      return;
    }
    cancelInFlightSimRequests();
    simStatusRef.current = 'IDLE';
    setSimStatus('IDLE');
    setScenario(next);
    scenarioRef.current = next;
    setRebaselineDay(next === 'D' ? 20 : undefined);
    if (next === 'D') {
      handleChangeDay(36);
    }
  };

  if (!initialSyncLoaded) {
    return (
      <div className="min-h-screen bg-[#060911] flex items-center justify-center oc-safe-shell">
        <MinimalOrbitalLoader label="Loading mission telemetry…" />
      </div>
    );
  }

  const baselines = activeEval?.baselines || ({} as AstronautEvaluationResult['baselines']);
  const dailyList = activeEval?.daily || [];

  const activeAlertBadgeCount = combinedAlerts.filter(
    (a) => (a.is_red_flag || a.day_id <= currentDay) && a.review_status === 'Unacknowledged'
  ).length;

  const shellProps = {
    activeSection,
    healthTab,
    otherSubTab,
    intelligenceTab,
    reportsSectionTab,
    onSelectSection: handleNavigate,
    alertCount: activeAlertBadgeCount,
    profiles: ASTRONAUT_PROFILES,
    selectedAstronautId,
    onSelectAstronaut: selectAstronautGuarded,
    simPreset,
    onChangeSimPreset: handleSelectSimScenario,
    scenario,
    onChangeScenario: handleChangeScenario,
    userRole,
    inputMode,
    onChangeInputMode: handleChangeInputMode,
    transportStatus,
    deviceStatus,
    currentDay,
    maxDay,
    demoMode,
    isOffline,
    onToggleOffline: () => setIsOffline((v) => !v),
    pendingSyncCount,
    lastSyncAt,
    onSyncNow: handleSyncNow,
    simRunning,
    onToggleSim: handleToggleSim,
    onResetSim: handleResetSim,
    demoPlaying,
    onPlayDemo: handlePlayDemo,
    onResetDemo: handleResetDemo,
    shownTier: currentShownTier,
    onTriggerRedFlag: () => setRedFlagModalOpen(true),
    mobileOpen: mobileNavOpen,
    onToggleMobile: () => setMobileNavOpen((v) => !v),
    sidebarCollapsed,
    onToggleSidebarCollapse: () => setSidebarCollapsed((v) => !v),
  };

  const isOverviewStage = activeSection === 'overview';

  return (
    <div className="min-h-screen bg-[#060911] text-slate-100 flex oc-safe-shell">
      <SidebarNav {...shellProps} />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar {...shellProps} />

        <main
          className={
            isOverviewStage
              ? 'flex-1 w-full flex flex-col'
              : 'flex-1 px-0 md:px-3 py-3 md:py-4 max-w-[1380px] w-full mx-auto'
          }
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className={isOverviewStage ? 'flex-1 flex flex-col' : undefined}
            >
              {activeSection === 'overview' && (
                <MissionOverviewView
                  profile={activeProfile}
                  profiles={ASTRONAUT_PROFILES}
                  evaluationsByCrew={evaluationsByCrew}
                  redFlagAlerts={redFlagAlerts}
                  crewTiers={crewTiers}
                  userRole={userRole}
                  onSelectAstronaut={selectAstronautGuarded}
                  dayCycleMinutes={dayCycleMinutes}
                  currentDay={currentDay}
                  maxDay={maxDay}
                  onChangeDay={handleChangeDay}
                  baselines={baselines}
                  dailyList={dailyList}
                  currentEval={currentDayEval}
                  alerts={combinedAlerts}
                  exercise={mergedExerciseForActive}
                  exerciseByCrew={mergedExerciseByCrew}
                  bone={boneByCrew[selectedAstronautId] || []}
                  immune={immuneByCrew[selectedAstronautId] || []}
                  radiation={radiationByCrew[selectedAstronautId] || []}
                  radiationByCrew={radiationByCrew}
                  behavioralDay={currentBhDay}
                  behavioralByCrew={behavioralByCrew}
                  earthCohort={earthCohort}
                  earthStats={earthStats}
                  lastSyncAt={lastSyncAt}
                  pendingSyncCount={pendingSyncCount}
                  pipelineMeta={pipelineMeta}
                  isOffline={isOffline}
                  inputMode={inputMode}
                  rebaselineDay={rebaselineDay}
                  onTriggerRebaseline={() => {
                    setScenario('D');
                    setRebaselineDay(currentDay);
                    enqueueAndSync('REBASELINE', selectedAstronautId, { startDay: currentDay });
                  }}
                  onTriggerRedFlag={() => setRedFlagModalOpen(true)}
                  liveSync={liveSyncProps}
                  onNavigate={handleNavigate}
                  onOpenPacket={setPacketAlert}
                  onOpenTwinCategory={(cat) => {
                    setPendingTwinCategory(cat);
                    setActiveSection('digital-twin');
                  }}
                  focusAlertHistory={pendingFocusAlertHistory}
                  onConsumeFocusAlertHistory={() => setPendingFocusAlertHistory(false)}
                />
              )}

              {activeSection === 'checkin' && (
                <WellbeingView
                  formOnly
                  astronautId={selectedAstronautId}
                  currentDay={currentDay}
                  journal={journalByCrew[selectedAstronautId] || []}
                  dailyList={dailyList}
                  exercise={mergedExerciseForActive}
                  isCheckinCompleted={isCurrentCheckinCompleted}
                  focusCheckinSignal={focusCheckinSignal}
                  onAddCheckin={handleAddCheckin}
                />
              )}

              {activeSection === 'health' && (
                <HealthSectionView
                  activeTab={healthTab}
                  onChangeTab={setHealthTab}
                  otherSubTab={otherSubTab}
                  onChangeOtherSubTab={setOtherSubTab}
                  profile={activeProfile}
                  currentDay={currentDay}
                  dailyList={dailyList}
                  baselines={baselines}
                  currentEval={currentDayEval}
                  earthStats={earthStats}
                  dayCycleMinutes={dayCycleMinutes}
                  exercise={mergedExerciseForActive}
                  bone={boneByCrew[selectedAstronautId] || []}
                  immune={immuneByCrew[selectedAstronautId] || []}
                  radiation={radiationByCrew[selectedAstronautId] || []}
                  journal={journalByCrew[selectedAstronautId] || []}
                  onAddManualMeasurement={handleAddManualMeasurement}
                  onAddExercise={handleAddExercise}
                  onAddBone={handleAddBone}
                  onAddImmune={handleAddImmune}
                  onAddRadiation={handleAddRadiation}
                  isCheckinCompleted={isCurrentCheckinCompleted}
                  focusCheckinSignal={focusCheckinSignal}
                  onAddCheckin={handleAddCheckin}
                />
              )}

              {activeSection === 'radiation' && (
                <RadiationView
                  astronautId={selectedAstronautId}
                  currentDay={currentDay}
                  records={radiationByCrew[selectedAstronautId] || []}
                  onAddRadiation={handleAddRadiation}
                />
              )}

              {activeSection === 'digital-twin' && (
                <DigitalTwinView
                  profile={activeProfile}
                  currentDay={currentDay}
                  onChangeDay={handleChangeDay}
                  dailyList={dailyList}
                  currentEval={currentDayEval}
                  baselines={baselines}
                  earthStats={earthStats}
                  exercise={mergedExerciseForActive}
                  bone={boneByCrew[selectedAstronautId] || []}
                  immune={immuneByCrew[selectedAstronautId] || []}
                  radiation={radiationByCrew[selectedAstronautId] || []}
                  behavioralDay={currentBhDay}
                  alerts={combinedAlerts}
                  liveSync={liveSyncProps}
                  initialCategory={pendingTwinCategory}
                  onConsumeInitialCategory={() => setPendingTwinCategory(null)}
                  onTriggerRedFlag={() => setRedFlagModalOpen(true)}
                  onOpenPacket={setPacketAlert}
                  onViewCategoryHistory={(category, primarySignal) => {
                    setPendingReplayFilter({ category, signal: primarySignal });
                    setActiveSection('replay');
                  }}
                  onNavigate={handleNavigate}
                />
              )}

              {activeSection === 'replay' && (
                <MissionReplayView
                  profiles={ASTRONAUT_PROFILES}
                  profile={activeProfile}
                  userRole={userRole}
                  onSelectAstronaut={selectAstronautGuarded}
                  currentDay={currentDay}
                  maxDay={maxDay}
                  onChangeDay={handleChangeDay}
                  dailyList={dailyList}
                  currentEval={currentDayEval}
                  baselines={baselines}
                  alerts={combinedAlerts}
                  exercise={mergedExerciseForActive}
                  bone={boneByCrew[selectedAstronautId] || []}
                  immune={immuneByCrew[selectedAstronautId] || []}
                  radiation={radiationByCrew[selectedAstronautId] || []}
                  behavioralDay={currentBhDay}
                  earthCohort={earthCohort}
                  earthStats={earthStats}
                  onNavigate={handleNavigate}
                  onOpenPacket={setPacketAlert}
                  onPauseLiveSim={handlePauseSim}
                  simRunning={simRunning}
                  onReplaySelectionChange={setReplaySelection}
                  initialSignalFilter={pendingReplayFilter?.signal ?? null}
                  initialRiskCategoryFilter={pendingReplayFilter?.category ?? null}
                  onConsumeInitialFilters={() => setPendingReplayFilter(null)}
                />
              )}

              {activeSection === 'simulator' && (
                <MissionSimulatorView
                  profiles={ASTRONAUT_PROFILES}
                  profile={activeProfile}
                  rbacLocked={userRole === 'CREW_MEMBER'}
                  onSelectAstronaut={selectAstronautGuarded}
                  inputMode={inputMode}
                  scenario={scenario}
                  simStatus={simStatus}
                  simPreset={simPreset}
                  simIntervalMs={simIntervalMs}
                  currentDay={currentDay}
                  maxDay={maxDay}
                  onChangeDay={handleChangeDay}
                  onSelectSimScenario={handleSelectSimScenario}
                  onStartSim={handleStartSim}
                  onPauseSim={handlePauseSim}
                  onResumeSim={handleResumeSim}
                  onStopSim={handleStopSim}
                  onResetSim={handleResetSim}
                  onStepSimDay={handleStepSimDay}
                  onChangeSimInterval={setSimIntervalMs}
                  onTriggerRedFlag={() => setRedFlagModalOpen(true)}
                  baselines={baselines}
                  dailyList={dailyList}
                  currentEval={currentDayEval}
                  alerts={combinedAlerts}
                  exercise={mergedExerciseForActive}
                  bone={boneByCrew[selectedAstronautId] || []}
                  immune={immuneByCrew[selectedAstronautId] || []}
                  radiation={radiationByCrew[selectedAstronautId] || []}
                  behavioralDay={currentBhDay}
                  earthCohort={earthCohort}
                  earthStats={earthStats}
                  replaySelection={replaySelection}
                  pipelineMeta={pipelineMeta}
                  isOffline={isOffline}
                  onOpenPacket={setPacketAlert}
                  onNavigate={handleNavigate}
                />
              )}

              {activeSection === 'earth-lab' && (
                <EarthReferenceLabView
                  profile={activeProfile}
                  currentDay={currentDay}
                  baselines={baselines}
                  dailyList={dailyList}
                  exercise={mergedExerciseForActive}
                  earthCohort={earthCohort}
                  onChangeEarthCohort={setEarthCohort}
                  earthStats={earthStats}
                />
              )}

              {activeSection === 'intelligence' && (() => {
                const copilotContextKey = `${selectedAstronautId}:${inputMode}:${scenario}`;
                return (
                  <MissionIntelligenceView
                    activeTab={intelligenceTab}
                    onChangeTab={setIntelligenceTab}
                    profile={activeProfile}
                    currentDay={currentDay}
                    onSelectDay={handleChangeDay}
                    dailyList={dailyList}
                    baselines={baselines}
                    exercise={mergedExerciseForActive}
                    alerts={combinedAlerts}
                    inputMode={inputMode}
                    scenario={scenario}
                    replaySelection={replaySelection}
                    onNavigate={handleNavigate}
                    earthCohort={earthCohort}
                    earthStats={earthStats}
                    isOffline={isOffline}
                    copilotMessages={copilotMessagesByContext[copilotContextKey] || []}
                    onCopilotMessagesChange={(updater) =>
                      setCopilotMessagesByContext((prev) => {
                        const current = prev[copilotContextKey] || [];
                        const next = typeof updater === 'function' ? updater(current) : updater;
                        return { ...prev, [copilotContextKey]: next };
                      })
                    }
                  />
                );
              })()}

              {activeSection === 'reports' && (
                <ReportsWorkspaceView
                  activeTab={reportsSectionTab}
                  onChangeTab={setReportsSectionTab}
                  profile={activeProfile}
                  currentDay={currentDay}
                  dailyList={dailyList}
                  baselines={baselines}
                  alerts={combinedAlerts}
                  journal={journalByCrew[selectedAstronautId] || []}
                  earthCohort={earthCohort}
                  earthStats={earthStats}
                  isOffline={isOffline}
                  onAcknowledgeAlert={handleAcknowledgeAlert}
                  onOpenPacket={setPacketAlert}
                  onAddJournalEntry={handleAddJournal}
                />
              )}

              {activeSection === 'settings' && (
                <SettingsView
                  astronautId={selectedAstronautId}
                  inputMode={inputMode}
                  onChangeInputMode={handleChangeInputMode}
                  scenario={scenario}
                  onChangeScenario={handleChangeScenario}
                  fault={fault}
                  onChangeFault={setFault}
                  userRole={userRole}
                  onChangeRole={setUserRole}
                  dayCycleMinutes={dayCycleMinutes}
                  onChangeDayCycle={() => {}}
                  demoMode={demoMode}
                  onToggleDemoMode={() => setDemoMode((v) => !v)}
                  liveSync={liveSyncProps}
                  rebaselineDay={rebaselineDay}
                  onTriggerRebaseline={() => {
                    setScenario('D');
                    setRebaselineDay(currentDay);
                    enqueueAndSync('REBASELINE', selectedAstronautId, { startDay: currentDay });
                  }}
                  syncQueue={syncQueue}
                  onSyncNow={handleSyncNow}
                  pipelineMeta={pipelineMeta}
                  adapters={adapters}
                  onRefreshTelemetryState={refreshTelemetryState}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Subtle Prototype Disclosure & Ground Latency Footer */}
        <footer
          className={`border-t border-slate-800/60 py-2.5 pl-3 sm:pl-4 pr-14 sm:pr-16 text-[11px] text-slate-500 no-print ${
            isOverviewStage ? 'hidden md:block' : ''
          }`}
        >
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>AeroMed · Longitudinal Crew Health Telemetry</span>
            <span
              className="inline-flex items-center gap-1.5 font-mono text-slate-400"
              title="Approximate one-way communication latency to ground control"
            >
              <Radio className="w-3 h-3 text-sky-400/85 shrink-0" />
              <span>Message to ground: ~161 s delay</span>
            </span>
            <span>Trend monitoring prototype · non-diagnostic</span>
          </div>
        </footer>
      </div>

      {/* Unified Floating Crew Assistant */}
      <CrewAssistantFab
        aboveBottomBar={isOverviewStage}
        checkInPending={!isCurrentCheckinCompleted}
        onOpenWellnessCheckin={() => {
          handleNavigate('checkin');
          setFocusCheckinSignal((s) => s + 1);
        }}
        onOpenMedicalCopilot={() => {
          handleNavigate('intelligence', { reportsTab: 'ai' });
        }}
      />

      {/* Modals */}
      <RedFlagModal
        open={redFlagModalOpen}
        onClose={() => setRedFlagModalOpen(false)}
        profile={activeProfile}
        currentDay={currentDay}
        onConfirmRedFlag={handleConfirmRedFlag}
      />

      <EscalationPacketModal
        alert={packetAlert}
        onClose={() => setPacketAlert(null)}
        profile={activeProfile}
        dailyEval={dailyList.find((d) => d.day_id === packetAlert?.day_id)}
        baselines={baselines}
        exercise={mergedExerciseForActive}
        bone={boneByCrew[selectedAstronautId] || []}
        immune={immuneByCrew[selectedAstronautId] || []}
        radiation={radiationByCrew[selectedAstronautId] || []}
        journal={journalByCrew[selectedAstronautId] || []}
      />
    </div>
  );
}
