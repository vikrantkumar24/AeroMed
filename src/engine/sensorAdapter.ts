import type {
  DeviceAdapterStatus,
  IngestionRecordInput,
  PipelineMetricId,
  WearableAdapterDescriptor,
} from '../types/aeromed.ts';

/**
 * Modular Wearable Sensor Integration Interface
 * Defines the contract for connecting authorized wearable SDKs, BLE GATT devices,
 * or cloud health APIs into the unified ORBITAL CARE ingestion pipeline.
 *
 * Strictly truthful: no adapter ever fabricates a connected hardware state.
 */
export interface WearableDeviceAdapter {
  readonly descriptor: WearableAdapterDescriptor;
  connect(credentials?: { apiKey?: string; deviceId?: string }): Promise<{
    connected: boolean;
    status: DeviceAdapterStatus;
    message: string;
  }>;
  disconnect(): Promise<void>;
  getStatus(): WearableAdapterDescriptor;
  normalizeVendorPayload(rawPayload: unknown): IngestionRecordInput[];
}

export const REGISTERED_WEARABLE_ADAPTERS: WearableAdapterDescriptor[] = [
  {
    provider_id: 'authorized-webhook',
    name: 'Authorized Sensor HTTPS Webhook',
    protocol: 'HTTPS JSON + X-Device-Api-Key / Bearer',
    supported_metrics: [
      'resting_hr',
      'hrv_rmssd',
      'sleep_duration',
      'sleep_timing',
      'skin_temp_dev',
      'activity',
    ],
    auth_mechanism: 'Server-issued scoped device token (POST /api/telemetry/ingest)',
    status: 'DISCONNECTED',
    attached_device_id: null,
    last_payload_at: null,
    note: 'Accepts signed telemetry payloads from authorized external bridges or research gateways.',
  },
  {
    provider_id: 'apple-healthkit',
    name: 'Apple HealthKit Companion Bridge',
    protocol: 'iOS HealthKit HKQuantitySample → Authorized Relay',
    supported_metrics: ['resting_hr', 'hrv_rmssd', 'sleep_duration', 'activity'],
    auth_mechanism: 'User-consented iOS HealthKit permission + OAuth2 Bearer relay',
    status: 'DISCONNECTED',
    attached_device_id: null,
    last_payload_at: null,
    note: 'Requires native iOS companion relay with explicit crew member authorization; not attached in browser.',
  },
  {
    provider_id: 'garmin-health-api',
    name: 'Garmin Health / Wellness API',
    protocol: 'REST Webhook / OAuth 1.0a–2.0 Push',
    supported_metrics: ['resting_hr', 'hrv_rmssd', 'sleep_duration', 'sleep_timing', 'activity'],
    auth_mechanism: 'Garmin Developer Program OAuth consumer key + webhook signature',
    status: 'DISCONNECTED',
    attached_device_id: null,
    last_payload_at: null,
    note: 'Awaiting configured Garmin Partner webhook credentials.',
  },
  {
    provider_id: 'oura-cloud-v2',
    name: 'Oura Cloud API v2 (Ring Gen3/4)',
    protocol: 'REST v2 Daily Sleep, HRV & Peripheral Skin Temp',
    supported_metrics: ['resting_hr', 'hrv_rmssd', 'sleep_duration', 'sleep_timing', 'skin_temp_dev', 'activity'],
    auth_mechanism: 'Oura OAuth2 Personal Access Token / Client Credentials',
    status: 'DISCONNECTED',
    attached_device_id: null,
    last_payload_at: null,
    note: 'Reports peripheral skin temperature deviation only (not core temperature).',
  },
  {
    provider_id: 'ble-hr-gatt',
    name: 'Web Bluetooth Heart Rate (GATT 0x180D)',
    protocol: 'BLE Heart Rate Measurement (0x2A37) + RR-Intervals',
    supported_metrics: ['resting_hr', 'hrv_rmssd'],
    auth_mechanism: 'Browser navigator.bluetooth() explicit user pairing gesture',
    status: 'DISCONNECTED',
    attached_device_id: null,
    last_payload_at: null,
    note: 'Direct browser BLE pairing only succeeds when a physical strap/watch is paired.',
  },
];

export function supportsWebBluetooth(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export async function probeBleHeartRateDevice(): Promise<{
  available: boolean;
  connected: boolean;
  deviceId: string | null;
  message: string;
}> {
  if (!supportsWebBluetooth()) {
    return {
      available: false,
      connected: false,
      deviceId: null,
      message: 'Web Bluetooth API is unavailable in this browser/iframe context. Use Authorized Webhook API or companion bridge.',
    };
  }
  try {
    const bt = (navigator as unknown as {
      bluetooth: { requestDevice: (opts: unknown) => Promise<{ id?: string; name?: string }> };
    }).bluetooth;
    const device = await bt.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    });
    return {
      available: true,
      connected: true,
      deviceId: device.id || device.name || 'ble_hr_device',
      message: `Paired BLE Heart Rate sensor: ${device.name || device.id || 'Unnamed GATT device'}.`,
    };
  } catch (err) {
    return {
      available: true,
      connected: false,
      deviceId: null,
      message:
        err instanceof Error
          ? `No BLE device paired (${err.message}). Connection remains Disconnected.`
          : 'BLE pairing cancelled. Connection remains Disconnected.',
    };
  }
}

export function createWebhookAdapterTemplate(
  astronautId: string,
  deviceId: string,
  metricId: PipelineMetricId = 'resting_hr'
): IngestionRecordInput {
  const unitMap: Record<PipelineMetricId, string> = {
    resting_hr: 'bpm',
    hrv_rmssd: 'ms',
    sleep_duration: 'h',
    sleep_timing: 'min',
    skin_temp_dev: '°C',
    activity: 'min',
  };
  const valMap: Record<PipelineMetricId, number> = {
    resting_hr: 61.4,
    hrv_rmssd: 54.2,
    sleep_duration: 7.2,
    sleep_timing: 8,
    skin_temp_dev: 33.75,
    activity: 65,
  };

  return {
    astronaut_id: astronautId,
    scenario: 'SIM',
    day_id: 24,
    metric_id: metricId,
    raw_value: valMap[metricId],
    unit: unitMap[metricId],
    timestamp: new Date().toISOString(),
    protocol_version: 'v1',
    device_id: deviceId || 'ext_authorized_sensor_01',
    context_id: 'wearable_push',
    source_mode: 'REAL_SENSOR',
    input_mode: 'DEVICE_INTEGRATION',
    quality_pass: true,
    coverage: 0.92,
    valid_minutes: 310,
    artifact_ratio: 0.03,
    valid_nn_intervals: 520,
    ectopy_ratio: 0.01,
    onset_present: true,
    offset_present: true,
    stage_confidence: 0.85,
  };
}
