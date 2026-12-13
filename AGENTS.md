# Command Hub v2 — Agent Operating Charter

Build **Command Hub v2**: a fast, browser-accessible (desktop + phone) multi-project, multi-machine, multi-account agent dev environment that replaces buried CLI windows while keeping token spend disciplined.

Read `docs\01-architecture-and-plan.md` first. Read `docs\agent-docs\README.md` and the specific guides relevant to your task before implementing.

## Non-Negotiable Product Priorities
1. **Usability & speed first—never rebuild v1's rule engine:** Wrap real native agent runtimes (Copilot SDK/CLI, later Claude Code & Gemini CLI) in isolated Git worktrees. Do **NOT** invent custom JSON-envelope conversation protocols, 4-bucket upfront file footprints, forced coding-vs-testing splits on trivial edits, or multi-stage Close ceremonies.
2. **Responsible token & dollar spend is the #1 operational metric:** Implement config-driven role-to-model routing (so adding/retiring models is a config edit, not a code hunt) and live MTD / 30-day token & dollar spend tracking (with a local JSON endpoint for Stream Deck plugins).
3. **Seamless context protection:** Measure live session occupancy via host API (never billing estimates). Warn at **60%** (refresh bounded 4 KiB handoff note), hard-stop and latch at **70%**, confirm process-tree exit, and resume in a fresh session after exact digest acknowledgement.
4. **Non-blocking coordinator chat:** Active work lives in durable worker lanes/worktrees + GitHub issues—never inside the coordinator's live chat thread. Chatting with the coordinator must never derail or strand active work, and every active/paused lane must show clear staleness visibility.
5. **One central capability library:** Playbooks, `docs\agent-docs\`, model routing, and `.github\skills\design\` live canonically in the Hub and are distributed to every project and machine so one improvement upgrades all projects.
6. **Subsumed weekly updates (`weekly-update-data`):** Preserve the exact **5-candidate → pick-3 Stoplight Summary → approve wording → Outlook-ready copy** flow, outcome-first plain English, honest stage framing, and monthly narratives. Personal projects are permanently excluded; work projects have a 1-click inclusion toggle.
7. **Security & machine isolation:** Auth/CSRF/remote-access boundary for browser/phone access, no arbitrary remote shell API, confirmed process-tree stop, and physical per-machine credential isolation (work Microsoft account vs. personal Claude/Google accounts never cross machines).

## UI & Design Rules
- Consult `.github\skills\design\README.md` and `.github\skills\design-systems\fluent-design-system.md` (**Microsoft Fluent 2** default) before designing or editing UI, and pass the `self-critique`, `accessibility`, and `contrast-ratio` checks.
- **Information at a glance (no walls of text):** Per-issue rows/cards showing stage, context-fill ring, active model tier, and staleness.
- **Zero click tax (1–2 clicks max)** for routine actions (approve permission, open diff, chat, file manual bug, checkpoint & restart).
- **No hidden UI + discoverable shortcuts:** Visible controls for every action plus inline shortcut hints, `?` cheat sheet, and `Ctrl+K` command palette.

## Development & Model Routing Conventions
- **Orchestrator:** Gemini 4 Neon (`gemini-4-neon`) or Claude Opus 5.5 (`claude-opus-5.5`). Keep context clean; delegate coding, testing, large reads, image inspection, and drafting to cheaper models.
- **Implementation:** GPT-6.1 Terra (`gpt-6.1-terra`), MAI-Code-2 (`mai-code-2`), or Gemini 4 Hydrogen (`gemini-4-hydrogen`).
- **Independent cross-family review:** Always a different family than the author (MAI-Code-2-Flash, Gemini 4 Hydrogen, or GPT-6.1 Terra). Swap families on confirmed bug fixes. Cap review loops at 3 rounds; escalate after 2 failed attempts (rubber duck → Gemini 4 Carbon / gated Astra).
- **Mechanical/reporting/summaries/clarity:** GPT Luna (`gpt-6-luna` / `gpt-5.6-luna`). Skip `gemini-4-argon` and Gemini 3.x.
- **Proving ground:** Validate Phase 1–2 against **`PatrickRyanMS/hub-world`** first. Never point untested Hub write flows at `babylon-2d-editor` until `hub-world` is proven daily-usable.

## Selective Reference Sources (Read-Only Inspiration, Do Not Bulk-Copy)
- `PatrickRyanMS/command-hub` (v1, HEAD `04c47202`): reference only `services\local-preview\remote-access.mjs`, `services\host-runner\executor.mjs`, `services\orchestration\context-budget.mjs`, and `services\runner-hub\`.
- `PatrickRyanMS/weekly-update-data`: reference `playbooks\weekly-update-email-playbook.md` and baseline `weekly-emails\weeklyUpdate-20260919-to-20261002.md`.
