# Independent review

Only the writer edits the checkout. The reviewer may inspect files and diffs and must not edit, stage, deploy, call Hermes or access personal records.

## Dispatch

1. Choose a different base model in the active tool, subject to personal cost rules. Changing only effort, verbosity or role is insufficient. Verify both model identifiers through the tool's dispatch or session metadata and record them with the verdict.
2. Give the reviewer independent context with the instructions and evidence below. In Codex explicitly delegate to a read-only subagent with a different model and fresh context. In Antigravity use a model-selectable reviewer or a fresh Plan-mode session with a different model. The CLI lists choices with `agy models`. For a separate review session use `agy --mode plan --model <review-model>` from the repository root. Keep the writer paused and relay the verdict verbatim.
3. If model selection or identity cannot be verified, mark the decision **PENDING** and explain what is missing. Never silently inherit the writer model or substitute another tool.

## Design review request

> Review the proposed change before implementation. Read the user goal, accepted constraints, current behavior, relevant specs, proposed approach and alternatives, risks and acceptance checks. For each requirement identify the user-visible outcome and how it will be verified. Check compatibility, failure recovery, data isolation and deployment impact where relevant. Identify missing decisions, scope creep and observable failure cases. Return your decision and the proposal revision. Stay read-only.

The reviewer may choose among alternatives within the user's scope. Escalate unresolved product decisions and actions requiring user authority. Reopen design review when behavior, interfaces, risk or acceptance criteria change.

## Implementation review request

> Compare the approved proposal and acceptance checks with the actual task diff, including untracked files and changes within already edited files. Inspect the real entry points, callers and tests. Check each claimed result against the supplied commands and outcomes. Report requirements coverage and quality separately. Identify regressions, unintended changes and missing evidence. Distinguish local mocks, Dev observations and physical-device checks. Return your decision and the reviewed revision. Stay read-only.

Use a commit ID for committed work. For uncommitted work, identify the reviewed set with the starting HEAD and a digest of the task's paths and final content, including deletions. Include the task delta from the starting files. Exclude the changing handoff note from this digest. Recheck the digest before delivery. Re-review affected work after any change to the reviewed set.

## Decision format

- **APPROVE** — identify the evidence supporting each required outcome and any non-blocking limitations.
- **REVISE** — for every blocker give the affected requirement, location, consequence and a concrete check that would clear it.
- **PENDING** — specify missing evidence or a decision outside the reviewer's authority.

Return one verdict per gate. The writer fixes blockers, reruns affected checks and requests a fresh decision. If the same blocker persists after two revisions, surface the trade-off to the user. Implementation approval permits Dev acceptance for application changes. Production always requires the owner's separate, explicit release request for the accepted build.
