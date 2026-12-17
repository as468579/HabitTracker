# HabitTracker System Design

## 1. Overview

HabitTracker helps one owner track routines, earn and redeem Coins, and record expenses on a phone or computer. Its central design choice is to **keep facts that must agree in the same save**. Completing a task changes both the calendar and the balance. Recording lunch should be independent of either change.

This document explains the Ubuntu architecture. The [repository overview](../README.md) also covers the earlier Sites deployment. The decisions below describe the intended boundaries of the system, including the conditions for exposing Dev to a browser.

## 2. Problem Statement

The owner might finish a weekly task on Thursday, check the resulting balance on a laptop, then correct the completion from a phone. A useful tracker must answer three questions consistently. Did the owner meet the weekly obligation? On which day? How many Coins remain after the correction?

Expense entry introduces a different kind of uncertainty. A message can omit a price, arrive twice or refer to “yesterday” just before midnight. A retry must preserve the original meaning without creating another purchase. Changes to either workflow need a safe place to be tested alongside the owner's live data.

## 3. Goals and Non-Goals

| Goal | Observable outcome |
| --- | --- |
| Preserve the meaning of a completion | A weekly task earns credit once and appears on the day it was performed. |
| Keep balances explainable | The owner can reconcile earned rewards, closed-cycle bonuses and purchases after a correction. |
| Protect changes across devices | A stale device cannot silently overwrite a newer save or spend the same balance twice. |
| Make expense entry recoverable | Missing information prompts a question. Retrying the same saved message does not duplicate a successful entry. |
| Protect everyday use during development | Dev writes stay out of Prod, and only an explicitly approved artifact can be promoted. |

**Non-goals.** Shared accounts, transferable or cash-backed Coins, automatic merging of offline edits, and autonomous model access to account records are outside this design.

## 4. Constraints and Assumptions

**Constraints.** The owner needs an installable iPhone experience and desktop access. Both environments share a resource-constrained Ubuntu host and a Hermes service. Development cannot depend on real production records. The owner controls when a reviewed change goes live.

| Assumption | If it fails |
| --- | --- |
| One trusted owner controls the devices. | Sharing requires separate identities, permission checks and stronger server-side enforcement of reward rules. |
| Saved histories are small and simultaneous edits are uncommon. | Larger histories need partial reads and writes. Frequent conflicts require narrower transactions. |
| A connection is normally available when saving. | Offline entry needs a durable queue and an explicit rule for conflicting completions and purchases. |

## 5. High-Level Architecture

```mermaid
flowchart TB
  Owner[Phone or desktop] --> Access[Cloudflare Access]
  Access -->|Allowed request through Tunnel| App[HabitTracker application]
  App -->|Conditional save| Tasks[(Tasks, rewards and shop)]
  App -->|Conditional save| Ledger[(Expenses and messages)]
  App -->|Expense text and limited history| Hermes[Hermes]
  Hermes -->|Proposed entries or clarification| App
```

The diagram shows one environment. The two storage nodes represent independently versioned documents in one SQLite database. The browser computes views and proposes changes. The backend verifies identity, validates records and checks revisions before writing. Hermes receives only the conversation context supplied for interpretation and has no direct path to either document.

## 6. Key Design Decisions

### 6.1 Deliver one installable web application

#### Context

The phone is convenient for quick entry. The desktop offers more room to review trends. The owner expects both to show the same history.

#### Options Considered

Separate native and web applications offer more platform-specific controls but require coordinated releases. A progressive web app (PWA) shares the same workflows across devices.

#### Decision

Use a PWA backed by a common account history. Keep theme and text size preferences on each device.

#### Rationale

A single release can correct a reward or date rule across both interfaces. Changing the font size on a phone leaves the desktop layout alone.

#### Trade-offs

The cached interface can open during a connectivity loss. Confirming a change still requires a reachable server.

#### Consequences

The interface must distinguish pending work from saved work. A cached screen alone cannot establish that its data is current.

#### Revisit Criteria

Reconsider offline writes if the owner repeatedly loses entries while disconnected. Reconsider a native client if a required device capability is unavailable through the web.

### 6.2 Separate the recurrence period from the execution date

#### Context

A calendar answers when work happened. A routine answers whether the obligation for a period was met.

#### Options Considered

A period alone loses the execution day. A list of dates alone requires every consumer to deduplicate dates into periods. Recording both facts preserves the distinction.

#### Decision

Allow one completion per day, Monday-based week or calendar month, and one lifetime completion for a one-time task. Associate the selected execution day with that completion.

#### Rationale

A Thursday completion satisfies the week while appearing on Thursday. Toggling the same obligation on Friday reverses Thursday's credit instead of awarding a second credit.

#### Trade-offs

The two facts must stay consistent. Older weekly and monthly records may lack enough information to recover the day.

#### Consequences

Show unknown execution days as unknown. The daily activity grid measures adherence to daily routines. A weekly completion belongs on its task calendar without inflating that day's routine score.

#### Revisit Criteria

Introduce individual completion events if a task can earn multiple credits in one period or needs a target such as three workouts per week.

### 6.3 Preserve reward values and derive bonuses from corrected history

#### Context

The owner can change rewards, adjust shop prices and correct earlier completions. These actions have different effects on past transactions.

#### Options Considered

Repricing history from today's settings changes past earnings. A separate payout ledger preserves each payment but needs reversals for every correction. Storing historical values and deriving eligibility supports corrections with fewer moving parts.

#### Decision

Preserve the value earned at completion, the bonus base for each cycle and the price paid at redemption. Count only the highest eligible bonus per task after the cycle closes.

#### Rationale

A task worth 10 Coins completed on 25 days of a 31-day month earns 250 base Coins and 250 extra after month end. Completing all 31 days earns 310 base and 500 extra. The higher tier replaces the lower one. A week belongs to its Monday's month so it contributes to exactly one cycle.

#### Trade-offs

A correction can remove an earned bonus after those Coins have been spent. Preserving purchase history can therefore leave a negative balance.

#### Consequences

The available balance equals base earnings plus settled bonuses minus redemption costs. Further purchases require sufficient funds. One-time tasks earn only the base reward.

#### Revisit Criteria

Require a server-authorized transaction ledger before Coins become transferable, redeemable for money or shared across accounts.

### 6.4 Reject stale writes at the boundary of related data

#### Context

Two devices can spend the same apparent balance. An expense interpretation can also finish while the owner is editing an unrelated task.

#### Options Considered

Last-write-wins can discard a purchase. One version for the entire account creates unnecessary conflicts. A version per entity narrows conflicts but requires transactions across tasks, rewards and redemptions.

#### Decision

Use SQLite with two independent revisions. Group tasks, rewards and the shop together. Group expense messages and entries together. Accept a replacement only when its expected revision matches.

#### Rationale

If two devices each try to spend 80 of the same 100 Coins, the first save advances the revision. The second receives the updated balance of 20 and must reconsider the purchase. An expense save can proceed independently.

#### Trade-offs

Even unrelated task edits can conflict. The cost of transferring a complete document grows with its history.

#### Consequences

On conflict, show the latest saved data and let the owner review the attempted edit. After an uncertain network failure, refresh before accepting more writes.

#### Revisit Criteria

Measure conflict frequency and document sizes. Frequent manual retries or an expense document approaching the write limit justify splitting records and paginating history.

### 6.5 Limit Hermes to proposing expense entries

#### Context

Natural language makes entry faster, but a fluent response can still contain a wrong amount or an invented purchase.

#### Options Considered

Manual forms give the owner precise control at the cost of more typing. Direct model writes shorten the workflow but give interpretation errors immediate effects. A validated proposal keeps the application's accounting rules in force.

#### Decision

Hermes may propose new expenses or ask a clarifying question. HabitTracker validates the whole proposal and saves the result. Keep manual entry and correction available.

#### Rationale

“Yesterday's lunch and coffee” lacks prices. The owner can supply them in a follow-up without repeating the items. A saved message identity ties each reply to its original request and lets a retry reuse the original local date.

#### Trade-offs

Validation catches unsupported categories, currencies and malformed amounts. A plausible but incorrect price can still pass. Sending context to a model also introduces a privacy cost.

#### Consequences

A valid proposal can post automatically. A clarification or invalid batch adds no expenses. Users must be able to inspect and correct entries. The bookkeeping path disables system tools and never grants Hermes database access.

#### Revisit Criteria

Consider a confirmation step if corrections become frequent. Reassess authority and consent before allowing the model to modify existing purchases or spend Coins.

### 6.6 Delegate sign-in and verify the owner at the backend

#### Context

The owner needs private access from outside the home network. Hosting the app independently means providing an identity boundary outside the original hosted platform.

#### Options Considered

App-managed credentials give full control but require account recovery and authentication maintenance. An access gateway can handle sign-in, while the application can independently validate the identity assertion.

#### Decision

Use Cloudflare Access for sign-in and an outbound Tunnel for routing. The backend verifies the signed assertion, intended application and permitted owner before selecting records.

#### Rationale

The owner can use a normal browser without a public application port. Checking the intended application prevents a valid Dev assertion from authorizing access to Prod.

#### Trade-offs

Gateway or tunnel outages can interrupt legitimate use. A single approved identity keeps administration small but does not provide tenant isolation.

#### Consequences

Private requests fail closed when verification is unavailable. A new user needs a distinct data mapping before gaining access.

#### Revisit Criteria

Redesign identity mapping before onboarding a second owner, delegating access or supporting shared routines.

### 6.7 Isolate test data and promote the reviewed artifact

#### Context

The owner needs to test changes on a real phone while continuing to rely on the production app. The host has limited resources.

#### Options Considered

Local-only testing misses the hosted sign-in and mobile installation path. Dedicated hosts improve fault isolation at higher cost. Separate services on one host protect data at lower cost while sharing capacity.

#### Decision

Give Dev its own origin, Access audience, service account, configuration, database and PWA identity. Run it on demand with resource limits. Separate Hermes conversations and retry identities by environment. Promote the reviewed build only after an explicit production request.

#### Rationale

A recognizable Dev label reduces wrong-environment edits. Independent storage protects personal data. Verifying the reviewed artifact's digest before promotion removes uncertainty from rebuilding it.

#### Trade-offs

The host, tunnel and Hermes remain shared. Heavy inference or an infrastructure outage can still affect both environments.

#### Consequences

Use synthetic Dev records and mock model calls in automation. A merge or successful review never authorizes publication. Keep the previous release and a verified data backup available.

#### Revisit Criteria

Move Dev or its model workload to separate infrastructure if testing repeatedly increases production latency, causes memory pressure or exhausts model quotas.

## 7. Cross-Cutting Concerns

### Security and Privacy

Completion dates and expense messages reveal personal routines. Scope every private request to the verified owner. Send only relevant conversation context for interpretation. The configured model provider may process text outside the host, even when the Hermes endpoint is local.

### Scalability

A single owner benefits from SQLite's low operating cost. Watch the size of the expense history and time spent transferring it. A larger database server alone would leave the whole-document transfer cost unchanged.

### Reliability

A model outage should leave manual entry available while the records service is healthy. An unavailable records service prevents confirmed saves. A successful health probe alone cannot establish that a user can sign in, save and reload.

### Maintainability

Keep calendar, reward and redemption rules consistent across views. When changing a rule, check its effects on old completions, pending retries and balances already spent. Keep operating instructions separate from the reasoning behind the design.

### Cost

The main cost drivers are hosting, retained history and model usage. On-demand Dev reduces idle resource use. Sharing Hermes saves memory but leaves both environments competing for the same inference capacity.

## 8. Compatibility and Evolution

Preserve the distinction between known and inferred facts. A legacy daily completion identifies its day. A weekly record alone cannot. Older messages without a captured local date use the retrying device's interpretation of their creation time, which can differ after travel.

An installed PWA can run older client code against a newer backend. Prefer additive changes that old readers tolerate. Before making a field mandatory, verify that old writers preserve it or prevent incompatible clients from saving.

A code rollback leaves the database in place. Any change that makes new data unreadable by the previous release needs a separate migration and recovery decision. Restoring a backup can discard records saved after that backup.

## 9. Risks and Mitigations

| Risk and impact | Mitigation | Remaining exposure |
| --- | --- | --- |
| Two devices spend the same Coins | Require a matching revision for the shared task and shop document. | The owner may have to repeat an unrelated edit. |
| A retry creates a second purchase | Reuse the saved message identity and reject duplicate entry IDs. | Resending the text as a new message represents a new request. |
| A model misreads a price | Validate the batch, ask for missing details and allow corrections. | A plausible wrong amount may still be recorded. |
| Dev interferes with personal use | Separate storage and Access audiences, limit Dev resources and restrict concurrent inference. | Host failures and shared model capacity affect both environments. |
| A release fails after writing new data | Verify a backup and check compatibility before promotion. | Rolling back code cannot undo an incompatible data transformation. |

## 10. Open Questions

| Question | Evidence needed to decide |
| --- | --- |
| Which purchases should require confirmation? | Review corrected entries by error type and compare the cost of mistakes with the extra interaction. |
| Should recurring classification corrections become owner-defined aliases? | Identify repeated corrections and cases where the same item belongs to different categories. |
| When should expense history be partitioned? | Measure document growth, save latency and conflict frequency on mobile connections. |
| Is shared hosting still appropriate? | Compare production response time and resource use during and outside Dev sessions. |

## 11. References

- [Design document template](templates/DESIGN-DOC.md) defines the decision and review structure.
- [HabitTracker user guide](../README.md) describes the user workflows and identifies earlier hosting guidance.
- [Task behavior tests](../tests/domain.test.mjs) provide examples of scheduling and completion behavior.
- [Synchronization tests](../tests/cloud.test.mjs) exercise account isolation and conflicting writes.
- [Expense tests](../tests/expenses.test.mjs) document validation and retry behavior.
- [PWA tests](../tests/pwa.test.cjs) cover installation metadata and offline cache boundaries.
