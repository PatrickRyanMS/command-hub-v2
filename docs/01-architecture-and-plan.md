# Command Hub v2 — Architecture & Phase 1 Kickoff Blueprint

**Decision date:** 2026-12-12  
**Repository:** Brand-new repository (clean slate; v1 in `PatrickRyanMS/command-hub` retained only as reference for selective ~10% reuse).  
**Phase 1 proving ground:** `PatrickRyanMS/hub-world` (real repo, safe for live edits/issues/merges). Graduate `babylon-2d-editor` only after Phase 1–2 are proven daily-usable on `hub-world`.

---

## 1. Product North Star
Replace multiple buried Copilot CLI windows with **one browser-accessible dev environment (desktop + phone + any computer)** that:
- Surfaces every active issue, worker lane, context-fill gauge, and permission prompt at a glance—nothing stalls behind a hidden window.
- Keeps **responsible token & dollar spend** as the #1 operational metric ($4k/mo Microsoft budget + personal account limits).
- Lets you chat with a coordinator **at any time without derailing active background work** (zero stranded features).
- Uses **one central Hub-owned capability library** (playbooks, `agent-docs\` rules, model routing, Fluent 2 design skills) so improving the harness once upgrades *every* project.
- Supports **multiple machines** (offload heavy builds/soaks to Box B while coding on Box A) and **multiple accounts/providers** (Microsoft GitHub/Copilot, personal Claude, personal Google) with physical per-machine credential isolation in one unified view.
- Subsumes **`weekly-update-data`** natively (5 candidates → pick 3 Stoplight Summary → approve wording → Outlook-ready copy + monthly narratives), with personal projects permanently excluded and 1-click per-work-project inclusion toggles.

---

## 2. What to Reuse Selectively From v1 (Reference Only — Do Not Import `coordinator.mjs`)
- **Auth & remote access boundary:** `services/local-preview/remote-access.mjs`
- **Confirmed process-tree stop:** `services/host-runner/executor.mjs`
- **Live context-fill monitor (60% warn / 70% latched stop / 4 KiB handoff digest):** `services/orchestration/context-budget.mjs`
- **Runner-hub / host-runner protocol seed:** `services/runner-hub/` + `services/host-runner/`
- **Design skills & Fluent 2 system:** `.github/skills/design/` + `.github/skills/design-systems/fluent-design-system.md`
- **Agent harness philosophy:** `agent-docs/` (all 8 guides)
- **Weekly email playbook & baseline:** `PatrickRyanMS/weekly-update-data` (`playbooks/weekly-update-email-playbook.md`, baseline `weeklyUpdate-20260919-to-20261002.md`)

**Explicitly left behind:** v1's 9,079-line `coordinator.mjs`, 24-block JSON-envelope prompts, 4-bucket upfront file footprints, forced coding-vs-testing splits on trivial edits, two-stage Close ceremony, and README-only soak harness.

---

## 3. Core Architecture: Thin Hub + Per-Machine Runners + Native Runtimes

### Central Hub (Web UI + API + SQLite)
- **Unified Board (Fluent 2, zero click tax, zero hidden UI):**
  - Per-issue progress rows/cards (*Triage → Coding → Testing → Review → Ready to Merge / Blocked*) with live context-fill ring, active model tier, and staleness badge.
  - **Central Permission & Needs-you Inbox** (1–2 clicks to approve/deny/answer from desktop or phone).
  - **Non-blocking Coordinator Chat** docked alongside active lanes—chat/brainstorm/triage anytime; active workers keep running untouched in their own worktrees.
  - **Discoverable shortcuts:** Every action has a visible control + inline shortcut hint + `?` Cheat Sheet + `Ctrl+K` Command Palette.
- **Config-Driven Model Routing Registry:**
  - Role tiers (*Coordinator*, *Hard Reasoning*, *Implementation*, *Cross-Family Review*, *Mechanical/Routine*, *Deep Audit*, *Clarity Editor*) decoupled from model IDs and tool profiles (`worktree-worker`, `read-only-reviewer`, `clarity-editor`).
  - Updating models (e.g., adding Gemini 4, retiring old models) is a single config edit.
  - Enforces cross-family review (GPT ↔ MAI ↔ Gemini 4), role-swap bug fixes, 3-round review cap, and 2-failure escalation.
- **Live Token & Dollar Spend Tracker (+ Stream Deck JSON Endpoint):**
  - Tracks observed MTD spend, last 30 days spend/tokens, and frontier-vs-worker split per model, project, account, and machine.
  - Local read-only JSON endpoint (`/api/spend/summary`) for Stream Deck plugins.
- **Canonical Capability Library:**
  - Hub-owned versioned playbooks, `agent-docs\` rules, and Fluent 2 design skills injected into every connected project and machine runner.
- **GitHub Issue Spine + Knowledge Store + Weekly Update Engine:**
  - Manual 1-click bug/feature/epic form + agent-filed issues (`type`, `priority` with P0/P1-only bugs, `lane`, visible claims).
  - Shared project & global knowledge notes.
  - Native idempotent status event log → **5-candidate → pick-3 → Outlook-ready email** + aligned monthly narratives; personal projects locked out of work updates; 1-click work-project toggle.

### Per-Machine Runner ("Worker Box")
- Lightweight daemon installed on each computer (Work PC, Personal PC, Mac mini).
- Connects outbound to the Hub; advertises local repos, hardware role, and locally authenticated providers.
- **Physical account/token isolation:** Each machine holds only its own local credentials (Work PC = Microsoft GitHub/Copilot; Personal box = personal Claude/Google). Credentials never cross machines.
- Spawns native agent sessions in isolated Git worktrees, forwards live chat/diffs/permissions/context-fill % to the Hub, enforces 60%/70% context checkpoint & restart, and guarantees confirmed process-tree exit.

---

## 4. Phased Delivery Plan

### Phase 1 — Daily-Driver Copilot CLI Replacement (Target: `hub-world` this week)
1. Thin Hub server + SQLite store + Local Machine Runner wrapping Copilot SDK sessions in isolated Git worktrees (using `agent-docs\` role profiles, no JSON-envelope/footprint bureaucracy).
2. Fluent 2 Web UI (designed with `.github/skills/design/` + `self-critique` gate): per-issue board, non-blocking coordinator chat, central Permission/Needs-you inbox (desktop + mobile responsive), live 60%/70% context gauge + one-click **Checkpoint & Restart**, and discoverable shortcuts (`?`, `Ctrl+K`).
3. Config-driven Model Routing Registry (with cross-family review + role-swap) and live MTD/30d Token & Dollar Spend view + Stream Deck JSON endpoint.
4. **Exit Gate:** Open the Hub in your browser (desktop + phone), complete a real source+test change on `hub-world`, approve a permission prompt from the Needs-you inbox, chat with the coordinator while a worker is active without interrupting it, and execute a clean 60%/70% context handoff & restart.

### Phase 2 — GitHub Issue Spine + Shared Library + Native Weekly Updates
1. One-click manual bug/feature/epic filing + agent issue triage (`type`/`priority`/`lane`) and lane claims.
2. Central Hub Capability Library (playbooks + design skills + `agent-docs\`) synced to all projects.
3. Native Weekly Updates & Email Generator (preserving `weekly-update-data`'s 5→3 Stoplight flow, outcome-first style, Outlook clipboard copy, monthly narratives, and per-project work/personal toggles).
4. **Exit Gate:** File a manual bug on `hub-world`, let the Hub triage/implement/review/close it, and generate a formatted weekly email excluding personal projects.

### Phase 3 — Multi-Machine Runners
1. Connect a second computer (Mac mini / secondary PC) running the lightweight runner daemon.
2. Dispatch heavy builds, test suites, or long unattended runs to Machine B while coding on Machine A from one browser view.

### Phase 4 — Multi-Account / Multi-Provider Routing (Work + Personal)
1. Add Claude Code and Gemini CLI adapters to the machine runner.
2. Tag machines/projects by account profile (`work-microsoft`, `personal-claude`, `personal-google`) with strict physical credential isolation and unified Hub visibility.
