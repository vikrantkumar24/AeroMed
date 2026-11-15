import React, { useState } from 'react';
import {
  TWIN_CATEGORIES,
  TWIN_METRIC_ORDER,
  type TwinCategoryId,
  type TwinFocusView,
  type TwinMetricKey,
  type TwinTelemetrySnapshot,
} from './twinModel';

interface TwinSchematic2DProps {
  snapshot: TwinTelemetrySnapshot;
  selectedMetric: TwinMetricKey;
  focusView: TwinFocusView;
  activeCategory?: TwinCategoryId | null;
  hotspotMode?: 'metrics' | 'categories';
  simpleMode: boolean;
  onSelectMetric: (metric: TwinMetricKey) => void;
  onSelectCategory?: (category: TwinCategoryId) => void;
  fallbackReason?: string | null;
}

const NODE_COORDS: Record<TwinMetricKey, { cx: number; cy: number }> = {
  sleep_duration: { cx: 186, cy: 56 },
  sleep_timing: { cx: 134, cy: 56 },
  resting_hr: { cx: 174, cy: 134 },
  hrv_rmssd: { cx: 146, cy: 148 },
  activity: { cx: 168, cy: 212 },
  skin_temp_dev: { cx: 90, cy: 204 },
};

const CATEGORY_COORDS: Record<TwinCategoryId, { cx: number; cy: number; label: string; align: 'left' | 'right' }> = {
  sleep: { cx: 160, cy: 54, label: 'Sleep & Circadian', align: 'left' },
  cardiovascular: { cx: 168, cy: 136, label: 'Cardiovascular', align: 'right' },
  immune: { cx: 96, cy: 196, label: 'Immune / Illness', align: 'left' },
  bone: { cx: 184, cy: 266, label: 'Bone & Musculoskeletal', align: 'right' },
};

export const TwinSchematic2D: React.FC<TwinSchematic2DProps> = ({
  snapshot,
  selectedMetric,
  focusView,
  activeCategory = null,
  hotspotMode = 'metrics',
  simpleMode,
  onSelectMetric,
  onSelectCategory,
  fallbackReason,
}) => {
  const [tilt, setTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (simpleMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({ x: nx * 5, y: ny * 5 });
  };

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={() => setTilt({ x: 0, y: 0 })}
      className={`relative w-full h-full oc-grid-field flex flex-col items-center justify-center overflow-hidden ${
        simpleMode ? 'min-h-0 p-2' : 'min-h-[440px] p-6'
      }`}
    >
      {fallbackReason && (
        <div
          className={`rounded bg-[#090e19] border border-slate-700/80 font-mono text-slate-400 text-center max-w-full truncate ${
            simpleMode ? 'mb-1 px-2 py-0.5 text-[10px]' : 'mb-3 px-3 py-1.5 text-[11px]'
          }`}
        >
          2D Schematic Active · {fallbackReason}
        </div>
      )}

      <div
        className={`transition-transform duration-200 ease-out flex items-center justify-center ${
          simpleMode ? 'w-full flex-1 min-h-0' : 'w-full max-w-[330px]'
        }`}
        style={{
          transform: `translate3d(${tilt.x}px, ${tilt.y}px, 0)`,
        }}
      >
        <svg
          viewBox="0 0 320 390"
          className={simpleMode ? 'h-full max-h-[210px] w-auto' : 'w-full h-auto'}
          role="img"
          aria-label="Astronaut wearable telemetry schematic (2D view)"
        >
          {/* Calibration rings */}
          <circle
            cx="160"
            cy="190"
            r="138"
            fill="none"
            stroke="rgba(148,163,184,0.12)"
            strokeDasharray="3 5"
          />
          <circle cx="160" cy="190" r="96" fill="none" stroke="rgba(125,211,252,0.14)" />
          <line x1="18" y1="190" x2="302" y2="190" stroke="rgba(148,163,184,0.08)" />
          <line x1="160" y1="16" x2="160" y2="372" stroke="rgba(148,163,184,0.08)" />

          {/* Technical Astronaut Silhouette */}
          <g
            fill="rgba(15, 23, 42, 0.78)"
            stroke="rgba(148, 163, 184, 0.44)"
            strokeWidth="1.5"
            strokeLinejoin="round"
          >
            <circle cx="160" cy="60" r="28" />
            <rect
              x="142"
              y="50"
              width="36"
              height="17"
              rx="8"
              fill="rgba(56, 189, 248, 0.14)"
              stroke="rgba(125, 211, 252, 0.45)"
            />
            <rect x="144" y="88" width="32" height="10" rx="3" />
            <path d="M114 106 C114 98 206 98 206 106 L212 198 C212 208 202 214 192 214 L128 214 C118 214 108 208 108 198 Z" />
            <path d="M112 108 L86 176 L80 226 L98 230 L106 182 L116 140" />
            <path d="M208 108 L234 176 L240 226 L222 230 L214 182 L204 140" />
            <path d="M126 214 L120 344 L145 344 L154 244 L166 244 L175 344 L200 344 L194 214 Z" />
          </g>

          {/* Subtle Anatomical Orientation Guides for Active Category */}
          {activeCategory === 'cardiovascular' && (
            <g stroke="rgba(56, 189, 248, 0.65)" strokeWidth="1.6" fill="none">
              <circle cx="166" cy="136" r="10" fill="rgba(56, 189, 248, 0.25)" />
              <path d="M166 136 Q160 112 160 94" />
              <path d="M166 136 Q128 134 94 202" />
              <path d="M166 136 Q196 134 226 202" />
            </g>
          )}
          {activeCategory === 'sleep' && (
            <circle cx="160" cy="60" r="36" fill="none" stroke="rgba(129, 140, 248, 0.72)" strokeWidth="1.6" strokeDasharray="4 3" />
          )}
          {activeCategory === 'bone' && (
            <g stroke="rgba(52, 211, 153, 0.72)" strokeWidth="2" fill="none">
              <line x1="160" y1="106" x2="160" y2="210" />
              <line x1="138" y1="214" x2="132" y2="336" />
              <line x1="182" y1="214" x2="188" y2="336" />
            </g>
          )}
          {activeCategory === 'immune' && (
            <g stroke="rgba(251, 191, 36, 0.72)" strokeWidth="1.5" fill="none">
              <ellipse cx="160" cy="148" rx="46" ry="34" strokeDasharray="3 3" />
              <circle cx="90" cy="204" r="12" />
            </g>
          )}

          {/* 4 Category Hotspots or 6 Biometric Indicators */}
          {!simpleMode && hotspotMode === 'categories' &&
            TWIN_CATEGORIES.map((cat) => {
              const pt = CATEGORY_COORDS[cat.id];
              const active = activeCategory === cat.id;
              const stroke = active ? '#7DD3FC' : '#38BDF8';
              const lx = pt.align === 'left' ? pt.cx - 46 : pt.cx + 46;
              return (
                <g
                  key={cat.id}
                  onClick={() => onSelectCategory?.(cat.id)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${cat.label} drill-down`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectCategory?.(cat.id);
                    }
                  }}
                >
                  <line x1={pt.cx} y1={pt.cy} x2={lx} y2={pt.cy} stroke={stroke} strokeWidth="1" strokeDasharray="3 2" />
                  <circle cx={pt.cx} cy={pt.cy} r={active ? 13 : 9} fill="rgba(11,16,27,0.85)" stroke={stroke} strokeWidth={active ? 2 : 1.2} />
                  <circle cx={pt.cx} cy={pt.cy} r={4} fill={stroke} />
                  <text
                    x={lx + (pt.align === 'left' ? -4 : 4)}
                    y={pt.cy + 3}
                    textAnchor={pt.align === 'left' ? 'end' : 'start'}
                    fill="#E2E8F0"
                    fontSize="9"
                    fontFamily="sans-serif"
                  >
                    {cat.shortLabel}
                  </text>
                </g>
              );
            })}

          {!simpleMode && hotspotMode === 'metrics' &&
            TWIN_METRIC_ORDER.map((id) => {
              const info = snapshot.indicators[id];
              const pt = NODE_COORDS[id];
              const active = selectedMetric === id;
              const inFocus = focusView === 'overall' || info.viewGroup === focusView;
              const stroke =
                info.status === 'elevated'
                  ? '#F87171'
                  : info.status === 'watch'
                  ? '#FBBF24'
                  : info.status === 'missing'
                  ? '#64748B'
                  : active
                  ? '#7DD3FC'
                  : '#38BDF8';

              return (
                <g
                  key={id}
                  onClick={() => onSelectMetric(id)}
                  className="cursor-pointer"
                  opacity={inFocus || active ? 1 : 0.35}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect ${info.label}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectMetric(id);
                    }
                  }}
                >
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={active ? 14 : 10}
                    fill={active ? 'rgba(56, 189, 248, 0.16)' : 'rgba(11, 16, 27, 0.78)'}
                    stroke={stroke}
                    strokeWidth={active ? 1.8 : 1.1}
                  />
                  <circle cx={pt.cx} cy={pt.cy} r={4} fill={stroke} />
                </g>
              );
            })}
        </svg>
      </div>
    </div>
  );
};
