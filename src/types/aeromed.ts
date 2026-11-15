export type MetricId =
  | 'resting_hr'
  | 'hrv_rmssd'
  | 'sleep_duration'
  | 'sleep_timing'
  | 'skin_temp_dev';

export type PipelineMetricId = MetricId | 'activity';

export type ScenarioId = 'D' | 'SIM';

export type InputMode = 'LIVE_SIMULATION' | 'DEVICE_INTEGRATION';

export type SimStatus = 'IDLE' | 'RUNNING' | 'PAUSED';

export type SimPresetId =
  | 'SCENARIO_A'
  | 'SCENARIO_B'
  | 'SCENARIO_W'
  | 'SCENARIO_C'
  | 'SCENARIO_D';

export type DataSourceMode = 'SIMULATED_DATA' | 'MANUAL_ENTRY' | 'REAL_SENSOR';

export type ConnectionTransportStatus =
  | 'CONNECTED_SSE'
  | 'POLLING_FALLBACK'
  | 'DISCONNECTED'
  | 'OFFLINE_QUEUED'
  | 'ERROR';

export type DeviceAdapterStatus = 'DISCONNECTED' | 'AWAITING_DEVICE_PUSH' | 'CONNECTED_AUTHORIZED';

export type QualityConfidence = 'High' | 'Reduced' | 'Insufficient';

export type AlertMode = 'NORMAL' | 'WARNING' | 'SUPPRESSED';

export type BaselineStatus =
  | 'COLLECTING'
  | 'READY'
  | 'INSUFFICIENT_DATA'
  | 'SCALE_UNAVAILABLE';

export type TierLevel = 'None' | 'Watch' | 'Act' | 'Escalate';

export type RuleId = 'R1' | 'R1b' | 'R2' | 'R4' | 'R5' | 'R5b' | 'R6' | 'E1' | 'E4' | 'R7' | 'BH_WATCH' | 'BH_ACT' | 'BH_ESCALATE' | 'BH_SAFETY';

export type RiskCategory =
  | 'Cardiovascular'
  | 'Sleep and circadian'
  | 'Bone and musculoskeletal'
  | 'Immune / possible illness'
  | 'Behavioral health';

export type PlannedBehavioralEvent =
  | 'None'
  | 'Comms Blackout'
  | 'EVA Day'
  | 'Crew Rotation'
  | 'Phase Change';

export type RadiationPhase = 'Transit' | 'Deep-space habitat';

export type NavSection =
  | 'overview'
  | 'checkin'
  | 'health'
  | 'radiation'
  | 'digital-twin'
  | 'replay'
  | 'simulator'
  | 'earth-lab'
  | 'intelligence'
  | 'reports'
  | 'settings';

export type HealthTab =
  | 'cardiovascular'
  | 'sleep'
  | 'temperature'
  | 'activity'
  | 'wellbeing'
  | 'other'
  | 'radiation';

export type OtherHealthSubTab = 'bone' | 'immune';

export type EarthCompareMode = 'personal' | 'earth' | 'combined';

export type ReportsAiTab = 'patterns' | 'ai' | 'insights' | 'reports' | 'history';

export type IntelligenceTab = 'patterns' | 'ai' | 'insights';
export type ReportsSectionTab = 'reports' | 'history';

export type UserRole = 'CREW_MEMBER' | 'CREW_MEDICAL_OFFICER' | 'MISSION_RESEARCHER';

export interface AstronautProfile {
  id: string; // e.g. crew1
  callsign: string;
  name: string;
  roleTitle: string;
  ageGroup: '25-34' | '35-44' | '45-54';
  missionName: string;
  missionId: string;
  missionStartDate: string; // ISO date
  plannedSleepStartUtc: string; // HH:mm
  plannedSleepHours: number;
  deviceId: string;
  protocolVersion: string;
  preMissionSummary: {
    resting_hr: number;
    hrv_rmssd_ms: number;
    sleep_duration_h: number;
    skin_temp_c: number;
  };
}

export interface RawTelemetryInput {
  id: string;
  astronaut_id: string;
  scenario: ScenarioId;
  day_id: number;
  metric_id: MetricId;
  raw_value: number | null;
  unit: string;
  timestamp: string;
  protocol_version: string;
  device_id: string;
  context_id: string;
  source_mode: DataSourceMode;
  quality_pass: boolean;
  exclusion_reason: string;
  review_state: string;
  // Optional granular sensor quality fields (Data-Quality Rules v1.0)
  coverage?: number; // 0..1
  valid_minutes?: number;
  artifact_ratio?: number; // 0..1
  valid_nn_intervals?: number;
  ectopy_ratio?: number; // 0..1
  flatline_minutes?: number;
  onset_present?: boolean;
  offset_present?: boolean;
  stage_confidence?: number;
  late_hours?: number;
  duplicate_ignored?: boolean;
  context_mode?: InputMode;
}

export interface EvaluatedQuality {
  confidence: QualityConfidence;
  quality_pass: boolean;
  alert_mode: AlertMode;
  reason_codes: string[];
  eligible: boolean;
}

export interface SignalBaseline {
  metric_id: MetricId;
  status: BaselineStatus;
  collecting_day: number;
  eligible_days: number;
  first_week_days: number;
  second_week_days: number;
  max_missing_run: number;
  median: number | null; // stored in transformed units (ln ms for HRV)
  mad: number | null; // raw unscaled MAD
  raw_median_display: number | null; // ms for HRV, native unit otherwise
  approved_by: string;
  frozen: boolean;
  window_days: [number, number];
  prior_anchor?: {
    median: number;
    mad: number;
    window_days: [number, number];
  };
}

export interface ScoredSignalDay {
  metric_id: MetricId;
  raw_value: number | null;
  transformed_value: number | null;
  unit: string;
  quality: EvaluatedQuality;
  score_m: number | null;
  concern_c: number | null;
  raw_diff: number | null; // signed raw difference from baseline median
  ewma_c: number | null; // optional experimental display-only EWMA
  ewma_drift_flag: boolean;
  no_score_reason: string | null;
  source_mode: DataSourceMode;
  timestamp: string;
}

export interface RuleTriggerDetail {
  rule_id: RuleId;
  tier: TierLevel;
  category: RiskCategory | 'Cross-signal' | 'Crew-level' | 'Manual Red Flag';
  message: string;
  streak: number;
  required_streak: number;
  triggering_signals: MetricId[];
  concern_scores: Partial<Record<MetricId, number>>;
}

export interface DailyEvaluation {
  astronaut_id: string;
  day_id: number;
  date_label: string;
  signals: Record<MetricId, ScoredSignalDay>;
  scored_signal_count: number;
  overall_confidence: QualityConfidence;
  data_quality_warning: boolean;
  active_rules: RuleTriggerDetail[];
  raw_tier: TierLevel;
  shown_tier: TierLevel; // with 2-day hysteresis
  hysteresis_hold_days: number;
  crew_banner_r7: boolean;
  r7_related_crew?: string[];
  rolling_28d: Partial<Record<MetricId, { median: number; eligible_days: number; ready: boolean }>>;
}

export interface AlertRecord {
  id: string;
  astronaut_id: string;
  day_id: number;
  detected_at: string;
  rule_id: RuleId;
  tier: TierLevel;
  title: string;
  category: string;
  observed_change: string;
  comparison_baseline: string;
  reason_for_flagging: string;
  data_quality: QualityConfidence;
  suggested_next_step: string;
  review_status: 'Unacknowledged' | 'Acknowledged' | 'Reviewed by CMO';
  reviewer_note: string;
  triggering_signals: MetricId[];
  scores_snapshot: Partial<Record<MetricId, number>>;
  is_red_flag?: boolean;
  context_mode?: InputMode;
}

export interface JournalEntry {
  id: string;
  astronaut_id: string;
  day_id: number;
  timestamp: string;
  wellbeing: number; // 1..5
  fatigue: number; // 1..5
  mood: number; // 1..5 (Q1: Overall, how was your mood today?)
  stress: number; // 1..5
  concentration: number; // 1..5
  motivation: number; // 1..5
  social_isolation: number; // 1..5
  social_contacts?: number; // Q3: Voluntary conversations (10+ min) >= 0 (0 is valid)
  safety_flag_yes?: boolean; // Q2: Did you feel hopeless or unable to cope today?
  planned_event?: PlannedBehavioralEvent; // Excluded from trigger counts when != 'None'
  checkin_status?: 'Completed' | 'Missed';
  sleep_notes: string;
  discomfort_notes: string;
  exercise_notes: string;
  general_notes: string;
  source_mode: 'MANUAL_ENTRY';
  synced: boolean;
}

export interface BehavioralDayResult {
  day_id: number;
  status_label: 'Evaluated' | 'Planned Event Excluded' | 'Check-in Missing' | 'Baseline Collecting';
  mood: number | null;
  social_contacts: number | null;
  safety_flag_yes: boolean;
  planned_event: PlannedBehavioralEvent;
  confidence: QualityConfidence;
  alerts_suppressed: boolean;
  warning_text: string | null;
  tier: TierLevel;
  reasons: string[];
  recommended_action: string | null;
  private_psych_conference_ref: string | null;
  mood_drop_streak: number;
  social_drop_streak: number;
  other_signals_off_baseline: string[];
  other_signals_in_act: string[];
}

export interface BehavioralEvaluationResult {
  baseline_mood: number | null;
  baseline_social_contacts: number | null;
  baseline_eligible_days: number;
  baseline_ready: boolean;
  daily: BehavioralDayResult[];
  latest?: BehavioralDayResult;
  behavioral_alerts: AlertRecord[];
}

export interface ExerciseRecord {
  id: string;
  astronaut_id: string;
  day_id: number;
  timestamp: string;
  aerobic_min: number;
  resistance_min: number;
  wear_hours: number;
  invalid_minutes_ratio: number;
  equipment: 'ARED' | 'CEVIS' | 'T2 Treadmill' | 'Cycle Ergometer';
  adherence_status: 'Completed' | 'Partial' | 'Missed' | 'Insufficient Wear';
  notes: string;
  source_mode: DataSourceMode;
  sim_preset?: SimPresetId;
}

export interface BoneMusculoskeletalRecord {
  id: string;
  astronaut_id: string;
  day_id: number;
  timestamp: string;
  record_type: 'Manual Discomfort Log' | 'Mobility Assessment' | 'Countermeasure Session';
  region: 'Lumbar Spine' | 'Cervical' | 'Knee / Hip' | 'Shoulder' | 'General';
  discomfort_score: number; // 0..10
  mobility_status: 'Full' | 'Mild Stiffness' | 'Restricted';
  measured_bone_density_available: boolean;
  notes: string;
  source_mode: 'MANUAL_ENTRY';
}

export interface ImmuneRecord {
  id: string;
  astronaut_id: string;
  day_id: number;
  timestamp: string;
  entry_type: 'Symptom Observation' | 'Manual Lab Entry';
  symptoms: string[];
  severity: 'None' | 'Mild' | 'Moderate';
  lab_marker?: string;
  lab_value?: string;
  notes: string;
  source_mode: 'MANUAL_ENTRY';
}

export interface RadiationRecord {
  id: string;
  astronaut_id: string;
  day_id: number;
  timestamp: string;
  phase?: RadiationPhase;
  sol_id?: number;
  daily_dose_msv: number;
  absorbed_dose_mgy?: number;
  cumulative_dose_msv: number;
  event_type: 'GCR Background' | 'SAA Transit' | 'Elevated Solar Flux (Simulated)';
  data_source_label: 'SIMULATED_DOSIMETER' | 'MANUAL_ENTRY';
  data_quality: QualityConfidence;
  notes: string;
}

export interface RadiationPhaseSummary {
  transitOutEarthDays: number;
  surfaceSols: number;
  surfaceEarthDays: number;
  transitBackEarthDays: number;
  totalEarthDays: number;
  transitOutMsv: number;
  surfaceMsv: number;
  surfaceMgy: number;
  transitBackMsv: number;
  totalCumulativeMsv: number;
  exceedsFreeSpaceVehicleLimit: boolean;
  exceedsCareerEffectiveLimit: boolean;
}

export type AuditStatus =
  | 'FOUND'
  | 'PARTIAL'
  | 'NOT A THRESHOLD'
  | 'MISMATCH'
  | 'NOT FOUND';

export interface ThresholdAuditItem {
  topic: string;
  verdict: AuditStatus;
  nasa_std_ref: string;
  threshold_text: string;
  app_status: string;
}

export interface EarthCohortConfig {
  id: string;
  name: string;
  ageGroup: '25-34' | '35-44' | '45-54' | 'All Adults (25-54)';
  activityLevel: 'Sedentary' | 'Moderate Active' | 'High Endurance';
  sleepSchedule: 'Regular Nocturnal (7-8h)' | 'Shift / Irregular';
  sensorType: 'Optical PPG + Skin Thermistor' | 'ECG Holter + Actigraphy';
  collectionPeriod: string;
  sampleSizeN: number;
  isSynthetic: true;
}

export interface EarthMetricStats {
  metric_id: MetricId;
  label: string;
  unit: string;
  median: number;
  mean: number;
  iqr_low: number;
  iqr_high: number;
  p5: number;
  p95: number;
  sd: number;
  measurement_method: string;
  data_quality: QualityConfidence;
}

export interface SyncQueueItem {
  id: string;
  type: 'TELEMETRY' | 'JOURNAL' | 'ALERT_ACK' | 'RED_FLAG' | 'EXERCISE' | 'BONE' | 'IMMUNE' | 'RADIATION' | 'REBASELINE';
  astronaut_id: string;
  payload: unknown;
  created_at: string;
  attempts: number;
  status: 'PENDING' | 'SYNCED' | 'FAILED';
}

export interface AcceptanceTestResult {
  id: string;
  name: string;
  spec_ref: string;
  passed: boolean;
  expected: string;
  actual: string;
}

export interface IngestionRecordInput {
  id?: string;
  astronaut_id: string;
  scenario?: ScenarioId;
  day_id: number;
  metric_id: PipelineMetricId;
  raw_value: number | null;
  unit: string;
  timestamp: string;
  protocol_version?: string;
  device_id?: string;
  context_id?: string;
  source_mode: DataSourceMode;
  input_mode?: InputMode;
  sim_preset?: SimPresetId;
  quality_pass?: boolean;
  exclusion_reason?: string;
  review_state?: string;
  coverage?: number;
  valid_minutes?: number;
  artifact_ratio?: number;
  valid_nn_intervals?: number;
  ectopy_ratio?: number;
  flatline_minutes?: number;
  onset_present?: boolean;
  offset_present?: boolean;
  stage_confidence?: number;
  late_hours?: number;
  duplicate_ignored?: boolean;
  reference_now_iso?: string;
  activity_payload?: {
    aerobic_min: number;
    resistance_min: number;
    wear_hours: number;
    invalid_minutes_ratio?: number;
    equipment?: ExerciseRecord['equipment'];
    notes?: string;
  };
}

export interface ValidatedPipelineRecord extends RawTelemetryInput {
  input_mode: InputMode;
  sim_preset?: SimPresetId;
  pipeline_metric_id: PipelineMetricId;
  dedupe_key: string;
  ingested_at: string;
  original_unit: string;
  original_value: number | null;
  normalized_unit: string;
  is_stale: boolean;
  age_hours: number;
  stale_reason?: string;
  source_label: 'SIMULATED' | 'AUTHORIZED_WEARABLE' | 'MANUAL_ENTRY';
  quality: EvaluatedQuality;
  activity_payload?: {
    aerobic_min: number;
    resistance_min: number;
    wear_hours: number;
    invalid_minutes_ratio: number;
    equipment: ExerciseRecord['equipment'];
    notes: string;
  };
}

export interface RejectedIngestionItem {
  index: number;
  id?: string;
  astronaut_id?: string;
  metric_id?: string;
  reasons: string[];
}

export interface LiveComparisonSummary {
  astronaut_id: string;
  astronaut_name: string;
  metric_id: PipelineMetricId;
  day_id: number;
  validated: boolean;
  normalized_value: number | null;
  normalized_unit: string;
  normalized_timestamp: string;
  is_stale: boolean;
  age_hours: number;
  quality: EvaluatedQuality;
  baseline_status: BaselineStatus | 'NOT_APPLICABLE_ACTIVITY';
  baseline_frozen: boolean;
  baseline_display_value: number | null;
  delta_vs_baseline: number | null;
  concern_c: number | null;
  trend_delta_7d: number | null;
  risk_engine_ran: boolean;
  risk_engine_note: string;
  tier_after_ingest: TierLevel;
  source_label: ValidatedPipelineRecord['source_label'];
  sim_preset?: SimPresetId;
}

export interface WearableAdapterDescriptor {
  provider_id:
    | 'apple-healthkit'
    | 'garmin-health-api'
    | 'oura-cloud-v2'
    | 'ble-hr-gatt'
    | 'authorized-webhook';
  name: string;
  protocol: string;
  supported_metrics: PipelineMetricId[];
  auth_mechanism: string;
  status: DeviceAdapterStatus;
  attached_device_id: string | null;
  last_payload_at: string | null;
  note: string;
}

export interface PipelineTelemetryMeta {
  activeInputMode: InputMode;
  transportStatus: ConnectionTransportStatus;
  latestMeasurementTimestamp: string | null;
  lastSyncAt: string | null;
  sensorSource: string;
  measurementQuality: QualityConfidence | 'N/A';
  isStale: boolean;
  staleReason?: string;
  deviceStatus: DeviceAdapterStatus;
  lastError: string | null;
  totalStoredOnServer: number;
  recentComparisons: LiveComparisonSummary[];
  lastBatchStats?: {
    accepted: number;
    duplicatesSkipped: number;
    rejected: number;
    timestamp: string;
  };
  lastUpdatedMetrics?: PipelineMetricId[];
}
