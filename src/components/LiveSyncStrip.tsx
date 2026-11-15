import React from 'react';
import {
  AlertTriangle,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AstronautProfile,
  InputMode,
  PipelineTelemetryMeta,
  SimPresetId,
  SimStatus,
} from '../types/aeromed';
import { UI_SCENARIO_PRESETS } from '../engine/pipeline';
import { getCrewNumberLabel } from '../engine/config';
import { JellySegmentedControl } from './HudMotion';

export interface LiveSyncControlsProps {
  profiles: AstronautProfile[];
  selectedAstronautId: string;
  onSelectAstronaut: (id: string) => void;
  rbacLocked: boolean;
  inputMode: InputMode;
  onChangeInputMode: (mode: InputMode) => void;
  simStatus: SimStatus;
  simPreset: SimPresetId;
  simIntervalMs: number;
  onStartSim: () => void;
  onPauseSim: () => void;
  onResumeSim: () => void;
  onStopSim?: () => void;
  onResetSim: () => void;
  onChangeSimInterval: (ms: number) => void;
  onChangeSimPreset: (preset: SimPresetId) => void;
  currentDay: number;
  maxDay: number;
  isOffline: boolean;
  pipelineMeta: PipelineTelemetryMeta;
  onNavigateSettings?: () => void;
  compact?: boolean;
}

export const LiveSyncStrip: React.FC<LiveSyncControlsProps> = ({
  profiles,
  selectedAstronautId,
  onSelectAstronaut,
  rbacLocked,
  inputMode,
  simStatus,
  simPreset,
  simIntervalMs,
  onStartSim,
  onPauseSim,
  onResumeSim,
  onStopSim,
  onResetSim,
  onChangeSimInterval,
  onChangeSimPreset,
  currentDay,
  maxDay,
  isOffline,
  pipelineMeta,
  onNavigateSettings,
  compact = false,
}) => {
  const activeProfile =
    profiles.find((p) => p.id === selectedAstronautId) || profiles[0];

  const isSimMode = inputMode === 'LIVE_SIMULATION';
  const isDeviceMode = inputMode === 'DEVICE_INTEGRATION';

  // Connection state evaluation (truthful, never faked)
  const conn = (() => {
    if (isOffline) {
      return {
        label: 'Comms Blackout',
        tone: 'text-amber-300',
        warn: 'Link offline — new readings queued locally until reconnection.',
      };
    }
    if (pipelineMeta.transportStatus === 'ERROR' || pipelineMeta.lastError) {
      return {
        label: 'Stream Disconnected',
        tone: 'text-red-300',
        warn: pipelineMeta.lastError || 'Telemetry backend unreachable.',
      };
    }
    if (isDeviceMode) {
      if (pipelineMeta.deviceStatus === 'CONNECTED_AUTHORIZED') {
        return {
          label: 'Device Connected',
          tone: 'text-emerald-300',
          warn: null,
        };
      }
      if (pipelineMeta.deviceStatus === 'AWAITING_DEVICE_PUSH') {
        return {
          label: 'Awaiting Device Push',
          tone: 'text-sky-300',
          warn: 'Webhook token issued; no sensor packet received yet.',
        };
      }
      return {
        label: 'No Wearable Connected',
        tone: 'text-amber-300',
        warn: 'No authorized wearable integration is currently configured or paired.',
      };
    }
    if (pipelineMeta.isStale) {
      return {
        label: 'Stale (>48h)',
        tone: 'text-amber-300',
        warn: pipelineMeta.staleReason || 'Latest reading exceeded 48h staleness window.',
      };
    }
    if (pipelineMeta.transportStatus === 'POLLING_FALLBACK') {
      return {
        label: 'Polling Sync',
        tone: 'text-amber-300',
        warn: 'SSE stream interrupted; using periodic HTTP state polling.',
      };
    }
    if (pipelineMeta.transportStatus === 'CONNECTED_SSE') {
      return {
        label: isSimMode ? 'Live SSE' : 'SSE Connected',
        tone: 'text-emerald-300',
        warn: null,
      };
    }
    return {
      label: 'Standby',
      tone: 'text-slate-400',
      warn: null,
    };
  })();

  const modeBadge = {
    label: 'Simulated Live',
    cls: 'text-amber-300',
  };

  const lastUpdateDisplay = pipelineMeta.lastSyncAt
    ? `${new Date(pipelineMeta.lastSyncAt).toISOString().slice(11, 19)} UTC`
    : pipelineMeta.latestMeasurementTimestamp
    ? `${pipelineMeta.latestMeasurementTimestamp.slice(0, 19).replace('T', ' ')}Z`
    : 'No updates yet';

  return (
    <section
      aria-label="Live telemetry synchronization status"
      className="oc-surface rounded-lg px-4 py-2.5 space-y-2.5"
    >
      {/* Clean Inline Telemetry Status */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 md:gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-slate-400">
          <span className={`inline-flex items-center gap-1.5 font-medium ${modeBadge.cls}`}>
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span>{modeBadge.label}</span>
          </span>
          <span className="text-slate-700" aria-hidden="true">·</span>
          <span className={`inline-flex items-center gap-1.5 ${conn.tone}`}>
            {isOffline || pipelineMeta.transportStatus === 'ERROR' ? (
              <WifiOff className="w-3 h-3 shrink-0" />
            ) : (
              <Wifi className="w-3 h-3 shrink-0" />
            )}
            <span>{conn.label}</span>
          </span>
          {!compact && (
            <>
              <span className="text-slate-700" aria-hidden="true">·</span>
              <span className="text-slate-300">{activeProfile.callsign} · {getCrewNumberLabel(activeProfile.id)}</span>
              <span className="text-slate-700" aria-hidden="true">·</span>
              <span className="text-sky-300 tabular-nums">D{currentDay}/{maxDay}</span>
            </>
          )}
          <span className="text-slate-700 hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline tabular-nums text-slate-400">{lastUpdateDisplay}</span>
        </div>
      </div>

      {/* Simulated Live Mission Controls */}
      {isSimMode && (
        <div className="pt-2.5 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {simStatus === 'IDLE' && (
              <button
                type="button"
                onClick={onStartSim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 font-medium hud-btn-amber"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Simulation</span>
              </button>
            )}
            {simStatus === 'RUNNING' && (
              <button
                type="button"
                onClick={onPauseSim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-100 font-medium hud-btn-primary"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
            )}
            {simStatus === 'PAUSED' && (
              <button
                type="button"
                onClick={onResumeSim}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-100 font-medium hud-btn-emerald"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Resume</span>
              </button>
            )}

            {simStatus !== 'IDLE' && onStopSim && (
              <button
                type="button"
                onClick={onStopSim}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060910]/80 border border-slate-800 hover:border-red-400/50 text-slate-300 hover:text-red-200 hud-btn-danger"
                title="Stop simulation stream and preserve current data"
              >
                <Square className="w-3 h-3" />
                <span>Stop</span>
              </button>
            )}

            <button
              type="button"
              onClick={onResetSim}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060910]/80 border border-slate-800 hover:border-slate-700 text-slate-300 hud-btn-subtle"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <label className="sr-only" htmlFor="sim-speed-select">
              Simulation speed
            </label>
            <select
              id="sim-speed-select"
              value={simIntervalMs}
              onChange={(e) => onChangeSimInterval(Number(e.target.value))}
              className="bg-[#060910] border border-slate-800 rounded px-2.5 py-1.5 text-xs font-mono text-slate-200"
              title="Simulation speed"
            >
              <option value={4000}>0.5x (4s/day)</option>
              <option value={2000}>1x (2s/day)</option>
              <option value={1000}>2x (1s/day)</option>
              <option value={500}>4x (0.5s/day)</option>
            </select>

            <label className="sr-only" htmlFor="sim-preset-select">
              Predefined simulation scenario
            </label>
            <select
              id="sim-preset-select"
              value={simPreset}
              onChange={(e) => onChangeSimPreset(e.target.value as SimPresetId)}
              className="bg-[#060910] border border-slate-800 rounded px-2.5 py-1.5 text-xs text-slate-200 w-full sm:w-auto sm:max-w-[230px]"
              title="Predefined simulation scenario"
            >
              {UI_SCENARIO_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <JellySegmentedControl
              ariaLabel="Target astronaut"
              size="xs"
              value={selectedAstronautId}
              disabled={rbacLocked}
              onChange={onSelectAstronaut}
              options={profiles.map((p) => ({
                id: p.id,
                label: `${p.callsign} · ${getCrewNumberLabel(p.id)}`,
                title: rbacLocked ? 'Crew Member role locks view to your profile' : `${getCrewNumberLabel(p.id)} · ${p.name}`,
                disabled: rbacLocked && p.id !== selectedAstronautId,
              }))}
            />
          </div>

          {pipelineMeta.lastBatchStats && (
            <div className="font-mono text-[11px] text-slate-400">
              Pipeline: <span className="text-emerald-300">+{pipelineMeta.lastBatchStats.accepted}</span>
              {pipelineMeta.lastBatchStats.duplicatesSkipped > 0 && (
                <span className="ml-2 text-amber-300">
                  {pipelineMeta.lastBatchStats.duplicatesSkipped} dup skipped
                </span>
              )}
              {pipelineMeta.lastBatchStats.rejected > 0 && (
                <span className="ml-2 text-red-300">
                  {pipelineMeta.lastBatchStats.rejected} rejected
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Truthful Connection / Staleness / Device Notice */}
      {conn.warn && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#060910] border border-amber-500/30 px-3 py-1.5 text-[11px] text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>{conn.warn}</span>
          </span>
          {isDeviceMode && onNavigateSettings && (
            <button
              type="button"
              onClick={onNavigateSettings}
              className="font-mono text-sky-300 hover:text-sky-200 underline underline-offset-2"
            >
              Configure Adapter
            </button>
          )}
        </div>
      )}
    </section>
  );
};
