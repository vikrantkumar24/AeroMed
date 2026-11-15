import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, Search } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { AlertRecord, DailyEvaluation, JournalEntry, MetricId, TierLevel } from '../types/aeromed';
import { ENGINE_CONFIG } from '../engine/config';
import {
  QualityText,
  SIGNAL_DISPLAY_LABELS,
  TierIndicator,
} from '../components/StatusHelpers';
import {
  HudStaggerGroup,
  HudStaggerItem,
  JellySegmentedControl,
  MobileAccordion,
  hudStaggerContainerVariants,
  hudStaggerItemVariants,
} from '../components/HudMotion';

const CORE_FIVE_METRICS: MetricId[] = [
  'resting_hr',
  'hrv_rmssd',
  'sleep_duration',
  'sleep_timing',
  'skin_temp_dev',
];

export const AlertsView: React.FC<{
  alerts: AlertRecord[];
  currentDay: number;
  dailyList?: DailyEvaluation[];
  onAcknowledgeAlert: (id: string, status: AlertRecord['review_status'], note: string) => void;
  onOpenPacket: (a: AlertRecord) => void;
}> = ({ alerts, currentDay, dailyList = [], onAcknowledgeAlert, onOpenPacket }) => {
  const [tierFilter, setTierFilter] = useState<'ALL' | TierLevel>('ALL');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [showLibrary, setShowLibrary] = useState(false);
  const reducedMotion = useReducedMotion();

  const visibleAlerts = [...alerts]
    .filter((a) => a.is_red_flag || a.day_id <= currentDay)
    .filter((a) => (tierFilter === 'ALL' ? true : a.tier === tierFilter))
    .reverse();

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Alert History &amp; Review
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Personal baseline alerts with CMO review packets. Non-diagnostic.
          </p>
        </div>

        <JellySegmentedControl
          layoutId="alerts-tier-filter"
          ariaLabel="Filter alerts by tier"
          size="xs"
          value={tierFilter}
          onChange={(t) => setTierFilter(t)}
          options={[
            { id: 'ALL', label: 'ALL' },
            { id: 'Watch', label: 'Watch', tone: 'amber' },
            { id: 'Act', label: 'Act', tone: 'amber' },
            { id: 'Escalate', label: 'Escalate', tone: 'amber' },
          ]}
        />
      </div>
      </HudStaggerItem>

      {/* Alert Cards */}
      <HudStaggerGroup key={tierFilter} className="space-y-3">
        {visibleAlerts.length === 0 ? (
          <HudStaggerItem>
          <div className="oc-surface rounded-lg p-5 text-xs text-slate-400">
            No alerts match the current filter up to Day {currentDay}.
          </div>
          </HudStaggerItem>
        ) : (
          visibleAlerts.map((al) => {
            const dayEval = dailyList.find((d) => d.day_id === al.day_id);
            const validCount =
              dayEval?.scored_signal_count ??
              CORE_FIVE_METRICS.filter((m) => {
                const v = al.scores_snapshot?.[m];
                return v !== undefined && v !== null && Number.isFinite(v);
              }).length;
            const changedNames =
              al.triggering_signals && al.triggering_signals.length > 0
                ? al.triggering_signals.map((m) => SIGNAL_DISPLAY_LABELS[m] || m).join(', ')
                : al.is_red_flag
                ? 'Manual red-flag symptoms (E4)'
                : al.rule_id.startsWith('BH_')
                ? 'Behavioral wellness check-in shift'
                : 'Multi-day persistence';

            return (
              <HudStaggerItem key={al.id}>
              <div className="oc-surface rounded-lg p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <TierIndicator tier={al.tier} compact />
                    <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700/80 font-mono text-[11px] font-semibold text-sky-200">
                      Rule {al.rule_id}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-100">{al.title}</h3>
                  </div>
                  <div className="flex items-center gap-2.5 text-xs font-mono text-slate-400">
                    <span>D{al.day_id}</span>
                    <span>·</span>
                    <span>{validCount} of 5 signals valid today</span>
                    <span>·</span>
                    <span>
                      <QualityText confidence={al.data_quality} />
                    </span>
                    <span>·</span>
                    <span className="text-cyan-300">{al.review_status}</span>
                  </div>
                </div>

                {/* Always-visible signal breakdown (rule ID, changed signals, 1-decimal scores vs normal, valid signal count) */}
                <div className="rounded-md border border-slate-800/80 bg-[#090D16] px-3.5 py-2.5 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-slate-400">Signals changed: </span>
                      <span className="font-medium text-slate-100">{changedNames}</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-300">
                      {validCount} of 5 signals valid today
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono tabular-nums pt-0.5">
                    {CORE_FIVE_METRICS.map((m) => {
                      const snapVal = al.scores_snapshot?.[m];
                      const evalVal = dayEval?.signals[m]?.concern_c;
                      const score = snapVal !== undefined ? snapVal : evalVal ?? null;
                      const isTriggered =
                        al.triggering_signals?.includes(m) ||
                        (score !== null && score !== undefined && score >= 1.5);
                      return (
                        <span
                          key={m}
                          className={`px-2 py-0.5 rounded border text-[11px] ${
                            isTriggered
                              ? 'border-amber-400/50 bg-amber-500/15 text-amber-100 font-semibold'
                              : 'border-slate-800 bg-[#080C15] text-slate-300'
                          }`}
                        >
                          {SIGNAL_DISPLAY_LABELS[m]}: {score !== null && score !== undefined ? score.toFixed(1) : '—'}
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-800/70 border border-slate-800/80 rounded-md bg-[#090D16] text-xs">
                  <div className="p-3">
                    <span className="text-slate-400 block">Observed Change</span>
                    <span className="text-slate-200 font-mono mt-0.5 block">{al.observed_change}</span>
                  </div>
                  <div className="p-3">
                    <span className="text-slate-400 block">Baseline &amp; Reason</span>
                    <span className="text-slate-200 mt-0.5 block">
                      {al.reason_for_flagging} ({al.comparison_baseline})
                    </span>
                  </div>
                  <div className="p-3">
                    <span className="text-slate-400 block">Next Step</span>
                    <span className="text-slate-200 mt-0.5 block">{al.suggested_next_step}</span>
                  </div>
                </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/70">
                <input
                  type="text"
                  value={noteDrafts[al.id] ?? al.reviewer_note}
                  onChange={(e) => setNoteDrafts({ ...noteDrafts, [al.id]: e.target.value })}
                  placeholder="Add acknowledgement or CMO review note..."
                  className="flex-1 min-w-[200px] bg-[#090D16] border border-slate-800 rounded-md px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    onAcknowledgeAlert(al.id, 'Acknowledged', noteDrafts[al.id] ?? al.reviewer_note)
                  }
                  className="hud-btn-emerald inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-800/75 hover:bg-slate-700/80 border border-slate-700/60 text-xs font-medium text-slate-100 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Acknowledge</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onAcknowledgeAlert(al.id, 'Reviewed by CMO', noteDrafts[al.id] ?? al.reviewer_note)
                  }
                  className="hud-btn-indigo px-3 py-1.5 rounded-md bg-indigo-600/18 hover:bg-indigo-600/28 border border-indigo-400/40 text-xs font-medium text-indigo-200 whitespace-nowrap"
                >
                  CMO Reviewed
                </button>
                {al.tier === 'Escalate' && (
                  <button
                    type="button"
                    onClick={() => onOpenPacket(al)}
                    className="hud-btn-danger px-3 py-1.5 rounded-md bg-red-600/90 hover:bg-red-500 border border-red-400/50 text-xs font-medium text-white whitespace-nowrap"
                  >
                    CMO Packet
                  </button>
                )}
              </div>
            </div>
            </HudStaggerItem>
            );
          })
        )}
      </HudStaggerGroup>

      {/* Expandable Reference Action Library */}
      <HudStaggerItem>
      <section className="oc-surface rounded-lg overflow-hidden">
        <button
          type="button"
          onClick={() => setShowLibrary((v) => !v)}
          className="hud-btn-subtle w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-800/25"
        >
          <div>
            <span className="text-sm font-medium text-slate-100 block">
              Reference Action Library
            </span>
            <span className="text-xs text-slate-400">
              Suggested onboard software responses per tier (not official NASA limits)
            </span>
          </div>
          {showLibrary ? (
            <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
          )}
        </button>

        <AnimatePresence initial={false}>
        {showLibrary && (
          <motion.div
            key="action-library-body"
            initial={reducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: 8 }}
            transition={{ duration: reducedMotion ? 0.01 : 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-x-auto border-t border-slate-800/70"
          >
            <table className="w-full text-xs text-left">
              <thead className="bg-[#090D16]/85 text-slate-400 border-b border-slate-800/80">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Tier</th>
                  <th className="py-2.5 px-3 font-medium">Action</th>
                  <th className="py-2.5 px-3 font-medium">Source</th>
                </tr>
              </thead>
              <motion.tbody
                variants={hudStaggerContainerVariants}
                initial={reducedMotion ? false : 'hidden'}
                animate="visible"
                className="divide-y divide-slate-800/60"
              >
                {ENGINE_CONFIG.actionLibrary.map((row, idx) => (
                  <motion.tr
                    key={idx}
                    variants={reducedMotion ? undefined : hudStaggerItemVariants}
                  >
                    <td className="py-2.5 px-3 font-medium text-slate-200 whitespace-nowrap">{row.category}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <TierIndicator tier={row.tier as TierLevel} compact />
                    </td>
                    <td className="py-2.5 px-3 text-slate-300">{row.action}</td>
                    <td className="py-2.5 px-3 font-mono text-xs text-slate-400">{row.source}</td>
                  </motion.tr>
                ))}
              </motion.tbody>
            </table>
          </motion.div>
        )}
        </AnimatePresence>
      </section>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};

export const HealthJournalView: React.FC<{
  astronautId: string;
  currentDay: number;
  journal: JournalEntry[];
  dailyList: DailyEvaluation[];
  onAddEntry: (entry: Omit<JournalEntry, 'id' | 'timestamp' | 'synced'>) => void;
}> = ({ astronautId, currentDay, journal, dailyList, onAddEntry }) => {
  const [search, setSearch] = useState('');
  const [wellbeing, setWellbeing] = useState(4);
  const [fatigue, setFatigue] = useState(2);
  const [mood, setMood] = useState(4);
  const [sleepNotes, setSleepNotes] = useState('');
  const [discomfortNotes, setDiscomfortNotes] = useState('');
  const [exerciseNotes, setExerciseNotes] = useState('');
  const [generalNotes, setGeneralNotes] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onAddEntry({
      astronaut_id: astronautId,
      day_id: currentDay,
      wellbeing,
      fatigue,
      mood,
      stress: 2,
      concentration: 4,
      motivation: 4,
      social_isolation: 2,
      sleep_notes: sleepNotes,
      discomfort_notes: discomfortNotes,
      exercise_notes: exerciseNotes,
      general_notes: generalNotes,
      source_mode: 'MANUAL_ENTRY',
    });
    setSleepNotes('');
    setDiscomfortNotes('');
    setExerciseNotes('');
    setGeneralNotes('');
  };

  const filtered = [...journal]
    .filter((j) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        j.general_notes.toLowerCase().includes(q) ||
        j.sleep_notes.toLowerCase().includes(q) ||
        j.discomfort_notes.toLowerCase().includes(q) ||
        j.exercise_notes.toLowerCase().includes(q) ||
        `day ${j.day_id}`.includes(q)
      );
    })
    .reverse();

  return (
    <HudStaggerGroup className="space-y-5">
      <HudStaggerItem>
      <div>
        <h2 className="text-lg font-semibold text-slate-100">
          Health Journal
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Self-reported observations aligned with same-day telemetry (co-occurrence only).
        </p>
      </div>
      </HudStaggerItem>

      {/* Entry Form */}
      <HudStaggerItem>
      <MobileAccordion title={`New Journal Entry (Day ${currentDay})`} badge="Form">
      <section className="oc-surface rounded-lg p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">
          New Entry (Day {currentDay})
        </h3>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Wellbeing (1–5): <span className="font-mono text-cyan-300">{wellbeing}</span></label>
              <input
                type="range"
                min={1}
                max={5}
                value={wellbeing}
                onChange={(e) => setWellbeing(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Fatigue (1–5): <span className="font-mono text-cyan-300">{fatigue}</span></label>
              <input
                type="range"
                min={1}
                max={5}
                value={fatigue}
                onChange={(e) => setFatigue(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Mood (1–5): <span className="font-mono text-cyan-300">{mood}</span></label>
              <input
                type="range"
                min={1}
                max={5}
                value={mood}
                onChange={(e) => setMood(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <input
              type="text"
              value={sleepNotes}
              onChange={(e) => setSleepNotes(e.target.value)}
              placeholder="Sleep notes..."
              className="bg-[#090D16] border border-slate-800 rounded-md px-3 py-2 text-slate-100 placeholder:text-slate-500"
            />
            <input
              type="text"
              value={discomfortNotes}
              onChange={(e) => setDiscomfortNotes(e.target.value)}
              placeholder="Discomfort notes..."
              className="bg-[#090D16] border border-slate-800 rounded-md px-3 py-2 text-slate-100 placeholder:text-slate-500"
            />
            <input
              type="text"
              value={exerciseNotes}
              onChange={(e) => setExerciseNotes(e.target.value)}
              placeholder="Exercise / workload notes..."
              className="bg-[#090D16] border border-slate-800 rounded-md px-3 py-2 text-slate-100 placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-col md:flex-row gap-3">
            <textarea
              rows={2}
              value={generalNotes}
              onChange={(e) => setGeneralNotes(e.target.value)}
              placeholder="General mission health notes..."
              className="flex-1 bg-[#090D16] border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              className="hud-btn-primary px-4 py-2 rounded-md bg-cyan-600/90 hover:bg-cyan-500 border border-cyan-400/45 text-white text-xs font-medium self-stretch md:self-end whitespace-nowrap"
            >
              Save Entry
            </button>
          </div>
        </form>
      </section>
      </MobileAccordion>
      </HudStaggerItem>

      {/* Search & Entries */}
      <HudStaggerItem>
      <div className="oc-surface flex items-center gap-2 rounded-md px-3 py-2">
        <Search className="w-4 h-4 text-slate-400 shrink-0" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search journal by keyword or day..."
          className="flex-1 bg-transparent text-xs text-slate-100 focus:outline-none placeholder:text-slate-500"
        />
      </div>
      </HudStaggerItem>

      <section className="space-y-3">
        {filtered.map((j) => {
          const dayEval = dailyList.find((d) => d.day_id === j.day_id);
          return (
            <HudStaggerItem key={j.id}>
            <div className="oc-surface rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 pb-2">
                <div className="font-mono text-slate-300 flex flex-wrap items-center gap-2">
                  <span className="font-medium text-cyan-300">D{j.day_id}</span>
                  <span>·</span>
                  <span>{j.timestamp.slice(0, 10)}</span>
                  <span>·</span>
                  <span className="text-indigo-300">Manual Entry</span>
                </div>
                <div className="font-mono text-slate-400">
                  Wellbeing {j.wellbeing}/5 · Fatigue {j.fatigue}/5 · Mood {j.mood}/5 ·{' '}
                  {j.synced ? 'Synced' : 'Queued'}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1 text-slate-300">
                  {j.general_notes && <p className="text-slate-100">{j.general_notes}</p>}
                  {j.sleep_notes && <p className="text-slate-400">Sleep: {j.sleep_notes}</p>}
                  {j.discomfort_notes && <p className="text-slate-400">Discomfort: {j.discomfort_notes}</p>}
                  {j.exercise_notes && <p className="text-slate-400">Exercise: {j.exercise_notes}</p>}
                </div>

                {dayEval && (
                  <div className="bg-[#090D16] border border-slate-800/80 rounded-md p-3 font-mono tabular-nums space-y-1">
                    <div className="text-xs text-slate-400 font-sans">
                      Same-day telemetry
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs">
                      <span>HR: {dayEval.signals.resting_hr.raw_value?.toFixed(1) ?? 'N/A'} bpm</span>
                      <span>HRV: {dayEval.signals.hrv_rmssd.raw_value?.toFixed(1) ?? 'N/A'} ms</span>
                      <span>Sleep: {dayEval.signals.sleep_duration.raw_value?.toFixed(1) ?? 'N/A'} h</span>
                      <span>Skin: {dayEval.signals.skin_temp_dev.raw_value?.toFixed(2) ?? 'N/A'} °C</span>
                    </div>
                    <div className="text-xs text-amber-300">Tier: {dayEval.shown_tier}</div>
                  </div>
                )}
              </div>
            </div>
            </HudStaggerItem>
          );
        })}
      </section>
    </HudStaggerGroup>
  );
};
