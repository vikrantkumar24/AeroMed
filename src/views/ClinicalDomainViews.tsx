import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronDown, ChevronUp, Info, ShieldAlert } from 'lucide-react';
import type {
  BoneMusculoskeletalRecord,
  DailyEvaluation,
  ExerciseRecord,
  ImmuneRecord,
  JournalEntry,
  PlannedBehavioralEvent,
  RadiationPhase,
  RadiationRecord,
} from '../types/aeromed';
import { ASTRONAUT_PROFILES, ENGINE_CONFIG } from '../engine/config';
import {
  computePhaseCumulativeRadiation,
  evaluateBehavioralSeries,
  evaluateRadiationExposure,
} from '../engine/behavioralAndRadiation';
import { QualityText, TierIndicator } from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

export const BoneMusculoskeletalView: React.FC<{
  astronautId: string;
  currentDay: number;
  records: BoneMusculoskeletalRecord[];
  exercise: ExerciseRecord[];
  onAddRecord: (rec: Omit<BoneMusculoskeletalRecord, 'id' | 'timestamp'>) => void;
}> = ({ astronautId, currentDay, records, exercise, onAddRecord }) => {
  const [region, setRegion] = useState<BoneMusculoskeletalRecord['region']>('Lumbar Spine');
  const [discomfort, setDiscomfort] = useState(2);
  const [mobility, setMobility] = useState<BoneMusculoskeletalRecord['mobility_status']>('Full');
  const [notes, setNotes] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAddRecord({
      astronaut_id: astronautId,
      day_id: currentDay,
      record_type: 'Manual Discomfort Log',
      region,
      discomfort_score: discomfort,
      mobility_status: mobility,
      measured_bone_density_available: false,
      notes: notes || 'Self-reported musculoskeletal observation.',
      source_mode: 'MANUAL_ENTRY',
    });
    setNotes('');
  };

  const totalResistanceMin = exercise.reduce((acc, e) => acc + e.resistance_min, 0);

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Bone &amp; Musculoskeletal Health
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 max-w-3xl">
            NASA-STD-3001 Rev C 4.7.2 [V1 4027] DEXA standards (hip/spine ≥95%, femoral neck ≥90% pre-mission) apply to ground/post-mission scans; in-flight BMD is not measured or fabricated.
          </p>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 md:gap-3">
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs text-slate-400 block">Direct Bone Density (DEXA)</span>
            <span className="text-sm font-mono font-semibold text-amber-300 mt-1 block">
              NOT MEASURED IN-FLIGHT
            </span>
            <span className="text-xs text-slate-500 block mt-0.5">
              [V1 4027] ground/post-mission scan only
            </span>
          </div>
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs text-slate-400 block">Resistance Volume</span>
            <span className="text-2xl font-mono tabular-nums font-semibold text-slate-100 mt-0.5 block">
              {totalResistanceMin} min
            </span>
            <span className="text-xs text-slate-500 block">{exercise.length} logged sessions</span>
          </div>
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs text-slate-400 block">Latest Discomfort</span>
            <span className="text-2xl font-mono tabular-nums font-semibold text-slate-100 mt-0.5 block">
              {records.length > 0 ? `${records[records.length - 1].discomfort_score}/10` : 'None'}
            </span>
            <span className="text-xs font-mono text-indigo-300 block">MANUAL ENTRY</span>
          </div>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Log Discomfort / Mobility
          </h3>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Region</label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value as BoneMusculoskeletalRecord['region'])}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="Lumbar Spine">Lumbar Spine</option>
                <option value="Cervical">Cervical</option>
                <option value="Knee / Hip">Knee / Hip</option>
                <option value="Shoulder">Shoulder</option>
                <option value="General">General</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Discomfort (0–10)</label>
              <input
                type="number"
                min={0}
                max={10}
                value={discomfort}
                onChange={(e) => setDiscomfort(Number(e.target.value))}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Mobility</label>
              <select
                value={mobility}
                onChange={(e) => setMobility(e.target.value as BoneMusculoskeletalRecord['mobility_status'])}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="Full">Full</option>
                <option value="Mild Stiffness">Mild Stiffness</option>
                <option value="Restricted">Restricted</option>
              </select>
            </div>
            <button
              type="submit"
              className="hud-btn-indigo px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 border border-indigo-400/35 text-white text-xs font-medium"
            >
              Save Log
            </button>
            <div className="md:col-span-4">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note (e.g. post-ARED spinal loading observation)"
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </form>
        </section>
      </HudStaggerItem>

      <HudStaggerItem>
        <MobileAccordion title="Musculoskeletal Log History" badge={`${records.length} logs`}>
          <section className="oc-surface rounded-lg divide-y divide-slate-800/70">
            {[...records].reverse().map((r) => (
              <div key={r.id} className="p-3 md:p-4 flex flex-col md:flex-row md:flex-wrap items-start justify-between gap-2 md:gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-mono text-slate-400">
                    <span>D{r.day_id}</span>
                    <span>·</span>
                    <span className="text-indigo-300">MANUAL ENTRY</span>
                    <span>·</span>
                    <span>{r.region}</span>
                  </div>
                  <p className="text-slate-200">{r.notes}</p>
                </div>
                <div className="font-mono md:text-right">
                  <span className="text-slate-100 block">Discomfort {r.discomfort_score}/10</span>
                  <span className="text-slate-400 block">{r.mobility_status}</span>
                </div>
              </div>
            ))}
          </section>
        </MobileAccordion>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};

export const ImmuneHealthView: React.FC<{
  astronautId: string;
  currentDay: number;
  records: ImmuneRecord[];
  currentEval?: DailyEvaluation;
  onAddRecord: (rec: Omit<ImmuneRecord, 'id' | 'timestamp'>) => void;
}> = ({ astronautId, currentDay, records, currentEval, onAddRecord }) => {
  const [symptomsInput, setSymptomsInput] = useState('Mild fatigue');
  const [severity, setSeverity] = useState<ImmuneRecord['severity']>('Mild');
  const [labMarker, setLabMarker] = useState('');
  const [labValue, setLabValue] = useState('');
  const [notes, setNotes] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isLab = labMarker.trim().length > 0 && labValue.trim().length > 0;
    onAddRecord({
      astronaut_id: astronautId,
      day_id: currentDay,
      entry_type: isLab ? 'Manual Lab Entry' : 'Symptom Observation',
      symptoms: symptomsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      severity,
      lab_marker: isLab ? labMarker.trim() : undefined,
      lab_value: isLab ? labValue.trim() : undefined,
      notes: notes || 'Self-reported immune observation.',
      source_mode: 'MANUAL_ENTRY',
    });
    setLabMarker('');
    setLabValue('');
    setNotes('');
  };

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Immune Observations &amp; Symptom Log
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
            Wearable shifts (HR + HRV + peripheral skin temp) are nonspecific and cannot confirm infection. No synthetic lab data is generated.
          </p>
        </div>
      </HudStaggerItem>

      {/* Nonspecific Multi-Signal Context */}
      <HudStaggerItem>
        <section className="oc-surface rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800/70">
            <h3 className="text-sm font-semibold text-slate-100">
              Day {currentDay} Rule R2 Context (Concern c)
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800/70 text-xs font-mono tabular-nums">
            <div className="p-4">
              <span className="text-slate-400 font-sans block">Resting HR</span>
              <span className="text-lg text-slate-100 mt-0.5 block">
                {currentEval?.signals.resting_hr.concern_c?.toFixed(2) ?? 'N/A'}
              </span>
            </div>
            <div className="p-4">
              <span className="text-slate-400 font-sans block">HRV (RMSSD)</span>
              <span className="text-lg text-slate-100 mt-0.5 block">
                {currentEval?.signals.hrv_rmssd.concern_c?.toFixed(2) ?? 'N/A'}
              </span>
            </div>
            <div className="p-4">
              <span className="text-slate-400 font-sans block">Skin Temp</span>
              <span className="text-lg text-slate-100 mt-0.5 block">
                {currentEval?.signals.skin_temp_dev.concern_c?.toFixed(2) ?? 'N/A'}
              </span>
            </div>
          </div>
        </section>
      </HudStaggerItem>

      {/* Manual Entry Form */}
      <HudStaggerItem>
        <section className="oc-surface rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Record Symptom or Verified Lab Entry
          </h3>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Symptoms (comma separated)</label>
              <input
                type="text"
                value={symptomsInput}
                onChange={(e) => setSymptomsInput(e.target.value)}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as ImmuneRecord['severity'])}
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="None">None</option>
                <option value="Mild">Mild</option>
                <option value="Moderate">Moderate</option>
              </select>
            </div>
            <button
              type="submit"
              className="hud-btn-indigo px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 border border-indigo-400/35 text-white text-xs font-medium"
            >
              Log Observation
            </button>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Lab Marker (optional)</label>
              <input
                type="text"
                value={labMarker}
                onChange={(e) => setLabMarker(e.target.value)}
                placeholder="e.g. WBC / CRP"
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Lab Value (optional)</label>
              <input
                type="text"
                value={labValue}
                onChange={(e) => setLabValue(e.target.value)}
                placeholder="e.g. 6.4 x10^9/L"
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Context or CMO guidance..."
                className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </form>
        </section>
      </HudStaggerItem>

      <HudStaggerItem>
        <MobileAccordion title="Immune & Lab Log History" badge={`${records.length} logs`}>
          <section className="oc-surface rounded-lg divide-y divide-slate-800/70">
            {records.length === 0 ? (
              <div className="p-4 text-xs text-slate-400">
                No immune or lab records logged yet.
              </div>
            ) : (
              [...records].reverse().map((r) => (
                <div key={r.id} className="p-3 md:p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="font-mono text-slate-400 flex items-center gap-2">
                      <span>D{r.day_id}</span>
                      <span>·</span>
                      <span>{r.entry_type}</span>
                      <span>·</span>
                      <span className="text-indigo-300">MANUAL ENTRY</span>
                    </div>
                    <p className="text-slate-100 font-medium">
                      {r.symptoms.join(', ') || 'No symptoms listed'} ({r.severity})
                    </p>
                    {r.lab_marker && (
                      <p className="font-mono text-cyan-300">
                        Lab: {r.lab_marker} = {r.lab_value}
                      </p>
                    )}
                    <p className="text-slate-400">{r.notes}</p>
                  </div>
                </div>
              ))
            )}
          </section>
        </MobileAccordion>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};

export const WellbeingView: React.FC<{
  astronautId: string;
  currentDay: number;
  journal: JournalEntry[];
  dailyList?: DailyEvaluation[];
  exercise?: ExerciseRecord[];
  isCheckinCompleted?: boolean;
  focusCheckinSignal?: number;
  formOnly?: boolean;
  onAddCheckin: (entry: Omit<JournalEntry, 'id' | 'timestamp' | 'synced'>) => Promise<boolean> | boolean | void;
}> = ({
  astronautId,
  currentDay,
  journal,
  dailyList = [],
  exercise = [],
  isCheckinCompleted = false,
  focusCheckinSignal = 0,
  formOnly = false,
  onAddCheckin,
}) => {
  const [mood, setMood] = useState(4);
  const [safetyYes, setSafetyYes] = useState(false);
  const [socialContacts, setSocialContacts] = useState(3);
  const [plannedEvent, setPlannedEvent] = useState<PlannedBehavioralEvent>('None');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);
  const checkinSectionRef = useRef<HTMLElement | null>(null);

  const [showEvidenceNotes, setShowEvidenceNotes] = useState(false);
  const [extraScores, setExtraScores] = useState({
    stress: 2,
    fatigue: 2,
    concentration: 4,
    motivation: 4,
    social_isolation: 2,
    wellbeing: 4,
  });

  useEffect(() => {
    setSubmitError(null);
    setSavedBanner(false);
  }, [astronautId, currentDay]);

  useEffect(() => {
    if (focusCheckinSignal > 0) {
      const timer = window.setTimeout(() => {
        checkinSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
  }, [focusCheckinSignal]);

  const behavioralEval = useMemo(
    () =>
      evaluateBehavioralSeries({
        astronautId,
        journal,
        dailyEvaluations: dailyList,
        exercise,
        maxDay: currentDay,
      }),
    [astronautId, journal, dailyList, exercise, currentDay]
  );

  const todayBehavioral = behavioralEval.daily.find((d) => d.day_id === currentDay);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCheckinCompleted || isSubmitting) return;
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const result = await onAddCheckin({
        astronaut_id: astronautId,
        day_id: currentDay,
        mood,
        safety_flag_yes: safetyYes,
        social_contacts: Math.max(0, Math.floor(socialContacts)),
        planned_event: plannedEvent,
        checkin_status: 'Completed',
        wellbeing: extraScores.wellbeing,
        fatigue: extraScores.fatigue,
        stress: extraScores.stress,
        concentration: extraScores.concentration,
        motivation: extraScores.motivation,
        social_isolation: extraScores.social_isolation,
        sleep_notes: '',
        discomfort_notes: '',
        exercise_notes: '',
        general_notes: notes || 'Daily 3-item behavioral wellness check-in (PROPOSED).',
        source_mode: 'MANUAL_ENTRY',
      });
      if (result === false) {
        setSubmitError('Unable to complete wellness check-in submission. Please verify link status and retry.');
        return;
      }
      setSavedBanner(true);
      setNotes('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const extraFields: Array<{ key: keyof typeof extraScores; label: string; scaleNote: string }> = [
    { key: 'wellbeing', label: 'General Wellbeing', scaleNote: '1 low – 5 high' },
    { key: 'fatigue', label: 'Perceived Fatigue', scaleNote: '1 none – 5 high' },
    { key: 'stress', label: 'Perceived Stress', scaleNote: '1 none – 5 high' },
    { key: 'concentration', label: 'Concentration', scaleNote: '1 low – 5 sharp' },
    { key: 'motivation', label: 'Motivation', scaleNote: '1 low – 5 high' },
    { key: 'social_isolation', label: 'Social Isolation', scaleNote: '1 connected – 5 isolated' },
  ];

  const astronautName =
    ASTRONAUT_PROFILES.find((p) => p.id === astronautId)?.name || astronautId;

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Wellness Check-In
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
              {formOnly
                ? `Daily behavioral questions · ${astronautName} · Day ${currentDay}`
                : 'Daily behavioral questions'}
            </p>
          </div>

          {!formOnly && (
            <button
              type="button"
              onClick={() => setShowEvidenceNotes((v) => !v)}
              className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/80 bg-[#0D131F]/70 backdrop-blur-md text-xs text-slate-200"
            >
              <span>{showEvidenceNotes ? 'Hide Spec & Caveats' : 'Spec & Caveats'}</span>
              {showEvidenceNotes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </HudStaggerItem>

      {/* Behavioral CSE Summary Strip */}
      {!formOnly && (
      <HudStaggerItem>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 md:gap-3">
          <div className="oc-surface rounded-lg p-4 space-y-1.5">
            <span className="text-xs text-slate-400 block">Behavioral Status (PROPOSED)</span>
            <TierIndicator tier={todayBehavioral?.tier || 'None'} compact />
            <span className="text-xs font-mono text-slate-400 block">
              {(todayBehavioral?.status_label === 'Check-in Missing'
                ? 'Wellness Check-In Missing'
                : todayBehavioral?.status_label) || 'Wellness Check-In Missing'}{' '}
              · <QualityText confidence={todayBehavioral?.confidence || 'Reduced'} />
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs text-slate-400 block">Mood vs. Baseline</span>
            <span className="text-2xl font-mono tabular-nums font-semibold text-slate-100 mt-0.5 block">
              {todayBehavioral?.mood !== null && todayBehavioral?.mood !== undefined ? `${todayBehavioral.mood}/5` : 'MISSING'}
            </span>
            <span className="text-xs font-mono text-slate-400 block">
              Base {behavioralEval.baseline_mood?.toFixed(1) ?? 'Collecting'}/5 · streak {todayBehavioral?.mood_drop_streak ?? 0}d
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs text-slate-400 block">Conversations (10+ min)</span>
            <span className="text-2xl font-mono tabular-nums font-semibold text-cyan-300 mt-0.5 block">
              {todayBehavioral?.social_contacts !== null && todayBehavioral?.social_contacts !== undefined
                ? todayBehavioral.social_contacts
                : 'MISSING'}
            </span>
            <span className="text-xs font-mono text-slate-400 block">
              Base {behavioralEval.baseline_social_contacts?.toFixed(1) ?? '—'}/d · streak {todayBehavioral?.social_drop_streak ?? 0}d
            </span>
          </div>

          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs text-slate-400 block">Operational Rule</span>
            <span className="text-sm font-mono font-medium text-slate-100 mt-1 block">
              {todayBehavioral?.planned_event !== 'None' && todayBehavioral?.planned_event
                ? `${todayBehavioral.planned_event} (Excluded)`
                : todayBehavioral?.alerts_suppressed
                ? 'Alerts Suppressed'
                : 'Normal Trigger Rules'}
            </span>
            <span className="text-xs text-slate-500 block mt-0.5">
              {behavioralEval.baseline_ready
                ? `${behavioralEval.baseline_eligible_days} baseline days`
                : 'Collecting (<7 days)'}
            </span>
          </div>
        </div>
      </HudStaggerItem>
      )}

      {/* Active Behavioral Notice */}
      {!formOnly && (todayBehavioral?.warning_text || todayBehavioral?.recommended_action) && (
        <HudStaggerItem>
          <div
            className={`rounded-lg backdrop-blur-md border p-4 space-y-1.5 text-xs ${
              todayBehavioral?.tier === 'Escalate'
                ? 'bg-red-500/8 border-red-500/35 text-red-100'
                : todayBehavioral?.tier === 'Act'
                ? 'bg-orange-500/8 border-orange-500/35 text-orange-100'
                : 'bg-amber-500/8 border-amber-500/30 text-amber-100'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                {todayBehavioral.reasons.length > 0 && (
                  <div className="font-medium">{todayBehavioral.reasons.join(' ')}</div>
                )}
                {todayBehavioral.warning_text && <div>{todayBehavioral.warning_text}</div>}
                {todayBehavioral.recommended_action && (
                  <div className="text-slate-200">
                    <strong className="font-medium">Next Step (PROPOSED):</strong> {todayBehavioral.recommended_action}
                  </div>
                )}
                {todayBehavioral.private_psych_conference_ref && (
                  <div className="font-mono text-xs text-cyan-200">
                    Private Psych Conference: {todayBehavioral.private_psych_conference_ref}
                  </div>
                )}
              </div>
            </div>
          </div>
        </HudStaggerItem>
      )}

      {/* Expandable Evidence & Spec Caveats */}
      {!formOnly && showEvidenceNotes && (
        <HudStaggerItem>
          <section className="oc-surface rounded-lg p-4 space-y-2 text-xs text-slate-300">
            <div className="font-medium text-slate-100">Behavioral Health Spec Rules &amp; Caveats</div>
            <ul className="list-disc pl-5 space-y-1 text-slate-400">
              {ENGINE_CONFIG.behavioral.evidenceCaveats.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
              <li>{ENGINE_CONFIG.behavioral.rejectedToolsNote}</li>
              <li>
                Missing wellness check-ins never count as low mood or zero contact; 3+ consecutive missing days reset streaks and suppress alerts.
              </li>
            </ul>
          </section>
        </HudStaggerItem>
      )}

      {/* Primary 3-Question Wellness Check-In Form */}
      <HudStaggerItem>
        <section ref={checkinSectionRef} className="oc-surface rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-semibold text-slate-100">
                Daily 3-Question Wellness Check-In (Day {currentDay})
              </h3>
              {isCheckinCompleted && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300">
                  <Check className="w-3.5 h-3.5" />
                  <span>Completed</span>
                </span>
              )}
            </div>
            <span className="text-xs font-mono text-amber-300">PROPOSED INSTRUMENT</span>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800/70 border border-slate-800/80 rounded-lg bg-[#090D16]/75">
              {/* Q1: Overall Mood */}
              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-100">1. Mood today?</span>
                  <span className="font-mono text-cyan-300 font-medium">{mood}/5</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={mood}
                  onChange={(e) => setMood(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
                <div className="flex justify-between text-xs text-slate-500">
                  <span>1 very low</span>
                  <span>5 very good</span>
                </div>
              </div>

              {/* Q2: Safety Item */}
              <div className="p-4 space-y-2">
                <span className="text-xs font-medium text-slate-100 block">
                  2. Hopeless or unable to cope?
                </span>
                <JellySegmentedControl
                  layoutId="wellbeing-safety-toggle"
                  size="sm"
                  fullWidth
                  tone={safetyYes ? 'amber' : 'cyan'}
                  ariaLabel="Behavioral Safety Flag"
                  value={safetyYes ? 'yes' : 'no'}
                  onChange={(v) => setSafetyYes(v === 'yes')}
                  options={[
                    { id: 'no', label: 'No', tone: 'cyan' },
                    { id: 'yes', label: 'Yes (Flag)', tone: 'amber' },
                  ]}
                />
                <span className="text-xs text-slate-500 block">
                  Triggers Escalate; needs clinical sign-off.
                </span>
              </div>

              {/* Q3: Voluntary Conversations */}
              <div className="p-4 space-y-2">
                <label className="text-xs font-medium text-slate-100 block">
                  3. Voluntary 10+ min chats
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={socialContacts}
                  onChange={(e) => setSocialContacts(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#0D131F]/80 border border-slate-800 rounded-md px-3 py-1.5 text-sm font-mono text-slate-100"
                />
                <span className="text-xs text-slate-500 block">
                  0 is scored as a valid zero, not missing.
                </span>
              </div>
            </div>

            {/* Planned Event Exclusion + Reflection Note */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Planned Event (Excluded)
                </label>
                <select
                  value={plannedEvent}
                  onChange={(e) => setPlannedEvent(e.target.value as PlannedBehavioralEvent)}
                  className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-100"
                >
                  <option value="None">None (Normal Day)</option>
                  <option value="Comms Blackout">Comms Blackout</option>
                  <option value="EVA Day">EVA Day</option>
                  <option value="Crew Rotation">Crew Rotation</option>
                  <option value="Phase Change">Phase Change</option>
                </select>
              </div>
              <div className="md:col-span-2 flex flex-col md:flex-row gap-3">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional stressor or support note..."
                  className="flex-1 bg-[#090D16]/80 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  disabled={isCheckinCompleted || isSubmitting}
                  className="hud-btn-primary px-4 py-2 rounded-md bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 disabled:border-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed border border-cyan-400/35 text-white text-xs font-medium whitespace-nowrap"
                >
                  {isCheckinCompleted
                    ? 'Wellness Check-In Completed'
                    : isSubmitting
                    ? 'Saving…'
                    : 'Save Wellness Check-In'}
                </button>
              </div>
            </div>

            {submitError && (
              <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-md px-3 py-2">
                {submitError}
              </div>
            )}

            {formOnly && (savedBanner || isCheckinCompleted) && (
              <p className="text-xs font-medium text-emerald-300">
                Wellness Check-In saved ✓
              </p>
            )}

            {/* Secondary Wellness Ratings */}
            <MobileAccordion title="Additional Ratings (Fatigue, Stress, Focus)" badge="6 sliders">
              <div className="space-y-2.5 pt-1">
                <div className="hidden md:block text-xs font-medium text-slate-300">
                  Additional Ratings (Fatigue, Stress, Focus)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-3">
                  {extraFields.map((f) => (
                    <div key={f.key} className="bg-[#090D16]/80 border border-slate-800/80 rounded-md p-3">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-slate-200 font-medium">{f.label}</span>
                        <span className="font-mono text-cyan-300">{extraScores[f.key]}/5</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        value={extraScores[f.key]}
                        onChange={(e) => setExtraScores({ ...extraScores, [f.key]: Number(e.target.value) })}
                        className="w-full accent-cyan-400"
                      />
                      <span className="text-xs text-slate-500 block mt-0.5">{f.scaleNote}</span>
                    </div>
                  ))}
                </div>
              </div>
            </MobileAccordion>
          </form>
        </section>
      </HudStaggerItem>

      {/* Longitudinal Wellness Check-In History */}
      {!formOnly && (
      <HudStaggerItem>
        <MobileAccordion title="Wellness Check-In History" badge={`${journal.length} entries`}>
          <section className="oc-surface rounded-lg overflow-hidden">
            <div className="px-4 md:px-5 py-3 border-b border-slate-800/70">
              <h3 className="text-sm font-semibold text-slate-100">
                Wellness Check-In History ({journal.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#090D16]/75 text-slate-400 border-b border-slate-800/80">
                  <tr>
                    <th className="py-2 px-3 font-medium">Day</th>
                    <th className="py-2 px-3 text-center font-medium">Mood</th>
                    <th className="py-2 px-3 text-center font-medium">10+m Chats</th>
                    <th className="py-2 px-3 text-center font-medium">Safety</th>
                    <th className="py-2 px-3 font-medium">Planned Event</th>
                    <th className="py-2 px-3 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                  {[...journal].slice(-14).reverse().map((j) => (
                    <tr key={j.id}>
                      <td className="py-2 px-3 text-slate-200">D{j.day_id}</td>
                      <td className="py-2 px-3 text-center text-cyan-300">{j.mood}/5</td>
                      <td className="py-2 px-3 text-center text-slate-200">
                        {typeof j.social_contacts === 'number' ? j.social_contacts : '—'}
                      </td>
                      <td
                        className={`py-2 px-3 text-center ${
                          j.safety_flag_yes ? 'text-red-300 font-medium' : 'text-slate-400'
                        }`}
                      >
                        {j.safety_flag_yes ? 'YES' : 'No'}
                      </td>
                      <td className="py-2 px-3 font-sans text-slate-300">{j.planned_event || 'None'}</td>
                      <td className="py-2 px-3 font-sans text-slate-400">{j.general_notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </MobileAccordion>
      </HudStaggerItem>
      )}
    </HudStaggerGroup>
  );
};

export const RadiationView: React.FC<{
  astronautId: string;
  currentDay: number;
  records: RadiationRecord[];
  onAddRadiation: (rec: Omit<RadiationRecord, 'id' | 'timestamp'>) => void;
}> = ({ astronautId, currentDay, records, onAddRadiation }) => {
  const [transitOutDays, setTransitOutDays] = useState(180);
  const [habitatDays, setHabitatDays] = useState(140);
  const [transitBackDays, setTransitBackDays] = useState(0);

  const [manualPhase, setManualPhase] = useState<RadiationPhase>('Deep-space habitat');
  const [dailyDose, setDailyDose] = useState(ENGINE_CONFIG.radiation.phases.marsSurface.doseRateMsvPerDay);
  const [eventType, setEventType] = useState<RadiationRecord['event_type']>('GCR Background');
  const [notes, setNotes] = useState('');

  const phaseSummary = useMemo(() => {
    const tOut = Math.max(0, transitOutDays);
    const hab = Math.max(0, habitatDays);
    const tBack = Math.max(0, transitBackDays);
    const transitOutMsv = tOut * ENGINE_CONFIG.radiation.phases.transitOut.doseRateMsvPerDay;
    const habitatMsv = hab * ENGINE_CONFIG.radiation.phases.marsSurface.doseRateMsvPerDay;
    const transitBackMsv = tBack * ENGINE_CONFIG.radiation.phases.transitBack.doseRateMsvPerDay;
    return {
      transitOutMsv: Number(transitOutMsv.toFixed(1)),
      habitatMsv: Number(habitatMsv.toFixed(1)),
      transitBackMsv: Number(transitBackMsv.toFixed(1)),
      totalEarthDays: Number((tOut + hab + tBack).toFixed(1)),
      totalCumulativeMsv: Number((transitOutMsv + habitatMsv + transitBackMsv).toFixed(1)),
    };
  }, [transitOutDays, habitatDays, transitBackDays]);

  const upToDay = useMemo(() => records.filter((r) => r.day_id <= currentDay), [records, currentDay]);
  const latest = upToDay[upToDay.length - 1];
  const cum = latest?.cumulative_dose_msv ?? 0;
  const radStatus = useMemo(
    () => evaluateRadiationExposure(records, currentDay),
    [records, currentDay]
  );

  const handlePhaseSelectChange = (next: RadiationPhase) => {
    setManualPhase(next);
    if (next === 'Deep-space habitat') {
      setDailyDose(ENGINE_CONFIG.radiation.phases.marsSurface.doseRateMsvPerDay);
    } else {
      setDailyDose(ENGINE_CONFIG.radiation.phases.transitOut.doseRateMsvPerDay);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    onAddRadiation({
      astronaut_id: astronautId,
      day_id: currentDay,
      phase: manualPhase,
      daily_dose_msv: dailyDose,
      absorbed_dose_mgy:
        manualPhase === 'Deep-space habitat'
          ? ENGINE_CONFIG.radiation.phases.marsSurface.absorbedRateMgyPerDay
          : undefined,
      cumulative_dose_msv: Number((cum + dailyDose).toFixed(2)),
      event_type: eventType,
      data_source_label: 'MANUAL_ENTRY',
      data_quality: 'High',
      notes: notes || `Manual dosimetry entry (${manualPhase}).`,
    });
    setNotes('');
  };

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Radiation Exposure (Approximate)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 max-w-3xl">
            Approximate cumulative dose context for long missions far from Earth (Earth days). Never triggers alerts.
          </p>
        </div>
      </HudStaggerItem>

      <HudStaggerItem>
        <div className="backdrop-blur-md border rounded-lg px-4 py-3 flex flex-wrap items-start justify-between gap-2.5 bg-[#090D16]/75 border-slate-800/85 text-slate-200">
          <div className="flex items-start gap-2.5 max-w-3xl">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" />
            <div className="space-y-1 text-xs leading-relaxed">
              <div className="font-medium text-slate-100">
                Cumulative Dosimetry Context (Approximate)
              </div>
              <p className="text-slate-300">{radStatus.summaryText}</p>
              <p className="text-slate-400">
                Simulated shielding differs from operational crewed habitats; cumulative figures are approximate and never generate alerts.
              </p>
            </div>
          </div>
        </div>
      </HudStaggerItem>

      {/* Cumulative Dose Only */}
      <HudStaggerItem>
        <div className="grid grid-cols-1 gap-2.5 md:gap-3 font-mono tabular-nums">
          <div className="oc-surface rounded-lg p-4">
            <span className="text-xs font-sans text-slate-400 block">
              Approximate Cumulative Dose
            </span>
            <span className="text-2xl font-semibold text-slate-100 mt-0.5 block">
              {cum.toFixed(1)} <span className="text-xs text-slate-400 font-normal">mSv (approximate)</span>
            </span>
            <span className="text-xs font-sans text-slate-500 block mt-0.5">
              Phase: {latest?.phase || 'Transit'} · Earth days · Informational context only
            </span>
          </div>
        </div>
      </HudStaggerItem>

      {/* Interactive Phase Cumulative Dose Estimator (Earth Days) */}
      <HudStaggerItem>
        <MobileAccordion title="Phase Cumulative Dose Estimator (Approximate)" badge="Model">
          <section className="oc-surface rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Phase Cumulative Dose Estimator (Approximate)
                </h3>
                <p className="text-xs text-slate-400">
                  Estimated cumulative exposure across Transit and Deep-space habitat phases in Earth days.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTransitOutDays(180);
                    setHabitatDays(140);
                    setTransitBackDays(0);
                  }}
                  className="hud-btn-primary px-2.5 py-1 rounded-md border border-slate-700/80 bg-[#090D16]/80 text-xs text-cyan-300"
                >
                  180d + 140d
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTransitOutDays(180);
                    setHabitatDays(500);
                    setTransitBackDays(180);
                  }}
                  className="hud-btn-indigo px-2.5 py-1 rounded-md border border-slate-700/80 bg-[#090D16]/80 text-xs text-indigo-300"
                >
                  860d Round Trip
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800/70 border border-slate-800/80 rounded-lg bg-[#090D16]/75 text-xs">
              <div className="p-4 space-y-2">
                <label className="block text-slate-300 font-medium">
                  Transit Outbound (Earth days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={400}
                  value={transitOutDays}
                  onChange={(e) => setTransitOutDays(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#0D131F]/80 border border-slate-800 rounded-md px-2.5 py-1.5 font-mono text-slate-100"
                />
                <div className="font-mono text-cyan-300">~{phaseSummary.transitOutMsv} mSv (approx.)</div>
              </div>

              <div className="p-4 space-y-2">
                <label className="block text-slate-300 font-medium">
                  Deep-space habitat (Earth days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step="1"
                  value={habitatDays}
                  onChange={(e) => setHabitatDays(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#0D131F]/80 border border-slate-800 rounded-md px-2.5 py-1.5 font-mono text-slate-100"
                />
                <div className="font-mono text-cyan-300">
                  ~{phaseSummary.habitatMsv} mSv (approx.)
                </div>
              </div>

              <div className="p-4 space-y-2">
                <label className="block text-slate-300 font-medium">
                  Transit Return (Earth days)
                </label>
                <input
                  type="number"
                  min={0}
                  max={400}
                  value={transitBackDays}
                  onChange={(e) => setTransitBackDays(Math.max(0, Number(e.target.value)))}
                  className="w-full bg-[#0D131F]/80 border border-slate-800 rounded-md px-2.5 py-1.5 font-mono text-slate-100"
                />
                <div className="font-mono text-cyan-300">~{phaseSummary.transitBackMsv} mSv (approx.)</div>
              </div>
            </div>

            <div className="bg-[#090D16]/75 border border-slate-800/80 rounded-md p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-0.5">
                <div className="text-xs text-slate-400">
                  Approximate Cumulative Dose ({phaseSummary.totalEarthDays.toFixed(0)} Earth days)
                </div>
                <div className="font-mono tabular-nums text-2xl font-semibold text-slate-100">
                  ~{phaseSummary.totalCumulativeMsv.toFixed(1)} mSv{' '}
                  <span className="text-xs font-normal text-slate-400">(approximate)</span>
                </div>
              </div>
            </div>
          </section>
        </MobileAccordion>
      </HudStaggerItem>

      {/* Add Manual Dosimeter Reading */}
      <HudStaggerItem>
        <MobileAccordion title="Log Dosimeter Reading" badge="Manual">
          <section className="oc-surface rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Log Dosimeter Reading
            </h3>
            <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Phase</label>
                <select
                  value={manualPhase}
                  onChange={(e) => handlePhaseSelectChange(e.target.value as RadiationPhase)}
                  className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="Transit">Transit</option>
                  <option value="Deep-space habitat">Deep-space habitat</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Added Dose (mSv, approx.)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={dailyDose}
                  onChange={(e) => setDailyDose(Number(e.target.value))}
                  className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Context</label>
                <select
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as RadiationRecord['event_type'])}
                  className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="GCR Background">GCR Background</option>
                  <option value="SAA Transit">SAA Transit</option>
                  <option value="Elevated Solar Flux (Simulated)">Elevated Solar Flux (Simulated)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Badge ID"
                  className="w-full bg-[#090D16]/80 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <button
                type="submit"
                className="hud-btn-indigo px-4 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 border border-indigo-400/35 text-white text-xs font-medium"
              >
                Add Reading
              </button>
            </form>
          </section>
        </MobileAccordion>
      </HudStaggerItem>

      {/* Event Timeline */}
      <HudStaggerItem>
        <MobileAccordion title="Cumulative Dosimetry Log" badge={`${upToDay.length} entries`}>
          <section className="oc-surface rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#090D16]/75 text-slate-400 border-b border-slate-800/80">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Day</th>
                    <th className="py-2.5 px-3 font-medium">Phase</th>
                    <th className="py-2.5 px-3 text-right font-medium">Cumulative (approx.)</th>
                    <th className="py-2.5 px-3 font-medium">Source</th>
                    <th className="py-2.5 px-3 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums">
                  {[...upToDay].reverse().map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-3 text-slate-200">D{r.day_id}</td>
                      <td className="py-2 px-3 font-sans text-slate-200">
                        {r.phase || 'Transit'}
                      </td>
                      <td className="py-2 px-3 text-right text-cyan-300">
                        {r.cumulative_dose_msv.toFixed(1)} mSv (approx.)
                      </td>
                      <td className="py-2 px-3 text-slate-300">{r.data_source_label}</td>
                      <td className="py-2 px-3 font-sans text-slate-400">{r.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </MobileAccordion>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};
