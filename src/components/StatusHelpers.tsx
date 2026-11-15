import React from 'react';
import { AlertTriangle, CheckCircle2, Clock, Info, ShieldAlert } from 'lucide-react';
import type { BaselineStatus, DataSourceMode, QualityConfidence, TierLevel } from '../types/aeromed';

export const TierIndicator: React.FC<{ tier: TierLevel; compact?: boolean }> = ({ tier, compact }) => {
  if (tier === 'Escalate') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-500/10 border border-red-500/25 text-red-300 text-xs font-medium whitespace-nowrap shrink-0">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Escalate' : 'Tier: Escalate'}</span>
      </span>
    );
  }
  if (tier === 'Act') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-orange-500/10 border border-orange-500/25 text-orange-300 text-xs font-medium whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Act' : 'Tier: Act'}</span>
      </span>
    );
  }
  if (tier === 'Watch') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs font-medium whitespace-nowrap shrink-0">
        <Info className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Watch' : 'Tier: Watch'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs font-medium whitespace-nowrap shrink-0">
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
      <span>{compact ? 'Nominal' : 'Within Baseline'}</span>
    </span>
  );
};

export const BaselineBadge: React.FC<{ status: BaselineStatus; collectingDay?: number }> = ({
  status,
  collectingDay,
}) => {
  if (status === 'READY') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-mono text-emerald-300 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Baseline Ready
      </span>
    );
  }
  if (status === 'COLLECTING') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-mono text-sky-300 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" /> Collecting ({collectingDay ?? 1}/14)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-mono text-amber-300 whitespace-nowrap">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {status.replace(/_/g, ' ')}
    </span>
  );
};

export const SourceModeText: React.FC<{ mode: DataSourceMode }> = ({ mode }) => {
  const label =
    mode === 'SIMULATED_DATA'
      ? 'Simulated'
      : mode === 'MANUAL_ENTRY'
      ? 'Manual Entry'
      : 'Authorized Sensor';

  const color =
    mode === 'MANUAL_ENTRY'
      ? 'text-indigo-300'
      : mode === 'REAL_SENSOR'
      ? 'text-emerald-300'
      : mode === 'SIMULATED_DATA'
      ? 'text-amber-300'
      : 'text-slate-400';

  return <span className={`font-mono text-xs font-medium ${color}`}>{label}</span>;
};

export const QualityText: React.FC<{ confidence: QualityConfidence }> = ({ confidence }) => {
  const cls =
    confidence === 'High'
      ? 'text-emerald-300'
      : confidence === 'Reduced'
      ? 'text-amber-300'
      : 'text-red-300';
  return <span className={`font-mono text-xs ${cls}`}>{confidence}</span>;
};

export const TermTooltip: React.FC<{ term: string; explanation: string }> = ({ term, explanation }) => (
  <span className="inline-flex items-center gap-1 group relative">
    <button
      type="button"
      tabIndex={0}
      aria-label={`${term}: ${explanation}`}
      className="inline-flex items-center gap-1 border-b border-dotted border-slate-500 text-slate-200 hover:text-sky-300 focus:outline-none cursor-help"
    >
      <span>{term}</span>
      <Info className="w-3 h-3 text-slate-400 shrink-0" />
    </button>
    <span
      role="tooltip"
      className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute left-0 bottom-full mb-2 z-30 w-64 p-2.5 rounded-md bg-[#0E1523] border border-slate-700/90 text-xs font-sans font-normal text-slate-200 leading-relaxed shadow-xl"
    >
      {explanation}
    </span>
  </span>
);

export const SIGNAL_PLAIN_ENGLISH_TOOLTIPS: Record<
  'resting_hr' | 'hrv_rmssd' | 'sleep_duration' | 'sleep_timing' | 'skin_temp_dev',
  string
> = {
  resting_hr:
    'Heartbeats per minute while at rest. Higher than your usual normal can mean stress, poor recovery, or early illness.',
  hrv_rmssd:
    'How much the gap between heartbeats varies. Lower than usual often means stress or illness.',
  sleep_duration:
    'Total hours of main sleep. Less sleep than your normal reduces recovery and alertness.',
  sleep_timing:
    'How many minutes earlier or later your sleep started compared with your planned schedule.',
  skin_temp_dev:
    'Overnight wrist skin temperature change from your normal. Can rise with warming, stress, or illness, and is not core body temperature.',
};

export const SIGNAL_DISPLAY_LABELS: Record<
  'resting_hr' | 'hrv_rmssd' | 'sleep_duration' | 'sleep_timing' | 'skin_temp_dev',
  string
> = {
  resting_hr: 'Resting HR',
  hrv_rmssd: 'HRV (RMSSD)',
  sleep_duration: 'Sleep Duration',
  sleep_timing: 'Sleep Timing',
  skin_temp_dev: 'Skin Temp',
};

