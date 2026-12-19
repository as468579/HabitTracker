# Account synchronization and PWA

## Data boundaries

- Cloudflare Access protects the Ubuntu application. The server validates the assertion signature, issuer, time, audience and allowed email, then maps the identity to the configured owner. Only the verified server supplies the internal user ID. Dev has its own audience and database.
- Each account has two independently versioned documents. The tasks document includes completion dates, Coins, shop items and redemption receipts. The expenses document includes entries and chat. An absent document reads as an empty store at revision zero.
- GET and same-origin JSON PUT use `/api/records/tasks` or `/api/records/expenses`. Send the observed revision and complete data. A successful conditional write advances the revision once. A conflict returns HTTP 409 with the latest snapshot. Review it before retrying user intent.
- Refresh on mount, every ten seconds and when the app returns to the foreground. Late reads must not replace a newer write. Failed synchronization blocks further writes until a refresh succeeds. Theme and font preferences stay on the device.
- The service worker caches the application shell. Authentication, private API responses and writes require the network. Production and Dev have separate origins, PWA identities and cache namespaces.

## Acceptance examples

- Open two clients at revision zero. One task update wins, the other receives the current revision. An expense save can succeed independently.
- Reject a missing assertion, forged identity or mismatched audience. A synthetic Dev update cannot affect the synthetic production fixture.
- Load a cached shell offline. Show the sync failure and recover from a successful refresh without claiming a pending save succeeded.

See [record API](../../server/records-api.ts), [client sync](../../src/cloud-store.ts), [cloud tests](../../tests/cloud.test.mjs), [Access tests](../../tests/ubuntu.test.cjs) and [PWA tests](../../tests/pwa.test.cjs).
