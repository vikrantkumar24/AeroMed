<div align="center">

# 🛰️ AeroMed

**Longitudinal Astronaut Health Monitoring, Personal Baseline Analytics & Earth Reference Platform**

[![TypeScript](https://img.shields.io/badge/TypeScript-React%2019%20%2B%20Express-38bdf8?style=flat-square&logo=typescript&logoColor=white)](./package.json)
[![Vite](https://img.shields.io/badge/Vite-8.x-646cff?style=flat-square&logo=vite&logoColor=white)](./vite.config.ts)
[![Three.js](https://img.shields.io/badge/3D%20Twin-Three.js-0ea5e9?style=flat-square&logo=threedotjs&logoColor=white)](./src/three/AstronautTwinCanvas.tsx)
[![Tailwind CSS](https://img.shields.io/badge/Styling-Tailwind%20CSS%20v4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white)](./src/index.css)
[![Tests](https://img.shields.io/badge/Tests-Simulation%20%26%20Acceptance-10b981?style=flat-square)](#-testing--verification)

> **Non-Diagnostic Prototype Notice:** AeroMed is an analytical engineering prototype using synthetic and simulated datasets. It is **not** a certified medical device, never diagnoses disease, and all alert thresholds marked `PROPOSED` are unvalidated engineering proposals—not official NASA medical limits.

[Quick Start](#-quick-start) · [30-Second Interactive Tour](#-30-second-interactive-tour) · [How It Works](#-how-the-engine-works-in-plain-english) · [Feature Map](#-app-workspaces--views) · [API & Live Wearables](#-api-reference--live-wearable-ingestion) · [Project Structure](#-project-structure)

</div>

---

## ✨ What Is AeroMed? (The Short Version)

In spaceflight, **population averages fail individual astronauts**. A resting heart rate of 68 bpm might be completely normal for one crew member and a significant upward shift for someone whose personal baseline is 54 bpm.

**AeroMed** solves this by comparing each crew member **against their own frozen 14-day personal baseline**—using robust statistics (`Median` and `MAD`), strict sensor data-quality gates, and multi-signal persistence rules—while keeping terrestrial Earth cohorts strictly as **non-diagnostic context**.

### Core Design Guarantees
| Principle | How AeroMed Enforces It |
| :--- | :--- |
| **Personal Baseline First** | Days 1–14 build each astronaut's personal `Median` & `MAD` anchor before scoring begins on Day 15. |
| **No Zero-Fill Lies** | Missing, invalid, or `>48h` stale readings are **never** substituted with `0` or treated as "healthy." |
| **Fixed Rules Only for Alerts** | Every `Watch`, `Act`, and `Escalate` tier comes from deterministic rules (`R1`–`R7`, `E1`, `E4`, `BH_*`)—**never** from AI. |
| **Truthful Hardware Status** | Browser & server never fake a connected wearable; hardware stays `DISCONNECTED` until a signed payload arrives. |
| **Comms-Blackout Ready** | Offline mutations (check-ins, logs, acknowledgments) queue locally and deduplicate cleanly on `/api/sync`. |

---

## 🧭 30-Second Interactive Tour

Once the app is running, you can explore the full mission lifecycle in under a minute:

1. **Hit `Play demo` in the top bar** → Steps mission time from **Day 20 to Day 25** every 3 seconds, watching **Scenario A** unfold in real time (`Normal` → `Watch` → `Act` → `Escalate` + Crew-wide `R7` alert).
2. **Switch Scenario Presets** in the header or **Scenario Simulator** to test different physiological signatures:
   - `Scenario A` (**3-Day Illness**): Crew 1 escalates D22→D24; Crew 2 follows +2 days later, triggering the cross-crew **R7** banner.
   - `Scenario B` (**Slow Stress Drift**): Gradual autonomic drift from D15 without fever → fires **R6** (load/stress without fever sign) on D31.
   - `Scenario W` (**Mild Blip**): Brief perturbation on D21–22 that resolves cleanly—proves no false `Act`/`Escalate` alarms.
   - `Scenario C` (**Shared Illness**): Explicit multi-crew transmission demo triggering **R7** on Day 25.
   - `Scenario D` (**Steady Shift & Rebaseline**): Simulates a medical rebaseline mid-mission with a fresh 14-day collection window.
3. **Open `Digital Twin`** → Orbit a real-time **Three.js 3D Astronaut** (with automatic 2D SVG fallback if WebGL is unavailable) and click anatomical zones (Cardiovascular, Sleep/Circadian, Skin Temp, Musculoskeletal, Immune, Radiation) to inspect live signal states.
4. **Ask `Notes Assistant`** → Ask *"What changed this week?"* or *"Generate a CMO report"*. Works deterministically offline, or upgrades to **Gemini** when `GEMINI_API_KEY` is configured.
5. **Click `Emergency Escalation` (SOS)** → Triggers **Rule E4** and opens the **Escalation Packet Modal** with exportable Markdown/JSON telemetry for the Crew Medical Officer (CMO).

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** `20+` (or `22+`) and **npm** (or `bun`)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional)
Copy `.env.example` to `.env` if you want Gemini-powered summaries in **Notes Assistant** or a static device ingestion key:
```bash
cp .env.example .env
```
| Variable | Required? | Purpose |
| :--- | :---: | :--- |
| `GEMINI_API_KEY` | Optional | Enables Gemini (`gemini-4-hydrogen`) narrative summaries on `/api/ai/analyze`. Without it, AeroMed automatically uses its built-in **Deterministic Notes Assistant**. |
| `DEVICE_INGEST_API_KEY` | Optional | Static shared secret for `POST /api/telemetry/ingest` in addition to per-device tokens issued via `/api/devices/authorize-webhook`. |
| `APP_URL` | Optional | Hosted application URL for reference links. |

### 3. Run the Full-Stack App (Port `3000`)
```bash
npm run dev
```
This starts the Express telemetry/SSE backend (`server.ts`) with Vite middleware mounted on **`http://localhost:3000`**.

<details>
<summary><strong>📦 All Available NPM Scripts</strong></summary>

| Command | What It Does |
| :--- | :--- |
| `npm run dev` | Starts `server.ts` via `tsx` on port `3000` (API + SSE + Vite dev SPA). |
| `npm run build` | Builds the production Vite bundle into `dist/`. |
| `npm start` | Serves the production build and API via `node server.ts` (`NODE_ENV=production`). |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npm test` | Runs the simulation & acceptance test suite (`tests/simulation.test.ts`). |
| `npm run clean` | Removes `dist/` and `server.js`. |

</details>

---

## ⚙️ How the Engine Works (In Plain English)

AeroMed processes every reading through a strict **5-stage analytical pipeline**:

```
┌────────────────────────┐     ┌───────────────────────────┐     ┌─────────────────────────┐
│  1. INGESTION          │     │  2. QUALITY & STALE GATE  │     │  3. PERSONAL BASELINE   │
│  • Sim / CSV Scenarios │ ──▶ │  • Unit normalization     │ ──▶ │  • Days 1–14 anchor     │
│  • Authorized Wearable │     │  • >48h = Stale (no score)│     │  • Median & scaled MAD  │
│  • Manual Check-In     │     │  • Insufficient = excluded│     │  • ln(RMSSD) & Circular │
└────────────────────────┘     └───────────────────────────┘     └────────────┬────────────┘
                                                                              │
┌────────────────────────┐     ┌───────────────────────────┐                  ▼
│  5. UI, SSE & REPORTS  │     │  4. RULES & HYSTERESIS    │     ┌─────────────────────────┐
│  • Live SSE stream     │ ◀── │  • R1–R7, E1, E4, BH_*    │ ◀── │  Score C = directional  │
│  • 3D Twin & Replay    │     │  • 2-day hold to drop tier│     │  robust z-deviation     │
│  • Grounded AI Notes   │     │  • Min 3 signals for Act  │     │  vs. personal baseline  │
└────────────────────────┘     └───────────────────────────┘     └─────────────────────────┘
```

### Tracked Core Signals (`5` Wearable + `1` Activity Log)
| Signal | ID | Unit | Bad Direction | Special Math / Clinical Caveat |
| :--- | :--- | :--- | :--- | :--- |
| **Resting Heart Rate** | `resting_hr` | `bpm` | Up (`↑`) | Rest-window optical PPG / ECG mean. |
| **HRV (RMSSD)** | `hrv_rmssd` | `ms` | Down (`↓`) | Transformed via **`ln(RMSSD)`** before Median/MAD to normalize skew. |
| **Sleep Duration** | `sleep_duration` | `h` | Down (`↓`) | Main sleep episode; short sleep with high coverage is retained as valid evidence. |
| **Sleep Timing Drift** | `sleep_timing` | `min` | Up (`↑`) | **Circular residual**: `((actual - planned + 720) mod 1440) - 720`. Never averages raw clock times. |
| **Skin Temp (Peripheral)** | `skin_temp_dev` | `°C` | Up (`↑`) | **Explicit Caveat**: Peripheral wrist skin temp ≠ core body temperature. |
| **Exercise / Activity** | `activity` | `min` | — | Logged for wear-hours & countermeasure adherence; not scored in the 5-signal tier engine. |

<details>
<summary><strong>🔍 Interactive Deep-Dive: Baseline Formation, Scoring & Alert Rules (R1–R7, E1, E4, BH)</strong></summary>

#### 1. Baseline Requirements (Days 1–14)
A personal baseline only locks (`READY` / `frozen: true`) when **all** of the following pass:
- **Minimum eligible days**: `≥ 7` of `14` days
- **Distribution check**: `≥ 3` eligible days in Week 1 (D1–7) **and** `≥ 3` eligible days in Week 2 (D8–14)
- **Gap limit**: No consecutive missing run `> 4` days
- **Robust scale**: `MAD_scaled = MAD / 0.6745` (falls back safely if scale is unavailable)

#### 2. Fixed Detection Rules (`src/engine/config.ts` & `src/engine/detection.ts`)
| Rule | Tier | Trigger Condition | Streak Required | Meaning |
| :--- | :--- | :--- | :---: | :--- |
| **`R1`** | `Watch` | Any single scored signal `C ≥ 3.0` | `3 days` | Unusual reading for you |
| **`R1b`** | `Watch` | `≥ 2` scored signals `C ≥ 2.0` | `2 days` | Several readings off your normal |
| **`R2`** | `Act` | `HR ≥ 1.5`, `HRV ≥ 1.5`, `Skin Temp ≥ 1.5` | `2 days` | Pattern consistent with illness onset |
| **`R4`** | `Act` | `Sleep Duration ≥ 1.5` + `HRV ≥ 1.5` | `3 days` | Sleep debt with reduced recovery |
| **`R5`** | `Watch` | `Sleep Timing ≥ 2.0` | `3 days` | Sleep schedule drifting |
| **`R5b`** | `Act` | `Sleep Timing ≥ 2.0` + `Sleep Duration ≥ 1.5` | `3 days` | Circadian misalignment likely |
| **`R6`** | `Act` | `HR ≥ 2.0`, `HRV ≥ 2.0`, `Skin Temp < 1.0` | `3 days` | Load/stress pattern without fever sign |
| **`E1`** | `Escalate` | Sustained `Act` tier | `2 days` | Still in Act after 2 days → contact CMO |
| **`E4`** | `Escalate` | Manual Emergency Red Flag (`SOS`) | Instant | Immediate CMO escalation |
| **`R7`** | `Act` (Crew) | `≥ 2` crew members enter `R2` within `3 days` | — | Possible shared illness in the crew |
| **`BH_*`** | `Watch`/`Act`/`Escalate` | 3-question check-in (Mood, Social, Safety item) | `3d`/`5d`/`7d` (or instant Safety `Yes`) | Behavioral health drift (`PROPOSED`, HRP Gap BMed2) |

#### 3. Hysteresis (Anti-Flapping)
To prevent noisy day-to-day flickering, lowering a tier (`Escalate` → `Act` → `Watch` → `None`) requires **`2` consecutive lower-risk days** (`hysteresisDropDays: 2`).

</details>

---

## 🖥️ App Workspaces & Views

Navigate using the collapsible **Flight Surgeon Console** sidebar (`Crew Overview`, `Wellness Check-In`, `Astronaut Detail`) and the **`More`** drawer:

| Section | What You Can Do There |
| :--- | :--- |
| **Crew Overview** | Fleet-wide readiness status across all 4 astronauts (`CDR-01` Vance, `FE-02` Chen, `MS-03` Patel, `FE-04` Lindqvist), active `R7` crew banners, and quick telemetry cards. |
| **Wellness Check-In** | Daily 3-question behavioral check-in (Mood `1–5`, Voluntary 10+ min conversations, Safety flag), plus manual Exercise, Bone/Musculoskeletal discomfort, and Immune symptom logs. |
| **Astronaut Detail** | Deep charts across Cardiovascular, Sleep & Circadian, Peripheral Skin Temp, Activity, Wellbeing, Bone/Immune, and Radiation—with distribution & sleep timeline charts. |
| **Digital Twin** | Interactive **3D Three.js Astronaut** (rotatable, camera focus presets, anatomical hotspots) + 2D schematic fallback and live category drill-downs. |
| **Mission Replay** | Chronological scrubber across Days `1–45` to inspect exact baseline lock day, rule streak formation, alerts, and recovery transitions. |
| **Scenario Simulator** | Stress-test `Scenario A/B/W/C/D`, inject sensor faults, step day-by-day, or trigger a mid-mission medical **rebaseline**. |
| **Earth Reference Lab** | Compare an astronaut's personal baseline against synthetic terrestrial cohorts (Endurance Active, Moderate Active, Shift/Irregular) with strict comparability checks. |
| **Radiation** | Approximate cumulative space radiation dosimetry across **Transit** (`1.84 mSv/day`) and **Deep-space habitat** (`0.64 mSv/day`) in Earth days—contextual only, never triggers alerts. |
| **Notes Assistant** | Grounded Q&A over live telemetry, multi-signal correlations, and replay context. Also accessible anywhere via the floating **Crew Assistant FAB**. |
| **Reports & Alert Log** | Acknowledge/review alerts as CMO, browse check-in history, and export **Medical Officer Reports** (Markdown / JSON / Print). |
| **Mission Setup** | Toggle `LIVE_SIMULATION` vs. `DEVICE_INTEGRATION`, authorize webhook API keys for wearables, simulate offline **Comms Blackout**, flush sync queue, and switch Role (`CREW_MEMBER`, `CREW_MEDICAL_OFFICER`, `MISSION_RESEARCHER`). |

---

## 👩‍🚀 Simulated Crew Roster (`ATE-04` · Artemis Transit Endurance-IV)

| ID | Callsign | Crew Member | Role | Planned Sleep (UTC) | Pre-Mission Summary (HR / HRV / Sleep / Skin) |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `crew1` | `CDR-01` | **Cmdr. Elena Vance** | Mission Commander · Orbital Systems | `22:30` (`7.5h`) | `59.2 bpm` · `57.4 ms` · `6.96 h` · `33.8 °C` |
| `crew2` | `FE-02` | **Dr. Marcus Chen** | Flight Engineer & Bio-Payload Lead | `22:30` (`7.5h`) | `62.5 bpm` · `51.9 ms` · `6.60 h` · `33.6 °C` |
| `crew3` | `MS-03` | **Spec. Aria Patel** | Mission Specialist · Robotics | `23:00` (`7.5h`) | `71.6 bpm` · `49.4 ms` · `6.64 h` · `34.0 °C` |
| `crew4` | `FE-04` | **Lt. Jonas Lindqvist** | Flight Engineer · ECLSS | `22:00` (`7.0h`) | `62.7 bpm` · `54.6 ms` · `6.21 h` · `33.7 °C` |

---

## 🔌 API Reference & Live Wearable Ingestion

The Express backend (`server.ts`) persists state to `.data/orbital_care_store.json`, streams real-time events over **Server-Sent Events (SSE)**, and enforces single-crew isolation when `x-aeromed-role: CREW_MEMBER` is active.

<details>
<summary><strong>📡 Endpoints & Live Wearable Push Example (click to expand)</strong></summary>

### Endpoints
| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/health` | Service health, Gemini configuration status, active SSE clients, stored counts. |
| `GET /api/telemetry/stream` | Real-time SSE stream (`connected`, `telemetry:ingested`, `telemetry:reset`, `sync:completed`, `device:status`). |
| `GET /api/telemetry/state` | Returns persisted telemetry, activity logs, recent comparisons, domain records, and adapter states. |
| `POST /api/telemetry/ingest` | Validates units/bounds/timestamps, deduplicates, runs baseline comparison, and broadcasts SSE updates. |
| `POST /api/telemetry/reset` | Clears simulated or all telemetry/comparisons (`mode: 'SIMULATED_DATA' | 'ALL'`). |
| `POST /api/devices/authorize-webhook` | Issues a scoped device token (`oc_dev_...`) and puts the adapter in `AWAITING_DEVICE_PUSH`. |
| `POST /api/devices/disconnect` | Revokes device session(s) and resets hardware status to `DISCONNECTED`. |
| `POST /api/sync` | Idempotently syncs offline mutations (`JOURNAL`, `EXERCISE`, `BONE`, `IMMUNE`, `RADIATION`, `RED_FLAG`, `ALERT_ACK`, `REBASELINE`). |
| `POST /api/ai/analyze` | Grounded Gemini summary (with automatic deterministic fallback if no API key or timeout). |

### Test Real-Sensor Ingestion via `curl`
1. Issue a device token:
```bash
curl -X POST http://localhost:3000/api/devices/authorize-webhook \
  -H "Content-Type: application/json" \
  -d '{"provider_id":"authorized-webhook","device_id":"oura_ring_01"}'
```
2. Push a real sensor reading using the returned `apiKey`:
```bash
curl -X POST http://localhost:3000/api/telemetry/ingest \
  -H "Content-Type: application/json" \
  -H "X-Device-Api-Key: YOUR_ISSUED_API_KEY" \
  -d '{
    "items": [
      {
        "astronaut_id": "crew1",
        "day_id": 21,
        "metric_id": "resting_hr",
        "raw_value": 69.5,
        "unit": "bpm",
        "timestamp": "'"$(date -u +"%Y-%m-%dT%H:%M:%SZ")"'",
        "device_id": "oura_ring_01",
        "source_mode": "REAL_SENSOR",
        "input_mode": "DEVICE_INTEGRATION"
      }
    ]
  }'
```
Supported adapters in `src/engine/sensorAdapter.ts`: `authorized-webhook`, `apple-healthkit`, `garmin-health-api`, `oura-cloud-v2`, and `ble-hr-gatt` (Web Bluetooth).

</details>

---

## 🧪 Testing & Verification

Run the built-in Node test suite covering acceptance tests (`AT-1A` through `AT-8`), backfill deduplication, unit normalization, stale/invalid rejection (no zero-fill), source-mode isolation, replay extraction, Earth reference stats, and 3D twin snapshot building:

```bash
npm test
```

Run TypeScript static checks and production build:
```bash
npm run lint && npm run build
```

---

## 📁 Project Structure

<details>
<summary><strong>🗂️ Explore Repository Map (click to expand)</strong></summary>

```text
├── server.ts                          # Express API, SSE stream, JSON store (.data/), Gemini proxy
├── public/assets/aistudio/            # Reference specs, UI architecture & demo CSV dataset
├── tests/simulation.test.ts           # End-to-end simulation & acceptance test suite
└── src/
    ├── App.tsx                        # Main state orchestrator, SSE listener, offline sync queue
    ├── types/aeromed.ts               # Core TypeScript domain & telemetry contracts
    ├── engine/
    │   ├── config.ts                  # Protocol thresholds, crew profiles, NASA-STD-3001 audit log
    │   ├── csvLoader.ts               # Demo CSV parser, scenario datasets & fault injection
    │   ├── quality.ts                 # Sensor quality confidence & suppression rules
    │   ├── detection.ts               # 14-day Median/MAD baselines, R1–R7/E1/E4 rules & hysteresis
    │   ├── behavioralAndRadiation.ts  # 3-question behavioral rules & deep-space radiation log
    │   ├── pipeline.ts                # Unit normalization, validation, deduplication & comparison
    │   ├── simulationController.ts    # Day backfill, source-mode isolation & queue cleanup
    │   ├── sensorAdapter.ts           # Wearable adapter registry & Web Bluetooth probe
    │   ├── earthReference.ts          # Synthetic terrestrial cohorts & comparability checks
    │   ├── patternCorrelator.ts       # Multi-signal pattern synthesis
    │   ├── replayEngine.ts            # Chronological event extraction for Mission Replay
    │   └── deterministicAi.ts         # Grounded AI context builder & offline Notes Assistant
    ├── three/
    │   ├── AstronautTwinCanvas.tsx    # Interactive Three.js 3D astronaut digital twin
    │   ├── CrewAstronautCardCanvas.tsx# Crew overview 3D mini-avatar cards
    │   ├── TwinSchematic2D.tsx        # Accessible 2D SVG anatomical fallback
    │   ├── twinModel.ts               # Signal-to-anatomy mapping & telemetry snapshots
    │   ├── astronautGeometry.ts       # Procedural 3D suit & visor geometry
    │   ├── humanoidGeometry.ts        # Procedural 3D anatomical proportions
    │   └── proceduralTextures.ts      # Canvas-generated normal/surface textures
    ├── components/
    │   ├── TopBar.tsx                 # Collapsible sidebar, mobile drawer, demo & SOS controls
    │   ├── LiveSyncStrip.tsx          # Real-time transport, sync & freshness strip
    │   ├── EscalationPacketModal.tsx  # Rule E4 emergency SOS & exportable CMO escalation packet
    │   ├── CrewAssistantFab.tsx       # Floating quick-access Notes Assistant drawer
    │   ├── MultiSignalPanel.tsx       # Cross-signal alignment breakdown
    │   ├── TwinCategoryDrilldown.tsx  # Interactive anatomical category inspector
    │   ├── StatusHelpers.tsx          # Tier, quality & source-mode indicators
    │   ├── HudMotion.tsx              # Motion transitions & orbital loaders
    │   └── charts/                    # TelemetryChart, DistributionChart, SleepTimelineChart
    └── views/
        ├── MissionOverviewView.tsx    # Crew Overview dashboard
        ├── HealthSectionView.tsx      # Astronaut Detail wrapper
        ├── HealthMonitoringView.tsx   # Core vitals, sleep, temp & activity charts
        ├── ClinicalDomainViews.tsx    # Wellbeing & Radiation dosimetry views
        ├── DigitalTwinView.tsx        # 3D Digital Twin & anatomical inspection workspace
        ├── MissionReplayView.tsx      # Mission timeline scrubber (Days 1–45)
        ├── MissionSimulatorView.tsx   # Scenario simulator & fault injector
        ├── EarthReferenceLabView.tsx  # Personal baseline vs. Earth reference comparison
        ├── OrbitalIntelligenceView.tsx# Notes Assistant & multi-signal patterns
        ├── ReportsAndAiSectionView.tsx# Reports & Intelligence workspaces
        ├── ReportsAndSettingsViews.tsx# CMO reports & Mission Setup (adapters, roles, sync)
        ├── AlertsAndJournalViews.tsx  # Alert review log & Wellness Check-In forms
        └── SystemModulesViews.tsx     # Threshold audit & system architecture inspector
```

</details>

---

## 🤖 Super Intelligence (SI) Transparency & Disclosure

In accordance with NASA Space Apps Challenge guidelines:
- **In-App SI Feature:** AeroMed's **Notes Assistant** (`/api/ai/analyze`) optionally uses the Gemini API (`@google/genai`) to generate plain-language summaries strictly grounded in the active telemetry JSON context, falling back to a deterministic onboard summarizer when offline or unconfigured. **All alert tiers (`Watch`, `Act`, `Escalate`) and baseline calculations are 100% deterministic—never generated by SI/AI.**
- **Development Assistance:** SI coding and writing assistants were used during development for scaffolding, TypeScript debugging, and documentation drafting, while all physiological scoring algorithms, safety guardrails, and synthetic scenario datasets were reviewed and verified via automated tests (`npm test`).

---

<div align="center">
<sub>Built with React 19, TypeScript, Express, Tailwind CSS v4, and Three.js · Analytical Spaceflight Telemetry Prototype</sub>
</div>
