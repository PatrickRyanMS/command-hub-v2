# Security Boundaries for Autonomous Agents: Dependencies, Credentials, APIs and Human Approval

Autonomous agents should proceed without unnecessary interruptions, but acquiring executable code, changing credentials, and making remote writes are security boundaries. Define those boundaries before work begins, enforce them through reviewed entry points, and ask a human only when the requested operation exceeds existing authority.

These measures are **workflow guardrails, not cryptographic sandboxes**. Prompt rules and repository wrappers cannot reliably contain malicious code or a process that already controls the interpreter. Where hard containment matters, add operating-system, container, network, and credential isolation.

## Dependency acquisition and validation

Installing dependencies can download and execute third-party code. Package-manager execution commands can also fetch a missing tool implicitly. Agents should therefore never run raw package-manager install or execution commands, including direct script runners. Missing tools are dependency changes, not an invitation to download them.

Use reviewed, hash-bound wrappers for validation. They should verify the lockfile, package scripts, relevant build and test configuration, execution configuration, lifecycle policy, and the integrity of the wrapper itself. They should fail closed on unexpected configuration or mismatched inputs, rather than rewriting policy to make a task pass.

For a **new supervised restore**, require a present human’s explicit approval of the exact reviewed clean commit, lockfile hash, and requested operation. The wrapper should:

- Install the locked graph with automatic install scripts disabled.
- Sanitize inherited package-manager, interpreter, proxy, and trust-store settings.
- Run only lifecycle or bootstrap steps on a pinned, reviewed allowlist. Review each allowed package version, integrity value, and script.
- Verify installed packages, executable shims, and relevant bootstrap artifacts before recording success.
- Write a durable approval only after verification succeeds; a partial restore must not create one.

An already approved dependency surface can support unattended **offline** materialization when the wrapper verifies the existing approval, cache bytes, lifecycle scope, and resulting installed surface. A cache miss or mismatch must stop the operation; it must not trigger an online fallback. This reuse does not authorize acquiring a new dependency surface.

Adding or upgrading a dependency requires a separate reviewed proposal. Present the exact name and version, purpose, registry, publisher and repository history, lockfile and transitive changes, native binaries, lifecycle scripts, and expected network and filesystem behavior. Metadata review, downloading for inspection, allowing lifecycle code, and restoring packages can be distinct decisions; approval of one does not automatically authorize the others.

## Design the fingerprint around authority

A dependency fingerprint should identify the **external authority** a restore exercises. Its canonical, versioned material should cover the locked package graph and integrity values, dependency declarations, resolved sources, lifecycle allowlist, package-manager and toolchain identity, platform, install flags, environment and trust policy, network behavior, and permitted executable and filesystem effects.

It should not change merely because a branch name, worktree path, ordinary source file, or unrelated operational implementation changes. A reviewed commit may still be required for a particular execution or review packet without making every commit a new dependency authorization.

Our setup is a useful caution: its fingerprint mixed dependency authority with harness implementation files. A reliability fix to the generic worktree code consequently invalidated an otherwise unchanged dependency approval and caused avoidable re-approval.

Separate the **authority fingerprint** from an **executor integrity identity**. The latter must cover the code that computes and enforces the former and be verified on every run. Do not let mutable executor code attest to its own harmlessness: reuse across an executor update requires an independent trusted compatibility signal and evidence that authority has not expanded. Without that signal, continue to require review and explain the limitation honestly.

## Ask for a decision, not an acknowledgement

When existing authority is insufficient, prepare a self-contained decision packet for a reviewer who has not followed the session. Lead with plain-language consequences, not a hash or internal task name. Include:

1. **Action and purpose:** what will happen, what work it unblocks, and why it is needed now.
2. **Exact authority:** downloads, executed code, services contacted, credentials used, files written or replaced, and any deletion.
3. **Change from prior approval:** why existing permission is insufficient and what remains unchanged.
4. **Failure modes:** realistic risks, partial-failure behavior, and checks that remain fail-closed.
5. **Alternatives:** for example, defer, use an already approved version, or avoid the dependency, with consequences.
6. **Scope and duration:** whether approval is one-time or reusable, and what it does not permit.
7. **Evidence:** request identifier, exact commit and lockfile hash, fingerprint, package and lifecycle changes, and relevant commands.

A concise opening might say: “Approve downloading this reviewed locked dependency set and running these two pinned bootstrap steps for this commit and lockfile. It replaces the local dependency directory so the requested tests can run; declining leaves those tests blocked.” Follow it with the risks, alternatives, unchanged boundaries, and evidence.

Approval must be **explicit and specific to that request**. Questions, criticism, silence, conditional future intent, a general instruction to continue, or approval of an earlier fingerprint are not approval. If the response is ambiguous, do not begin the gated operation. Reviewing source, installing dependencies, publishing, and changing persistent permissions are separate decisions.

Ordinary checks within existing permission should run **without** asking again. Repeated prompts train humans to approve without reading; reserve them for real changes in authority.

## Unattended operation

When the human is away, do not display prompts, invoke interactive approval forms, or start an operation that may pause for permission. Record the precise blocker, the evidence needed for a later decision, and any safe recovery path; then continue an independent, authorized lane if one exists.

Do not turn unattended operation into broader standing permission. Reuse an existing approval only within its exact scope, and do not infer a new approval from a general request to keep working.

## Credentials and reviewed entry points

Give each automation credential the minimum repository, operation, and lifetime needed. A reporting token, for example, can be limited to writing issue comments in one status repository, with no repository-content access. Use separate credentials per machine or purpose where practical, and rotate or revoke them independently.

Keep secrets out of source, commits, chat, logs, screenshots, manifests, and batch inventories. Store them using an appropriate local secret mechanism; verify destination, reporting identity, and emitter integrity without printing the secret. Pushes can also leak identity: hosts may reject commits that expose a private email address, so configure a no-reply address per repository where needed.

Route GitHub operations through one reviewed entry point with a discoverable catalogue of supported actions. It should validate inputs, constrain destinations and operations, and report outcomes safely. Do not bypass an unsupported operation with raw API calls, a new ad hoc wrapper, or broader credentials. Status emission and general GitHub access may need different scopes even when both use reviewed tooling.

## Bulk GitHub work and API budgets

Treat a batch as one planned, resumable operation, not a parallel loop of individual commands.

- Validate a bounded manifest locally: stable entry identities, intended repository, payloads, and desired states. Reject conflicts before writing.
- Check relevant API budgets and a conservative cost estimate, including pagination, verification, and recovery reserve. If safe admission cannot be established, stop.
- Perform shared, bounded discovery. Distinguish existing, missing, mismatched, and ambiguous entries. A search miss or incomplete page is not proof of absence.
- Dry-run the plan, then serialize and pace only necessary writes. Skip already-correct state; do not silently overwrite mismatches.
- Track completed, pending, failed, and uncertain outcomes without recording credentials. Verify writes through responses or bounded targeted reads.

On a rate, quota, or secondary-limit response, **stop the entire batch**: admit no new writes and retain the exact completed, pending, and uncertain outcomes. Do not automatically sleep and retry, rotate credentials, or launch another operation against the exhausted budget. Server-provided reset information can inform when to plan a later run, but resume explicitly: recheck quota and current remote state, skip verified entries, and reconcile uncertain ones first. A timeout does not prove that the server did nothing.

When a reviewed operation supports it, resume explicitly by rerunning the **same bounded set**: fresh discovery should skip correct entries and reconcile uncertain ones. For creation operations, durable identities and pending-write records are essential; do not assume that a same-set rerun is safe unless the implementation proves deduplication.

## Paperwork hygiene

Keep one-use request bodies, commit-message inputs, and agent notes out of the repository after their operation. Preserve genuine project documentation and required records; do not apply draft cleanup to source or necessary documents.

Quarantine potentially useful drafts outside Git rather than deleting them immediately. Inventory them, define a retention period, and reset that period on recorded use or meaningful edits. Expire only eligible, inventoried paperwork through a reviewed operation. Keep failed or uncertain submission drafts until their remote outcome is reconciled, so cleanup does not destroy evidence needed for safe recovery.
