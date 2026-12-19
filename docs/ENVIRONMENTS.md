# HabitTracker environments and releases

Use Node 24, npm, OpenSSH, SCP and tar. The [deployment client](../scripts/environment.cjs) uses SSH alias `web-app-ubuntu-24` for the Ubuntu account. Configure that alias locally on machines authorized for deployment. Local builds and mock tests require no SSH credentials.

| Property | Dev | Prod |
| --- | --- | --- |
| Public host | [habit-tracker-dev.jrstudio-sw.com](https://habit-tracker-dev.jrstudio-sw.com) | [habit-tracker.jrstudio-sw.com](https://habit-tracker.jrstudio-sw.com) |
| Service | `habittracker-dev` | `habittracker` |
| Loopback endpoint | `127.0.0.1:3189` | `127.0.0.1:3187` |
| Root | `/srv/habittracker-dev` | `/home/ubuntu/habittracker` |
| Lifetime | Four hours per start | Continuous |

Each root has its own `current`, `releases`, `config/app.env` and `data/habittracker.sqlite`. Dev has a dedicated Linux user, Access audience, owner ID, PWA name and cache prefix. Use fictional fixtures only. Never copy data or configuration between environments.

Both services share the host, tunnel and Hermes API at `127.0.0.1:8642`. Their session and retry keys are separate. Dev allows one concurrent inference. Model capacity and quotas are shared. Keep automated checks on mocks. During Dev work never restart Prod, Hermes or the shared tunnel, or change Hermes settings.

## First-time Dev setup

For an existing installation, start with `npm run dev:status`. Use these setup steps only for new provisioning.

1. Create a separate self-hosted Cloudflare Access application covering the entire Dev hostname. Apply the existing owner email policy. Use its own application audience (AUD).
2. Run `npm run deploy:dev` for a reviewed candidate. The [remote manager](../deploy/ubuntu/manage.py) provisions the service on a host with the existing production installation. Until Dev Access is configured, the health endpoint is available and authenticated routes fail closed.
3. Run `npm run dev:access -- <dev-aud>` with the 64-character Dev audience. This restarts Dev and rejects the production AUD.
4. Add a published application route on the existing `habittracker-ubuntu` tunnel for the Dev host. Use `http://127.0.0.1:3189` and leave the path empty. Verify sign-in, the DEV label and the isolated data set.

## Daily operations

| Command | Result |
| --- | --- |
| `npm run dev:status` | Inspect service state, runtime limits, release hash and Access configuration. |
| `npm run dev:start` | Start or restart Dev and reset the four-hour timer. After expiry systemd may report a timeout. Data persists. |
| `npm run dev:stop` | Stop Dev early. |
| `npm run dev:seed` | Add a synthetic task only if Dev has no task document. Restarts Dev. |
| `npm run dev:reset -- --confirm-dev` | Delete all Dev task and expense documents, including Coins and shop data. Close Dev clients first and obtain explicit reset authorization. Restarts Dev. |
| `npm run deploy:dev` | Run lint, type checks, tests, Web build and packaging. Transfer the archive and service unit, verify hashes, switch releases, restart Dev and check health. |

After independent implementation approval, test the candidate in Dev and record its full SHA-256, the acceptance evidence and any outstanding checks. Keep the build identifier separate from the Git commit and the review digest. For changes to the release manager also run `python3 -B deploy/ubuntu/test_manage.py` on Linux for archive validation and simulated rollback.

## Production release

Only an explicit owner request to deploy to Prod or go live authorizes the specific accepted Dev artifact. Commit, push, merge, review and Dev acceptance confer no release authority. Check the current Dev SHA-256 against the accepted build. Verify passing tests, lint, type checks, Web build, sign-in, data compatibility and a working previous release. If the candidate changed, require fresh acceptance.

Run `npm run deploy:prod -- <accepted-dev-sha256> --confirm-prod`. The manager checks the candidate, archive and rollback path, takes an online SQLite backup and runs `quick_check` before switching. Require a verified snapshot, healthy service, configured Access, a 401 from the unauthenticated protected API and the requested running hash. A switch failure triggers automatic recovery to the previous release. Verify the public Access redirect separately.

For an explicitly requested rollback run `npm run rollback:prod -- <current-prod-sha256> --confirm-prod`. The argument identifies the running build being rolled back. Check the recovered build and health. Code rollback retains current data. Incompatible schema changes require a separate recovery plan.
