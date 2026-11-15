import React from 'react';
import type { DailyEvaluation } from '../../types/aeromed';

interface SleepTimelineChartProps {
  daily: DailyEvaluation[];
  plannedStartUtc: string;
  plannedHours: number;
  dayCycleMinutes: number;
}

function parseHHMMToMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 22) * 60 + (m || 30);
}

function formatOffsetHour(minFrom18: number): string {
  const totalMin = (18 * 60 + minFrom18) % 1440;
  const h = Math.floor(totalMin / 60);
  const m = Math.round(totalMin % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export const SleepTimelineChart: React.FC<SleepTimelineChartProps> = ({
  daily,
  plannedStartUtc,
  plannedHours,
  dayCycleMinutes,
}) => {
  const slice = daily.slice(-14);
  const plannedStart = parseHHMMToMin(plannedStartUtc);
  const windowStartMin = 18 * 60;
  const windowSpanMin = 18 * 60;

  const toRel = (absMin: number) => {
    let rel = absMin - windowStartMin;
    if (rel < 0) rel += dayCycleMinutes;
    return rel;
  };

  const plannedRelStart = toRel(plannedStart);
  const plannedRelEnd = plannedRelStart + plannedHours * 60;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>Nocturnal Sleep Window (Last {slice.length} Days)</span>
        <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-2.5 border border-dashed border-emerald-400/70 bg-emerald-500/10 inline-block rounded-[2px]" />
            <span>Planned {plannedStartUtc} UTC ({plannedHours.toFixed(1)}h)</span>
          </span>
          <span className="text-slate-500">Cycle {dayCycleMinutes} min</span>
        </div>
      </div>

      <div className="bg-[#090D16] border border-slate-800/80 rounded-lg p-3.5 overflow-x-auto">
        <div className="min-w-[540px]">
          {/* Time Ruler */}
          <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-500 pl-14 pb-2 border-b border-slate-800/70">
            <span>18:00</span>
            <span>21:00</span>
            <span>00:00</span>
            <span>03:00</span>
            <span>06:00</span>
            <span>09:00</span>
            <span>12:00 UTC</span>
          </div>

          <div className="relative space-y-1.5 pt-2.5">
            {slice.map((d) => {
              const dur = d.signals.sleep_duration.raw_value;
              const drift = d.signals.sleep_timing.raw_value;
              const valid =
                dur !== null &&
                drift !== null &&
                d.signals.sleep_duration.quality.eligible &&
                d.signals.sleep_timing.quality.eligible;

              const actualRelStart = valid ? plannedRelStart + (drift as number) : 0;
              const actualWidthPct = valid ? Math.min(95, ((dur as number) * 60 / windowSpanMin) * 100) : 0;
              const actualLeftPct = valid
                ? Math.max(0, Math.min(90, (actualRelStart / windowSpanMin) * 100))
                : 0;

              const plannedLeftPct = (plannedRelStart / windowSpanMin) * 100;
              const plannedWidthPct = ((plannedRelEnd - plannedRelStart) / windowSpanMin) * 100;

              const barColor =
                d.shown_tier === 'Escalate'
                  ? 'bg-red-500/25 border-red-400/80 text-red-100'
                  : d.shown_tier === 'Act'
                  ? 'bg-orange-500/25 border-orange-400/80 text-orange-100'
                  : d.shown_tier === 'Watch'
                  ? 'bg-amber-500/25 border-amber-400/80 text-amber-100'
                  : 'bg-cyan-500/20 border-cyan-400/70 text-cyan-100';

              return (
                <div key={d.day_id} className="flex items-center gap-2 h-5">
                  <span className="w-12 text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    D{d.day_id}
                  </span>
                  <div className="relative flex-1 h-4 bg-slate-900/70 rounded overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 border border-dashed border-emerald-500/45 bg-emerald-500/5"
                      style={{ left: `${plannedLeftPct}%`, width: `${plannedWidthPct}%` }}
                    />
                    {valid ? (
                      <div
                        className={`absolute top-0 bottom-0 rounded-sm border ${barColor} flex items-center px-1.5 text-[10px] font-mono tabular-nums font-medium whitespace-nowrap overflow-hidden`}
                        style={{ left: `${actualLeftPct}%`, width: `${actualWidthPct}%` }}
                        title={`Day ${d.day_id}: onset ~${formatOffsetHour(actualRelStart)} UTC · ${dur?.toFixed(2)}h · drift ${(drift ?? 0) >= 0 ? '+' : ''}${drift?.toFixed(1)} min`}
                      >
                        {dur?.toFixed(1)}h ({(drift ?? 0) >= 0 ? '+' : ''}{drift?.toFixed(0)}m)
                      </div>
                    ) : (
                      <span className="text-[11px] font-mono text-slate-500 px-2 leading-4">
                        Missing sleep telemetry
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
