# Operator Context & Mental Model — Why Command Hub v2 Exists

Read this alongside `docs\01-architecture-and-plan.md` so you build the *actual* tool Patrick wants, not a generic dashboard mockup.

## The Daily Pain You Are Solving
- **Buried CLI windows:** Patrick currently runs multiple Copilot CLI windows. A permission prompt opens in a window hidden behind another window, stalling development until he notices. He needs **one browser URL** (desktop + phone + any computer) where every active project, issue, worker, context gauge, and permission prompt is visible at a glance.
- **Stranded work when reacting to new ideas:** In `babylon-2d-editor`, interrupting the orchestrator to handle an urgent bug sidelined an active feature for weeks until he noticed it was stale. **Active work must run in durable, visible lanes/worktrees** so he can chat/brainstorm/triage with the coordinator at any time without derailing active work, and stale/paused lanes stay visibly flagged.
- **Responsible token & dollar spend (#1 priority):** Patrick has a **$4k/mo Microsoft budget** and personal accounts that hit rate/token limits quickly. He monitors MTD spend, 30-day spend/tokens, and frontier-vs-worker model breakdown on a **Stream Deck** on his desk. The Hub must keep expensive models deciding and cheap models doing, prevent compaction via **60% warn / 70% latched stop + seamless restart**, and expose a live spend API.
- **Harness drift across projects:** Improvements learned on `babylon-2d-editor` don't propagate to other repos. The Hub must own **one central library** of playbooks, `agent-docs`, design skills, and model routing so every improvement upgrades every project automatically.
- **Single-machine perf & account isolation:** Running everything on one PC causes performance bottlenecks, and work (Microsoft GitHub/Copilot) must stay cleanly isolated from personal (Claude, Google) tokens/repos—yet visible in **one unified view** via lightweight per-machine runners.
- **Weekly updates without the GitHub-issue hack:** Subsume `PatrickRyanMS/weekly-update-data`'s hard-won **5-candidate → pick-3 Stoplight Summary → approve wording → Outlook-ready copy** flow and monthly narratives. Personal projects are **never** included in work updates; work projects have a 1-click inclusion toggle.

## Visual & UX Expectations (Not a Generic White SaaS Page!)
- Inspect `docs\references\delta-functional-reference.png`, `docs\references\06-visual-experience.md`, and `.github\skills\design\hub-adapted-skills.md`.
- **All-day developer IDE density (dark-mode-first Fluent 2):** Show **all enrolled projects and their active issues/stages at a glance** (Triage → Coding → Testing → Review → Ready to Merge / Blocked)—never hide projects behind a dropdown or waste half the screen on empty white cards.
- **Zero click tax:** 1–2 clicks max for routine actions. No hidden "Konami code" UI; visible controls plus discoverable shortcuts (`Ctrl+K`, `?`, inline hints).
- **Always run `.github\skills\design\self-critique.md`** (render & inspect real screenshots) before presenting UI work.

## Real Runtime — Never a Stub
- Inspect `docs\references\copilot-sdk-integration-guide.md` and `docs\references\sdk-conversation.mjs` (from v1) for how the real `@github/copilot-sdk` attaches, streams events, intercepts permission requests (`onPermissionRequest` / `onPreToolUse`), and reads real live `metadata.contextInfo()`.
- **Do NOT copy v1's 9,079-line `coordinator.mjs` rule engine, JSON envelopes, or 4-bucket footprints.** Reuse only the clean SDK transport, `executor.mjs` process-tree stop, `context-budget.mjs` 60%/70% guard, and `remote-access.mjs` auth boundary.
