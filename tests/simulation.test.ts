import test from 'node:test';
import assert from 'node:assert/strict';
import { ASTRONAUT_PROFILES } from '../src/engine/config.ts';
import {
  buildSeededDomainLogs,
  getScenarioDataset,
  parseAeroMedDemoCsv,
} from '../src/engine/csvLoader.ts';
import {
  applyCrewR7Banner,
  evaluateAstronautSeries,
  runAcceptanceTests,
  type AstronautEvaluationResult,
} from '../src/engine/detection.ts';
import {
  buildExerciseFromPipelineRecord,
  generateLiveSimBatchForDay,
  SIM_SCENARIO_PRESETS,
  validateAndNormalizeRecord,
} from '../src/engine/pipeline.ts';
import { evaluateSampleQuality } from '../src/engine/quality.ts';
import { extractMissionReplayEvents } from '../src/engine/replayEngine.ts';
import { buildAiAnalysisContext, generateDeterministicResponse } from '../src/engine/deterministicAi.ts';
import { computeEarthReferenceStats, EARTH_COHORT_PRESETS } from '../src/engine/earthReference.ts';
import {
  buildActiveDataset,
  buildMergedExercise,
  buildSimBackfillBatch,
  computeEffectiveMaxEvalDay,
  extractSimPresetFromRecord,
  filterComparisonsByMode,
  getSimMinStartDay,
  purgeSimulatedQueueItems,
} from '../src/engine/simulationController.ts';
import { buildTwinTelemetrySnapshot } from '../src/three/twinModel.ts';
import type {
  AlertRecord,
  ExerciseRecord,
  IngestionRecordInput,
  LiveComparisonSummary,
  RawTelemetryInput,
  SimPresetId,
  SyncQueueItem,
  ValidatedPipelineRecord,
} from '../src/types/aeromed.ts';

function validateBatch(
  items: IngestionRecordInput[],
  nowIso = new Date().toISOString()
): { records: ValidatedPipelineRecord[]; activities: ExerciseRecord[] } {
  const records: ValidatedPipelineRecord[] = [];
  const activities: ExerciseRecord[] = [];
  items.forEach((item, idx) => {
    const res = validateAndNormalizeRecord(item, idx, nowIso);
    assert.equal(res.ok, true, `Expected valid item at idx ${idx}: ${!res.ok ? res.rejection.reasons.join(', ') : ''}`);
    if (res.ok) {
      records.push(res.record);
      const ex = buildExerciseFromPipelineRecord(res.record);
      if (ex) activities.push(ex);
    }
  });
  return { records, activities };
}

function runSimulatedDays(
  astronautId: string,
  preset: SimPresetId,
  endDay: number
): { records: ValidatedPipelineRecord[]; activities: ExerciseRecord[] } {
  const { items } = buildSimBackfillBatch({
    astronautId,
    simPreset: preset,
    targetDay: endDay,
    startTick: 100,
  });
  return validateBatch(items);
}

test('1. Existing acceptance suite (AT-1A through AT-8) passes 100%', () => {
  const results = runAcceptanceTests();
  assert.ok(results.length >= 10);
  for (const r of results) {
    assert.equal(r.passed, true, `${r.id} failed: expected=${r.expected}, actual=${r.actual}`);
  }
});

test('2. Start/backfill starts on Day 15 and avoids duplicate generation', () => {
  assert.equal(getSimMinStartDay('SCENARIO_A'), 15);
  assert.equal(getSimMinStartDay('SCENARIO_D'), 15);

  const first = buildSimBackfillBatch({
    astronautId: 'crew1',
    simPreset: 'SCENARIO_A',
    targetDay: 18,
    startTick: 0,
  });
  // Days 15, 16, 17, 18 = 4 days * 6 metrics/day = 24 records
  assert.equal(first.items.length, 24);
  assert.equal(first.nextTick, 4);

  const { records } = validateBatch(first.items);
  // Repeating backfill up to Day 18 skips already-covered days 15..18
  const second = buildSimBackfillBatch({
    astronautId: 'crew1',
    simPreset: 'SCENARIO_A',
    targetDay: 18,
    startTick: first.nextTick,
    existingServerTelemetry: records,
  });
  assert.equal(second.items.length, 0);
  assert.equal(second.nextTick, 4);
});

test('3. Validation rejects empty/non-numeric strings (no zero-fill) and checks invalid bounds/timestamps', () => {
  const nowIso = new Date().toISOString();

  const emptyStr = validateAndNormalizeRecord(
    {
      astronaut_id: 'crew1',
      day_id: 15,
      metric_id: 'resting_hr',
      raw_value: '' as unknown as number,
      unit: 'bpm',
      timestamp: nowIso,
      source_mode: 'SIMULATED_DATA',
    },
    0,
    nowIso
  );
  assert.equal(emptyStr.ok, false);
  if (!emptyStr.ok) {
    assert.ok(emptyStr.rejection.reasons.some((r) => r.includes('empty string')));
  }

  const boolVal = validateAndNormalizeRecord(
    {
      astronaut_id: 'crew1',
      day_id: 15,
      metric_id: 'sleep_duration',
      raw_value: false as unknown as number,
      unit: 'h',
      timestamp: nowIso,
      source_mode: 'SIMULATED_DATA',
    },
    0,
    nowIso
  );
  assert.equal(boolVal.ok, false);

  const nullVal = validateAndNormalizeRecord(
    {
      astronaut_id: 'crew1',
      day_id: 16,
      metric_id: 'hrv_rmssd',
      raw_value: null,
      unit: 'ms',
      timestamp: nowIso,
      source_mode: 'SIMULATED_DATA',
    },
    0,
    nowIso
  );
  assert.equal(nullVal.ok, true);
  if (nullVal.ok) {
    assert.equal(nullVal.record.raw_value, null);
    assert.equal(nullVal.record.quality.confidence, 'Insufficient');
  }

  const negSleep = validateAndNormalizeRecord(
    {
      astronaut_id: 'crew1',
      day_id: 16,
      metric_id: 'sleep_duration',
      raw_value: -2.0,
      unit: 'h',
      timestamp: nowIso,
      source_mode: 'SIMULATED_DATA',
    },
    0,
    nowIso
  );
  assert.equal(negSleep.ok, true);
  if (negSleep.ok) {
    assert.equal(negSleep.record.quality.confidence, 'Insufficient');
    assert.ok(negSleep.record.quality.reason_codes.includes('SD_NEGATIVE'));
  }

  const badTiming = evaluateSampleQuality({
    id: 't-bad',
    astronaut_id: 'crew1',
    scenario: 'SIM',
    day_id: 16,
    metric_id: 'sleep_timing',
    raw_value: 900,
    unit: 'min',
    timestamp: nowIso,
    protocol_version: 'v1',
    device_id: 'sim_watch',
    context_id: 'test',
    source_mode: 'SIMULATED_DATA',
    quality_pass: true,
    exclusion_reason: '',
    review_state: 'SIMULATED',
    onset_present: true,
    offset_present: true,
    stage_confidence: 0.9,
  });
  assert.equal(badTiming.confidence, 'Insufficient');
  assert.ok(badTiming.reason_codes.includes('SQ_TIMING_OUT_OF_RANGE'));

  const futureTs = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const futureRec = validateAndNormalizeRecord(
    {
      astronaut_id: 'crew1',
      day_id: 16,
      metric_id: 'resting_hr',
      raw_value: 62,
      unit: 'bpm',
      timestamp: futureTs,
      source_mode: 'SIMULATED_DATA',
    },
    0,
    nowIso
  );
  assert.equal(futureRec.ok, false);

  const staleTs = new Date(Date.now() - 60 * 3600 * 1000).toISOString();
  const staleRec = validateAndNormalizeRecord(
    {
      astronaut_id: 'crew1',
      day_id: 16,
      metric_id: 'resting_hr',
      raw_value: 62,
      unit: 'bpm',
      timestamp: staleTs,
      source_mode: 'SIMULATED_DATA',
    },
    0,
    nowIso
  );
  assert.equal(staleRec.ok, true);
  if (staleRec.ok) {
    assert.equal(staleRec.record.is_stale, true);
    assert.equal(staleRec.record.quality.confidence, 'Insufficient');
    assert.ok(staleRec.record.quality.reason_codes.includes('G4_LATE_DATA_OVER_48H'));
  }
});

test('4. Strict mode & scenario isolation prevents device bleed, stale preset bleed, and seeded exercise bleed', () => {
  const scenB = runSimulatedDays('crew1', 'SCENARIO_B', 20);
  const scenA = runSimulatedDays('crew1', 'SCENARIO_A', 17);
  const combinedServer = [...scenB.records, ...scenA.records];

  const datasetA = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: combinedServer,
    manualSamples: [],
    selectedAstronautId: 'crew1',
    fault: 'NONE',
    maxDay: 45,
  });
  const day19HrFromA = datasetA.find(
    (r) => r.astronaut_id === 'crew1' && r.day_id === 19 && r.metric_id === 'resting_hr'
  );
  assert.ok(day19HrFromA, 'Expected CSV Day 19 resting_hr row for crew1 under SCENARIO_A');
  assert.ok(
    !day19HrFromA.context_id.includes('scenario_b'),
    'SCENARIO_B live batch must not overwrite SCENARIO_A'
  );

  const deviceDataset = buildActiveDataset({
    scenario: 'D',
    inputMode: 'DEVICE_INTEGRATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: combinedServer,
    manualSamples: [],
    selectedAstronautId: 'crew1',
    fault: 'NONE',
    maxDay: 45,
  });
  assert.equal(deviceDataset.length, 0, 'DEVICE_INTEGRATION must stay strictly empty without REAL_SENSOR data');

  const seeded = buildSeededDomainLogs('crew1');
  const mergedEx = buildMergedExercise({
    exerciseByCrew: { crew1: seeded.exercise },
    serverActivity: [...scenB.activities, ...scenA.activities],
    selectedAstronautId: 'crew1',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
  });
  assert.ok(mergedEx.every((e) => e.day_id <= 17));
  assert.ok(!mergedEx.some((e) => e.id === 'ex-crew1-28'));

  const effMax = computeEffectiveMaxEvalDay({
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    currentDay: 17,
    maxDay: 45,
    crewSamples: datasetA.filter((s) => s.astronaut_id === 'crew1'),
  });
  assert.equal(effMax, 45);
});

test('5. CSV-driven Scenarios A, B, W, C, D & fault injections produce exact expected alerts', () => {
  const parsed = parseAeroMedDemoCsv();
  assert.ok(parsed.length > 0, 'Expected parsed rows from AeroMed_demo_data.csv');

  // --- SCENARIO_A (shared CSV behavior across crew1..4) ---
  const dataA = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: [],
    manualSamples: [],
    selectedAstronautId: 'crew1',
    fault: 'NONE',
    maxDay: 45,
  });
  const evalsA: Record<string, AstronautEvaluationResult> = {};
  for (const prof of ASTRONAUT_PROFILES) {
    evalsA[prof.id] = evaluateAstronautSeries({
      astronautId: prof.id,
      samples: dataA.filter((s) => s.astronaut_id === prof.id),
      maxDay: 45,
      demoMode: true,
    });
  }
  applyCrewR7Banner(evalsA);

  // Crew 1: Watch D22, Act D23, Escalate D24
  assert.equal(evalsA.crew1.daily.find((d) => d.day_id === 22)?.shown_tier, 'Watch');
  assert.equal(evalsA.crew1.daily.find((d) => d.day_id === 23)?.shown_tier, 'Act');
  assert.equal(evalsA.crew1.daily.find((d) => d.day_id === 24)?.shown_tier, 'Escalate');

  // Crew 2: Watch D24, Act D25 + R7 crew banner, Escalate D26
  assert.equal(evalsA.crew2.daily.find((d) => d.day_id === 24)?.shown_tier, 'Watch');
  const crew2D25 = evalsA.crew2.daily.find((d) => d.day_id === 25);
  assert.equal(crew2D25?.shown_tier, 'Act');
  assert.equal(crew2D25?.crew_banner_r7, true, 'Expected R7 crew banner on Day 25');
  assert.equal(evalsA.crew2.daily.find((d) => d.day_id === 26)?.shown_tier, 'Escalate');

  // Crew 3 & 4: zero alerts D1..45
  assert.equal(evalsA.crew3.alerts.length, 0, 'Crew 3 in Scenario A must have 0 alerts');
  assert.equal(evalsA.crew4.alerts.length, 0, 'Crew 4 in Scenario A must have 0 alerts');

  // --- SCENARIO_B (slow stress drift from day 15 -> Watch D30, Act D31, Escalate D32) ---
  const dataB = getScenarioDataset('SCENARIO_B', 'SIMULATED_DATA');
  const evalB = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: dataB.filter((s) => s.astronaut_id === 'crew1'),
    maxDay: 45,
    demoMode: true,
  });
  assert.equal(evalB.daily.find((d) => d.day_id === 30)?.shown_tier, 'Watch');
  assert.equal(evalB.daily.find((d) => d.day_id === 31)?.shown_tier, 'Act');
  assert.equal(evalB.daily.find((d) => d.day_id === 32)?.shown_tier, 'Escalate');

  // --- SCENARIO_W (mild blip -> Watch D22 only, zero Act/Escalate) ---
  const dataW = getScenarioDataset('SCENARIO_W', 'SIMULATED_DATA');
  const evalW = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: dataW.filter((s) => s.astronaut_id === 'crew1'),
    maxDay: 45,
    demoMode: true,
  });
  assert.equal(evalW.daily.find((d) => d.day_id === 22)?.shown_tier, 'Watch');
  assert.equal(
    evalW.daily.some((d) => d.shown_tier === 'Act' || d.shown_tier === 'Escalate'),
    false,
    'Scenario W must never reach Act or Escalate'
  );

  // --- SCENARIO_D (rebaseline at Day 28 keeps old anchor during 14-day recollection) ---
  const dataD = getScenarioDataset('SCENARIO_D', 'SIMULATED_DATA');
  const evalDCollecting = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: dataD.filter((s) => s.astronaut_id === 'crew1'),
    maxDay: 35,
    demoMode: true,
    rebaselineTriggerDay: 28,
  });
  assert.equal(
    evalDCollecting.baselines.resting_hr.status,
    'COLLECTING',
    'During 14-day rebaseline recollection (D28..41) active baseline status must report COLLECTING'
  );
  assert.ok(
    evalDCollecting.baselines.resting_hr.prior_anchor,
    'During recollection old anchor must be preserved in prior_anchor'
  );
  const evalDReady = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: dataD.filter((s) => s.astronaut_id === 'crew1'),
    maxDay: 45,
    demoMode: true,
    rebaselineTriggerDay: 28,
  });
  assert.equal(
    evalDReady.baselines.resting_hr.status,
    'READY',
    'By Day 45 after 14-day recollection (D28..41), rebaseline must stabilize READY'
  );

  // --- Fault injection checks on CSV A ---
  const spikeData = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: [],
    manualSamples: [],
    selectedAstronautId: 'crew3',
    fault: 'SPIKE_INVALID_QUALITY',
    maxDay: 45,
  });
  const evalSpike = evaluateAstronautSeries({
    astronautId: 'crew3',
    samples: spikeData.filter((s) => s.astronaut_id === 'crew3'),
    maxDay: 30,
    demoMode: true,
  });
  const d25Spike = evalSpike.daily.find((d) => d.day_id === 25);
  assert.equal(d25Spike?.signals.resting_hr.quality.eligible, false);
  assert.equal(d25Spike?.signals.resting_hr.concern_c, null);

  const flatHrData = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: [],
    manualSamples: [],
    selectedAstronautId: 'crew3',
    fault: 'ROUNDED_HR_SCALE_UNAVAIL',
    maxDay: 45,
  });
  const evalFlat = evaluateAstronautSeries({
    astronautId: 'crew3',
    samples: flatHrData.filter((s) => s.astronaut_id === 'crew3'),
    maxDay: 20,
    demoMode: true,
  });
  assert.equal(evalFlat.baselines.resting_hr.status, 'SCALE_UNAVAILABLE');
});

test('6. Cross-module sync: Twin Snapshot (with explicit baselines), Replay Events, and Copilot', () => {
  const dataA = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: [],
    manualSamples: [],
    selectedAstronautId: 'crew1',
    fault: 'NONE',
    maxDay: 45,
  });
  const evalA = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: dataA.filter((s) => s.astronaut_id === 'crew1'),
    maxDay: 22,
    demoMode: true,
  });
  applyCrewR7Banner({ crew1: evalA });
  const day22 = evalA.daily.find((d) => d.day_id === 22);
  assert.ok(day22);

  const twin = buildTwinTelemetrySnapshot({
    profile: ASTRONAUT_PROFILES[0],
    currentDay: 22,
    dailyList: evalA.daily,
    currentEval: day22,
    baselines: evalA.baselines,
    exercise: [],
    alerts: evalA.alerts,
  });
  assert.equal(twin.dayId, 22);
  assert.ok(twin.indicators.resting_hr.deltaDisplay.includes('base'), 'Twin deltaDisplay must explicitly state baseline');
  assert.ok(!twin.indicators.skin_temp_dev.latestDisplay.startsWith('+'), 'Absolute skin temp should not have a leading + sign');

  const replay = extractMissionReplayEvents({
    profile: ASTRONAUT_PROFILES[0],
    dailyList: evalA.daily,
    baselines: evalA.baselines,
    alerts: evalA.alerts,
    startDay: 1,
    endDay: 22,
    currentDay: 22,
    signalFilter: 'all',
    riskCategoryFilter: 'all',
  });
  assert.ok(replay.events.some((e) => e.kind === 'baseline_formed'));
  assert.ok(replay.events.every((e) => e.day_id <= 22));

  const cohort = EARTH_COHORT_PRESETS[0];
  const earthStats = computeEarthReferenceStats(cohort);
  const aiCtx = buildAiAnalysisContext(
    ASTRONAUT_PROFILES[0],
    evalA.baselines,
    evalA.daily,
    22,
    cohort,
    earthStats,
    {
      alerts: evalA.alerts,
      exercise: [],
      inputMode: 'LIVE_SIMULATION',
      scenario: 'SIM',
    }
  );
  const copilot = generateDeterministicResponse('Explain the current health status.', aiCtx);
  assert.ok(copilot.answer.includes('Day 22'));
  assert.ok(copilot.answer.includes(ASTRONAUT_PROFILES[0].callsign));
  assert.ok(copilot.answer.includes('baseline'), 'Copilot answer should state explicit baseline context');
});

test('7. Offline queue purge & comparison mode filter cleanly discard old simulation state', () => {
  const simTelemetryItem: SyncQueueItem = {
    id: 'q-sim-1',
    type: 'TELEMETRY',
    astronaut_id: 'crew1',
    payload: {
      items: generateLiveSimBatchForDay('crew1', 16, 5, 'SCENARIO_B'),
    },
    created_at: new Date().toISOString(),
    attempts: 0,
    status: 'PENDING',
  };
  const simRedFlag: SyncQueueItem = {
    id: 'q-e4-sim',
    type: 'RED_FLAG',
    astronaut_id: 'crew1',
    payload: {
      id: 'E4-crew1-1',
      astronaut_id: 'crew1',
      day_id: 3,
      context_mode: 'LIVE_SIMULATION',
    } as Partial<AlertRecord>,
    created_at: new Date().toISOString(),
    attempts: 0,
    status: 'PENDING',
  };
  const journalItem: SyncQueueItem = {
    id: 'q-journal-1',
    type: 'JOURNAL',
    astronaut_id: 'crew1',
    payload: { mood: 4 },
    created_at: new Date().toISOString(),
    attempts: 0,
    status: 'PENDING',
  };

  const purged = purgeSimulatedQueueItems([simTelemetryItem, simRedFlag, journalItem]);
  assert.equal(purged.length, 1);
  assert.equal(purged[0].id, 'q-journal-1');

  const comparisons = [
    { source_label: 'SIMULATED' },
    { source_label: 'AUTHORIZED_WEARABLE' },
  ] as LiveComparisonSummary[];
  assert.equal(filterComparisonsByMode(comparisons, 'DEVICE_INTEGRATION').length, 1);
  assert.equal(filterComparisonsByMode(comparisons, 'DEVICE_INTEGRATION')[0].source_label, 'AUTHORIZED_WEARABLE');
  assert.equal(filterComparisonsByMode(comparisons, 'LIVE_SIMULATION').length, 1);
  assert.equal(filterComparisonsByMode(comparisons, 'LIVE_SIMULATION')[0].source_label, 'SIMULATED');

  const sampleBatch = generateLiveSimBatchForDay('crew1', 15, 7, 'SCENARIO_C');
  assert.equal(extractSimPresetFromRecord(sampleBatch[0]), 'SCENARIO_C');
});

test('8. Offline backfill deduplication honors pendingQueue and avoids generating duplicate days', () => {
  const firstOffline = buildSimBackfillBatch({
    astronautId: 'crew2',
    simPreset: 'SCENARIO_B',
    targetDay: 17,
    startTick: 0,
  });
  assert.equal(firstOffline.items.length, 18);

  const pendingItem: SyncQueueItem = {
    id: 'q-offline-15-17',
    type: 'TELEMETRY',
    astronaut_id: 'crew2',
    payload: { items: firstOffline.items },
    created_at: new Date().toISOString(),
    attempts: 0,
    status: 'PENDING',
  };

  const secondOffline = buildSimBackfillBatch({
    astronautId: 'crew2',
    simPreset: 'SCENARIO_B',
    targetDay: 19,
    startTick: firstOffline.nextTick,
    existingServerTelemetry: [],
    pendingQueue: [pendingItem],
  });
  assert.equal(secondOffline.items.length, 12);
  const generatedDays = new Set(secondOffline.items.map((i) => i.day_id));
  assert.deepEqual(Array.from(generatedDays).sort((a, b) => a - b), [18, 19]);
});

test('9. Mode isolation & comparison scoping across LIVE_SIMULATION and DEVICE_INTEGRATION', () => {
  const manualDeviceOnly: RawTelemetryInput = {
    id: 'manual-device-1',
    astronaut_id: 'crew1',
    scenario: 'SIM',
    day_id: 20,
    metric_id: 'resting_hr',
    raw_value: 99,
    unit: 'bpm',
    timestamp: new Date().toISOString(),
    protocol_version: 'v1',
    device_id: 'manual_entry_ui',
    context_id: 'manual_override',
    source_mode: 'MANUAL_ENTRY',
    context_mode: 'DEVICE_INTEGRATION',
    quality_pass: true,
    exclusion_reason: '',
    review_state: 'manual_entry',
  };

  const simDataset = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: [],
    manualSamples: [manualDeviceOnly],
    selectedAstronautId: 'crew1',
    fault: 'NONE',
    maxDay: 45,
  });
  assert.equal(
    simDataset.some((s) => s.id === 'manual-device-1'),
    false,
    'DEVICE_INTEGRATION manual entry must not leak into LIVE_SIMULATION'
  );

  const comparisons = [
    { source_label: 'SIMULATED', sim_preset: 'SCENARIO_A' },
    { source_label: 'SIMULATED', sim_preset: 'SCENARIO_B' },
    { source_label: 'AUTHORIZED_WEARABLE' },
  ] as LiveComparisonSummary[];

  const simAComp = filterComparisonsByMode(comparisons, 'LIVE_SIMULATION', 'SCENARIO_A');
  assert.equal(simAComp.length, 1);
  assert.equal(simAComp[0].sim_preset, 'SCENARIO_A');
});

test('10. Missing-data non-interpolation and defaultSourceMode integrity', () => {
  const gapData = buildActiveDataset({
    scenario: 'SIM',
    inputMode: 'LIVE_SIMULATION',
    simPreset: 'SCENARIO_A',
    serverTelemetry: [],
    manualSamples: [],
    selectedAstronautId: 'crew3',
    fault: 'MISSING_GAPS',
    maxDay: 45,
  });
  const evalGaps = evaluateAstronautSeries({
    astronautId: 'crew3',
    samples: gapData.filter((s) => s.astronaut_id === 'crew3'),
    maxDay: 25,
    demoMode: true,
    defaultSourceMode: 'SIMULATED_DATA',
  });
  const day21 = evalGaps.daily.find((d) => d.day_id === 21);
  assert.ok(day21);
  assert.equal(day21.signals.hrv_rmssd.raw_value, null, 'Missing HRV must remain null (never interpolated or zero-filled)');
  assert.equal(day21.signals.hrv_rmssd.source_mode, 'SIMULATED_DATA');

  const emptyDeviceEval = evaluateAstronautSeries({
    astronautId: 'crew1',
    samples: [],
    maxDay: 3,
    demoMode: true,
    defaultSourceMode: 'REAL_SENSOR',
  });
  assert.equal(emptyDeviceEval.daily[0].signals.resting_hr.raw_value, null);
  assert.equal(emptyDeviceEval.daily[0].signals.resting_hr.source_mode, 'REAL_SENSOR');
});

test('11. All 5 CSV/spec SIM_SCENARIO_PRESETS execute cleanly across all 4 crew with valid units and timestamps', () => {
  const expectedUnits: Record<string, string> = {
    resting_hr: 'bpm',
    hrv_rmssd: 'ms',
    sleep_duration: 'h',
    sleep_timing: 'min',
    skin_temp_dev: '°C',
    activity: 'min',
  };

  for (const prof of ASTRONAUT_PROFILES) {
    for (const preset of SIM_SCENARIO_PRESETS) {
      const targetDay = 24;
      const sim = runSimulatedDays(prof.id, preset.id, targetDay);
      for (const rec of sim.records) {
        assert.equal(rec.source_mode, 'SIMULATED_DATA');
        assert.equal(rec.unit, expectedUnits[rec.pipeline_metric_id]);
        assert.ok(Number.isFinite(Date.parse(rec.timestamp)));
        if (rec.raw_value !== null) {
          assert.ok(Number.isFinite(rec.raw_value));
        }
      }

      const dataset = buildActiveDataset({
        scenario: 'SIM',
        inputMode: 'LIVE_SIMULATION',
        simPreset: preset.id,
        serverTelemetry: sim.records,
        manualSamples: [],
        selectedAstronautId: prof.id,
        fault: 'NONE',
        maxDay: 45,
      });

      const ev = evaluateAstronautSeries({
        astronautId: prof.id,
        samples: dataset.filter((s) => s.astronaut_id === prof.id),
        maxDay: 35,
        demoMode: true,
        defaultSourceMode: 'SIMULATED_DATA',
      });
      assert.equal(ev.daily.length, 35);
      assert.equal(ev.baselines.resting_hr.status, 'READY');
    }
  }
});
