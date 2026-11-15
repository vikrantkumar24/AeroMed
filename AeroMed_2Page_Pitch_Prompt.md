# AeroMed — Humanized 2-Page Presentation Guide & Prompt

This guide gives you:
1. **Ready-to-use `.pptx` deck**: Already generated at `AeroMed_2Page_Deck.pptx` in the project root.
2. **Copy-paste AI Prompt**: To generate or restyle a humanized 2-slide presentation in PowerPoint Copilot, Gamma, Google Slides (Gemini), Canva, or Claude.
3. **How to Create & Customize It**: Fast steps to polish with live screenshots before presenting.

---

## 1. Copy-Paste Prompt (For Any AI Slide Generator)

> **Prompt:**
> Create a strictly **2-slide (16:9)** executive pitch presentation for **AeroMed — Mission Health Command**, an astronaut physiological monitoring & Earth comparison platform.
>
> **Tone & Style ("Humanized, Not Robotic"):**
> - Speak like a mission engineer caring for real human crew members—clear, warm, grounded, zero buzzword fluff ("synergy", "revolutionary AI paradigm").
> - Dark aerospace theme matching the product: deep space navy `#060911`, dark slate panels `#0B111E`, orbital cyan accents `#38BDF8`, emerald nominal `#34D399`, amber watch `#FBBF24`.
> - Crisp scannable cards with short, concrete phrases (no dense paragraphs).
> - Include honest engineering/medical boundaries—explicitly state it is a **non-diagnostic monitoring prototype**, never a clinical diagnosis engine.
>
> **Slide 1 — The Human Problem & Crew Solution ("Every Astronaut Has a Different Normal")**
> - **Subhead**: On deep-space Mars transits (`24h 39m` Sols, up to `48h` comms delays), fixed Earth cutoffs create false alarms or miss gradual fatigue. AeroMed compares every crew member only against their own **14-day flight baseline**.
> - **3 Key Story Pillars (Left):**
>   1. **Learn Personal Normal**: Locks a 14-day personal baseline across 5 signals (`Resting HR`, `HRV ln(RMSSD)`, `Sleep Duration`, `Sleep Timing`, `Peripheral Skin Temp`) before automated alerts start.
>   2. **Filter Noise, Catch Trends**: Requires multi-day persistence (`R1–R7`, `E1`, `BH` rules) and pauses automatically if fewer than `3/5` signals pass quality checks—never panicking from one noisy night.
>   3. **Human-First 3D Command**: Shows all 4 crew members simultaneously (`Cmdr. Elena Vance CDR-01`, `Dr. Marcus Chen FE-02`, `Spec. Aria Patel MS-03`, `Lt. Jonas Lindqvist FE-04`) with interactive 3D anatomy, inline plain-English tooltips, and progressive disclosure.
> - **Right Callouts**:
>   - Crew Baseline Contrast (showing real pre-mission differences: `59.2 bpm` vs `71.6 bpm`).
>   - Actionable Response Ladder: `Nominal` -> `Watch` (Observe) -> `Act` (Countermeasure) -> `Escalate` (CMO / Ground Packet + Instant `E4` Red Flag).
>
> **Slide 2 — Architecture, Scientific Honesty & Real-World Impact ("Engineered for Space Reality—and Scientific Honesty")**
> - **Top 4 KPI Badges**: `14 Audited Rules` | `5 Core + Temp Quality Gate` | `24h 39m Mars Sol Math` | `11 / 11 Tests Passing`
> - **Left Column — End-to-End Mission Workflow**:
>   - **Strict Data Quality Gate**: Rejects empty/corrupt strings (no zero-filling or fake interpolation).
>   - **Full Crew Health Context**: Radiation Dosimetry (`MSL RAD 1.84 / 0.64 mSv/d` vs `600 mSv` NASA-STD-3001 career limit), `ARED` exercise & bone counters, 3-question Behavioral Check-In, and non-diagnostic Earth Reference Lab.
>   - **Offline Blackout & Wearable Link**: Local offline mutation queue during comms blackout, SSE live stream, and real wearable adapter ingestion.
>   - **Flight Surgeon AI & Escalation Packet**: Server-side Gemini Copilot + one-click CMO handoff packet.
> - **Right Column — Why Judges & Clinicians Trust AeroMed**:
>   - **No Fake Medical Diagnosis**: Explicitly states peripheral wrist skin temp != internal core fever.
>   - **Transparent NASA-STD-3001 Vol 1 Rev C Audit**: Labels verified NASA standards vs. `PROPOSED` engineering thresholds.
>   - **Deterministic Scenario Replay**: Stress-tests baseline lock (`Day 14`), illness onset (`R2`), shared crew illness (`R7`), and sensor dropout recovery.
>   - **Earth + Space Impact**: Protects both deep-space crews and high-isolation remote teams on Earth.

---

## 2. How to Create & Customize This 2-Page PPT

### Option A — Use the Ready-Made File (`AeroMed_2Page_Deck.pptx`)
1. Download **`AeroMed_2Page_Deck.pptx`** from the project root.
2. Open it in **Microsoft PowerPoint**, **Google Slides** (`File -> Open -> Upload`), or **Keynote**.
3. *(Recommended for Judges)* Take **1 crisp screenshot** of your live **Crew Health Overview** (the 4 3D astronauts side-by-side) and **1 screenshot** of a **Focused 3D Twin / Rules Panel**, and swap/overlay them cleanly if you want live product visuals alongside the text cards.

### Option B — Generate Visual Variations with AI Tools
1. **Gamma (`gamma.app`) / Canva Magic Design / PowerPoint Copilot**:
   - Paste the **Section 1 Prompt** above.
   - Set slide count strictly to **2 slides** and aspect ratio to **16:9 widescreen**.
   - Select a **Dark Slate / Deep Navy** palette (`#060911` background, `#38BDF8` accent).
2. **Present in ~90 Seconds (Split Timing)**:
   - **Slide 1 (45s)**: Start with the human story—*Elena's normal heart rate (`59 bpm`) isn't Aria's (`72 bpm`).* Explain how 14-day personal baselines + 4 live 3D crew views eliminate false alarms.
   - **Slide 2 (45s)**: Show engineering depth & honesty—offline blackout resilience, NASA-STD-3001 transparency (`Skin Temp != Fever`), server-side Gemini Flight Surgeon briefs, and `11/11` verified tests.
