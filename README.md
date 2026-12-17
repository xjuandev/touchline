# TOUCHLINE — Generative tactical match room

Ask a football coach’s question about a recorded match and get an interactive **OpenUI Lang** workspace instead of a chat reply. Built with TanStack Start, React, TypeScript and `@openuidev/react-lang`, and backed by a real **SoccerTrack v2** match (`117093`) replayed progressively through the existing match-data integration.

The workspace is the answer: components are bound to the recorded match data, and each investigation is a stable, time-bounded snapshot (`analysisScope`) whose period is shown clearly. Inspecting an evidence moment opens a focused historical pitch without changing the analysis period or regenerating OpenUI. Each generated workspace has its own URL and can be reopened from Saved investigations with its original analysis period restored.

## Product surfaces & routes (SPA)

Navigation uses TanStack Router client-side routing with real, shareable URLs; the shell, composer and provider state persist across route changes. The global timeline belongs to Live Match only. Changing views never stops or resets progressive replay playback.

| Route | Surface |
| --- | --- |
| `/` | **Match Room** — recorded SoccerTrack v2 match replay. Because this match is not a live feed, the page loads **paused at 00:00** with the whole recording available; pressing Play starts from kick-off and the timeline controller supports PLAY/PAUSE, 1x/2x/4x, manual seeking, half-time/full-time states and replay from the end. The compositor is a compact side launcher/drawer; the dataset info and attribution open from the header database icon. The desktop layout fits the pitch and timeline in the viewport. |
| `/analysis/$workspaceId` | **Tactical Investigation** — stable time-bounded OpenUI snapshot with an explicit **Analysis period** label, focused **Inspect moment** evidence inspection, and the subtle `New data available` / `Update analysis` action. **No global timeline and no advancing match clock.** Deep-linkable, reload-safe, browser Back/Forward works. |
| `/analysis/live` | Transient streaming state while a workspace is being composed (replaced by `/analysis/$workspaceId` on completion). |

**Composer drawer**: the persistent full-width composer bar was replaced by a compact side launcher (a vertical tab on desktop/tablet, a floating button on mobile). Clicking it opens a right-side drawer with the question input, suggested investigations, Recent questions, status notices and generation state; closing it preserves the draft and never pauses or resets playback. **Saved investigations** live behind a bookmark icon in the topbar that opens a compact right-side drawer; opening Saved and the composer are mutually exclusive. Each saved item shows its title, original question and match timestamp, and can be reopened or deleted. Repeating the same question updates its saved entry instead of creating duplicates, and a completed analysis also offers an explicit **Save analysis** button alongside automatic saving. **Recent** in the composer drawer lists the latest questions asked in this match room (stored server-side in SQLite for the active provider, independent from Saved) and reopens the saved analysis when available instead of rebuilding it. Free-form questions outside the verified scope return an honest explanation with the two available options from the provider database plus a **Close** action to dismiss the notice.

## Supported SoccerTrack v2 investigations (2)

Both questions use the existing `WORKSPACE_PROVIDER` (`mock` or `openui`), the same OpenUI component library, schema, validation, persistence and renderer. `mock` streams deterministic local fixtures built from the actual match data without API calls or credits; `openui` calls the real gateway and never silently falls back to mock.

### Query A — first-half spatial occupation

**Question:** `How did both teams occupy space across the pitch during the first half?`

Generated composition (in OpenUI Lang):

`TacticalSummary` → `TacticalPitch("...", "general")` → `TeamSpatialOccupationMap("...")` → `SpatialOccupationOverTime("...")` → `EvidenceList`

- Computed from the recorded pitch-space player tracking (sampled 5 Hz from the 25 fps source, 13,501 sampled frames / 148,511 home player-position samples and 148,503 away samples in the first half).
- Both team heatmaps and the five-minute time series show the **share of each team’s tracked player-position samples per zone** and average position along pitch length. They do **not** represent possession; every summary and component notes this explicitly.
- Evidence moments (`sp-11709301`…`sp-11709306`) are validated tracking snapshots inside the first-half scope.
- Scope: the exact first-half analysis range (`00:00–45:00`, `{ fromSeconds: 0, toSeconds: 2700, kind: 'range' }`).

### Query B — recorded ball actions

**Question:** `Which players were involved in the most recorded ball actions, and when did passes, drives, crosses and shots occur?`

Generated composition:

`TacticalSummary` → optional `TacticalPitch("...", "recorded-actions")` (included when linked recorded player locations exist in scope; 2,244 of 2,252 events for match `117093`) → `ActionTimeline("...")` → `PlayerActionSummary("...")` → `ActionTypeDistribution("...")` → `EvidenceList`

- Uses every recorded **BAS** event (`117093_12_class_events.json`, 2,252 actions) with original half timestamps and identifiers preserved: 951 passes, 889 drives, 45 crosses, 23 shots, plus high passes, headers, outs, throw-ins, blocks, successful tackles, free kicks and goals.
- `ActionTimeline` renders a readable football-first block chart: passes, drives, crosses, shots, goals and other actions are counted in 5-minute blocks, coloured by team with the count in each block; clicking a block opens the focused historical inspection of a recorded action. Visible workspace copy avoids technical data jargon (no “BAS”/“actor” labels), using football vocabulary in EN/ES. Players are ranked only from recorded player identifiers (team and shirt number; names are not present in the prepared metadata).
- `TacticalPitch("...", "recorded-actions")` overlays the **recorded player location linked at the BAS event frame** (`actionLocation`), never a fabricated ball position. Plain match events do not receive synthetic `x/y` coordinates.
- No ball positions, pass recipients, pass networks, xG or PPDA are inferred or fabricated; this limitation is stated in the app and the generated summary.

Spanish phrasings of both questions resolve to the same intents and produce Spanish workspaces. Each summary ends with a model-generated `@ToAssistant(...)` follow-up to the other supported investigation.

## Dataset, attribution and match library

The match source is SoccerTrack v2 match **`117093`** (University of Tsukuba vs University of Tsukuba - B; 41 observed player identities, original BAS timestamps and periods). The match clock derives from the recorded annotations: first half 45:00 + 6 s recorded stoppage, second half 45:00 + 119 s recorded stoppage, recorded final timestamp 90+01:59 (engine 0–5519 s; playing timeline 0–5525 s). The 15-minute half-time interval is held as a real-time provider break and is not part of the playing timeline.

### Attribution

SoccerTrack v2 — A Full-Pitch Panoramic Video Dataset for Game State Reconstruction and Ball Action Spotting. Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii. Source: https://atomscott.github.io/SoccerTrack-v2/ Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/ Changes: Selected match annotations were filtered, sampled and transformed into a local replay format for TOUCHLINE. Original identifiers and source timestamps are preserved where applicable.

Actual transformations applied: selected match `117093` annotations were filtered, sampled at 5 Hz (every fifth 25 fps source frame) and transformed into a compact local replay format; second-half pitch coordinates were rotated 180 degrees into TOUCHLINE's canonical home-attacks-left-to-right orientation; recorded BAS ball-action events, identifiers and source timestamps were preserved where applicable. Where the complete GSR JSON mirror was unavailable due to mirror quota, official raw pitch-space tracking annotations from the same SoccerTrack v2 match folder were used after validation against the available GSR prefix. TOUCHLINE claims no ownership over the SoccerTrack v2 dataset or annotations and does not relicense them under its proprietary evaluation licence.

The same verbatim attribution is rendered in the app (`src/data/match.ts` / `DatasetLibrary`) and stored on the match replay and manifest. Dataset annotations are CC BY 4.0; repository code licensing is separate.

### Preparation, cache and validation

`scripts/prepare_soccertrack_match.py` is the developer-only preparation script. It:

- reads the local cache under `.data/soccertrack/raw/117093/` (BAS event JSON, ball `.npz` files, match metadata XML and tracking annotations) and writes the compact local replay `src/data/soccertrack/117093.replay.json` (about 12.7 MB);
- streams the tracking source frame-by-frame instead of loading any multi-gigabyte JSON into memory; if a complete streamed GSR cache is present it can be consumed without whole-file loading. The complete official GSR JSON halves (2.7 GB / 2.8 GB) could not be downloaded because the public Google Drive mirror was quota-limited during preparation; the prepared tracking uses the official raw pitch-space tracking annotations (`raw/117093/raw/117093_tracker_box_data.xml`, 216 MB) from the same SoccerTrack v2 match folder, whose pitch-space values match the GSR release, validated against the available GSR prefix;
- samples source frames every 5th frame (5 Hz), preserves original frame/period/match timestamps, and rotates second-half coordinates 180° into TOUCHLINE’s canonical home-attacks-left-to-right orientation because teams switch ends;
- maps BAS labels/timestamps, links each recorded event to the actor’s recorded tracking location at that event frame when available (2,244 / 2,252), keeps `actionLocation` explicit and never writes fabricated ball positions to events;
- updates the prepared/validation status in `src/data/soccertrack/manifest.json` for the selected match only.

`src/data/soccertrack/manifest.json` is generated from the actual SoccerTrack v2 `docs/matches.json` labels and the actual Hugging Face repository tree availability/sizes: all 10 matches, GSR first/second-half availability and size, BAS availability/size, ball availability/size, plus local preparation/download/validation state. **Only match `117093` is prepared locally**; the other nine remain manifest-verified/not downloaded.

The **dataset info panel** (`src/components/DatasetLibrary.tsx`) is opened from the database icon in the header, so neither attribution nor library content sits under the live pitch. It always shows the verbatim attribution and — in development builds — the developer-only match library driven by the manifest, showing match ID, GSR/BAS and first/second-half availability, download status (`prepared` vs `not_downloaded`) and validation status, without inventing metadata.

## Live match vs tactical investigation (time context)

- **Recorded vs live playback** (`src/lib/match/live.ts`, `matchIsLive` in `src/data/match.ts`): the selected SoccerTrack v2 match is a recording (`matchIsLive = false`). On page load the recorded snapshot starts at **00:00 in paused mode** with all recorded data available (`staticRecordedSnapshot`); Play starts from zero, manual seeking can reach any recorded timestamp, and recorded playback ends in FULL_TIME at the authoritative timestamp (`90+01:59`) without showing a LIVE button. Live-feed machinery remains for matches marked live (`LiveMatchFeed`, processing delay, sessionStorage resume, LIVE/REVIEW/HALF_TIME/FULL_TIME states) and opening an investigation or switching views never resets playback. The status strip identifies the selected recording as **Recorded match / Partido grabado**.
- **Separated stoppage clocks**: recorded/live clocks display regulation time and elapsed added time separately (for example `45:00` with `+00:03`, `90:00` with `+01:59`), while accessible/combined labels keep `45+MM:SS` / `90+MM:SS`. The match never finalises at 45:00 or 90:00; **FULL_TIME uses the authoritative recorded timestamp** (`90+01:59` / timeline `5525 s` for match `117093`) and is reported only when provider finalisation metadata confirms it. Without finalisation metadata the match is never declared finished.
- **Global timeline & replay controller**: rendered by `ReplayBar` only in the Live Match view, below the tactical pitch. It uses a two-row layout at desktop and tablet widths (controls, separated regulation/added clock and mode on top; a full-width readable timeline below), with clear regular-time ticks and separate HT/FT boundary pills. Only meaningful match events (goals, shots, cards, substitutions, saves) appear as timeline markers, avoiding the unreadable overlap of every recorded pass/drive. It supports LIVE / REVIEW / PAUSED / HALF_TIME / FULL_TIME, manual seeking, replay at 1x/2x/4x clamped to processed data, and explicit Replay from kick-off after full-time. Entering REVIEW never pauses the live provider. The controller is absent from Tactical Investigation.
- **Analysis scope** (`src/lib/temporal.ts`): `{ fromSeconds, toSeconds, kind }` persisted on every workspace (`analysisScope`) and shown as an explicit **Analysis period** label. `toSeconds` is always a provider processed timestamp captured when the question was submitted (the full recorded match cutoff for this non-live recording). All generated sections receive the same scope cutoff, so the snapshot is internally consistent and never auto-updates when newer data arrives.
- **Determining the period**: explicit periods in the question win (`during the first half`, `during the first 25 minutes`, `up to minute 25`, `compare minutes 20 to 30`, `last 10 minutes`, `right now`, `20:00–30:00`; EN + ES); otherwise a new question uses all fully processed data available at submission. Follow-ups in an open investigation inherit that investigation’s analysis period unless the question explicitly requests another period.
- **Focused evidence inspection**: every timestamped evidence item has an **Inspect moment** action (and chart marks open the same inspection). The inspection opens immediately as a prominent right-side sheet over the workspace (full-width bottom sheet on mobile) with the tactical pitch at that historical timestamp, recorded player/ball positions, recent movement trajectories, event/context information, an **AI insights** card below the pitch for that exact moment and a **Return to investigation** action. Each insight is selectable: choosing team shapes highlights both teams and their mean positions on the pitch, block depth/width draws the team blocks, ball focus highlights the ball and closest player with the distance line, and action/movement insights highlight the recorded action location or the player's 6-second run. In mock mode the insights are deterministic local football readings computed from the recorded positions/action at that moment; in OpenUI mode they are generated through the configured gateway (`POST /api/insight`), with explicit error/retry and never a silent mock fallback. When the inspected moment belongs to the current action chart, the page scrolls to the corresponding time block, displays a selected-action strip and highlights the cell with a pulse/ring; that selection remains visible after returning to the investigation. Inspection is local state: it never changes the analysis period, moves a global cursor or regenerates the workspace; if the match is live, the live feed keeps advancing independently and **Update analysis** remains available after closing the inspection.
- **New data during analysis**: newer processed data never mutates an open workspace. When `processedThroughSeconds` passes the cutoff, a subtle **New data available** indicator and **Update analysis** action appear. Updating captures the newest cutoff, recalculates facts/evidence/diagnosis, preserves the workspace composition when compatible and saves a **new version** (`lineageId` preserved, new id, `parentId`, version + 1).

## OpenUI component library

Typed Zod schemas in `src/lib/openui/library.tsx`, `src/lib/openui/soccertrack-components.tsx` and `src/lib/openui/insight-components.tsx` (root: `TacticalWorkspace`):

- **Shared:** `TacticalSummary`, `TacticalPitch` (`general`, `recorded-actions`, legacy `space-behind-right-back`), `EvidenceList`
- **Query A:** `TeamSpatialOccupationMap`, `SpatialOccupationOverTime`
- **Query B:** `ActionTimeline`, `PlayerActionSummary`, `ActionTypeDistribution`
- **Previously completed components retained:** `MovementOverlay`, `PlayerFocus`, `PressingHeatmapComparison`, `MetricComparison`, `ShotMap`, `ShotZones`, `XgDistribution`, `MomentumChart`, `TerritoryHeatmap`, `TurnoverMap`, `PassNetwork`, `PlayerImpact`

Components compute their values from the backend Match Data Provider; the model never writes metric values or evidence ids outside the backend selection. Every section uses the persisted analysis scope; nothing follows live data. Evidence items and chart marks open the focused historical inspector. While OpenUI Lang is streaming, partial props are guarded so transient frames do not throw. `COMPONENT_LIBRARY_VERSION` is `2.2.0`; incompatible saved records are ignored, never rendered.

## Data integrity and honest limitations

- **No fabricated tracking or events:** the replay contains only recorded SoccerTrack v2 annotations. Player positions and recorded ball positions/status come from the tracking source; match events are the recorded BAS events with original labels, half timestamps (`positionMs`/`gameTime`), team sides and actor identifiers.
- **Spatial occupation ≠ possession:** `TeamSpatialOccupationMap` and `SpatialOccupationOverTime` sum actual tracked player-position samples per zone/block. They never label the result possession or territory control.
- **Recorded actions only:** `ActionTimeline`, `PlayerActionSummary` and `ActionTypeDistribution` count recorded BAS events in the scope. A zero in a class means no recorded BAS event of that class in that scope, not an estimate of unrecorded actions.
- **Explicit limitations:** ball positions for BAS actions, pass recipients, pass networks, xG and PPDA are not fabricated or inferred. Players are identified by team/shirt number because the prepared metadata has no player names.
- **Fact sheet grounding:** for dataset-backed matches, the backend fact sheet adds `dataset` facts limited to the exact scope (spatial occupation aggregates, recorded action counts/top actors, linked-location counts, provenance and limitations), computes possession share only from recorded ball-owner status, counts recorded events without time-scaling, and marks unavailable synthetic metrics as unavailable/not estimated.
- Evidence ids cover spatial tracking snapshots (`sp-117093NN`) and recorded BAS events (`e117093NNNN`, matching the existing `e…` pattern); English/Spanish narratives come from `src/lib/evidence.ts`.
- Persistence: `Generate → Persist → Bind → Render → Refresh → Reuse` in `.data/workspaces.json`. Every completed analysis is saved automatically and can be saved explicitly from the investigation header (**Save analysis** / **Guardar análisis**). Saved entries are deduplicated per match, provider, locale and normalised question: repeating the same question (even at a newer live cutoff) updates the existing entry instead of accumulating copies. Incompatible schema/library versions are never rendered.

## Provider options, recents and SQLite databases

Runtime option data is not hardcoded in application code. Each provider has its own SQLite database under `.data/sqlite/`:

- **Mock provider**: `.data/sqlite/mock.sqlite`
- **OpenUI provider (other mode)**: `.data/sqlite/openui.sqlite`

Both databases use the same schema (`src/lib/workspaces/sqlite-store.ts`): `suggestions` rows for `suggestion` and `support` options (locale, order, question, label, tag and an `information` JSON object with intent/description/scope metadata) and `recent_questions` rows (locale, question, timestamp, clock, optional saved `workspaceId` and `information` JSON). Recents are no longer stored in browser localStorage: they are persisted in the active provider's SQLite database, deduplicated by normalised question, and linked to the generated workspace so reopening a recent item opens the stored analysis instead of rebuilding it. The `GET /api/workspace` response—and `/api/recent` mutations—only expose rows from the active provider's database; in `WORKSPACE_PROVIDER=openui` the app never loads mock suggestions, support options, recents or mock-provider saved workspaces. OpenUI suggestions are capped at 3 per locale; support options are the two available investigations.

Seed the current example options for both providers with:

```bash
pnpm run seed
```

The script (`scripts/seed-workspace-db.ts`) populates each provider's SQLite database with its suggestions (including `information` metadata), support questions for EN/ES, and preserves existing recent rows. It can also target one database with `pnpm run seed -- --provider=mock` or `--provider=openui`.

## Providers: real OpenUI generation, no silent fallback

- `WORKSPACE_PROVIDER=openui` calls the OpenUI Gateway (`https://api.thesys.dev/v1`) with the system prompt generated from the real component library, the selected evidence, the scope and the dataset-grounded fact sheet. Model ids are normalised to `{provider}/{model}`. Streamed OpenUI Lang is re-validated by the backend against the active component library, and cited evidence ids must match the backend selection exactly (`OPENUI_INVALID_EVIDENCE` otherwise). Gateway failures surface as errors with a retry action — never a silent mock fallback.
- `WORKSPACE_PROVIDER=mock` (current development `.env`) streams deterministic OpenUI Lang fixtures built from the same real match data through the same parser, renderer and persistence contract, with no API call or credits. The two supported intents have distinct compositions; streaming is chunked locally.
- Environment variables remain unchanged: only `WORKSPACE_PROVIDER`, `OPEN_UI_KEY` / `THESYS_API_KEY`, `OPENUI_BASE_URL`, `OPENUI_MODEL` and optional OpenAI-compatible aliases. No additional match-data provider abstraction is introduced; the SoccerTrack replay is integrated into the existing `MatchData` / `getMatchFeed` / `MatchDataProvider` stack.

## Licensing and third-party notices

TOUCHLINE is proprietary software made available only under the limited **TOUCHLINE — Proprietary Evaluation License** in `LICENSE`. Access to this source repository is provided solely for hackathon judging, technical evaluation, running the submitted demonstration and competition-related testing. It is **not open source**. Commercial exploitation, redistribution, sublicensing, incorporation into competing products and creation or distribution of derivative implementations of protected TOUCHLINE materials require prior written authorization from the copyright holder (currently shown as `[PROJECT OWNER / COPYRIGHT HOLDER — TO BE CONFIRMED]`). The evaluation licence does not claim exclusive copyright over unprotectable AI-generated material or over third-party materials and does not restrict rights granted by third-party licences.

- **Third-party components retain their original licences.** Direct and transitive dependencies — including OpenUI (`@openuidev/react-lang`, MIT), React (MIT), TanStack Start/Router (MIT), Tailwind CSS (MIT), Lucide (ISC), the OpenAI SDK (Apache-2.0), Zod (MIT), Nitro (MIT), TypeScript (Apache-2.0) and build tooling — are not owned by TOUCHLINE and remain subject to their own terms and notices.
- **SoccerTrack v2** data and annotations remain licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)**. TOUCHLINE does not claim ownership of the dataset or relicense dataset materials under its proprietary licence; attribution and the change statement are retained in the app, `src/data/soccertrack/manifest.json`, the local replay metadata and this README. Raw dataset downloads belong outside Git (`.data/` is ignored).
- Detailed installed versions (175 unique package/version entries at audit time), copyright/attribution notes and unresolved licence flags are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). The internal ownership and AI-assisted-material inventory is in [`IP_OWNERSHIP.md`](IP_OWNERSHIP.md). These documents are not legal advice and are flagged for review by qualified Colombian intellectual-property counsel; no secrets, `.env` credentials or `.data/` runtime files are included in them.

## Interface craft

Design-engineering guidance was installed from `emilkowalski/skills` into `.agents/skills` and applied to the UI:

- custom easing tokens (`--ease-out`, `--ease-in-out`, `--ease-drawer`) and explicit property transitions;
- `:active` press feedback on buttons, chips, toggles, player cards and replay controls;
- origin-aware popovers (scale from the trigger corner, 160 ms ease-out, no `scale(0)` entrances);
- short staggered workspace section entrances, fast spinner, faster perceived loading;
- reduced-motion support and focus-visible rings on SVG players, cells, action marks and controls;
- the territorial map’s existing geometry, layout and calculations are preserved; colors were left unchanged because no exact target colors were specified.

## Architecture

```
src/routes/
  _app.tsx                    Pathless layout: providers + persistent shell
  _app.index.tsx              / — Live Match Room
  _app.analysis.$workspaceId.tsx  /analysis/$workspaceId — investigation route (+ /analysis/live)
  api.workspace.ts            GET (list or ?id=), POST SSE, DELETE
src/components/
  MatchRoomApp.tsx            SPA state provider: live feed ticker, scope resolution, evidence inspection state, generation stream, recent questions, saved/composer state, routes (playback never resets across view changes)
  AppShell.tsx                Header + routed Outlet + AskDrawer launcher + SavedDrawer + ReplayBar controller (Live Match only)
  AskBar.tsx, AskDrawer.tsx, ComposerNotice.tsx  Floating composer launcher, side drawer, shared room notices
  DatasetLibrary.tsx          Header-triggered dataset info/modal: verbatim attribution + developer-only manifest-driven match library
  EvidenceInspector.tsx       Focused historical pitch + trajectories + event info per inspected evidence moment
  AppHeader, SavedDrawer, LiveMatchRoom, InvestigationView, AskBar, ReplayBar, WorkspaceRenderer, TeamCrest
  pitch/Pitch.tsx             Live interactive SVG pitch
src/lib/
  workspaces/                 contract, context resolver, service, parser, repository, sqlite-store, providers (mock, openui)
scripts/seed-workspace-db.ts  Seeds provider SQLite databases (suggestions/support questions)
  openui/                     library.tsx, soccertrack-components.tsx, insight-components.tsx, context.tsx, server-prompt.ts
  soccertrack.ts              spatial-occupation + recorded BAS ball-action analytics/components logic
  shots.ts, momentum.ts, turnovers.ts, pass-network.ts, pressing.ts, analytics.ts, evidence.ts, shell-copy.ts
  temporal.ts                 AnalysisScope type, explicit temporal parser (incl. halves), inheritance and live-update helpers
  inspection.ts               Focused evidence inspection request type
  match/provider.ts, match/live.ts, match-state.ts, sim/engine.ts, store/match-store.tsx
src/data/
  match.ts                    Dataset-backed MatchData for SoccerTrack v2 match 117093
  soccertrack/manifest.json   Actual 10-match manifest with availability/sizes/prepared status
  soccertrack/117093.replay.json  Compact local replay (sampled tracking, recorded BAS events, clock)
  types.ts                    MatchData / replay / BAS / provenance types
scripts/
  prepare_soccertrack_match.py  Streaming developer-only SoccerTrack v2 preparation + cache/validation
tests/
  match-timeline.test.ts      Clock, stoppage, separated display, HT/FT, analysis-scope, Query A/B, dataset provenance checks
```

## Commands

```bash
pnpm dev        # http://localhost:3000
pnpm typecheck  # tsc --noEmit
pnpm build      # production build
pnpm test       # match-timeline, scope and SoccerTrack Query A/B regression checks
pnpm run seed   # populate the mock/openui SQLite databases with current suggestions/support options
```

Developer-only preparation (requires cached SoccerTrack v2 raw files under `.data/soccertrack/raw/117093/`):

```bash
python3 scripts/prepare_soccertrack_match.py --match-id 117093
```
