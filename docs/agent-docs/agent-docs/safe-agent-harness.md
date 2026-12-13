# Designing a Safe Agent Harness: Coordinator, Workers and Reviewed Commands

A multi-agent harness lets several agents work in parallel without giving each one broad control over the repository. The aim is not just speed: it is to prevent repeated permission prompts, limit unsafe shell access, keep agents within their assignments, and make changes reviewable before they reach a shared branch.

Start with a small number of workers and increase concurrency only after testing the boundaries. A harness is a set of controls and operating procedures, not a guarantee that an agent cannot make mistakes.

## Choose a workspace boundary

For parallel work, create a dedicated **non-Git parent directory** containing one coordinator clone and a directory for managed worker worktrees:

```text
project-workspace/
├── coordinator-repo/
└── worker-worktrees/
    ├── slot-a/
    └── slot-b/
```

Start the agent session from the parent. Both the coordinator and worker paths are then descendants of the same approved workspace, without granting access to unrelated sibling repositories.

Keep workspace configuration narrow: define the coordinator directory, approved worktree root, named slots, and a concurrency limit. Reject absolute overrides, parent-directory traversal, unexpected links, and paths outside that root.

**In our setup**, adding an external directory to the coordinator session did not reliably carry through to background workers. Starting at the dedicated parent avoided repeated per-file permission prompts. The parent still needed its own correctly scoped permission configuration; repository-root settings were not interchangeable with parent-workspace settings.

## Give the coordinator ownership

The coordinator plans and assigns work, tracks claims and blockers, and owns operations that affect shared state. Its responsibilities include:

- Creating and removing managed worktrees.
- Reviewing worker changes and choosing validation.
- Staging, committing, pushing, opening pull requests, and merging.
- Handling dependencies, approvals, conflicts, and cleanup.
- Recording uncertain outcomes before deciding whether to retry.

A worker receives one task, one lane or subsystem, and one exact absolute worktree path. It reads and edits within that assignment, then reports its changed files, risks, and requested validation. It does not run shell commands, Git, builds, tests, or other agents.

Ask workers to propose shared-interface changes rather than silently making them. The coordinator can decide whether those changes need separate review or sequencing.

## Use reviewed commands, not open-ended shell access

Provide named, reviewed wrapper commands for routine operations: worktree management, validation, Git, and remote repository actions. A wrapper should expose a small set of explicit operations and arguments, not an arbitrary command string.

For example, a validation wrapper can accept a named task, a managed slot, and an exact reviewed commit. It should reject unknown tasks, malformed arguments, unexpected paths, mismatched worktree identity, or an inappropriate lifecycle state. Use trusted executable paths rather than resolving tools from a worker-writable directory.

Run **one bare command per tool call**. Do not chain commands, change directories inline, use pipes, substitutions or redirection, or construct inline programs. Besides making review harder, compound commands can produce permission identifiers that do not match an allow-list and lead to repeated prompts.

Fail closed: when a check is missing, a lock is held, or the state is uncertain, stop that operation. Do not fall back to raw Git, a package manager, or a more permissive wrapper.

When the harness lacks a capability, add a **narrow, read-only or tightly bounded operation** to an existing wrapper rather than loosening the rules. **In our setup**, raw `git log` was blocked, so we added a "history" operation that accepts only a repository-relative path, full commit IDs and strict dates, and pages its output. It immediately let us find which commit caused a quality regression. A general "copy any path to any path" or "run any git command" operation would have been the wrong fix.

### Bind review and validation to the actual state

Worker-controlled files can change what a test or build executes. Review not only source changes but also package scripts, lockfiles, build and test configuration, hooks, filters, executable shims, and wrapper inputs.

Before review, stop and join the worker. Under the appropriate locks, capture the worktree identity, commit, file status, and a deterministic hash of the candidate state. Bind approvals to that state and recheck it before staging or committing. Any intervening change invalidates the approval.

For validation that requires a **clean committed head**, the coordinator reviews and commits the candidate first, then runs the named task against that exact commit. Record results against that head; a later commit or execution-sensitive configuration change requires fresh checks. A clean tree alone does not mean tests passed, a pull request merged, or a user accepted the result.

Dependency acquisition deserves a separate decision. Do not restore packages unattended. Require a present human to approve the exact clean commit and lockfile hash, review executable dependency behavior, and use a controlled restore process. Reuse already approved dependencies where policy permits. (See *Security Boundaries for Autonomous Agents*.)

## Enforce boundaries beyond the prompt

Instructions such as “never use the shell” are useful, but they are not enforcement when an agent still has an execute tool. Use layers:

1. **Agent profiles** remove tools a role does not need.
2. **Per-workspace allow-lists** approve routine tools and commands without granting everything.
3. **Pre-tool hooks** inspect attempted calls before permission handling and deny prohibited command shapes or interactive requests.
4. **Wrappers** check operation-specific identity, state, inputs, and postconditions.
5. **Operating-system controls** provide stronger isolation when the risk requires it.

Test the actual installed hook and permissions after restarting the session. A configuration file on disk does not prove that the running session loaded it or that subagents will be prompt-free. Test both allowed calls and denied ones, including malformed arguments.

**In our setup**, a workspace-scoped `preToolUse` hook denies non-wrapper shell commands, interactive elicitation, and direct URL tools. That is enforcement only while the hook is installed and active for the relevant tools and workspace. The broader Node interpreter grant and generic filesystem tools still make this a workflow guardrail, not an operating-system sandbox. Use a restricted account, container, or VM when hard filesystem, process, or network containment is required.

Likewise, a worker’s instruction to stay in its assigned slot is not a filesystem sandbox if its write tool can reach the whole approved parent. Review changed files and use stronger isolation if one worker must be unable to touch another slot.

## Separate agent profiles from models

A **profile** defines capabilities; a **model** supplies reasoning and language behavior. Choosing a more capable or cheaper model does not remove its tools, and prompting a model not to use a tool does not remove access.

Useful profiles include:

- **Text-only clarity editor:** no tools; receives the complete draft and returns prose feedback.
- **Read-only reviewer:** read and search only; reports findings and requested checks without executing them.
- **Worktree worker:** read, search, and write; no shell or Git.
- **Coordinator:** the reviewed operational surface needed to manage the workflow.

Select a suitable model separately for each task (see *Model Routing Philosophy*), and test each profile × model combination: **in our setup** one read-only reviewer profile refused file paths with one model but worked with another. For a prose-only pass, do not substitute a repository-capable reviewer and rely on a prompt to keep it away from files.

In the parent-workspace design described here, **never launch an execute-capable subagent from the parent workspace**. A task-runner profile that has an execute tool may be appropriate in some other single-agent arrangement, but instructions alone cannot reliably constrain its commands in a managed worktree. The coordinator runs validation itself.

## Manage worktrees and locks

Assign **one slot per active task** and cap the number of active workers. The manager should verify that the slot is registered, unused, physically inside the approved root, and attached to the expected repository and branch.

Serialize operations that touch shared manager state or the same slot. Use a consistent lock order, such as manager lock before slot lock, and reject or queue conflicting requests rather than allowing competing operations to proceed. Parallel editing can be useful; parallel creation, validation, Git operations, and cleanup may contend for shared resources.

Before review, validation, staging, or removal, confirm that the worker has stopped. Recheck worktree identity and state under lock. A worker-writable `.git` file or branch name alone is not sufficient proof of identity.

After merge, remove the slot only after verifying the relevant pull request merged the exact intended head from the expected repository and branch. Refuse cleanup when changes or unexplained artifacts remain; require an explicit decision before discarding ignored output. Preserve or recover blocked work deliberately rather than deleting it to free capacity.

## Run unattended without waiting for a person

When nobody is present, do not invoke interactive questions, confirmation forms, authentication refreshes, or operations likely to pause for approval. A general instruction to continue is not approval for a particular dependency restore, deletion, or other gated action.

Record the blocker with the task, required decision, and evidence needed to resume. Leave the affected lane in a recoverable state and move to another unblocked lane. If no lane can proceed, stop and report that fact. Do not bypass a denied hook or retry an uncertain remote write blindly; inspect the result first.

## Setup checklist

1. **Define scope:** Choose the parent workspace, coordinator clone, managed slots, capacity, and allowed remote repository.
2. **Define roles:** Install tool-limited profiles and document exactly what the coordinator and each worker may do.
3. **Build wrappers:** Enumerate operations and arguments; verify paths, identity, locks, trusted executables, state, and postconditions.
4. **Protect execution:** Bind validation and dependency approvals to reviewed hashes and clean commits; establish an attended restore process.
5. **Install permissions and hooks:** Review the per-workspace allow-list; install the hook for the correct workspace and restart.
6. **Test failures as well as success:** Try raw commands, chaining, inline programs, interactive prompts, invalid paths, stale hashes, active workers, lock contention, and unsafe cleanup.
7. **Run a disposable end-to-end task:** Create a slot, edit, stop the worker, review, commit, validate, merge, and remove it. Confirm prompt behavior and recovery before using real work.

## Common pitfalls

- **Workers compose incorrect paths.** Give the exact absolute slot path and list exact files when known; do not make a worker infer the parent or construct sibling paths.
- **A profile has more power than its prompt suggests.** Remove execute access rather than merely telling workers not to execute.
- **Parallel operations collide.** Serialize manager and slot operations, use consistent lock order, and report contention rather than bypassing locks.
- **Validation runs against the wrong state.** Stop the worker, review the candidate, commit when a clean head is required, and bind results to that exact head.
- **Tests that launch apps need build artifacts first.** In a fresh worktree, build before running end-to-end tests, or every launch may pop an error dialog on the human's screen.
- **A prompt-free setup is mistaken for a sandbox.** Verify the active hook and understand what generic interpreter and filesystem grants can still do.
- **Cleanup destroys useful work.** Verify merge provenance and exact head, inspect remaining files, and preserve uncertain or blocked work.
