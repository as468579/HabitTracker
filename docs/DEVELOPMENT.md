# HabitTracker development

Start in the folder containing [AGENTS.md](../AGENTS.md) and [package.json](../package.json). To continue unfinished work, follow the [handoff workflow](../.agents/workflow.md). For any change, use [independent review](../.agents/review.md) before implementation and after local verification.

## Local setup

Use Node 24 and npm. The package declares Node 22.13 or newer. Node 24 supports the built-in SQLite and TypeScript features used by the local scripts. Check the runtime in each tool's terminal. On Windows, use `npm.cmd` if PowerShell blocks `npm.ps1`.

```sh
node --version
npm --version
npm ci
npm start
```

Run `npm ci` on a fresh checkout or to restore dependencies from [the lockfile](../package-lock.json). Reuse a working install when switching tools. Use `npm run web` for Expo's frontend server, `npm run android` for a configured Android emulator or `npm run ios` on macOS. Check the SDK in the package file and follow the versioned documentation rule in the project guide.

For a built PWA with a local record API, run `npm run build:web` followed by `npm run preview:web`. Open [localhost:8083](http://localhost:8083). The preview uses a synthetic identity and persists records in `.expo/preview-records.sqlite`. Use fictional data. The preview command reads `.env.hermes.local` when present. Automated tests must use mocks and must never invoke a live model.

## Where to change behavior

| Area | Contract | Entry points |
| --- | --- | --- |
| Task periods, calendars and streaks | [Tasks](specs/tasks.md) | [Domain](../src/domain.ts), [tracker](../src/TrackerApp.tsx), [activity](../src/ActivityDashboard.tsx), [history](../src/TaskCalendar.tsx) |
| Basic rewards and bonus cycles | [Coins](specs/coins.md) | [Domain](../src/domain.ts), [bonuses](../src/bonuses.ts) |
| Catalog and redemptions | [Shop](specs/shop.md) | [Shop logic](../src/shop.ts), [shop screen](../src/ShopPage.tsx) |
| Quick entry, chat and manual corrections | [Expenses](specs/expenses.md) | [Shared session](../src/TrackerSession.tsx), [composer](../src/ExpenseChat.tsx), [Hermes adapter](../server/hermes.cjs) |
| Account data, conflicts and installation | [Synchronization](specs/synchronization.md) | [Cloud store](../src/cloud-store.ts), [records API](../server/records-api.ts), [service worker](../scripts/service-worker.template.js) |

The [Expo Router layout](../src/app/_layout.tsx) owns the providers. Home, Statistics, Expenses, Shop and Settings use the root route with a tab parameter. Preserve existing links including `/?tab=dashboard`, `/?tab=tasks` and `/?tab=expenses`. Check phone and desktop layouts against the [UI guide](UI-STYLE.md).

## Verification

Run lint and type checking for every task. For application changes, also run the tests and Web build. The test command explicitly names test files, so register new suites in the package script.

```sh
npm run lint
npm run typecheck
npm test
npm run build:web
```

For UI changes, check the affected flow with empty and populated fixtures, both themes, the largest font setting, keyboard input and a narrow screen. For persistence changes, include a stale second client and a retry after a lost response. Record actual results and any untested device behavior in the handoff.

Before a Git handoff, check `git status --short --untracked-files=all` and `git diff --cached --name-status`. Include new source, tests, deployment inputs, specs and review guides when preparing the authorized commit. Use explicit paths. Keep machine settings, local notes, secrets, databases, exports and build output private. A local build can pass with files missing from Git.

## Architecture and operations

The [Ubuntu service](../server/ubuntu.cjs) serves the PWA and API behind Cloudflare Access. It uses SQLite per environment and sends saved expense messages to Hermes. See [system decisions](SYSTEM-DESIGN.md) for rationale and the [environment runbook](ENVIRONMENTS.md) for deployment, acceptance and recovery.

The build also emits compatibility files for the earlier Worker. [Web hosting](WEB-APP.md), [D1 sync](CLOUD-SYNC.md) and [OpenClaw](OPENCLAW-EXPENSES.md) document historical paths. [Migration notes](UBUNTU-MIGRATION.md) describe the original cutover. Use the current runbook for live operations.

For mobile store preparation, consult [store release instructions](STORE-RELEASE.md) and run `npm run release:check` against the required publisher settings in [the sample environment](../.env.example). Store submission and Ubuntu Web deployment have separate release procedures.
