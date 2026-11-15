import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Cpu, Info } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type {
  AlertRecord,
  AstronautProfile,
  DailyEvaluation,
  EarthCohortConfig,
  EarthMetricStats,
  ExerciseRecord,
  HealthTab,
  InputMode,
  IntelligenceTab,
  JournalEntry,
  MetricId,
  NavSection,
  ReportsAiTab,
  ReportsSectionTab,
  ScenarioId,
  SignalBaseline,
} from '../types/aeromed';
import { ENGINE_CONFIG, getCrewNumberLabel } from '../engine/config';
import {
  buildAiAnalysisContext,
  generateDeterministicResponse,
  type ReplaySelectionContext,
} from '../engine/deterministicAi';
import {
  OrbitalIntelligenceView,
  StructuredCopilotBody,
  type CopilotChatMessage,
} from './OrbitalIntelligenceView';
import { AlertsView, HealthJournalView } from './AlertsAndJournalViews';
import { ReportsView } from './ReportsAndSettingsViews';
import { MultiSignalPanel } from '../components/MultiSignalPanel';
import { QualityText, TierIndicator } from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

export const MissionIntelligenceView: React.FC<{
  activeTab: IntelligenceTab;
  onChangeTab: (t: IntelligenceTab) => void;
  profile: AstronautProfile;
  currentDay: number;
  onSelectDay: (day: number) => void;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  exercise: ExerciseRecord[];
  alerts?: AlertRecord[];
  inputMode?: InputMode;
  scenario?: ScenarioId;
  replaySelection?: ReplaySelectionContext;
  onNavigate?: (s: NavSection, opts?: { healthTab?: HealthTab; reportsTab?: ReportsAiTab }) => void;
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  isOffline: boolean;
  copilotMessages?: CopilotChatMessage[];
  onCopilotMessagesChange?: (
    updater: CopilotChatMessage[] | ((prev: CopilotChatMessage[]) => CopilotChatMessage[])
  ) => void;
}> = ({
  activeTab,
  onChangeTab,
  profile,
  currentDay,
  onSelectDay,
  dailyList,
  baselines,
  exercise,
  alerts = [],
  inputMode = 'LIVE_SIMULATION',
  scenario = 'SIM',
  replaySelection,
  onNavigate,
  earthCohort,
  earthStats,
  isOffline,
  copilotMessages,
  onCopilotMessagesChange,
}) => {
  const [showTechInsights, setShowTechInsights] = useState(false);
  const [showThresholdAudit, setShowThresholdAudit] = useState(false);
  const [showHighlightEvidence, setShowHighlightEvidence] = useState(false);
  const reducedMotion = useReducedMotion();

  const copilotHighlights = useMemo(() => {
    const ctx = buildAiAnalysisContext(
      profile,
      baselines,
      dailyList,
      currentDay,
      earthCohort,
      earthStats,
      {
        alerts,
        exercise,
        inputMode,
        scenario,
        replaySelection,
      }
    );
    return generateDeterministicResponse('What changed this week?', ctx);
  }, [
    profile,
    baselines,
    dailyList,
    currentDay,
    earthCohort,
    earthStats,
    alerts,
    exercise,
    inputMode,
    scenario,
    replaySelection,
  ]);

  const visibleDaily = dailyList.filter((d) => d.day_id <= currentDay);
  const currentEval = visibleDaily[visibleDaily.length - 1];
  const last7 = visibleDaily.slice(-7);

  const missingIn7d = last7.reduce(
    (acc, d) =>
      acc + (Object.keys(d.signals) as MetricId[]).filter((m) => !d.signals[m].quality.eligible).length,
    0
  );

  return (
    <div className="space-y-6">
      {/* Header + 3 Clean Tabs */}
      <div className="border-b border-slate-800/75 pb-3 md:pb-4 flex flex-col md:flex-row md:items-end justify-between gap-3 md:gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-100">
            {activeTab === 'ai' ? 'Notes Assistant' : 'Health Intelligence'}
          </h1>
          <p className="text-xs md:text-sm text-slate-400 mt-1">
            {profile.name} ({profile.callsign}) · <span className="font-mono text-slate-400">{getCrewNumberLabel(profile.id)}</span> · Multi-signal pattern intelligence, Notes Assistant, and baseline diagnostics
          </p>
        </div>

        <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-2">
          <JellySegmentedControl
            layoutId="intel-section-tabs"
            ariaLabel="Health intelligence tabs"
            value={activeTab}
            onChange={(t) => onChangeTab(t)}
            options={[
              { id: 'patterns', label: 'Multi-Signal Patterns' },
              { id: 'ai', label: 'Notes Assistant' },
              { id: 'insights', label: '7-Day Insights & Audit' },
            ]}
            className="w-full md:w-auto"
          />

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('health', { healthTab: 'cardiovascular' })}
              className="hud-btn-subtle px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0B101B]/80 backdrop-blur-md text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap self-start md:self-auto"
            >
              Health Telemetry →
            </button>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={reducedMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
      {activeTab === 'patterns' && (
        <MultiSignalPanel
          profile={profile}
          currentDay={currentDay}
          dailyList={dailyList}
          baselines={baselines}
          exercise={exercise}
          onSelectDay={onSelectDay}
        />
      )}

      {activeTab === 'ai' && (
        <OrbitalIntelligenceView
          profile={profile}
          currentDay={currentDay}
          baselines={baselines}
          dailyList={dailyList}
          earthCohort={earthCohort}
          earthStats={earthStats}
          isOffline={isOffline}
          alerts={alerts}
          exercise={exercise}
          inputMode={inputMode}
          scenario={scenario}
          replaySelection={replaySelection}
          onSelectDay={onSelectDay}
          onNavigate={onNavigate}
          messages={copilotMessages}
          onMessagesChange={onCopilotMessagesChange}
        />
      )}

      {activeTab === 'insights' && (
        <HudStaggerGroup className="space-y-5">
          <HudStaggerItem>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">
                7-Day Deterministic Insights
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Baseline comparison summary; non-diagnostic.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTechInsights((v) => !v)}
              className="hud-btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-700/70 bg-[#0B101B]/80 backdrop-blur-md text-xs text-slate-300"
            >
              <span>{showTechInsights ? 'Hide Concern Scores' : 'Concern Scores'}</span>
              {showTechInsights ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
          </HudStaggerItem>

          <HudStaggerItem>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="oc-surface rounded-lg p-4 space-y-1.5">
              <span className="text-xs text-slate-400 block">Day {currentDay} Status</span>
              <div>
                <TierIndicator tier={currentEval?.shown_tier || 'None'} />
              </div>
              <p className="text-xs text-slate-400 pt-1">
                {currentEval?.active_rules.length
                  ? `${currentEval.active_rules.length} active rule(s).`
                  : 'All scored signals within personal baseline bounds.'}
              </p>
            </div>

            <div className="oc-surface rounded-lg p-4 space-y-1.5">
              <span className="text-xs text-slate-400 block">7-Day Completeness</span>
              <span className="font-mono tabular-nums text-xl font-semibold text-slate-100 block">
                {last7.length * 5 - missingIn7d}/{last7.length * 5} valid
              </span>
              <p className="text-xs text-slate-400">
                {missingIn7d === 0
                  ? 'No missing or excluded readings.'
                  : `${missingIn7d} excluded by missing/quality rules.`}
              </p>
            </div>

            <div className="oc-surface rounded-lg p-4 space-y-1.5">
              <span className="text-xs text-slate-400 block">Overall Confidence</span>
              <div className="pt-0.5">
                <QualityText confidence={currentEval?.overall_confidence || 'Insufficient'} />
              </div>
              <p className="text-xs text-slate-400">
                Scored signals: {currentEval?.scored_signal_count ?? 0}/5
              </p>
            </div>
          </div>
          </HudStaggerItem>

          <HudStaggerItem>
            <MobileAccordion title="Notes Assistant · Key Highlights" badge="Weekly">
              <section className="oc-surface rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-sky-300 pb-2 border-b border-slate-800/60">
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 shrink-0" />
                  <span>Notes Assistant · Key Highlights</span>
                </span>
                <span className="text-slate-400">{copilotHighlights.basis}</span>
              </div>

              <StructuredCopilotBody text={copilotHighlights.answer} />

              {copilotHighlights.evidenceRows.length > 0 && (
                <div className="pt-2.5 border-t border-slate-800/60 space-y-2">
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => setShowHighlightEvidence((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 font-medium whitespace-nowrap"
                    >
                      <span>{showHighlightEvidence ? 'Hide evidence' : 'Inspect evidence'}</span>
                      {showHighlightEvidence ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {showHighlightEvidence && (
                    <div className="overflow-x-auto border border-slate-800/80 rounded-md bg-[#0B101B]">
                      <table className="w-full text-[11px] text-left font-mono tabular-nums">
                        <thead className="border-b border-slate-800/80 text-slate-400 font-sans">
                          <tr>
                            <th className="py-1.5 px-2.5 font-medium">Signal</th>
                            <th className="py-1.5 px-2.5 font-medium">Value</th>
                            <th className="py-1.5 px-2.5 font-medium">Baseline Diff</th>
                            <th className="py-1.5 px-2.5 font-medium">Timestamp</th>
                            <th className="py-1.5 px-2.5 font-medium">Quality</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {copilotHighlights.evidenceRows.map((ev) => (
                            <tr key={ev.metric}>
                              <td className="py-1.5 px-2.5 font-sans text-slate-200 whitespace-nowrap">
                                {ev.metric}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-100 whitespace-nowrap">
                                {ev.value}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-300">{ev.baselineDiff}</td>
                              <td className="py-1.5 px-2.5 text-slate-400 whitespace-nowrap">
                                {ev.timestamp}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-300 whitespace-nowrap">
                                {ev.quality}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
            </MobileAccordion>
          </HudStaggerItem>

          <HudStaggerItem>
          <MobileAccordion title="7-Day Signal Breakdown" badge="5 metrics">
          <section className="oc-surface rounded-lg divide-y divide-slate-800/70">
            {(['resting_hr', 'hrv_rmssd', 'sleep_duration', 'sleep_timing', 'skin_temp_dev'] as MetricId[]).map(
              (m) => {
                const spec = ENGINE_CONFIG.metrics[m];
                const sig = currentEval?.signals[m];
                const base = baselines[m];
                const vals7 = last7
                  .map((d) => d.signals[m].raw_value)
                  .filter((v): v is number => v !== null && Number.isFinite(v));
                const mean7 = vals7.length ? vals7.reduce((a, b) => a + b, 0) / vals7.length : null;
                const diffBase =
                  mean7 !== null && base.raw_median_display !== null ? mean7 - base.raw_median_display : null;

                return (
                  <div key={m} className="p-3 md:p-4 flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-3">
                    <div className="space-y-0.5">
                      <div className="text-sm font-medium text-slate-100">{spec.label}</div>
                      <p className="text-xs text-slate-400">
                        {diffBase !== null
                          ? `7d mean ${mean7?.toFixed(spec.precision)} ${spec.unit} (${
                              diffBase >= 0 ? '+' : ''
                            }${diffBase.toFixed(spec.precision)} vs. baseline ${base.raw_median_display?.toFixed(
                              spec.precision
                            )} ${spec.unit})`
                          : `Current: ${
                              sig?.raw_value !== null && sig?.raw_value !== undefined
                                ? `${sig.raw_value.toFixed(spec.precision)} ${spec.unit}`
                                : 'Unavailable'
                            } · Baseline ${base.status}`}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 font-mono tabular-nums text-xs shrink-0">
                      <QualityText confidence={sig?.quality.confidence || 'Insufficient'} />
                      {showTechInsights && (
                        <span className="text-amber-300">
                          c={sig?.concern_c !== null && sig?.concern_c !== undefined ? sig.concern_c.toFixed(2) : 'None'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              }
            )}
          </section>
          </MobileAccordion>
          </HudStaggerItem>

          <HudStaggerItem>
          <div className="bg-[#080C15]/80 backdrop-blur-md border border-slate-800/80 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-slate-400">
            <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
            <span>
              Mathematical shifts vs. personal baseline only. Verify concerning multi-signal changes with the Crew Medical Officer.
            </span>
          </div>
          </HudStaggerItem>

          <HudStaggerItem>
          <section className="oc-surface rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => setShowThresholdAudit((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-slate-800/25 transition-colors"
            >
              <div>
                <span className="text-sm font-medium text-slate-100 block">
                  NASA-STD-3001 Vol 1 Rev C (2023) Threshold Audit
                </span>
                <span className="text-xs text-slate-400">
                  Verifies operational limits vs. PROPOSED prototype rules
                </span>
              </div>
              {showThresholdAudit ? (
                <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              )}
            </button>

            {showThresholdAudit && (
              <div className="border-t border-slate-800/70 space-y-4 p-5">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#080C15] text-slate-400 border-b border-slate-800/80">
                      <tr>
                        <th className="py-2 px-3 font-medium">Topic</th>
                        <th className="py-2 px-3 font-medium">Verdict</th>
                        <th className="py-2 px-3 font-medium">NASA-STD-3001 Ref</th>
                        <th className="py-2 px-3 font-medium">Threshold Note</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {ENGINE_CONFIG.thresholdAudit.map((row) => {
                        const verdictColor =
                          row.verdict === 'FOUND'
                            ? 'text-emerald-300'
                            : row.verdict === 'PARTIAL'
                            ? 'text-sky-300'
                            : 'text-amber-300';
                        return (
                          <tr key={row.topic}>
                            <td className="py-2 px-3 font-medium text-slate-100 whitespace-nowrap">{row.topic}</td>
                            <td className={`py-2 px-3 font-mono font-medium whitespace-nowrap ${verdictColor}`}>
                              {row.verdict}
                            </td>
                            <td className="py-2 px-3 font-mono text-slate-300">{row.nasa_std_ref}</td>
                            <td className="py-2 px-3 text-slate-400">{row.threshold_text}</td>
                            <td className="py-2 px-3 text-slate-300">{row.app_status}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="bg-[#080C15] border border-slate-800/80 rounded-md p-4 space-y-1.5 text-xs">
                  <div className="font-medium text-slate-200">Core Evidence &amp; Prototype Limitations</div>
                  <ul className="list-disc pl-5 space-y-1 text-slate-400">
                    {ENGINE_CONFIG.specLimitations.map((lim, i) => (
                      <li key={i}>{lim}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>
          </HudStaggerItem>
        </HudStaggerGroup>
      )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};

export const ReportsWorkspaceView: React.FC<{
  activeTab: ReportsSectionTab;
  onChangeTab: (t: ReportsSectionTab) => void;
  profile: AstronautProfile;
  currentDay: number;
  dailyList: DailyEvaluation[];
  baselines: Record<MetricId, SignalBaseline>;
  alerts: AlertRecord[];
  journal: JournalEntry[];
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  isOffline: boolean;
  onAcknowledgeAlert: (id: string, status: AlertRecord['review_status'], note: string) => void;
  onOpenPacket: (a: AlertRecord) => void;
  onAddJournalEntry: (entry: Omit<JournalEntry, 'id' | 'timestamp' | 'synced'>) => void;
}> = ({
  activeTab,
  onChangeTab,
  profile,
  currentDay,
  dailyList,
  baselines,
  alerts,
  journal,
  earthCohort,
  earthStats,
  isOffline,
  onAcknowledgeAlert,
  onOpenPacket,
  onAddJournalEntry,
}) => {
  const [historyMode, setHistoryMode] = useState<'alerts' | 'journal'>('alerts');
  const reducedMotion = useReducedMotion();
  const unreadAlertCount = alerts.filter(
    (a) => (a.is_red_flag || a.day_id <= currentDay) && a.review_status === 'Unacknowledged'
  ).length;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/75 pb-3 md:pb-4 flex flex-col md:flex-row md:items-end justify-between gap-3 md:gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-slate-100">
            Alert Log &amp; Reports
          </h1>
          <p className="text-xs md:text-sm text-slate-400 mt-1">
            {profile.name} ({profile.callsign}) · <span className="font-mono text-slate-400">{getCrewNumberLabel(profile.id)}</span> · Exportable mission reports, alert reviews, and health journal
          </p>
        </div>

        <JellySegmentedControl
          layoutId="reports-section-tabs"
          ariaLabel="Reports and logs tabs"
          value={activeTab}
          onChange={(t) => onChangeTab(t)}
          options={[
            { id: 'reports', label: 'Mission Reports' },
            {
              id: 'history',
              label: `Alert History & Journal ${unreadAlertCount > 0 ? `(${unreadAlertCount})` : ''}`,
            },
          ]}
          className="w-full md:w-auto"
        />
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeTab}
          initial={reducedMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: -8 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
      {activeTab === 'reports' ? (
        <ReportsView
          profile={profile}
          currentDay={currentDay}
          dailyList={dailyList}
          baselines={baselines}
          alerts={alerts}
          earthCohort={earthCohort}
          earthStats={earthStats}
          isOffline={isOffline}
        />
      ) : (
        <div className="space-y-5">
          <JellySegmentedControl
            layoutId="reports-history-mode"
            ariaLabel="History and journal switcher"
            value={historyMode}
            onChange={(m) => setHistoryMode(m)}
            options={[
              {
                id: 'alerts',
                label: `Alerts & Escalations ${unreadAlertCount > 0 ? `(${unreadAlertCount})` : ''}`,
              },
              { id: 'journal', label: `Health Journal (${journal.length})` },
            ]}
          />

          <AnimatePresence mode="wait">
            <motion.div
              key={historyMode}
              initial={reducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
              transition={{ duration: reducedMotion ? 0.01 : 0.2, ease: [0.16, 1, 0.3, 1] }}
            >
          {historyMode === 'alerts' ? (
            <AlertsView
              alerts={alerts}
              currentDay={currentDay}
              dailyList={dailyList}
              onAcknowledgeAlert={onAcknowledgeAlert}
              onOpenPacket={onOpenPacket}
            />
          ) : (
            <HealthJournalView
              astronautId={profile.id}
              currentDay={currentDay}
              journal={journal}
              dailyList={dailyList}
              onAddEntry={onAddJournalEntry}
            />
          )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
