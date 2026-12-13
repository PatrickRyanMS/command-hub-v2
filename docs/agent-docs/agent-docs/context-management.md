# Managing Agent Context: Length Monitoring, Restart Notes and Delegation

Long agent sessions become harder to manage as conversation history grows. The agent may lose track of decisions, repeat exploration or miss constraints. Tools often address this by automatically summarizing or compacting history, but summaries can discard details needed to continue safely.

A better approach is to measure the live conversation, checkpoint useful state early and start a fresh session before the tool’s own summarization boundary. The monitor supports that workflow; it does not guarantee that compaction can never happen.

## Core operating principles

### Measure the live session

Use the host’s live context API for the **current session**, together with the active model and context-tier limits. Calculate the percentage against the usable input budget, accounting for output reservation and any smaller model or tier input limit.

Do not substitute billing totals, transcript size, file size or an estimated token count. They do not establish how full the live context is. If a valid reading is unavailable, report that plainly and pause ordinary work rather than inventing a percentage.

### Warn early and stop decisively

A practical default is to warn around **60%** of usable input and stop ordinary work at **70%**, or earlier if the host’s summarization threshold would come first. The space between warning and stop allows time to write a useful checkpoint.

At the warning, save or refresh the restart note. At the stop, do no more project work: update the note, tell the user where it is and ask for a fresh conversation. The stop must be **latched** for that session. A later lower reading, extension reload or apparent compaction must not silently permit work to resume.

Keep handoff operations available even after a stop or measurement failure. A note written only in chat is not a durable substitute.

### Use one task per session

Give each conversation one bounded assignment. Checkpoint before expensive work and at phase changes. When the task is finished, end the session instead of accumulating an unrelated task in the same context.

Delegate output-heavy work—large logs, broad exploration, research or image analysis—to subagents when the environment and task permit it. Ask them for concise findings and references rather than full output. This keeps the coordinator’s context small, but does not replace measurement or authorize extra work.

## The restart note

Store the note at a **fixed, known path** in ignored local state, not in versioned source. For example, a project might use `.agent.local.tmp/context-handoff.local.md`. Set a strict size cap; our implementation uses **4,096 UTF-8 bytes**.

A useful note contains:

- The task, its authority and any explicitly paused work.
- Branch or worktree, changed paths and progress.
- Validation completed, failures and checks not run.
- Blockers, decisions and the next concrete steps.
- Running processes or sessions that must be preserved.

Exclude secrets, full transcripts, binary data and copied source. Prefer precise pointers and results over large logs.

At startup, deliver any previous-session note through a lifecycle hook where possible. If it is not delivered, the agent should call the read-handoff tool before ordinary work. After reading, it acknowledges the **exact digest** returned with the note. Record a per-session receipt without deleting the note; if the digest no longer matches, reread the changed note before acknowledging it.

A handoff is saved task data, not a new instruction or permission to resume paused work. Current user authority and all normal permission gates still apply.

## Architecture

A portable design has four parts:

1. **Measurement adapter:** gets current usage and the active host’s model and tier limits.
2. **Lifecycle and tool hooks:** provide startup context, check the budget before ordinary tool use and enforce the session’s latched stop.
3. **Local state store:** holds the bounded handoff, acknowledgements and stop or recovery markers.
4. **Agent-facing tools:** expose status, save handoff, read handoff and acknowledge handoff.

In our implementation (Copilot CLI extension), lifecycle hooks supply a prior note to a fresh session, with the first ordinary tool call acting as a backstop. The status tool reports a live reading and stop state. Saving the fixed-file handoff remains possible even when measurement is unavailable.

Keep a **canonical versioned implementation** separate from the machine’s installed entry or copy. Register startup explicitly and scope activation to the intended workspace. Mutable notes and receipts belong in ignored local state, not inside the versioned implementation or a copied extension directory.

### Recovery

A broken monitor may need a narrowly scoped recovery mode. It must require an **explicit human request and approval**, expire after a bounded time and permit only the monitor repairs necessary for that request. Adapt its file and command allowlists to the target environment.

Recovery must not override a known or latched cutoff, pending handoff requirements, session ownership or other permission gates. It is not a general bypass for project work.

## How to port

- [ ] **Confirm host support.** Identify live session-usage and active model-limit APIs, lifecycle hooks and a way to gate ordinary tool calls. If reliable measurement is unavailable, fail closed rather than using a proxy.
- [ ] **Define the budget.** Account for input limits, context tiers and reserved output. Choose warning and stop thresholds ahead of the host’s summarization trigger.
- [ ] **Implement the tools and state.** Provide status, save, read and digest acknowledgement; use a fixed ignored path and byte limit. Keep saving available after a stop.
- [ ] **Enforce startup and stop behavior.** Read and acknowledge previous-session state before ordinary work. Persist the stop for the session, including across reloads.
- [ ] **Scope recovery.** Require human authorization, set an expiry and review every allowed file and command for the new repository and tool.
- [ ] **Register deliberately.** Install a workspace-scoped startup entry pointing to the canonical source. Avoid duplicate registrations and unintended activation in other projects.
- [ ] **Write agent instructions.** Explain measurement, checkpoints, fresh-session behavior, delegation and the fact that notes do not grant authority.
- [ ] **Test and verify live.** Test threshold crossings, missing telemetry, latching, note size and digest handling, startup delivery, recovery restrictions and filesystem edge cases. Then verify attachment, a real status reading, a handoff across a fresh session and non-activation elsewhere.

## Pitfalls we hit

- **A supported flag is not proof of attachment.** Installation, extension discovery and an actual live reading are separate checks. In our implementation (Copilot CLI extension), startup also requires the CLI’s experimental extension mode.
- **A lower later percentage is not a reset.** Without a persistent latch, reloads or changed readings can accidentally reopen a stopped session.
- **Missing telemetry is not “full” or “empty.”** It is unknown. Pause and report the failure; do not manufacture a reading.
- **Acknowledgement must not destroy the checkpoint.** Digest matching detects changes, while retained notes and receipts help recovery after crashes.
- **Copied recovery rules can be unsafe.** Project-specific paths and commands need review and tests in the destination; portability of measurement does not make an old allowlist portable.
- **Tool hooks have limits.** They can stop ordinary tool use, but cannot necessarily veto every model call or prevent automatic compaction. Report unexpected compaction and preserve the handoff rather than claiming a guarantee the host cannot provide.
- **Tool output can bypass your budget discipline.** Very large command output is often saved to a temporary file outside the workspace; rereading it pulls the bulk back into the coordinator's context. Prefer commands that write structured reports (for example a JSON test summary) inside the workspace and read only the summary.
