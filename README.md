# TOUCHLINE

**A generative tactical match room for football coaches.** Ask a question about a recorded match and get an interactive OpenUI workspace bound to real tracking and ball-action data — not a chat reply.

Built with TanStack Start, React, TypeScript, Tailwind CSS and [`@openuidev/react-lang`](https://github.com/thesysdev/openui), using SoccerTrack v2 match `117093` as the recorded match source.

![TOUCHLINE Match Room](docs/screenshots/match-room.png)

## What it does

- **Recorded match room** — progressively replays real SoccerTrack v2 tracking and recorded ball actions, with seeking, 1x/2x/4x speed and a stoppage-aware match clock.
- **Ask in English or Spanish** — two supported investigations generate interactive workspaces: first-half spatial occupation and recorded ball actions.
- **Evidence inspection** — click any recorded action or evidence moment to open a focused historical pitch with player movement and AI insights for that exact moment, without changing the analysis period.
- **Saved investigations** — workspaces are deep-linkable, saved automatically and can be reopened with their original scope intact.
- **Provider options** — `WORKSPACE_PROVIDER=mock` streams deterministic local fixtures from the real match data; `WORKSPACE_PROVIDER=openui` calls the OpenUI gateway and never silently falls back to mock.
- **Honest data** — no fabricated positions, pass recipients, xG or events. Spatial occupation is share of tracked player-position samples, not possession.

### Tactical workspace

![Tactical workspace with recorded ball actions](docs/screenshots/tactical-workspace.png)

### Evidence inspection

![Evidence inspection with historical pitch and insights](docs/screenshots/evidence-inspection.png)

## Quick start

Requires Node.js and pnpm.

```bash
pnpm install
cp .env.example .env
# Set WORKSPACE_PROVIDER=mock for local/offline use, or openui for the real gateway
pnpm run seed   # create the provider SQLite databases under .data/sqlite
pnpm dev        # http://localhost:3000
```

For `WORKSPACE_PROVIDER=openui`, set `OPEN_UI_KEY` (or `THESYS_API_KEY`), `OPENUI_BASE_URL`, `OPENUI_MODEL`, and optionally `OPENUI_GATEWAY_URL` in `.env`.

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the dev server on port 3000 |
| `pnpm typecheck` | Type-check with `tsc --noEmit` |
| `pnpm test` | Run match timeline, scope and SoccerTrack regression checks |
| `pnpm build` | Production build |
| `pnpm run seed` | Populate provider SQLite databases with suggestions and support options |

## Licensing

TOUCHLINE is **proprietary software** made available only under the [TOUCHLINE — Proprietary Evaluation License](LICENSE) for hackathon judging, technical evaluation and running the submitted demonstration. It is **not open source**. Commercial use, redistribution, sublicensing and derivative products require prior written authorization from the copyright holder.

- [License](LICENSE)
- [Third-party notices](THIRD_PARTY_NOTICES.md) — all dependencies and external materials keep their own licenses, including OpenUI, React, TanStack, Tailwind CSS, Lucide, the OpenAI SDK and build tooling.
- [IP ownership notes](IP_OWNERSHIP.md)

**SoccerTrack v2** data and annotations remain licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii. Source: [atomscott.github.io/SoccerTrack-v2](https://atomscott.github.io/SoccerTrack-v2/). Changes: selected match `117093` annotations were filtered, sampled at 5 Hz, transformed into a compact local replay, and second-half coordinates were rotated into TOUCHLINE’s canonical orientation. TOUCHLINE does not claim ownership of the dataset or annotations; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md#41-soccertrack-v2-dataset-and-annotations) for the full attribution and change statement.
