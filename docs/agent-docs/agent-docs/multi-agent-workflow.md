# Multi-Agent Development Workflow: From Issue to Merge, With Quality Gates

A multi-agent workflow works best when ownership is visible, changes are small, and every merge passes the same quality gates. The goal is not to maximize parallel activity; it is to deliver reliable changes without collisions, wasted validation, or a growing queue of work for a human to check.

## 1. Start with the outcome, then assign a lane

Before implementation, clarify the user’s real goal and the behavior that would satisfy it. If an issue’s literal wording would produce the wrong result, push back and propose better behavior first. Record the decision and acceptance criteria so implementation and review target the same outcome.

Divide work into **lanes** aligned with subsystem boundaries, such as core logic, rendering, import/export, interface, distribution, and test infrastructure. Assign one owner per active subsystem. A coordinator triages and sequences work, resolves dependencies, reviews handoffs, and merges changes; workers stay within their assigned lanes.

Give each worker the exact files and working directory they may use, the intended outcome, relevant constraints, and required validation. Ask for a **per-file change summary**, including any files they believe need changes but cannot edit. Use durable issue or project records for coordination; messages are useful nudges, not the system of record.

Claim an issue visibly before starting. Record its lane, owner, branch, and status; do not take work already claimed, in review, or blocked. When abandoning or blocking work, record why and release or update the claim so another worker can safely pick it up.

### Protect the shared spine

Some contracts affect every lane: document schemas, command and undo interfaces, privileged APIs, shared registries, and top-level integration points. Treat these as the **shared spine**.

Workers propose needed spine changes and wait for coordinator approval. The coordinator lands the change first; dependent workers then update their branches. Do not hide a shared-contract change inside an otherwise unrelated feature PR.

## 2. Isolate work and make it reviewable

Use a branch per issue and an isolated working area where appropriate. Keep one coherent issue per pull request when practical. Before opening the PR, update against the current base branch and resolve conflicts, especially around shared contracts.

Implement the smallest complete change that meets the agreed outcome. Include tests that would fail without the fix, not merely tests that exercise nearby code. For a user-reported failure, reproduce it in an **automated test in the relevant real environment** before asking the human to retest. If reproduction is not yet possible, report that limitation rather than presenting a speculative fix as verified.

The coordinator should inspect the changed-file list and diff before executing project-controlled scripts or accepting a worker’s handoff. Summaries help route attention; they do not replace reading the change.

## 3. Make local validation the authoritative gate

Before opening a PR, run the **full CI-equivalent sequence locally**, using the project’s approved commands and environment. This commonly includes lint, type checking, unit tests, build, and the complete relevant end-to-end suite. Record the exact revision, commands, results, and any environmental limits. A partial run is not a full pass.

Workers without a shell cannot see repo-wide fallout. In our experience, a correct worker change still broke a size budget enforced by another test and an assertion in an unrelated test file; only the full suite caught both. Targeted tests are a fast first check, never the last.

Read results from **structured validation reports** rather than dumping giant logs into the coordinator’s context. Inspect targeted failure details when a report indicates a problem. Keep reports linked to the revision tested so stale results cannot be mistaken for current evidence. Compare failures against a known baseline (for example, the failure IDs already tracked on the main branch) to separate new regressions from existing ones.

A known flaky test is not a free pass. Rerun it in isolation to determine whether the failure reproduces, record the original and rerun results, and track the flake with enough detail to investigate. An isolated pass may support a flake diagnosis; it does not prove the full suite passed or erase a potentially real regression. Resolve or explicitly escalate the gate according to project policy.

Use paid CI sparingly as a **checkpoint**, not as a substitute for local validation. Select high-information moments, such as after a risky shared-contract change or a coherent batch of merges. Avoid spending minutes on unchanged code, automatic runs with little value, or repeated speculative fixes. Schedule expensive cross-platform checks deliberately, particularly before releases or when platform coverage is stale.

## 4. Review independently and adjudicate findings

For a meaningful change, use a reviewer from a **different model family** than the author where an eligible reviewer is available. Review a stable, identified revision, not a moving worktree. Give the reviewer the outcome, scope, relevant contracts, and test evidence; ask for concrete defects, reachable cases, and missing coverage.

A reviewer’s **CLEAN** verdict is not proof of correctness. The coordinator still reads the diff and checks whether tests actually cover the intended behavior, boundary cases, and integration points. Likewise, a finding is not automatically a defect: adjudicate it against code, requirements, and a reproducible example. Record whether it is confirmed, rejected with rationale, or deferred.

For a confirmed finding, **swap roles**: the reviewer’s model family writes the fix, and the original author’s family reviews it. Revalidate the changed revision and request focused re-review.

Bound the review loop. If a **third review round** on the same code still finds new, narrower edge cases, file them as actionable follow-ups, with evidence, risk, and ownership, instead of starting another fix loop. This does not apply to blocking or unsafe findings: do not merge an unresolved release-blocking defect; keep the change blocked or narrow its scope.

## 5. Escalate repeated failure rather than patching blindly

Stop patching at the **first reopened review finding**, or any repeat finding in the same family, and switch to analysis. This is especially urgent when the reopen shows a test never exercised the bug. More generally, two failed attempts at the same outcome mean it is time to stop implementing.

1. State the invariant: what must always be true?
2. Build a case matrix covering boundaries, empty and malformed inputs, interacting states, and expected results.
3. Compare the current implementation and tests with that matrix.
4. Rubber-duck the plan with an independent reviewer and request concrete counterexamples.
5. Obtain a stronger-model audit of the reasoning, code, and evidence before another attempt.
6. Ask whether the **tests or harness are right**: can they reproduce the reported failure, observe the real output, and fail when the defect is present?

Only after the analysis supports a general solution should the team implement another fix, add boundary or property tests, and rerun validation. If the necessary audit or environment is unavailable, record the block rather than pretending the escalation occurred.

When a regression appears "between builds", diff the relevant source or instruction history between the two builds before forming theories. Assumptions about what changed are frequently wrong.

## 6. Merge as a checkpoint, not a finish line

Once local validation and review pass, the coordinator confirms the PR is current, checks shared-spine approval, and squash-merges it. Put an appropriate closing keyword in the PR body or merge message so the linked issue closes automatically. Confirm closure, update claims and status, and clean up the isolated working area. Publish a preview build after user-facing merges so a human can try the change.

A merge is a **checkpoint**, not necessarily a stop condition. In continuous or unattended development, re-triage after each completed milestone and select the next eligible issue within the authorized scope. Do not relax review, permission, or validation gates to keep throughput high.

When a lane needs human input or an unavailable dependency, record the block and switch to another eligible lane. Do not repeatedly retry a blocked action or start an operation that may pause unattended work for approval. Limit human visual-test requests to a manageable queue.

At a stated time cutoff, stop claiming new work and safely finish, pause, or release what is already active. At context limits, stop cleanly: leave claims accurate, record completed and pending validation, identify the exact revision and next action, and report blockers. Use an authoritative own-session context reading if available; never invent a percentage.

## 7. Write code that agents and humans can review

Make each changed function or block understandable in a small chunk. Use focused names and module headers that explain the module’s role, important decisions, and deliberate exclusions. Document public contracts: inputs, outputs, units, ordering, side effects, and empty or error behavior.

Comment the **why**: trade-offs, assumptions, security boundaries, invariants, and non-obvious decisions. Link to the relevant decision or specification when useful. Do not narrate obvious statements, and update comments whenever behavior changes. A concise, accurate explanation near the code is more useful than a large stale document.

For visual or design work, personally inspect the actual output before recommending it. Automated screenshots and tests are valuable evidence, but an agent should not claim a design looks right without inspecting it. Human design approval remains necessary where the project requires it.

## 8. Harden core logic around explicit invariants

Treat every imported or opened file as untrusted. Bound file size and processing work, validate against the applicable schema, reject malformed or unsupported input, and ensure parser loops either consume input or terminate with an error. Return structured errors without exposing sensitive paths. Protect existing data with validated, atomic writes where the platform supports them.

Make assumptions enforceable: require necessary collection members, unique and stable identifiers, consistent representations, and valid command payloads before mutation. Test architecture and privilege boundaries as well as happy paths.

Undo must restore the **exact captured prior state**, not recompute it using arithmetic inverses or potentially singular transformations. Test deterministic undo and redo against serialized values. Preserve identity across edits when topology has not changed, so selections and references remain valid.

Finally, test cancellation, lifecycle transitions, and real runtime behavior where relevant. A green headless suite cannot by itself prove that a rendered window displays correctly. Quality comes from combining explicit invariants, meaningful automated tests, independent review, and honest evidence about what was—and was not—verified.
