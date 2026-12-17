# TOUCHLINE — Third-Party Notices and Dependency Audit

**Audit date:** 2026-12-17  
**Project:** TOUCHLINE (`touchline-app`)  
**Sources inspected:** `package.json`, `pnpm-lock.yaml`, `pnpm list --depth 0 --json`, installed `node_modules/.pnpm` package metadata and license files, `src/styles.css`, `src/` imports, `scripts/`, `skills-lock.json`, `.agents/skills/`, `README.md`, and dataset integration files.

This file is an inventory for license-compliance review. It does not replace the complete license texts. The original third-party license files in `node_modules/` remain unchanged and must be preserved when distributing or deploying software that includes those components. Version numbers below reflect the currently installed dependency tree; ranges in `package.json` may resolve differently after a future install.

## 1. Ownership boundary

TOUCHLINE original materials are addressed separately in `LICENSE` and `IP_OWNERSHIP.md`. This notice does not claim ownership of any third-party package, dataset, font, icon, tool, runtime or asset. Third-party materials remain governed by their own licenses. If there is a conflict between the TOUCHLINE evaluation license and a third-party license, the third-party license controls for that third-party material.

## 2. Direct dependencies (installed versions)

| Package | Installed version | Official URL | Copyright holder when identifiable | License | Direct / transitive | Attribution / compliance notes |
| --- | --- | --- | --- | --- | --- | --- |
| `@openuidev/react-lang` | 1.3.0 | https://github.com/thesysdev/openui | Thesys Inc. (per LICENSE) | MIT | Runtime dependency | Retain copyright and permission notice in copies/substantial portions. |
| `@tailwindcss/vite` | 4.3.5 | https://github.com/tailwindlabs/tailwindcss | Tailwind Labs, Inc. | MIT | Runtime/build dependency | Retain copyright and permission notice. |
| `@tanstack/react-devtools` | 0.10.15 | https://github.com/TanStack/devtools | Copyright (c) 2025 TanStack | MIT | Runtime dependency (devtools UI) | Retain copyright and permission notice. |
| `@tanstack/react-router` | 1.171.0 | https://github.com/TanStack/router | Copyright (c) 2021-present Tanner Linsley | MIT | Runtime dependency | Retain copyright and permission notice. |
| `@tanstack/react-router-devtools` | 1.167.5 | https://github.com/TanStack/router | Copyright (c) 2021-present Tanner Linsley | MIT | Runtime dependency | Retain copyright and permission notice. |
| `@tanstack/react-start` | 1.170.1 | https://github.com/TanStack/router | Copyright (c) 2021-present Tanner Linsley | MIT | Runtime dependency | Retain copyright and permission notice. |
| `lucide-react` | 1.92.0 | https://github.com/lucide-icons/lucide | Lucide Icons and Contributors (see package LICENSE; includes third-party/Feather notices) | ISC | Runtime dependency | Retain copyright and permission notice in copies; include license text for bundled icons. |
| `nitro` | 3.0.260610-beta | https://github.com/nitrojs/nitro | Pooya Parsa <pooya@pi0.io> and Nitro contributors | MIT | Runtime/build dependency; beta version | Retain copyright and permission notice. Beta/RC status should be monitored for licensing/security review. |
| `openai` | 7.74.0 | https://github.com/openai/openai-node | OpenAI | Apache-2.0 | Runtime dependency | Retain LICENSE, copyright, NOTICE and attribution notices; include NOTICE file if distributed. |
| `react` | 19.3.1 | https://github.com/react/react | Meta Platforms, Inc. and affiliates | MIT | Runtime dependency | Retain copyright and permission notice. |
| `react-dom` | 19.3.1 | https://github.com/react/react | Meta Platforms, Inc. and affiliates | MIT | Runtime dependency | Retain copyright and permission notice. |
| `tailwindcss` | 4.3.5 | https://github.com/tailwindlabs/tailwindcss | Tailwind Labs, Inc. | MIT | Runtime/build dependency | Retain copyright and permission notice. |
| `zod` | 4.6.7 | https://github.com/colinhacks/zod | Copyright (c) 2025 Colin McDonnell | MIT | Runtime dependency | Retain copyright and permission notice. |
| `@biomejs/biome` | 2.4.5 | https://github.com/biomejs/biome | Biome project contributors (see upstream LICENSE-MIT and LICENSE-APACHE) | MIT OR Apache-2.0 | Dev dependency | Comply with chosen license terms and retain applicable notices. |
| `@tailwindcss/typography` | 0.5.20 | https://github.com/tailwindlabs/tailwindcss-typography | Tailwind Labs, Inc. | MIT | Dev dependency | Retain copyright and permission notice. |
| `@tanstack/devtools-vite` | 0.8.7 | https://github.com/TanStack/devtools | Copyright (c) 2025 TanStack | MIT | Dev dependency | Retain copyright and permission notice. |
| `@types/node` | 22.20.8 | https://github.com/DefinitelyTyped/DefinitelyTyped | Microsoft Corporation | MIT | Dev dependency (type definitions) | Retain copyright and permission notice. |
| `@types/react` | 19.3.3 | https://github.com/DefinitelyTyped/DefinitelyTyped | Microsoft Corporation | MIT | Dev dependency (type definitions) | Retain copyright and permission notice. |
| `@types/react-dom` | 19.3.0 | https://github.com/DefinitelyTyped/DefinitelyTyped | Microsoft Corporation | MIT | Dev dependency (type definitions) | Retain copyright and permission notice. |
| `@vitejs/plugin-react` | 6.3.1 | https://github.com/vitejs/vite-plugin-react | Yuxi (Evan) You and Vite contributors | MIT | Dev dependency | Retain copyright and permission notice. |
| `tsx` | 4.23.16 | https://github.com/privatenumber/tsx | Hiroki Osame | MIT | Dev dependency | Retain copyright and permission notice. |
| `typescript` | 6.0.3 | https://github.com/microsoft/TypeScript | Microsoft Corp. | Apache-2.0 | Dev dependency | Retain LICENSE, copyright and notices; include NOTICE/ThirdPartyNoticeText when distributing. |
| `vite` | 8.4.3 | https://github.com/vitejs/vite | VoidZero Inc. and Vite contributors | MIT | Dev dependency | Retain copyright and permission notice. |

No third-party charting package is installed: TOUCHLINE charts and pitch visualisations are implemented with custom React/SVG code in `src/components/` and `src/lib/openui/`. No separate UI component kit (for example Radix UI, Base UI or shadcn/ui packages) is a direct dependency; Tailwind CSS is the styling framework. TanStack AI (`@tanstack/ai`) is **not installed**. OpenAI is used through the `openai` client package; the OpenUI runtime is `@openuidev/react-lang` with transitive `@openuidev/lang-core` and related OpenUI packages.

## 3. Key transitive dependencies

The lockfile/installed tree contains 175 unique installed package/version entries across 167 distinct package names in `node_modules/.pnpm`: 23 direct entries and 152 transitive entries (counting both installed versions of `lucide-react`). The full inventory follows in Section 5. Significant transitive packages and license flags include:

| Package | Installed version | Official URL / repository | License | Why relevant |
| --- | --- | --- | --- | --- |
| `@openuidev/lang-core` | 1.3.0 | https://github.com/thesysdev/openui | MIT (Copyright Thesys Inc.) | OpenUI language parser/runtime used by `@openuidev/react-lang`. |
| `@openuidev/devtools` | 0.3.2 | https://github.com/thesysdev/openui | MIT | OpenUI transitive tooling; depends on `lucide-react@0.575.0`. |
| `@openuidev/observability` | 0.0.4 | https://github.com/thesysdev/openui | MIT | OpenUI transitive package. |
| `lucide-react` | 0.575.0 | https://github.com/lucide-icons/lucide | ISC (portions Feather, MIT; see package LICENSE) | Second installed Lucide version pulled transitively by `@openuidev/devtools`; keep its license notices. |
| `@tanstack/router-core` | 1.172.0 | https://github.com/TanStack/router | MIT | Core TanStack Router runtime. |
| `@tanstack/start-server-core` | 1.169.46 | https://github.com/TanStack/router | MIT | TanStack Start server runtime. |
| `@tanstack/start-client-core` | 1.170.40 | https://github.com/TanStack/router | MIT | TanStack Start client runtime. |
| `@tanstack/router-generator` | 1.169.1 | https://github.com/TanStack/router | MIT | Route generation used during build/dev (`src/routeTree.gen.ts`). |
| `@tanstack/router-plugin` | 1.170.1 | https://github.com/TanStack/router | MIT | Vite/router build integration. |
| `@tanstack/start-plugin-core` | 1.173.1 | https://github.com/TanStack/router | MIT | TanStack Start build integration. |
| `@tanstack/history` | 1.162.5 | https://github.com/TanStack/router | MIT | Router history runtime. |
| `@tanstack/react-store` / `@tanstack/store` | 0.11.4 / 0.11.3 | https://github.com/TanStack/store | MIT | Store runtime used by router/state integration. |
| `scheduler` | 0.28.0 | https://github.com/react/react | MIT | React scheduling runtime. |
| `esbuild` / `@esbuild/linux-x64` | 0.28.2 | https://github.com/evanw/esbuild | MIT | Build/dev bundler dependency. |
| `lightningcss` / `lightningcss-linux-x64-gnu` | 1.33.0 | https://github.com/parcel-bundler/lightningcss | **MPL-2.0** | CSS processing/binary used by build tooling; MPL-2.0 is weak/file-level copyleft. Preserve license and make covered source available if distributed. Flag for review of build artifacts. |
| `caniuse-lite` | 1.0.30001833 | https://github.com/browserslist/caniuse-lite | **CC-BY-4.0** | Browser compatibility data used by build tooling; attribution required if data is redistributed. |
| `baseline-browser-mapping` | 2.11.44 | https://github.com/web-platform-dx/baseline-browser-mapping | Apache-2.0 | Browser-data transitive package; retain notices if redistributed. |
| `graceful-fs` | 4.2.12 | https://github.com/isaacs/node-graceful-fs | BlueOak-1.0.0 | Build/tooling transitive dependency; retain license text. |
| `isbot` | 5.2.5 | https://github.com/omrilotan/isbot | Unlicense | Server/bot detection transitive package; retain notice as a courtesy and for provenance. |
| `diff` | 9.0.0 | https://github.com/kpdecker/jsdiff | BSD-3-Clause | Tooling transitive dependency. |
| `source-map` / `source-map-js` | 0.7.6 / 1.3.0 | https://github.com/mozilla/source-map / https://github.com/7rulnik/source-map-js | BSD-3-Clause | Build/tooling transitive dependencies. |
| `ws` | 8.23.2 | https://github.com/websockets/ws | MIT | WebSocket dependency of OpenAI SDK/tooling. |
| `chokidar` | 5.0.0 | https://github.com/paulmillr/chokidar | MIT | Build watch tooling. |
| `jiti` | 2.7.0 | https://github.com/unjs/jiti | MIT | Runtime TS/config loader used by tooling. |
| `h3` | 2.0.1-rc.22 | https://github.com/h3js/h3 | MIT | Nitro server transitive dependency (release-candidate version). |
| `rolldown` / `@rolldown/binding-linux-x64-gnu` | 1.4.0 / 1.5.0 (two installed versions) | https://github.com/rolldown/rolldown | MIT | Build bundler transitive dependencies. |
| `clsx` | 2.1.1 | https://github.com/lukeed/clsx | MIT | Utility transitive dependency (via OpenUI). |
| `argparse` | 2.0.1 | https://github.com/nodeca/argparse | Python-2.0 | Tooling transitive dependency; retain Python-2.0 license text. |
| `@openuidev/*` family | see Section 5 | https://github.com/thesysdev/openui | MIT | Retain Thesys Inc. notices for all installed OpenUI packages. |

## 4. External datasets, fonts and non-npm materials

### 4.1 SoccerTrack v2 dataset and annotations

- Official project: https://atomscott.github.io/SoccerTrack-v2/
- GitHub: https://github.com/AtomScott/SoccerTrack-v2
- Dataset license: **Creative Commons Attribution 4.0 International (CC BY 4.0)** — https://creativecommons.org/licenses/by/4.0/
- Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii.
- The dataset and annotations are not owned by TOUCHLINE and are not relicensed under the TOUCHLINE proprietary evaluation license. Attribution and change notices must remain with any copies or derivative forms.

Required attribution/change statement for the prepared local replay:

> SoccerTrack v2 — A Full-Pitch Panoramic Video Dataset for Game State Reconstruction and Ball Action Spotting.
>
> Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii.
>
> Source: https://atomscott.github.io/SoccerTrack-v2/
>
> Licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/
>
> Changes: Selected match 117093 annotations were filtered, sampled at 5 Hz (every fifth 25 fps source frame) and transformed into a compact local replay format for TOUCHLINE. Second-half pitch coordinates were rotated 180 degrees into TOUCHLINE's canonical home-attacks-left-to-right orientation. Recorded BAS ball-action events, identifiers and source timestamps were preserved where applicable. Where a complete GSR JSON mirror was unavailable due to mirror quota, official raw pitch-space tracking annotations from the same SoccerTrack v2 match folder were used after validation against the available GSR prefix. TOUCHLINE claims no ownership over the dataset or annotations.

**Location and distribution:** `src/data/soccertrack/117093.replay.json` and `src/data/soccertrack/manifest.json` contain derived/recorded dataset materials and must remain accompanied by the CC BY 4.0 attribution and change statement. Raw downloaded dataset files are cached under `.data/soccertrack/` (currently ~233 MB locally) and `.data/` is listed in `.gitignore`; keep raw dataset files outside the Git repository and do not commit `.data/` or `.env`. The current workspace has no `.git` metadata directory, so verify ignore rules when a repository is initialized.

### 4.2 Fonts

`src/styles.css` imports `DM Sans` and `Teko` remotely from Google Fonts:

`https://fonts.googleapis.com/css2?family=DM+Sans:...&family=Teko:...&display=swap`

No font files are bundled in the repository. The remote stylesheet/service is subject to Google Fonts terms and the fonts' upstream licenses (commonly SIL Open Font License 1.1 for these families; confirm the upstream font metadata before commercial distribution). For production reliability and license clarity, evaluate self-hosting the fonts with their OFL license files.
[REVIEW FLAG — confirm Google Fonts terms and upstream font licenses, and decide whether to self-host.]

### 4.3 Design-engineering skill files

`.agents/skills/` and `skills-lock.json` record 22 skills sourced from the GitHub repository `emilkowalski/skills` at commit `26190d575e94a9d5842012a141438fa64ae6ae7b`. These are development guidance files, not runtime application dependencies. No license file was found inside the installed `.agents/skills/` copies during this audit. Inspect the upstream repository's license before redistributing those files; keep the source/commit metadata in `skills-lock.json`.
[REVIEW FLAG — third-party skill files: no license file found in installed copies; verify upstream terms or exclude `.agents/` from distributions if not needed at runtime.]

### 4.4 Runtime and standard-library components

- The project uses the host **Node.js** runtime (including built-in `node:sqlite`, `node:fs`, `node:http` etc.); Node.js is not bundled in this repository and is subject to its own license and notices for the distributed runtime.
- `scripts/prepare_soccertrack_match.py` imports only Python standard-library modules (`argparse`, `collections`, `json`, `math`, `os`, `pathlib`, `re`, `sys`, `time`, `typing`, `xml`) and uses no third-party Python package.
- `tests/match-timeline.test.ts` uses Node built-ins and installed npm packages only.

### 4.5 Third-party license files

The original `LICENSE`, `LICENSE.md`, `LICENSE.txt`, `NOTICE` and related files inside `node_modules/` are kept unchanged. This document summarizes them and does not replace them. A complete installed dependency inventory is included in Section 5 so that notices can be preserved in source and production distributions.

## 5. Complete installed dependency inventory

Generated from the current `node_modules/.pnpm` tree (175 unique package/version entries; 23 direct and 152 transitive entries). License names are reproduced from package metadata. "Direct" means listed in root `package.json`; all other entries are transitive. Every entry retains its original license and notice files in its installed package directory.

| Package | Version | License | Scope | Repository / official metadata URL |
| --- | --- | --- | --- | --- |
| `@biomejs/biome` | 2.4.5 | MIT OR Apache-2.0 | direct | https://github.com/biomejs/biome.git |
| `@openuidev/react-lang` | 1.3.0 | MIT | direct | https://github.com/thesysdev/openui.git |
| `@tailwindcss/typography` | 0.5.20 | MIT | direct | https://github.com/tailwindlabs/tailwindcss-typography |
| `@tailwindcss/vite` | 4.3.5 | MIT | direct | https://github.com/tailwindlabs/tailwindcss.git |
| `@tanstack/devtools-vite` | 0.8.7 | MIT | direct | https://github.com/TanStack/devtools.git |
| `@tanstack/react-devtools` | 0.10.15 | MIT | direct | https://github.com/TanStack/devtools.git |
| `@tanstack/react-router` | 1.171.0 | MIT | direct | https://github.com/TanStack/router.git |
| `@tanstack/react-router-devtools` | 1.167.5 | MIT | direct | https://github.com/TanStack/router.git |
| `@tanstack/react-start` | 1.170.1 | MIT | direct | https://github.com/TanStack/router.git |
| `@types/node` | 22.20.8 | MIT | direct | https://github.com/DefinitelyTyped/DefinitelyTyped.git |
| `@types/react` | 19.3.3 | MIT | direct | https://github.com/DefinitelyTyped/DefinitelyTyped.git |
| `@types/react-dom` | 19.3.0 | MIT | direct | https://github.com/DefinitelyTyped/DefinitelyTyped.git |
| `@vitejs/plugin-react` | 6.3.1 | MIT | direct | https://github.com/vitejs/vite-plugin-react.git |
| `lucide-react` | 1.92.0 | ISC | direct | https://github.com/lucide-icons/lucide.git |
| `nitro` | 3.0.260610-beta | MIT | direct | nitrojs/nitro |
| `openai` | 7.74.0 | Apache-2.0 | direct | https://github.com/openai/openai-node |
| `react` | 19.3.1 | MIT | direct | https://github.com/react/react.git |
| `react-dom` | 19.3.1 | MIT | direct | https://github.com/react/react.git |
| `tailwindcss` | 4.3.5 | MIT | direct | https://github.com/tailwindlabs/tailwindcss.git |
| `tsx` | 4.23.16 | MIT | direct | privatenumber/tsx |
| `typescript` | 6.0.3 | Apache-2.0 | direct | https://github.com/microsoft/TypeScript.git |
| `vite` | 8.4.3 | MIT | direct | https://github.com/vitejs/vite.git |
| `zod` | 4.6.7 | MIT | direct | https://github.com/colinhacks/zod.git |
| `@babel/code-frame` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/code-frame` | 7.29.7 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/compat-data` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/core` | 7.29.19 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/generator` | 7.29.19 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-compilation-targets` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-globals` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-module-imports` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-module-transforms` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-string-parser` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-validator-identifier` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helper-validator-option` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/helpers` | 7.29.19 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/parser` | 7.29.19 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/template` | 7.29.17 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/traverse` | 7.29.18 | MIT | transitive | https://github.com/babel/babel.git |
| `@babel/types` | 7.29.18 | MIT | transitive | https://github.com/babel/babel.git |
| `@biomejs/cli-linux-x64` | 2.4.5 | MIT OR Apache-2.0 | transitive | https://github.com/biomejs/biome.git |
| `@esbuild/linux-x64` | 0.28.2 | MIT | transitive | https://github.com/evanw/esbuild.git |
| `@jridgewell/gen-mapping` | 0.3.13 | MIT | transitive | https://github.com/jridgewell/sourcemaps.git |
| `@jridgewell/remapping` | 2.3.5 | MIT | transitive | https://github.com/jridgewell/sourcemaps.git |
| `@jridgewell/resolve-uri` | 3.1.3 | MIT | transitive | https://github.com/jridgewell/resolve-uri |
| `@jridgewell/sourcemap-codec` | 1.6.0 | MIT | transitive | https://github.com/jridgewell/sourcemaps.git |
| `@jridgewell/trace-mapping` | 0.3.31 | MIT | transitive | https://github.com/jridgewell/sourcemaps.git |
| `@neodrag/core` | 3.0.0-next.11 | MIT | transitive | https://github.com/PuruVJ/neodrag.git |
| `@oozcitak/dom` | 3.0.1 | MIT | transitive | https://github.com/oozcitak/dom.git |
| `@oozcitak/infra` | 3.0.1 | MIT | transitive | https://github.com/oozcitak/infra.git |
| `@oozcitak/url` | 4.0.2 | MIT | transitive | https://github.com/oozcitak/url.git |
| `@oozcitak/util` | 11.0.3 | MIT | transitive | https://github.com/oozcitak/util.git |
| `@openuidev/devtools` | 0.3.2 | MIT | transitive | https://github.com/thesysdev/openui.git |
| `@openuidev/lang-core` | 1.3.0 | MIT | transitive | https://github.com/thesysdev/openui.git |
| `@openuidev/observability` | 0.0.4 | MIT | transitive | https://github.com/thesysdev/openui.git |
| `@oxc-parser/binding-linux-x64-gnu` | 0.120.0 | MIT | transitive | https://github.com/oxc-project/oxc.git |
| `@oxc-project/types` | 0.120.0 | MIT | transitive | https://github.com/oxc-project/oxc.git |
| `@oxc-project/types` | 0.161.0 | MIT | transitive | https://github.com/oxc-project/oxc.git |
| `@oxc-project/types` | 0.162.0 | MIT | transitive | https://github.com/oxc-project/oxc.git |
| `@rolldown/binding-linux-x64-gnu` | 1.4.0 | MIT | transitive | https://github.com/rolldown/rolldown.git |
| `@rolldown/binding-linux-x64-gnu` | 1.5.0 | MIT | transitive | https://github.com/rolldown/rolldown.git |
| `@rolldown/pluginutils` | 1.1.2 | MIT | transitive | https://github.com/rolldown/plugins.git |
| `@tailwindcss/node` | 4.3.5 | MIT | transitive | https://github.com/tailwindlabs/tailwindcss.git |
| `@tailwindcss/oxide` | 4.3.5 | MIT | transitive | https://github.com/tailwindlabs/tailwindcss.git |
| `@tailwindcss/oxide-wasm32-wasi` | 4.3.5 | MIT | transitive | https://github.com/tailwindlabs/tailwindcss.git |
| `@tanstack/devtools` | 0.17.0 | MIT | transitive | https://github.com/TanStack/devtools.git |
| `@tanstack/devtools-bundler-core` | 0.1.4 | MIT | transitive | https://github.com/TanStack/devtools.git |
| `@tanstack/devtools-client` | 0.0.8 | MIT | transitive | https://github.com/TanStack/devtools.git |
| `@tanstack/devtools-event-bus` | 0.4.3 | MIT | transitive | https://github.com/TanStack/devtools.git |
| `@tanstack/devtools-event-client` | 0.5.1 | MIT | transitive | https://github.com/TanStack/devtools.git |
| `@tanstack/history` | 1.162.5 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/react-start-client` | 1.168.46 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/react-start-rsc` | 0.1.70 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/react-start-server` | 1.167.53 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/react-store` | 0.11.4 | MIT | transitive | https://github.com/TanStack/store.git |
| `@tanstack/router-core` | 1.172.0 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/router-devtools-core` | 1.168.5 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/router-generator` | 1.169.1 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/router-plugin` | 1.170.1 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/router-utils` | 1.163.0 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/start-client-core` | 1.170.40 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/start-fn-stubs` | 1.162.0 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/start-plugin-core` | 1.173.1 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/start-server-core` | 1.169.46 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/start-storage-context` | 1.167.42 | MIT | transitive | https://github.com/TanStack/router.git |
| `@tanstack/store` | 0.11.3 | MIT | transitive | https://github.com/TanStack/store.git |
| `@tanstack/virtual-file-routes` | 1.162.0 | MIT | transitive | https://github.com/TanStack/router.git |
| `ansis` | 4.5.0 | ISC | transitive | webdiscus/ansis |
| `argparse` | 2.0.1 | Python-2.0 | transitive | nodeca/argparse |
| `babel-dead-code-elimination` | 1.0.12 | MIT | transitive | pcattori/babel-dead-code-elimination |
| `baseline-browser-mapping` | 2.11.44 | Apache-2.0 | transitive | https://github.com/web-platform-dx/baseline-browser-mapping.git |
| `browserslist` | 4.29.6 | MIT | transitive | browserslist/browserslist |
| `caniuse-lite` | 1.0.30001833 | CC-BY-4.0 | transitive | browserslist/caniuse-lite |
| `chalk` | 5.6.2 | MIT | transitive | chalk/chalk |
| `chokidar` | 5.0.0 | MIT | transitive | https://github.com/paulmillr/chokidar.git |
| `clsx` | 2.1.1 | MIT | transitive | lukeed/clsx |
| `consola` | 3.4.2 | MIT | transitive | unjs/consola |
| `convert-source-map` | 2.0.0 | MIT | transitive | https://github.com/thlorenz/convert-source-map.git |
| `cookie-es` | 3.1.1 | MIT | transitive | unjs/cookie-es |
| `crossws` | 0.4.17 | MIT | transitive | h3js/crossws |
| `cssesc` | 3.0.0 | MIT | transitive | https://github.com/mathiasbynens/cssesc.git |
| `csstype` | 3.2.4 | MIT | transitive | https://github.com/frenic/csstype |
| `db0` | 0.3.4 | MIT | transitive | unjs/db0 |
| `debug` | 4.4.3 | MIT | transitive | https://github.com/debug-js/debug.git |
| `detect-libc` | 2.1.2 | Apache-2.0 | transitive | https://github.com/lovell/detect-libc.git |
| `diff` | 9.0.0 | BSD-3-Clause | transitive | https://github.com/kpdecker/jsdiff.git |
| `electron-to-chromium` | 1.5.506 | ISC | transitive | https://github.com/Kilian/electron-to-chromium.git |
| `enhanced-resolve` | 5.27.2 | MIT | transitive | https://github.com/webpack/enhanced-resolve.git |
| `env-runner` | 0.1.16 | MIT | transitive | unjs/env-runner |
| `esbuild` | 0.28.2 | MIT | transitive | https://github.com/evanw/esbuild.git |
| `escalade` | 3.2.0 | MIT | transitive | lukeed/escalade |
| `exsolve` | 1.3.1 | MIT | transitive | unjs/exsolve |
| `fdir` | 6.5.0 | MIT | transitive | https://github.com/thecodrr/fdir.git |
| `fetchdts` | 0.2.2 | MIT | transitive | danielroe/fetchdts |
| `gensync` | 1.0.0-beta.2 | MIT | transitive | https://github.com/loganfsmyth/gensync.git |
| `goober` | 2.2.0 | MIT | transitive | https://github.com/cristianbote/goober |
| `graceful-fs` | 4.2.12 | BlueOak-1.0.0 | transitive | https://github.com/isaacs/node-graceful-fs |
| `h3` | 2.0.1-rc.22 | MIT | transitive | h3js/h3 |
| `hookable` | 6.1.2 | MIT | transitive | unjs/hookable |
| `httpxy` | 0.5.6 | MIT | transitive | unjs/httpxy |
| `isbot` | 5.2.5 | Unlicense | transitive | https://github.com/omrilotan/isbot.git |
| `jiti` | 2.7.0 | MIT | transitive | unjs/jiti |
| `js-tokens` | 4.0.0 | MIT | transitive | lydell/js-tokens |
| `js-yaml` | 4.3.3 | MIT | transitive | nodeca/js-yaml |
| `jsesc` | 3.1.0 | MIT | transitive | https://github.com/mathiasbynens/jsesc.git |
| `json5` | 2.2.3 | MIT | transitive | https://github.com/json5/json5.git |
| `launch-editor` | 2.14.2 | MIT | transitive | https://github.com/vitejs/launch-editor.git |
| `lightningcss` | 1.33.0 | MPL-2.0 | transitive | https://github.com/parcel-bundler/lightningcss.git |
| `lightningcss-linux-x64-gnu` | 1.33.0 | MPL-2.0 | transitive | https://github.com/parcel-bundler/lightningcss.git |
| `lru-cache` | 5.1.1 | ISC | transitive | https://github.com/isaacs/node-lru-cache.git |
| `lucide-react` | 0.575.0 | ISC | transitive | https://github.com/lucide-icons/lucide.git |
| `magic-string` | 0.30.21 | MIT | transitive | https://github.com/Rich-Harris/magic-string.git |
| `magic-string` | 1.4.5 | MIT | transitive | https://github.com/Rich-Harris/magic-string.git |
| `ms` | 2.1.3 | MIT | transitive | vercel/ms |
| `nanoid` | 3.3.20 | MIT | transitive | ai/nanoid |
| `nf3` | 0.3.24 | MIT | transitive | unjs/nf3 |
| `node-releases` | 2.0.69 | MIT | transitive | https://github.com/chicoxyzzy/node-releases.git |
| `ocache` | 0.1.5 | MIT | transitive | unjs/ocache |
| `ofetch` | 2.0.0-alpha.3 | MIT | transitive | unjs/ofetch |
| `ohash` | 2.0.12 | MIT | transitive | unjs/ohash |
| `oxc-parser` | 0.120.0 | MIT | transitive | https://github.com/oxc-project/oxc.git |
| `pathe` | 2.0.3 | MIT | transitive | unjs/pathe |
| `picocolors` | 1.1.1 | ISC | transitive | alexeyraspopov/picocolors |
| `picomatch` | 4.0.7 | MIT | transitive | micromatch/picomatch |
| `postcss` | 8.5.35 | MIT | transitive | postcss/postcss |
| `postcss-selector-parser` | 6.0.10 | MIT | transitive | postcss/postcss-selector-parser |
| `prettier` | 3.10.3 | MIT | transitive | prettier/prettier |
| `readdirp` | 5.1.1 | MIT | transitive | https://github.com/paulmillr/readdirp.git |
| `rolldown` | 1.4.0 | MIT | transitive | https://github.com/rolldown/rolldown.git |
| `rolldown` | 1.5.0 | MIT | transitive | https://github.com/rolldown/rolldown.git |
| `rou3` | 0.8.1 | MIT | transitive | h3js/rou3 |
| `scheduler` | 0.28.0 | MIT | transitive | https://github.com/react/react.git |
| `semver` | 6.3.2 | ISC | transitive | https://github.com/npm/node-semver.git |
| `seroval` | 1.9.4 | MIT | transitive | https://github.com/lxsmnsyc/seroval.git |
| `seroval-plugins` | 1.9.1 | MIT | transitive | https://github.com/lxsmnsyc/seroval.git |
| `shell-quote` | 1.12.0 | MIT | transitive | https://github.com/ljharb/shell-quote.git |
| `source-map` | 0.7.6 | BSD-3-Clause | transitive | https://github.com/mozilla/source-map.git |
| `source-map-js` | 1.3.0 | BSD-3-Clause | transitive | 7rulnik/source-map-js |
| `srvx` | 0.11.22 | MIT | transitive | h3js/srvx |
| `srvx` | 1.0.10 | MIT | transitive | h3js/srvx |
| `tapable` | 2.3.6 | MIT | transitive | https://github.com/webpack/tapable.git |
| `tinyglobby` | 0.2.17 | MIT | transitive | https://github.com/SuperchupuDev/tinyglobby.git |
| `ufo` | 1.6.4 | MIT | transitive | unjs/ufo |
| `undici-types` | 6.21.0 | MIT | transitive | https://github.com/nodejs/undici.git |
| `unenv` | 2.0.0-rc.24 | MIT | transitive | unjs/unenv |
| `unplugin` | 3.7.0 | MIT | transitive | https://github.com/unjs/unplugin.git |
| `unstorage` | 2.0.0-alpha.7 | MIT | transitive | unjs/unstorage |
| `update-browserslist-db` | 1.4.0 | MIT | transitive | browserslist/update-db |
| `use-sync-external-store` | 1.7.0 | MIT | transitive | https://github.com/react/react.git |
| `util-deprecate` | 1.0.2 | MIT | transitive | https://github.com/TooTallNate/util-deprecate.git |
| `vitefu` | 1.1.4 | MIT | transitive | https://github.com/svitejs/vitefu.git |
| `webpack-virtual-modules` | 0.6.2 | MIT | transitive | https://github.com/sysgears/webpack-virtual-modules.git |
| `ws` | 8.23.2 | MIT | transitive | https://github.com/websockets/ws.git |
| `xmlbuilder2` | 4.1.0 | MIT | transitive | https://github.com/oozcitak/xmlbuilder2.git |
| `yallist` | 3.1.1 | ISC | transitive | https://github.com/isaacs/yallist.git |

## 6. Audit flags and unresolved licensing questions

1. **MPL-2.0 build dependency (`lightningcss`, `lightningcss-linux-x64-gnu`):** verify whether any covered source/binary is redistributed in production builds and preserve the MPL-2.0 license plus source-availability obligations for covered files. This is build tooling and is not part of TOUCHLINE's original application code.
2. **CC-BY-4.0 data (`caniuse-lite`):** if browser data or build artifacts carrying this data are distributed, provide the required attribution. Confirm whether it is only a build-time tool dependency.
3. **Multiple `lucide-react` versions:** direct 1.92.0 and transitive 0.575.0 (via `@openuidev/devtools`). Retain the ISC/Feather license notices for both if bundled; deduplicate in a future dependency update only through normal review, not by stripping notices.
4. **Beta/release-candidate packages (`nitro` 3.0.260610-beta, `h3` 2.0.1-rc.22, `ofetch` 2.0.0-alpha.3):** legal terms are read from the installed package licenses (MIT), but stability/security and future license changes should be reviewed before commercial launch; notify the team of any version updates.
5. **OpenAI / OpenUI Gateway output terms:** the `openai` SDK is Apache-2.0, and `@openuidev/react-lang` is MIT. Model outputs and gateway service terms may impose separate contractual terms; they are not claimed as TOUCHLINE-owned copyright. Confirm provider terms and retention/data-processing obligations before commercial launch.
6. **SoccerTrack v2 derived replay and manifest:** keep the CC BY 4.0 attribution/change statement with every copy; do not commit raw downloads (`.data/` is ignored). Confirm whether distribution of the compact replay JSON and manifest requires additional dataset notices beyond the attribution retained in the app and README.
7. **Google Fonts / font licenses:** verify upstream font licenses and self-hosting terms; the repository contains no local font license files.
8. **`.agents/skills` guidance files:** no license file was found in installed copies; confirm the upstream `emilkowalski/skills` license or exclude the skill files from any distributed package.
9. **No third-party charting or component kit:** custom charts and SVG pitch components are TOUCHLINE code and should be reviewed under `IP_OWNERSHIP.md`, not assumed to be third-party licensed.
10. **Third-party notice delivery:** this file should be included with any permitted evaluation or commercial distribution that includes bundled third-party code/data; confirm which npm packages are included in the final production bundle and reproduce required license/NOTICE files there.
11. **Python script:** uses standard library only; if dependencies are added later, update this notice.
