# TOUCHLINE — Intellectual Property Ownership Inventory (Internal)

**Status:** Internal working document — not a public claim of exclusive copyright and not legal advice.  
**Audit date:** 2026-12-17  
**Project owner / copyright holder:** `[PROJECT OWNER / COPYRIGHT HOLDER — TO BE CONFIRMED]`

This document records the ownership and licensing audit requested for TOUCHLINE so that the public `LICENSE`, `THIRD_PARTY_NOTICES.md` and README use accurate, defensible wording. It intentionally distinguishes what the project may own or control from AI-generated material, third-party licenses and business information that require separate treatment. The findings must be reviewed by qualified Colombian intellectual-property counsel before commercial launch.

## 1. Project ownership information to be confirmed

| Item | Current status / evidence | Action required |
| --- | --- | --- |
| Legal owner / copyright holder | Not recorded in the repository; represented only by the placeholder `[PROJECT OWNER / COPYRIGHT HOLDER — TO BE CONFIRMED]`. | Confirm the legal person or entity that will own and commercially exploit TOUCHLINE, and its formal registration/tax details if applicable. |
| Contributors and agreements | No `.git` metadata directory, commit history, author list, contributor agreement, employment agreement or contractor assignment was found. | Identify every human contributor and confirm written IP assignment/licence terms, confidentiality and moral-rights treatment under Colombian law. |
| AI tool/programme records | No complete file-by-file generation log is stored in the repository. Development was primarily performed with AI coding agents under human product direction, with human selection, review, integration and modifications. Environment/repo evidence includes an OpenCode-style agent workspace, `.env.example` OpenAI/OpenUI gateway settings, repo dependencies (`openai`, `@openuidev/react-lang`) and design skills installed from `emilkowalski/skills` via `skills-lock.json`. Exact model/provider per file or session should be confirmed from session/environment logs rather than inferred from code. | Preserve session/tool records, AI-provider terms and any enterprise agreements; confirm which model/provider authored or modified each material category. |
| Chain of title for original materials | No assignment deeds, registration certificates, trademark filings or ownership declarations were found. | Document human creative direction, selection and substantial modifications; execute contributor/IP assignments and consider trademark searches/registrations for TOUCHLINE branding. |
| Confidentiality / NDA framework | No NDA or trade-secret policy was found in the repository. | Put NDAs and confidentiality policies in place before sharing non-public commercial plans, credentials, customer data or proprietary engines. |

## 2. Original human contributions

Human contributions can be identified at the level of product direction and specifications supplied during development, not by unverified file-level authorship claims. The repository has no VCS history that independently proves who authored each line.

### 2.1 Evidenced or reported human product contributions

- **Product concept and commercial objective:** TOUCHLINE as a generative football tactical-analysis product for coaches and football staff, intended to become a commercial product.
- **Product specifications and feature selection:** requirements for the two supported investigations (first-half spatial occupation and recorded ball actions), the workspace/provider architecture, live/replay and stoppage clock behaviour, analysis-scope semantics, evidence inspection, iterative UX changes (floating composer drawer, timeline readability, borderless design system, inspection insights), and proprietary licensing strategy.
- **Architectural decisions and constraints:** retaining the existing `WORKSPACE_PROVIDER` architecture (`mock` / `openui`), preserving the existing match-data integration, choosing the SoccerTrack v2 recorded match preparation approach, separating provider SQLite stores for options/recent questions, keeping third-party attribution, and rejecting fabricated metrics/events.
- **Creative and editorial direction:** interface arrangements, copy/localisation choices, selecting the football-first terminology, choosing and refining the visual language, and reviewing/correcting generated outputs.
- **Integration, curation and modifications:** selecting sources and assets, reviewing generated code, requesting targeted changes, and integrating the dataset, OpenUI components, provider logic and legal notices.

### 2.2 Limits of this evidence

- The repository does not contain commit authorship, signed design briefs, contributor identities or a dated ownership log. Human involvement described above should be documented with dated specifications, design files, issue tickets, conversation records and contributor declarations.
- No claim is made here that every original-looking file was authored solely by a human. Many files were produced with AI coding agents and then reviewed or modified by humans. A file-by-file authorship matrix should be prepared with evidence if exclusive copyright ownership becomes commercially material.

## 3. AI-generated code and associated uncertainties

### 3.1 Materials primarily produced with AI coding agents

The project was developed primarily with AI coding agents under human product direction. Subject to confirmation from session logs, the following categories contain substantial AI-assisted/generated expression and should be treated as having **uncertain copyright protection** until reviewed by counsel:

- Most application source files under `src/` (React/TanStack routes and components, SVG pitch/chart components, OpenUI library schemas and components, workspace services/providers/context resolver, SQLite store, analytics, localisation and styling in `src/styles.css`).
- The test suite (`tests/match-timeline.test.ts`), scripts (`scripts/prepare_soccertrack_match.py`, `scripts/seed-workspace-db.ts`), generated/build configuration and documentation drafts, including the initial drafts of this licensing documentation.
- Generated or machine-produced artifacts such as `src/routeTree.gen.ts` and transformations such as `src/data/soccertrack/117093.replay.json` and `src/data/soccertrack/manifest.json`, which are also derived from third-party dataset material.
- Seed rows in the SQLite seed script contain project-curated labels/questions/metadata; the selection and wording may reflect human direction, but the seed script itself was developed in an AI-assisted workflow.

### 3.2 AI provider/tool limitations

- Automated output from AI providers does not, by itself, establish human authorship or guarantee that copyright vests in the project owner under Colombian law. Provider terms are contractual terms and should be reviewed separately; they are not a substitute for a copyright ownership analysis.
- Human selection, arrangement, editing, creative control and substantial modification of AI outputs may support protection in the resulting original expression in some circumstances, but the scope is fact-dependent and requires Colombian counsel review.
- No ownership is claimed over AI provider models, weights, tools, trade secrets or provider materials, or over any part of the project that belongs to third parties.
- The `LICENSE` uses contractual evaluation restrictions rather than asserting exclusive copyright over unprotectable AI-generated material. Those contractual restrictions should not be represented as creating copyright where none exists.

## 4. Third-party software and OpenUI integration

- A full dependency audit is in `THIRD_PARTY_NOTICES.md`. It records the installed direct and transitive packages, versions, licenses and attribution flags from `package.json`, `pnpm-lock.yaml` and `node_modules/.pnpm` (175 unique installed package/version entries at audit time).
- Relevant license families include MIT (OpenUI, React, TanStack, Tailwind, Nitro, Zod and others), ISC (Lucide), Apache-2.0 (OpenAI SDK, TypeScript, baseline-browser-mapping), MIT OR Apache-2.0 (Biome), BSD-3-Clause, MPL-2.0 (lightningcss build dependency), CC-BY-4.0 (caniuse-lite build data), Python-2.0 (argparse transitive), BlueOak-1.0.0 and Unlicense.
- **OpenUI:** TOUCHLINE uses `@openuidev/react-lang` 1.3.0 and transitive `@openuidev/lang-core`, `@openuidev/devtools` and `@openuidev/observability` under MIT (OpenUI/Thesys Inc. notices). TOUCHLINE's own component library, prompts, schemas and styling built on top of the OpenUI library are not OpenUI-owned; conversely, TOUCHLINE does not own the OpenUI runtime, name, logos or upstream documentation. Do not use OpenUI marks in a way that implies endorsement, and retain the upstream MIT notices.
- **No TanStack AI package is installed; no third-party charting library or standalone UI component kit is installed.** TOUCHLINE charts/pitch are custom SVG/React code; Tailwind CSS is the styling framework; icons come from `lucide-react`.
- **Build/design tooling flags:** lightningcss (MPL-2.0) and caniuse-lite (CC-BY-4.0) require license/attribution review if covered artifacts are distributed. `.agents/skills` guidance files came from `emilkowalski/skills` (commit recorded in `skills-lock.json`), have no license file in installed copies, and are not runtime application code; verify upstream terms or exclude them from distributions.
- All third-party licenses apply independently of TOUCHLINE's proprietary evaluation license; TOUCHLINE cannot relicense, restrict or claim ownership over third-party code or data.

## 5. SoccerTrack v2 data and attribution

- The Project uses SoccerTrack v2 match `117093` data and annotations (tracking/ball/BAS events and metadata) to build a compact local replay. The dataset, annotations and related materials are licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)** and are not owned by TOUCHLINE.
- Authors: Atom Scott, Ikuma Uchida, Kento Kuroda, Yufi Kim, and Keisuke Fujii. Source: https://atomscott.github.io/SoccerTrack-v2/ ; GitHub: https://github.com/AtomScott/SoccerTrack-v2.
- The current attribution/change statement is retained in `README.md`, the app credit panel and the replay/manifest metadata. Actual transformations: selected match annotations filtered, sampled at 5 Hz (every fifth 25 fps source frame), compact local replay export, second-half pitch coordinates rotated 180 degrees into canonical home-attacks-left-to-right orientation, BAS events and identifiers/source timestamps preserved where applicable; when complete GSR JSON mirror download was quota-blocked, official raw pitch-space tracking annotations from the same SoccerTrack v2 match folder were used after validation against the available GSR prefix. No ownership is claimed over the dataset or annotations.
- `src/data/soccertrack/117093.replay.json` and `manifest.json` are derived dataset materials distributed in the repository and must remain under CC BY 4.0 attribution/change notices; they are **not** proprietary TOUCHLINE material and must not be relicensed under `LICENSE`.
- Raw downloaded source files are cached locally under `.data/soccertrack/` (about 233 MB at audit time). `.data/` is listed in `.gitignore`; keep raw dataset files outside Git and out of production distributions unless separately permitted and documented. No `.git` directory currently exists, so confirm ignore rules when version control is initialized.
- The manifest is generated from upstream `docs/matches.json` labels and Hugging Face repository availability/size metadata; those source facts/identifiers remain attributable to SoccerTrack v2. The manifest schema/generation integration may contain TOUCHLINE-authored/assisted expression, but that does not imply ownership over the underlying dataset facts or metadata.
- Dataset-related contractual/legal questions (CC BY attribution sufficiency, database rights, privacy if match footage includes identifiable people) require counsel review before commercial use.

## 6. Original assets, components and documentation

- **Potentially original/protectable expression (subject to ownership and originality review):** original TOUCHLINE product name/branding strategy, custom football pitch and chart interfaces, component arrangements and interaction designs, original UI copy/localisation, workspace contract/architecture documentation, original analytics/UX specifications, and original visual compositions not taken from third parties. These are mixed human-AI outputs in many cases; record human creative direction and substantial modifications to support any ownership claim.
- **Third-party assets:** Lucide SVG icons (ISC); Google Fonts **DM Sans** and **Teko** loaded remotely via CSS `@import` (no font binaries in repo; upstream font licenses/OFL terms should be confirmed); OpenUI runtime; SoccerTrack v2 annotations; package documentation/lockfiles. No ownership is claimed over these.
- **Generated/derived artifacts:** `src/routeTree.gen.ts` is generated by TanStack tooling; `117093.replay.json` and `manifest.json` contain SoccerTrack-derived data; dependency license files remain in `node_modules`. Treat generated files and third-party notices with the corresponding upstream terms.
- **No registered trademarks, patents, design registrations or copyright registrations were found.** Do not state that any registration exists until actually filed/confirmed.

## 7. Confidential and proprietary business information

The repository is not itself a complete commercial business-information repository, but the following categories should be treated as confidential/proprietary business information and governed by separate NDAs, access controls and data-protection practices where applicable:

- `.env` (present locally, ignored by `.gitignore`) and any API keys, gateway credentials, tokens or deployment secrets — do not commit or include in distributions or legal notices. `.env.example` contains empty placeholders only.
- `.data/sqlite/mock.sqlite`, `.data/sqlite/openui.sqlite`, `.data/workspaces.json` and any cached dataset files under `.data/` (runtime state, provider options, saved analyses, raw cache). `.data/` is ignored and should remain outside public repositories.
- Future commercial terms, pricing, customer/partner lists, sales pipeline, market strategy, private product roadmap, evaluation agreements, model/provider commercial terms and non-public technical/analytics implementations.
- Internal prompts/provider configuration, evaluation datasets not licensed for public release, scoring/analytics engines, and future proprietary API/analytics business logic.
- `LICENSE` does not create a confidentiality obligation by itself; separate written NDAs/trade-secret controls are required. Contractual restrictions are not the same as statutory copyright ownership.

## 8. Future proprietary API and analytics engine boundaries

To strengthen commercial protection without making inaccurate ownership claims:

- Keep future proprietary analytics engines, scoring/rating models, calibration/training data, customer-specific rules and commercial API implementations in server-side private modules or separate repositories with clear access controls and minimal client exposure.
- Record human design/engineering contributions to proprietary components in dated specifications and design records; use contributor/contractor IP assignment and confidentiality agreements and track AI tool/provider usage under company policy.
- Do not integrate third-party open-source or dataset materials into proprietary modules without a license review; maintain a bill of materials/notices for every distributed build and keep third-party license files intact.
- Separate public/evaluation demo content from commercial customer data, internal business information and licensed third-party data; use explicit API terms, rate limiting, authentication and separate commercial licences rather than relying on the evaluation `LICENSE` alone.
- Consider trademark clearance/registration for TOUCHLINE branding, written commercial license templates, data-processing/privacy terms for customer data, and patent/design strategy only after counsel advice (ideas and abstract algorithms are not protected by copyright alone).

## 9. Distinctions that must remain explicit

| Category | What it is | What TOUCHLINE can claim/do | What it must not do |
| --- | --- | --- | --- |
| Copyright ownership | Exclusive rights in original, protectable expression owned or lawfully controlled by the Copyright Holder. | Reserve owned rights; license evaluation use; enforce copyright in protected original expression after ownership review. | Claim copyright over unprotectable AI output, third-party code/data, ideas, general football concepts or independently created features. |
| Contractual restrictions | License/access terms restricting permitted use of materials controlled by the owner (including evaluation-only use). | Condition access/use on evaluation terms, no commercial use, no redistribution, etc., to the extent legally enforceable. | Treat contract terms as creating copyright where none exists or overriding third-party licenses/mandatory law. |
| Third-party license permissions | Rights granted by open-source/data licenses (MIT, ISC, Apache-2.0, MPL-2.0, CC BY 4.0, etc.). | Comply with notices/attribution and preserve third-party license files. | Re-license, restrict or claim ownership of third-party materials; imply TOUCHLINE owns OpenUI, React, TanStack, SoccerTrack v2, etc. |
| Confidential business information | Non-public commercial/technical information protected by NDA/trade-secret/access controls. | Protect through confidentiality agreements, access controls and internal policies. | Rely on copyright alone to protect pricing, customer lists, secrets or know-how; include secrets in public notices. |
| Ideas, functionality, abstract algorithms | General football concepts, features, methods, principles, data formats, independently developed implementations. | Compete through execution, brand, data, contracts, secrecy and original expression. | Claim exclusive copyright or contractual ownership over ideas/functionality/independent implementations. |

## 10. Unresolved risks and Colombian counsel review list

1. **AI authorship / ownership chain:** Confirm the effect under Colombian law of AI-generated and human-AI mixed code and the sufficiency of human selection/modification records; confirm AI provider terms do not conflict with the intended commercial exploitation.
2. **Human contributor assignments:** No contributor/employment/contractor documents are present. Obtain signed assignments/licence-back, moral-rights consents and confidentiality terms from every identifiable contributor.
3. **License enforceability and acceptance:** Review the evaluation grant, acceptance-by-use mechanism, restrictions (commercial use, derivative works, redistribution, sublicensing, visual-asset reuse), termination, warranty disclaimers, governing law/venue and cross-border online evaluation context under Colombian contract/consumer/competition law.
4. **AI-output restrictions:** Confirm the `LICENSE` does not overstate copyright or create unenforceable restrictions over unprotectable AI-generated material, and consider whether separate contractual access terms and NDA are needed for confidentially shared materials.
5. **Third-party notice completeness:** Confirm which of the 175 installed packages/artifacts are actually distributed in production bundles; include required notices and license texts. Review MPL-2.0 (`lightningcss`), CC-BY-4.0 (`caniuse-lite`), Lucide dual notices, Apache-2.0 NOTICE obligations (`openai`, TypeScript), beta/RC packages, and no-license flags for `.agents/skills`.
6. **SoccerTrack v2 / CC BY 4.0:** Confirm attribution/change statement formatting and whether distribution of the derived replay/manifest and local cache complies; ensure raw files remain outside Git; review database/related rights and any privacy issues in match data/footage before commercial use.
7. **Fonts and third-party skill files:** Confirm Google Fonts terms and DM Sans/Teko upstream OFL licenses; decide on self-hosting; verify `emilkowalski/skills` license before redistributing `.agents/skills` or exclude it from distributions.
8. **Trademark and branding:** Search/register TOUCHLINE name/logo; do not claim registration until filed/granted; avoid implying OpenUI/Thesys/TanStack/SoccerTrack endorsement.
9. **Confidentiality/data protection:** Put NDAs and privacy/data-processing terms in place for commercial customer/match data, `.env` secrets, runtime databases and future proprietary analytics/API; `.env` and `.data/` must remain excluded from repositories and distributions.
10. **Commercial contracting:** Future commercial licenses, API terms, SLA/privacy/security schedules and contributor policies should be prepared separately by counsel; this evaluation `LICENSE` is not a commercial licence.
