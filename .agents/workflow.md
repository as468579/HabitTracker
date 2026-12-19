# Working in one checkout

One tool owns edits at a time. Open the repository root in Codex or Antigravity. The user chooses the active tool. A second model in that tool reviews in a separate, read-only context. [Review instructions](review.md) define both decisions.

## Start or resume

1. Read [AGENTS.md](../AGENTS.md) and look for `.agents/handoff.local.md` by exact path, including when ignored by Git. The latest user request defines the goal and scope.
2. Inspect the working tree from the repository root.

   ```sh
   git rev-parse --show-toplevel
   git branch --show-current
   git rev-parse HEAD
   git status --short --branch --untracked-files=all
   git diff --cached --stat
   git diff --stat
   ```

3. Compare the results to the handoff. Read relevant staged and unstaged diffs and inspect relevant untracked sources directly. Git diff alone omits new files. For a mixed file keep its starting content in memory for review. Preserve the user's index and unrelated edits.
4. If the previous writer is active, wait until it stops. An explicit transfer by the user after stopping the previous task resolves an abandoned session. Reconcile stale notes against current files. Ask only about conflicting intent or unclear ownership. Never reset, stash, force checkout or clean the tree to resume.

## Decide, implement, verify

| Stage | Writer's action | Evidence to keep |
| --- | --- | --- |
| Propose | Inspect relevant specs, source and tests. Draft the goal, approach, trade-offs, boundaries and testable outcomes. | Proposal revision, acceptance checks and risks |
| Design review | Request an independent decision. Wait for approval before implementation. | Reviewer tool, model, verdict, reasons and reviewed revision |
| Implement | Change only the agreed behavior. Keep affected specs and tests aligned. | Changed paths, including new files, and any deviations |
| Verify | Run the [applicable checks](../docs/DEVELOPMENT.md#verification). Request implementation review of the actual changes. | Commands, outcomes, untested scenarios and reviewer decision |
| Deliver | After approval, deploy application changes to Dev for acceptance. For documentation and local preferences, finish with local checks. | Dev artifact SHA-256 if deployed, manual results and remaining work |

Both reviews apply to code, configuration and project guidance. Questions and read-only investigations can be answered directly. Drafting the proposal and updating the handoff are bookkeeping. Keep open proposals in the handoff until approved. Record lasting behavior in the relevant spec. For significant architectural decisions use the [design template](../docs/templates/DESIGN-DOC.md).

## Transfer

Update the English local note at each decision, after meaningful verification, when blocked and before yielding the checkout. Keep one current summary. Mark the writer released once edits and running jobs have stopped. The user can then open the same folder in the other tool and say **「請讀取交接紀錄並接手」**. Continue on the working branch with its local changes. A switch does not require a commit.

Use this structure for a new note. Mark any missing evidence pending.

```md
# HabitTracker handoff
- Updated (UTC), writer tool/model, active or released
- Branch, HEAD, initial staged/unstaged/untracked work
- Goal, scope, decision revision, rationale and acceptance checks
- Design review tool/model, reviewed revision, verdict and reasons
- Implementation changes and files with pre-existing edits
- Commands, results and remaining manual checks
- Implementation review tool/model, reviewed changes, verdict and reasons
- Dev build SHA-256 if relevant, blockers and next safe action
```

If the note is missing, reconstruct the state from the user request and Git evidence. Recheck decisions whose scope or evidence cannot be matched. Fresh work in a different tool requires its own reviewer for any outstanding gate. Never carry production authorization across tasks. Exclude credentials, account details, personal records, raw chat and private logs from notes and review packets.
