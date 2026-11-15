import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileText,
  Printer,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type {
  AlertRecord,
  AstronautProfile,
  DailyEvaluation,
  EarthCohortConfig,
  EarthMetricStats,
  ExerciseRecord,
  HealthTab,
  InputMode,
  MetricId,
  NavSection,
  ReportsAiTab,
  ScenarioId,
  SignalBaseline,
} from '../types/aeromed';
import {
  buildAiAnalysisContext,
  buildEvidenceRowsFromContext,
  buildMedicalOfficerReport,
  generateDeterministicResponse,
  type EvidenceRow,
  type MedicalOfficerReportPayload,
  type ReplaySelectionContext,
} from '../engine/deterministicAi';
import { getCrewNumberLabel } from '../engine/config';
import { TierIndicator } from '../components/StatusHelpers';
import { HudStaggerGroup, HudStaggerItem, JellySegmentedControl, MobileAccordion } from '../components/HudMotion';

export interface CopilotChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  basis?: string;
  engineLabel?: string;
  evidenceRows?: EvidenceRow[];
  report?: MedicalOfficerReportPayload;
}

interface QuickPrompt {
  label: string;
  query: string;
}

const CORE_PROMPTS: QuickPrompt[] = [
  { label: 'What changed this week?', query: 'What changed this week?' },
  { label: 'Current health summary', query: 'Explain the current health status.' },
  { label: 'Why did an alert fire?', query: 'Why was this alert generated?' },
  { label: 'Build CMO report', query: 'Generate a medical-officer report.' },
];

const MORE_PROMPTS: QuickPrompt[] = [
  { label: 'Signals off baseline', query: 'Which measurements moved away from baseline?' },
  { label: 'Mission timeline events', query: "Show the mission's important health events." },
  { label: 'Missing / low-quality data', query: 'Check missing or low-quality data in the last 7 days.' },
  { label: 'Earth cohort comparison', query: 'How do current readings compare with the Earth reference cohort?' },
  { label: 'HRV & heart rate', query: 'Summarize HRV and resting heart rate trends.' },
  { label: 'Sleep & circadian timing', query: 'Summarize sleep duration and circadian timing drift.' },
];

type DrawerTab = 'alerts' | 'report' | 'timeline';

function stripInlineMarkdown(s: string): string {
  return s.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();
}

export const StructuredCopilotBody: React.FC<{ text: string }> = ({ text }) => {
  const blocks = useMemo(() => {
    const rawLines = text.split('\n');
    const parsed: Array<
      | { kind: 'title'; text: string }
      | { kind: 'heading'; text: string }
      | { kind: 'bullet'; label?: string; body: string }
      | { kind: 'note'; text: string }
      | { kind: 'paragraph'; text: string }
    > = [];

    let firstNonEmptySeen = false;

    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i].trim();
      if (!line) continue;

      const cleaned = stripInlineMarkdown(line.replace(/^#{1,4}\s+/, ''));

      if (!firstNonEmptySeen) {
        firstNonEmptySeen = true;
        const isSingleTitle = !line.startsWith('-') && !line.startsWith('*') && cleaned.length <= 92;
        if (isSingleTitle) {
          parsed.push({ kind: 'title', text: cleaned });
          continue;
        }
      }

      if (/^(Note:|Reminder:|Scope:)/i.test(cleaned)) {
        parsed.push({ kind: 'note', text: cleaned });
        continue;
      }

      if (/^[-*•]\s+/.test(line)) {
        const itemText = stripInlineMarkdown(line.replace(/^[-*•]\s+/, ''));
        const colonIdx = itemText.indexOf(':');
        if (colonIdx > 0 && colonIdx <= 34 && !itemText.slice(0, colonIdx).includes('http')) {
          parsed.push({
            kind: 'bullet',
            label: itemText.slice(0, colonIdx).trim(),
            body: itemText.slice(colonIdx + 1).trim(),
          });
        } else {
          parsed.push({ kind: 'bullet', body: itemText });
        }
        continue;
      }

      const nextLine = rawLines[i + 1]?.trim() ?? '';
      const isSectionHeading =
        line.startsWith('#') ||
        (cleaned.length <= 48 &&
          !cleaned.endsWith('.') &&
          (nextLine.startsWith('-') || nextLine.startsWith('*') || nextLine === ''));

      if (isSectionHeading) {
        parsed.push({ kind: 'heading', text: cleaned.replace(/:$/, '') });
      } else {
        parsed.push({ kind: 'paragraph', text: cleaned });
      }
    }

    return parsed;
  }, [text]);

  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed font-sans text-slate-200">
      {blocks.map((block, idx) => {
        if (block.kind === 'title') {
          return (
            <div key={idx} className="text-[14.5px] font-semibold text-slate-100 pb-0.5">
              {block.text}
            </div>
          );
        }
        if (block.kind === 'heading') {
          return (
            <div
              key={idx}
              className="text-[11px] font-semibold uppercase tracking-wider text-sky-300/90 pt-2 first:pt-0"
            >
              {block.text}
            </div>
          );
        }
        if (block.kind === 'bullet') {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="mt-[7px] w-1 h-1 rounded-full bg-sky-400/75 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                {block.label ? (
                  <>
                    <span className="font-medium text-slate-100">{block.label}:</span>{' '}
                    <span className="text-slate-300">{block.body}</span>
                  </>
                ) : (
                  <span className="text-slate-300">{block.body}</span>
                )}
              </div>
            </div>
          );
        }
        if (block.kind === 'note') {
          return (
            <div
              key={idx}
              className="mt-2 pt-2 border-t border-slate-800/60 text-xs text-slate-400 leading-relaxed"
            >
              {block.text}
            </div>
          );
        }
        return (
          <p key={idx} className="text-slate-300 leading-relaxed">
            {block.text}
          </p>
        );
      })}
    </div>
  );
};

export interface OrbitalIntelligenceViewProps {
  profile: AstronautProfile;
  currentDay: number;
  baselines: Record<MetricId, SignalBaseline>;
  dailyList: DailyEvaluation[];
  earthCohort: EarthCohortConfig;
  earthStats: Record<MetricId, EarthMetricStats>;
  isOffline: boolean;
  alerts?: AlertRecord[];
  exercise?: ExerciseRecord[];
  inputMode?: InputMode;
  scenario?: ScenarioId;
  replaySelection?: ReplaySelectionContext;
  onSelectDay?: (day: number) => void;
  onNavigate?: (s: NavSection, opts?: { healthTab?: HealthTab; reportsTab?: ReportsAiTab }) => void;
  messages?: CopilotChatMessage[];
  onMessagesChange?: (
    updater: CopilotChatMessage[] | ((prev: CopilotChatMessage[]) => CopilotChatMessage[])
  ) => void;
}

export const OrbitalIntelligenceView: React.FC<OrbitalIntelligenceViewProps> = ({
  profile,
  currentDay,
  baselines,
  dailyList,
  earthCohort,
  earthStats,
  isOffline,
  alerts = [],
  exercise = [],
  inputMode = 'LIVE_SIMULATION',
  scenario = 'SIM',
  replaySelection,
  onSelectDay,
  onNavigate,
  messages: controlledMessages,
  onMessagesChange,
}) => {
  const ctx = useMemo(
    () =>
      buildAiAnalysisContext(profile, baselines, dailyList, currentDay, earthCohort, earthStats, {
        alerts,
        exercise,
        inputMode,
        scenario,
        replaySelection,
      }),
    [profile, baselines, dailyList, currentDay, earthCohort, earthStats, alerts, exercise, inputMode, scenario, replaySelection]
  );

  const [uncontrolledMessages, setUncontrolledMessages] = useState<CopilotChatMessage[]>([]);
  const isControlled = controlledMessages !== undefined && onMessagesChange !== undefined;
  const messages = isControlled ? controlledMessages : uncontrolledMessages;
  const setMessages = isControlled ? onMessagesChange : setUncontrolledMessages;

  const [activeReport, setActiveReport] = useState<MedicalOfficerReportPayload>(() =>
    buildMedicalOfficerReport(ctx)
  );
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [showMorePrompts, setShowMorePrompts] = useState(false);
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('alerts');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isControlled) {
      setUncontrolledMessages([]);
    }
    setActiveReport(buildMedicalOfficerReport(ctx));
    setExpandedEvidenceId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, inputMode, scenario]);

  useEffect(() => {
    setActiveReport(buildMedicalOfficerReport(ctx));
  }, [ctx]);

  useEffect(() => {
    if (scrollRef.current && messages.length > 1) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, loading]);

  const downloadTextReport = (report: MedicalOfficerReportPayload) => {
    const blob = new Blob([report.markdown], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeromed_cmo_report_${report.astronautId}_day${report.missionDay}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadJsonReport = (report: MedicalOfficerReportPayload) => {
    const blob = new Blob([JSON.stringify(report.json, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aeromed_cmo_report_${report.astronautId}_day${report.missionDay}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleResetChat = () => {
    setMessages([]);
    setExpandedEvidenceId(null);
  };

  const askQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    const userMsg: CopilotChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const nextHistory = [...messages, userMsg].map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const freshCtx = buildAiAnalysisContext(
      profile,
      baselines,
      dailyList,
      currentDay,
      earthCohort,
      earthStats,
      { alerts, exercise, inputMode, scenario, replaySelection }
    );
    const evidenceRows = buildEvidenceRowsFromContext(freshCtx);

    const isReportIntent =
      trimmed.toLowerCase().includes('report') ||
      trimmed.toLowerCase().includes('medical-officer') ||
      trimmed.toLowerCase().includes('handoff');

    if (isReportIntent) {
      const det = generateDeterministicResponse(trimmed, freshCtx);
      if (det.generatedReport) {
        setActiveReport(det.generatedReport);
        setDrawerTab('report');
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: det.answer,
          basis: det.basis,
          engineLabel: 'Notes Assistant · CMO Report Builder',
          evidenceRows: det.evidenceRows,
          report: det.generatedReport,
        },
      ]);
      setLoading(false);
      return;
    }

    if (isOffline) {
      const det = generateDeterministicResponse(trimmed, freshCtx);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: det.answer,
          basis: det.basis,
          engineLabel: 'Notes Assistant · Offline Mode',
          evidenceRows: det.evidenceRows,
        },
      ]);
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          context: freshCtx,
          history: nextHistory.slice(-6),
        }),
      });
      const data = await res.json();

      if (data.mode === 'gemini' && data.text) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.text,
            basis: `Days ${freshCtx.last7Days[0]?.day_id ?? 1}–${currentDay} · ${freshCtx.alerts.length} alert(s) · ${earthCohort.name}`,
            engineLabel: 'Notes Assistant · Grounded Gemini AI',
            evidenceRows,
          },
        ]);
      } else {
        const det = generateDeterministicResponse(trimmed, freshCtx);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: det.answer,
            basis: det.basis,
            engineLabel: 'Notes Assistant · Deterministic',
            evidenceRows: det.evidenceRows,
          },
        ]);
      }
    } catch {
      const det = generateDeterministicResponse(trimmed, freshCtx);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: det.answer,
          basis: det.basis,
          engineLabel: 'Notes Assistant · Offline Fallback',
          evidenceRows: det.evidenceRows,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const recentAlerts = ctx.alerts.slice(0, 8);
  const recentReplayEvents = ctx.replayContext.events.slice(-8).reverse();

  return (
    <HudStaggerGroup className="space-y-4">
      {/* Fixed Non-AI-Alerts Line + Compact Context Bar */}
      <HudStaggerItem>
        <div className="space-y-2">
          <div className="rounded-lg border border-sky-500/30 bg-sky-500/8 px-4 py-2 text-xs font-medium text-sky-100">
            Summaries only. Alerts come from fixed rules, never from AI.
          </div>
          <div className="oc-surface rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono tabular-nums text-slate-200">
              <span className="font-semibold text-slate-100">
                {profile.name} ({profile.callsign})
              </span>
              <span className="text-[11px] font-mono text-slate-400">
                {getCrewNumberLabel(profile.id)}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>Day {currentDay}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <TierIndicator tier={ctx.currentRisk.shown_tier} compact />
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-300">
                {ctx.currentRisk.scored_signal_count}/5 signals ({ctx.currentRisk.overall_confidence})
              </span>
            </div>

            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-mono">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{isOffline ? 'Offline Mode' : 'Notes Assistant'}</span>
              </span>
              <button
                type="button"
                onClick={handleResetChat}
                className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700/70 bg-[#080C15] text-slate-300 hover:text-white whitespace-nowrap shrink-0"
                title="Reset Notes Assistant conversation"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>
      </HudStaggerItem>

      {/* Clean Two-Column Copilot Stage & Tabbed Context Drawer */}
      <HudStaggerItem>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Conversation Stage (8 cols) */}
          <section className="lg:col-span-8 oc-surface rounded-lg flex flex-col overflow-hidden">
            {/* Compact Quick-Ask Bar */}
            <div className="px-3 md:px-4 py-2.5 border-b border-slate-800/70 bg-[#080C15]/60 space-y-2">
              <div className="oc-scroll-tabs flex flex-nowrap md:flex-wrap items-center gap-1.5 overflow-x-auto">
                {CORE_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => askQuestion(item.query)}
                    disabled={loading}
                    className="hud-btn-subtle px-2.5 py-1 rounded-md bg-[#0B101B] border border-slate-700/70 text-xs text-slate-200 hover:text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowMorePrompts((v) => !v)}
                  className="hud-btn-subtle inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-400 hover:text-slate-100 whitespace-nowrap"
                >
                  <span>{showMorePrompts ? 'Less' : 'More'}</span>
                  {showMorePrompts ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              {showMorePrompts && (
                <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-800/50">
                  {MORE_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setShowMorePrompts(false);
                        askQuestion(item.query);
                      }}
                      disabled={loading}
                      className="hud-btn-subtle px-2.5 py-1 rounded-md bg-[#080C15] border border-slate-800 text-[11px] text-slate-300 hover:text-white disabled:opacity-50 whitespace-nowrap"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Structured Message Stream */}
            <div
              ref={scrollRef}
              className="flex-1 p-4 space-y-3.5 overflow-y-auto min-h-[380px] max-h-[520px]"
            >
              {messages.length === 0 && !loading && (
                <div className="rounded-lg bg-[#080C15] border border-slate-800/80 p-5 text-xs text-slate-300 space-y-2">
                  <div className="flex items-center gap-2 font-mono text-[11px] text-sky-300">
                    <Cpu className="w-3.5 h-3.5 shrink-0" />
                    <span>Notes Assistant Ready</span>
                  </div>
                  <p className="text-slate-400 leading-relaxed">
                    Select a prompt above or ask a question about {profile.name} ({getCrewNumberLabel(profile.id)})&rsquo;s telemetry, alerts, baseline shifts, or Medical-Officer handoff reports. Weekly highlights are available in the <span className="text-slate-200 font-medium">7-Day Insights &amp; Audit</span> tab.
                  </p>
                </div>
              )}

              {messages.map((m) => {
                const isExpanded = expandedEvidenceId === m.id;
                return (
                  <div
                    key={m.id}
                    className={`rounded-lg p-4 ${
                      m.role === 'user'
                        ? 'bg-sky-400/10 border border-sky-400/25 ml-auto max-w-lg text-slate-100 text-[13.5px]'
                        : 'bg-[#080C15] border border-slate-800/80 mr-auto w-full text-slate-200'
                    }`}
                  >
                    {m.role === 'user' ? (
                      <div className="leading-relaxed">{m.text}</div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-sky-300 mb-2.5 pb-2 border-b border-slate-800/60">
                          <span className="inline-flex items-center gap-1.5">
                            <Cpu className="w-3.5 h-3.5 shrink-0" />
                            <span>{m.engineLabel || 'Notes Assistant'}</span>
                          </span>
                          {m.report && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => downloadTextReport(m.report!)}
                                className="hud-btn-subtle inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700/70 bg-[#0B101B] text-slate-200 font-sans text-[11px] whitespace-nowrap"
                              >
                                <Download className="w-3 h-3 text-sky-300" />
                                <span>Export .txt</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadJsonReport(m.report!)}
                                className="hud-btn-subtle inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700/70 bg-[#0B101B] text-slate-200 font-sans text-[11px] whitespace-nowrap"
                              >
                                <Download className="w-3 h-3 text-emerald-300" />
                                <span>JSON</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <StructuredCopilotBody text={m.text} />

                        {(m.basis || (m.evidenceRows && m.evidenceRows.length > 0)) && (
                          <div className="mt-3 pt-2.5 border-t border-slate-800/60 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                              <span className="font-mono">{m.basis}</span>
                              {m.evidenceRows && m.evidenceRows.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedEvidenceId(isExpanded ? null : m.id)}
                                  className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-medium whitespace-nowrap"
                                >
                                  <span>{isExpanded ? 'Hide evidence' : 'Inspect evidence'}</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>

                            {isExpanded && m.evidenceRows && (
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
                                    {m.evidenceRows.map((ev) => (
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
                      </>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div className="bg-[#080C15] border border-slate-800/80 rounded-lg p-3.5 max-w-sm text-xs font-mono text-sky-300">
                  Reviewing Days {Math.max(1, currentDay - 6)}–{currentDay} telemetry and alerts...
                </div>
              )}
            </div>

            {/* Docked Input + Quiet Non-Diagnostic Scope Note */}
            <div className="border-t border-slate-800/70 bg-[#080C15]/50 px-4 py-3 space-y-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  askQuestion(input);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about vitals, alerts, baseline shifts, or mission reports..."
                  className="flex-1 bg-[#0B101B] border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/50"
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  className="hud-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 disabled:opacity-50 text-sky-100 text-xs font-medium whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5 text-sky-300" />
                  <span>Ask</span>
                </button>
              </form>
              <p className="text-[11px] text-slate-500">
                Analytical trend support only — never diagnoses conditions or replaces Crew Medical Officer review.
              </p>
            </div>
          </section>

          {/* Organized Tabbed Side Drawer (4 cols) */}
          <div className="lg:col-span-4">
            <MobileAccordion
              title="Alerts, CMO Report & Timeline"
              badge={`${ctx.alerts.length} alerts`}
            >
              <aside className="oc-surface rounded-lg overflow-hidden">
            <div className="p-3 border-b border-slate-800/70 bg-[#080C15]/60">
              <JellySegmentedControl
                layoutId="copilot-drawer-tabs"
                ariaLabel="Notes Assistant context drawer tabs"
                size="xs"
                fullWidth
                value={drawerTab}
                onChange={(t) => setDrawerTab(t)}
                options={[
                  { id: 'alerts', label: `Alerts (${ctx.alerts.length})` },
                  { id: 'report', label: 'CMO Report' },
                  { id: 'timeline', label: 'Timeline' },
                ]}
              />
            </div>

            <div className="p-4">
              {drawerTab === 'alerts' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Recorded through Day {currentDay}</span>
                    <span className="font-mono tabular-nums">{ctx.alerts.length} total</span>
                  </div>

                  {recentAlerts.length === 0 ? (
                    <div className="rounded-md bg-[#080C15] border border-slate-800/70 p-4 text-xs text-slate-400">
                      No Watch, Act, or Escalate alerts recorded through Day {currentDay}.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {recentAlerts.map((a) => (
                        <div key={a.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-medium text-slate-200 truncate">
                              Day {a.day_id} · {a.rule_id} ({a.tier})
                            </div>
                            <div className="text-[11px] text-slate-400 line-clamp-2">{a.observed_change}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => askQuestion(`Why was the Day ${a.day_id} ${a.rule_id} alert generated?`)}
                            disabled={loading}
                            className="shrink-0 inline-flex items-center gap-0.5 text-[11px] text-sky-300 hover:text-sky-200 font-medium whitespace-nowrap pt-0.5"
                          >
                            <span>Explain</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'report' && (
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-medium text-slate-100">
                        Medical-Officer Handoff
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                        {activeReport.callsign} · Day {activeReport.missionDay}
                      </div>
                    </div>
                    <FileText className="w-4 h-4 text-sky-300 shrink-0" />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => downloadTextReport(activeReport)}
                      className="hud-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-sky-500/18 hover:bg-sky-500/28 border border-sky-400/40 text-xs font-medium text-sky-100 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-sky-300" />
                      <span>Export .txt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadJsonReport(activeReport)}
                      className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15] text-xs text-slate-200 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-300" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="hud-btn-subtle inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#080C15] text-xs text-slate-200 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5 text-slate-400" />
                      <span>Print</span>
                    </button>
                  </div>

                  <pre className="bg-[#080C15] border border-slate-800/80 rounded-md p-3 text-[11px] font-mono text-slate-300 whitespace-pre-wrap max-h-[380px] overflow-y-auto leading-relaxed">
                    {activeReport.markdown}
                  </pre>
                </div>
              )}

              {drawerTab === 'timeline' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-mono">
                      Window D{ctx.replayContext.startDay}–D{ctx.replayContext.endDay}
                    </span>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('replay')}
                        className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 whitespace-nowrap"
                      >
                        <span>Full Replay</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {recentReplayEvents.length === 0 ? (
                    <div className="rounded-md bg-[#080C15] border border-slate-800/70 p-4 text-xs text-slate-400">
                      No milestone events in this window.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {recentReplayEvents.map((ev) => (
                        <div key={ev.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs text-slate-200">
                              <span className="font-mono text-sky-300">D{ev.day_id}</span> · {ev.title}
                            </div>
                            <div className="text-[11px] text-slate-400 line-clamp-2 mt-0.5">{ev.detail}</div>
                          </div>
                          {onSelectDay && (
                            <button
                              type="button"
                              onClick={() => onSelectDay(ev.day_id)}
                              className="shrink-0 text-[11px] text-slate-400 hover:text-slate-100 font-mono whitespace-nowrap pt-0.5"
                              title={`Jump to Mission Day ${ev.day_id}`}
                            >
                              Go D{ev.day_id}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </aside>
            </MobileAccordion>
          </div>
        </div>
      </HudStaggerItem>
    </HudStaggerGroup>
  );
};
