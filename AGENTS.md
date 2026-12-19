# HabitTracker development guide

HabitTracker is an Expo/React Native application with an installable web app. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Start here

Codex and Antigravity share this guide. Open the repository root. Use the [same-checkout workflow](.agents/workflow.md) and inspect `.agents/handoff.local.md` if present, including when Git ignores it. Check the working branch, staged and unstaged changes and untracked files before editing. Only one tool writes at a time.

For each change, explicitly delegate **design review before implementation** and **implementation review before delivery** to a different model in the same tool. Follow the [read-only review instructions](.agents/review.md). Wait for APPROVE at both gates. Record blockers and next actions in the local note. Never approve your own work.

| Work | Read first |
| --- | --- |
| Setup, testing, runtime boundaries | [Development](docs/DEVELOPMENT.md) and [system decisions](docs/SYSTEM-DESIGN.md) |
| Tasks, history, rewards, redemptions | [Tasks](docs/specs/tasks.md), [Coins](docs/specs/coins.md), [shop](docs/specs/shop.md) |
| Chat, Hermes, account data, PWA | [Expenses](docs/specs/expenses.md) and [synchronization](docs/specs/synchronization.md) |
| Screens and interactions | [UI style](docs/UI-STYLE.md) and the relevant feature spec |
| Environment operations and releases | [Environment runbook](docs/ENVIRONMENTS.md) |

Use English for technical documents. Keep the [user guide](README.md) and user-facing copy in Traditional Chinese. When changing a behavior, update its spec and check the referenced tests.

## Design documentation

- Follow [the approved design doc template](docs/templates/DESIGN-DOC.md) for every new or revised design document. Keep the 11 sections in order and repeat the seven-part decision block for each major choice. Replace the writing prompts with project-specific content.
- Focus on decisions, alternatives, rationale, trade-offs, consequences, and revisit criteria. Keep implementation snapshots, code listings, and deployment instructions in separate documents.
- Write all design documents in English, including headings, diagrams, tables, captions, and future revisions. Preserve verbatim source material such as runtime prompts, UI strings, and test inputs in its original language, with English context.

## Environment and release policy

- Continue the current development branch during handoff. For new work prefer `feature/<topic>`, `fix/<topic>` or `docs/<topic>`, subject to host branch requirements.
- Fixes, features, refactors and testing target Dev only. Deploy application changes with `npm run deploy:dev`. Never test against production records or invoke live Hermes from automation.
- Commit, push, merge and Dev acceptance do not authorize production changes. Only an explicit request to deploy to Prod or go live authorizes promotion of the specific accepted Dev SHA-256. Require passing tests, lint, typecheck, Web build, verified SQLite backup and rollback readiness. Use the documented release commands, never copy Dev data, credentials or environment files into Prod.
- Never restart Prod, Hermes or the shared tunnel during Dev work.

## UI consistency

- All pages share the Bright/Night neutral/green themes in `src/theme.ts`, accessed through `src/Appearance.tsx`. Reuse their colors, spacing, typography, radii, and `ui` styles for cards, controls, inputs, and dialogs.
- Keep the dashboard, tasks, expense chat, settings, and privacy page visually consistent in both modes. Use semantic status/category colors where meaningful; switch the full interface together.
- Keep the task list prominent on the home screen and quick expense entry accessible above the mobile navigation or in the desktop right column.
- Keep interface copy concise and functional. Do not add decorative slogans, motivational subtitles, or filler paragraphs.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
