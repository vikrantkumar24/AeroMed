import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Copy, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type {
  AlertRecord,
  AstronautProfile,
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  ExerciseRecord,
  ImmuneRecord,
  JournalEntry,
  MetricId,
  RadiationRecord,
  SignalBaseline,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';

interface RedFlagModalProps {
  open: boolean;
  onClose: () => void;
  profile: AstronautProfile;
  currentDay: number;
  onConfirmRedFlag: (symptoms: string[], note: string) => void;
}

const RED_FLAG_SYMPTOMS = [
  'Chest discomfort',
  'Fainting / syncope',
  'Severe breathlessness',
  'Significant dizziness',
];

export const RedFlagModal: React.FC<RedFlagModalProps> = ({
  open,
  onClose,
  profile,
  currentDay,
  onConfirmRedFlag,
}) => {
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (open) {
      setSelected([]);
      setNote('');
    }
  }, [open]);

  if (!open) return null;

  const toggle = (sym: string) => {
    setSelected((prev) => (prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym]));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center oc-safe-overlay bg-black/75 backdrop-blur-sm">
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0.01 : 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-lg bg-[#0D131F]/88 backdrop-blur-xl border border-red-500/45 rounded-lg p-6 space-y-4 shadow-[0_0_40px_-10px_rgba(239,68,68,0.35)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5 text-red-400">
            <AlertOctagon className="w-5 h-5 shrink-0" />
            <h2 className="text-lg font-semibold text-slate-100">
              Emergency Medical Escalation (Rule E4)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          Manual escalation bypasses personal baseline and sensor quality gates. Confirming creates an immediate{' '}
          <span className="text-red-300 font-medium">Escalate</span> handoff packet for{' '}
          <span className="font-mono text-slate-100">
            {profile.callsign} ({profile.name} · {getCrewNumberLabel(profile.id)})
          </span>{' '}
          on Mission Day {currentDay}: <span className="text-slate-100 font-medium">Contact the Flight Surgeon / Crew Medical Officer now.</span>
        </p>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-400">
            Reported symptoms (select at least one)
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {RED_FLAG_SYMPTOMS.map((sym) => {
              const active = selected.includes(sym);
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => toggle(sym)}
                  className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors ${
                    active
                      ? 'bg-red-500/15 border-red-400/70 text-red-200'
                      : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {sym}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="red-flag-note" className="block text-xs font-medium text-slate-400">
            Onset note for Crew Medical Officer
          </label>
          <textarea
            id="red-flag-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Onset time, activity, or immediate context..."
            className="w-full bg-[#090D16] border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onClose}
            className="hud-btn-subtle px-4 py-2 rounded-md border border-slate-700/70 bg-[#090D16]/80 text-xs font-medium text-slate-300 hover:bg-slate-800/60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={selected.length === 0}
            onClick={() => {
              if (selected.length === 0) return;
              onConfirmRedFlag(selected, note);
              setSelected([]);
              setNote('');
              onClose();
            }}
            className="hud-btn-danger px-4 py-2 rounded-md bg-red-600 hover:bg-red-700 border border-red-600 text-white text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:bg-red-600"
          >
            Confirm Escalation
          </button>
        </div>
      </motion.div>
    </div>
  );
};

interface EscalationPacketModalProps {
  alert: AlertRecord | null;
  onClose: () => void;
  profile: AstronautProfile;
  dailyEval?: DailyEvaluation;
  baselines: Record<MetricId, SignalBaseline>;
  exercise?: ExerciseRecord[];
  bone?: BoneMusculoskeletalRecord[];
  immune?: ImmuneRecord[];
  radiation?: RadiationRecord[];
  journal?: JournalEntry[];
}

export const EscalationPacketModal: React.FC<EscalationPacketModalProps> = ({
  alert,
  onClose,
  profile,
  dailyEval,
  baselines,
  exercise = [],
  bone = [],
  immune = [],
  radiation = [],
  journal = [],
}) => {
  const [copied, setCopied] = useState(false);
  const reducedMotion = useReducedMotion();

  if (!alert) return null;

  const metricsList: MetricId[] = [
    'resting_hr',
    'hrv_rmssd',
    'sleep_duration',
    'sleep_timing',
    'skin_temp_dev',
  ];

  const recentExercise = exercise
    .filter((e) => e.day_id <= alert.day_id && e.day_id >= Math.max(1, alert.day_id - 2))
    .slice(-3);
  const recentImmune = immune
    .filter((i) => i.day_id <= alert.day_id && i.day_id >= Math.max(1, alert.day_id - 3))
    .slice(-2);
  const recentBone = bone
    .filter((b) => b.day_id <= alert.day_id && b.day_id >= Math.max(1, alert.day_id - 3))
    .slice(-2);
  const recentJournal = journal
    .filter((j) => j.day_id <= alert.day_id && j.checkin_status !== 'Missed')
    .slice(-1)[0];
  const latestRad = radiation.filter((r) => r.day_id <= alert.day_id).slice(-1)[0];

  const countermeasuresSummary =
    recentExercise.length > 0
      ? recentExercise
          .map(
            (e) =>
              `D${e.day_id}: ${e.equipment} ${e.aerobic_min + e.resistance_min} min (${e.adherence_status})`
          )
          .join(' · ')
      : 'No exercise countermeasure sessions logged around this event window.';

  const symptomParts: string[] = [];
  if (alert.is_red_flag && alert.observed_change) {
    symptomParts.push(alert.observed_change);
  }
  for (const imm of recentImmune) {
    symptomParts.push(
      `D${imm.day_id} Immune log: ${imm.symptoms.join(', ') || imm.entry_type} (${imm.severity})`
    );
  }
  for (const b of recentBone) {
    if (b.discomfort_score > 0 || b.mobility_status !== 'Full') {
      symptomParts.push(
        `D${b.day_id} Musculoskeletal: ${b.region} ${b.discomfort_score}/10 (${b.mobility_status})`
      );
    }
  }
  if (recentJournal) {
    symptomParts.push(
      `D${recentJournal.day_id} Wellness Check-In: Mood ${recentJournal.mood}/5 · Chats ${recentJournal.social_contacts ?? '—'}${
        recentJournal.general_notes ? ` (${recentJournal.general_notes})` : ''
      }`
    );
  }
  const reportedSymptomsSummary =
    symptomParts.length > 0
      ? symptomParts.join(' | ')
      : 'No manual symptoms or wellness check-in notes recorded in this 3-day window.';

  const radiationContextSummary = latestRad
    ? `D${latestRad.day_id} ${latestRad.phase || 'Transit'}: ${latestRad.daily_dose_msv.toFixed(2)} mSv/d · Cumulative ${latestRad.cumulative_dose_msv.toFixed(1)} mSv (${latestRad.event_type})`
    : 'No dosimetry record logged.';

  const packetPayload = {
    packet_type: 'AEROMED_ESCALATION_PACKET',
    astronaut_id: profile.id,
    callsign: profile.callsign,
    astronaut_name: profile.name,
    mission: profile.missionName,
    mission_day: alert.day_id,
    alert_time: alert.detected_at,
    rule_id: alert.rule_id,
    tier: alert.tier,
    triggering_signals: alert.triggering_signals,
    readings_vs_baseline: metricsList.map((m) => {
      const s = dailyEval?.signals[m];
      const b = baselines[m];
      return {
        metric: ENGINE_CONFIG.metrics[m].label,
        current: s?.raw_value !== null && s?.raw_value !== undefined ? `${s.raw_value.toFixed(2)} ${s.unit}` : 'MISSING',
        baseline_median:
          b.raw_median_display !== null ? `${b.raw_median_display.toFixed(2)} ${ENGINE_CONFIG.metrics[m].unit}` : b.status,
        signed_diff: s?.raw_diff !== null && s?.raw_diff !== undefined ? Number(s.raw_diff.toFixed(2)) : null,
        concern_c: s?.concern_c !== null && s?.concern_c !== undefined ? Number(s.concern_c.toFixed(2)) : null,
      };
    }),
    reason_for_flagging: alert.reason_for_flagging,
    countermeasures_logged: countermeasuresSummary,
    reported_symptoms_and_checkins: reportedSymptomsSummary,
    radiation_dosimetry_context: radiationContextSummary,
    disclaimer: ENGINE_CONFIG.disclaimer,
  };

  const copyPacket = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(packetPayload, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center oc-safe-overlay bg-black/75 backdrop-blur-sm">
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 14 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: reducedMotion ? 0.01 : 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-2xl bg-[#0D131F]/92 backdrop-blur-xl border border-sky-400/30 rounded-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-[0_0_40px_-10px_rgba(56,189,248,0.28)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              CMO Medical Escalation Packet · {alert.rule_id}
            </h2>
            <p className="text-xs font-mono text-slate-400 mt-0.5">
              {profile.callsign} ({profile.name} · {getCrewNumberLabel(profile.id)}) · Mission Day {alert.day_id} · {alert.detected_at}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70"
            aria-label="Close escalation packet"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 border border-slate-800/80 rounded-md bg-[#090D16] text-xs">
          <div className="p-3">
            <span className="text-slate-400 block">Rule &amp; Trigger Summary</span>
            <span className="text-slate-100 font-medium mt-0.5 block">{alert.reason_for_flagging}</span>
          </div>
          <div className="p-3">
            <span className="text-slate-400 block">Quality &amp; Recommended Action</span>
            <span className="text-slate-100 font-medium mt-0.5 block">
              {alert.data_quality} · {alert.suggested_next_step}
            </span>
          </div>
        </div>

        <div>
          <h3 className="text-xs font-medium text-slate-300 mb-2">
            Readings vs. Personal 14-Day Baseline
          </h3>
          <div className="overflow-x-auto border border-slate-800/80 rounded-md">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#090D16] text-slate-400 border-b border-slate-800/80">
                <tr>
                  <th className="py-2 px-3 font-medium">Signal</th>
                  <th className="py-2 px-3 text-right font-medium">Current</th>
                  <th className="py-2 px-3 text-right font-medium">Baseline</th>
                  <th className="py-2 px-3 text-right font-medium">Diff</th>
                  <th className="py-2 px-3 text-right font-medium">Deviation (c)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                {metricsList.map((m) => {
                  const s = dailyEval?.signals[m];
                  const b = baselines[m];
                  const spec = ENGINE_CONFIG.metrics[m];
                  return (
                    <tr key={m}>
                      <td className="py-2 px-3 font-sans text-slate-200">{spec.shortLabel}</td>
                      <td className="py-2 px-3 text-right text-slate-100">
                        {s?.raw_value !== null && s?.raw_value !== undefined
                          ? `${s.raw_value.toFixed(spec.precision)} ${spec.unit}`
                          : 'MISSING'}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-400">
                        {b.raw_median_display !== null
                          ? `${b.raw_median_display.toFixed(spec.precision)} ${spec.unit}`
                          : b.status}
                      </td>
                      <td className="py-2 px-3 text-right text-cyan-300">
                        {s?.raw_diff !== null && s?.raw_diff !== undefined
                          ? `${s.raw_diff >= 0 ? '+' : ''}${s.raw_diff.toFixed(spec.precision)} ${spec.unit} (${
                              b.raw_median_display !== null
                                ? `vs ${b.raw_median_display.toFixed(spec.precision)} ${spec.unit}`
                                : b.status
                            })`
                          : 'N/A'}
                      </td>
                      <td className="py-2 px-3 text-right text-amber-300">
                        {s?.concern_c !== null && s?.concern_c !== undefined ? s.concern_c.toFixed(2) : 'None'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 border border-slate-800/80 rounded-md bg-[#090D16] text-xs">
          <div className="p-3 space-y-1">
            <span className="text-slate-300 font-medium block">Countermeasures Logged</span>
            <span className="text-slate-400 block leading-relaxed">{countermeasuresSummary}</span>
          </div>
          <div className="p-3 space-y-1">
            <span className="text-slate-300 font-medium block">Symptoms, Wellbeing &amp; Dosimetry</span>
            <span className="text-slate-400 block leading-relaxed">{reportedSymptomsSummary}</span>
            <span className="text-cyan-300/90 font-mono text-[11px] block pt-1">
              {radiationContextSummary}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={copyPacket}
            className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-700/70 bg-[#090D16]/80 hover:bg-slate-800/60 text-xs font-medium text-slate-200"
          >
            {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
            <span>{copied ? 'Copied JSON' : 'Copy Packet JSON'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="hud-btn-primary px-4 py-2 rounded-md bg-cyan-600/90 hover:bg-cyan-500 border border-cyan-400/45 text-white text-xs font-medium"
          >
            Close
          </button>
        </div>
      </motion.div>
    </div>
  );
};

