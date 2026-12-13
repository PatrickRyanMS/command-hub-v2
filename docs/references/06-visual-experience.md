# Visual agent IDE and Catch Up

Approved product requirements; final composition is not yet selected. Reuse the existing skill
excerpts in `references\design-guidance-excerpts.md`, not a new design library.

## Primary workflow: approved clarification 2026-10-02

This is a coordinator-led multi-project development environment, not a chatbot. The project/team/
agent operations board is the primary surface: understand current work, placement, progress,
blockers and human requests at a glance, without opening several PowerShell/Copilot windows.
The Sol coordinator delegates to appropriately routed workers; the UI represents real assignments
and agent state, not illustrative nodes around one conversation.

Selecting a coordinator or worker tile opens that agent's active conversation in a docked side
inspector. Keep the chat input and pending decision visible while the board stays available.
Scroll the message history independently; do not stack unrelated panes above the composer or
make the whole workspace scroll to reach it. Many agent conversations may exist; one selected
chat is visible at a time, with per-agent drafts, unread state and pending questions preserved.
An idle logical seat can accept durable direction and be awakened under its approved profile;
the operator should not need to manually create a CLI session merely to address the coordinator.

The earlier "chat first, map later" wording was unapproved drift and is withdrawn. Current
single-agent demo limitations are documented in `13-local-preview.md`, not product requirements.

## Reference intent

The operator-supplied screenshot is retained unchanged as
[`references\delta-functional-reference.png`](../references/delta-functional-reference.png).
It is a **functionality target, not a visual design target**. The complete original
`references\DeltaCoordinator-Hub-Design.md`, especially its operator-surface and squad/ACP/MCP
sections, remains the inspirational and technical basis behind this workflow.

![Functional reference: coordinator, teams, agent status, host relationships and selected-agent chat](../references/delta-functional-reference.png)

Preserve the ability to open projects, see the coordinator and several working teams, understand
agent/task/host/wait relationships, identify requests for the human and interact with the selected
agent beside the board. Do not copy tiny labels, colors, arbitrary geometry, historical provider
identities or subscription controls. In particular, Anthropic names visible in the historical
reference do not override Command Hub's OpenAI-first/Gemini-contrast model policy.

## Information architecture

### Operator-requested clarification: 2026-10-05

The Hub must expose current project coordinator requests and errors even when no coding task has
been created. Global-to-project routed work must appear as that project coordinator's actual
queued/working state, not another display of its old completed task.
While viewing one project, provide a left-hand shortcut pane for other projects' agent sessions,
showing working, done, blocked/stalled where observed, human input and other actual states.
Selecting a row opens that exact session or its actionable blocker/decision. Preserve drafts;
use a closable drawer on narrow screens and do not start inference merely to inspect another agent.

**Operator follow-up, 2026-10-05:** compact cross-project navigation is project-first and shows
current activity, not every saved historical worker/check. Show active coding/review agents instead
of an idle coordinator; show only the idle coordinator when everyone has settled. Completed
validation is not relevant while the coordinator works on a design document. Use the requested
green diamond (working), grey triangle (idle) and red octagon (blocked), plus distinguish human input
and other observed states. Text and accessible names accompany shape/color. Preserve historical
detail in the inspector/team/evidence views rather than deleting it.

Portfolio, Operations, Projects, Needs You, Knowledge, Reports, Fleet and Settings are conceptual
destinations. They may share views; they are not a requirement for eight separate screens.

### Operator-approved V2 composition: 2026-10-28

The operator selected the spline-graph map ("V2") after reviewing static mockups. It replaces the
card/rectangle board as the primary surface and replaces the always-visible left shortcut pane:

- **Network level (Hub):** Sol is the central hub; each project is a ring node whose eight segments
  show its active task's delivery steps (Plan, Code, Tests, Checks, Review, Apply, Commit, Push), with
  its agents as small satellites and a short label (name, state, current task, one action). Splines
  run from the hub; their colour carries state (healthy flow, needs you, blocked, idle) and the
  needs-you state is also dashed so colour is never the only signal. One dot per spline marks the
  relationship; animated flow is an exploration, not a requirement.
- **Project level:** the coordinator connects to task rings, and task rings connect to the agents
  working them. Agent rings show context use as session health. Selecting a node drills into it;
  full task detail and actions stay available on demand.
- **Diagnostics:** the Hub's bottom edge is a stats strip using only reliably recorded data: turns
  per hour with failures, live session context use (all sessions reachable by scrolling, highest
  first) and today's counts with plain definitions. Token spend is shown only once it can be
  measured reliably. A project may show its own stats.
- **Navigation:** one compact top bar with breadcrumbs, a quick jump (search), and the Needs-you
  count with a next action. Needs-you calls to action also appear on nodes and in the selected
  agent's pane. Inside a project, a circular quick-navigation button flies out open projects so the
  operator never steps back through the Hub or cycles projects in order. No minimap and no
  "next project" control. The 2026-10-05 project-activity list remains available from the View menu.
- **Right pane:** shows the agent the operator can talk to at the current level. Open questions
  are not a separate tab. *Superseded 2026-11-04:* the earlier "pinned at the top" placement was
  written by an agent, not chosen by the operator; see "Operator decision: chat panel, 2026-11-04".
- **Agent requests and knowledge:** the approved knowledge base and bounded agent-to-agent requests
  (doc 31) need an on-demand view (fly-out or page) plus a Hub cue for unusual cross-project request
  volume over the past day, without showing request traffic on the graph full-time.

Dark mode must keep role letters, rings and finished-agent marks at WCAG contrast. Open design
questions are tracked as "Needs exploration" issues while implementation proceeds.

**Operator decision, 2026-11-04 (needs-you colour):** "needs you" (a decision or review waiting for
the operator) is teal, not amber or brown, because it is a ready-for-you state, not a fault. It
applies to splines, task-ring badges, the Needs-you count, state symbols and decision cards. Amber
stays for genuine caution: context 50-70% (nearing handoff), build notices and review mismatches.
Red stays for blocked. With two or more tasks, project-map task rings alternate between two columns
so labels, worker badges and actions never overlap.

**Operator decision, 2026-11-04 (one meaning per visual):** a solid filling arc means context used and
appears only on agent rings. Task and project rings are eight step segments: muted green done, blue
in progress, teal waiting for you, amber where the task stopped, grey not started. Red marks only
the agent that is actually blocked; the task above it is amber. Lines blend from the normal blue at
their source to the destination's state colour, so a blocked worker does not turn the whole path
red. A project coordinator is never shown as blocked because one of its tasks is blocked: it stays
available to direct other work, keeps the task's recovery card in its conversation, and shows
"Needs you" only for escalations it cannot repair itself.

**Operator decision, 2026-11-04 (#127, Hub overview):** the Hub shows every issue in flight, not one
task per project. A project ring shows its coordinator's context use; under it, each issue in flight
is a small segmented step ring with its issue number inside and a button only when it needs the
operator or has stopped. Agent bubbles stay in the project view. Idle projects have no issue row.

### Operator decision: chat panel, 2026-11-04

Chosen after reviewing `.local-preview\design-mockups\chat-panel.html` (round 3). That mockup
compares placements on the real captured board, changing only the chat column.

- **Decisions and questions are turns in the conversation.** A pending question, review decision
  or blocker appears as the newest turn when it arrives, with its options and actions inside it.
  The operator can scroll back for context, keep typing, send ordinary messages that add context,
  or leave it unanswered. A question never takes over, covers or replaces the message box.
  Messages sent while a question is pending are ordinary context, not answers. A written
  answer is entered inside the question's own turn, without consuming the operator's draft. When
  the item is scrolled out of view, a small "jump to it" control points to it. The agent header,
  map node and Needs-you count also keep it discoverable.
- **Rejected:** pinning at the top of the pane (covers part of the chat and disappears once
  interacted with). Also rejected: a dock or prompt over the composer, which takes agency away.
  The operator cannot finish their message or add context before dealing with the question.
- **Retire the Files & review and Agent info tabs.** They do not fit the contextual use of the
  chat. Task results link from the turn that produced them, and a worker's task link opens a
  small task summary. Both lead to the existing Review & test dialog. Session details (model,
  context, process, fresh session, earlier conversations) open on demand from the pane header.
  Project notes belong at project level.
- Agents are switched from the pane header: the agent's name opens a menu of agents in scope
  with their state. No extra row of agent tabs (operator choice, 2026-11-04).

**Operator decision, 2026-11-10 (scoped task discard):** An eligible blocked or idle task has a
**Discard task** action in its summary. Confirmation explains that its isolated candidate and file
claim are released while issue history, transcripts and evidence remain. Discarded tasks leave the
active map. A coordinator's discard request appears as a decision turn; only owner confirmation
performs it. Applied, committed, uncertain or not-fully-settled work is not eligible.

**Operator decision, 2026-11-10 (task view in the docked panel):** Selecting an issue ring or its
title opens task information in the docked panel, including the GitHub issue text, status, progress,
actions, checks, human test flow and agents. The task link in the chat header opens the same view.
An agent or Back returns to chat; the mobile inspector keeps its Board control. Decisions remain
conversation turns, and no agent session starts merely by inspecting a task.

`33-design-exploration.md` adds task-scoped inspiration review, always-paired current/proposed
gallery, phone feedback and design stages, with a coordinator gate and decision-to-implementation
handoff. Decisions remain conversation turns; the chat composer is never covered or consumed.

| Surface | Essential content |
| --- | --- |
| Portfolio | Project identity, latest meaningful outcome, active assignment, blockers, freshness |
| Operations map | Project/squad groups, durable seats, live attempts, host placement, selected edges |
| Inspector | Conversation, task, diff/files, validation/review, artifacts, operation history |
| Needs You | Structured decisions, recommended option, evidence, urgency, deadlines |
| Fleet | Capacity/reservations, actual process load, host availability, drain and lifecycle |
| Knowledge | Scoped claims, evidence, freshness, challenge and supersession |
| Reports | Fixed-period drafts, source manifests, amendments, export and delivery state |
| Catch Up | Changes over an absence window, evidence first and optional coordinator supplement |

The default desktop view should answer: what is working, on which machine, toward what outcome,
what is blocked, and what needs the operator. A map is useful only if these answers remain legible.

Expose project navigation and the active coordinator/team/worker relationships directly. Tiles
show role, current issue/task, phase, state and placement, with model/effort and supported context/
cost details available without inventing telemetry. Needs You shows real unanswered human requests;
ordinary background activity is not a decision. Selecting a request reveals its project and agent.
Keep occasional administrative controls in menus; that is progressive disclosure, not removal of
the core operations board.

## Map behavior

Use stable object identities and user-owned positions. Pan/zoom, fit selection, group collapse,
search and filters are required before advanced layout tools. At low zoom show group status and
counts; at focused zoom show seat/task details. Virtualize or bound rendered data; transcripts
do not load for every node.

Only display selected relation types: assigned-to, depends-on, awaiting-review, waiting-for-resource,
or needs-human. Labels and accessible descriptions explain edges. Do not animate every message.
Unknown/stale presence is distinguishable from running, idle and offline.

Layout is presentation only. Dragging near a machine does not launch/migrate an agent. A deliberate
assignment or move action shows eligibility, source/destination, preservation and outcome.
Keyboard/list alternatives perform the same operation.

## Inspector and conversation

Keep portfolio/map context while inspecting a seat, host or project. Separate logical identity,
session incarnation and placement. Show model, actual/unknown context use and cost progressively.

Chat has durable stored/delivered/taken-up/completed status. Streaming text is not proof of task
completion. Structured questions have option controls and free text according to schema, expiration,
blocking indicator and clear submit outcome. No fabricated answer when superseded.

Display file/diff and review evidence for the exact candidate. Changed candidate invalidates stale
approval badges. Logs/attachments have classification, size, provenance and explicit truncation.
Render untrusted Markdown safely and prevent active content in artifacts from inheriting app authority.

## Project and resource controls

Hide is a view preference and does not stop work. Pause stops new dispatch with explicit active-work
handling. Archive drains work and retains history. Restore revalidates enrollment/policy.
Revoking a host/install is separate, with durable effect and recovery guidance.

Add Project lists authorized repositories and existing runtime profiles. A second authorized project
does not require another PAT or MCP configuration. Missing GitHub or host capability is shown before
dispatch, not discovered after a worker consumes its budget.

## Responsive and accessibility requirements

Desktop supports dense but readable navigation, resizable inspector, keyboard shortcuts and
side-by-side evidence. Phone prioritizes Needs You, latest outcomes and progressive context;
do not force pinch/zoom on a miniature graph to answer a decision.

Support an equivalent list/table view, keyboard operation, non-drag alternatives, visible focus,
semantic names/roles, 200% text zoom and narrow-screen reflow outside inherently two-dimensional
maps/tables. Color is never the only signal. Provide reduced motion and a way to pause live
presentation updates without stopping underlying work. Preserve focus/reading position on reconnect.

Use existing Fluent 2 guidance as the initial design-system direction. The exact frontend and graph
libraries remain dependency decisions. No dependency on a particular standalone HTML theme is
implied by these product requirements.

## Catch Up: concrete contract

One primary action: "Catch up since <visible date/time>". Infer from the last meaningful operator
interaction before a sustained inactivity gap; exact gap threshold remains a policy decision.
Meaningful events include answering a decision, giving direction or changing priority. Opening the
app, reading a recap, marking caught-up and heartbeats do not advance this timestamp.

Recap record: id, user, fixed from/to, timezone, inference source/confidence, selected projects,
source evidence watermarks, synthesis revision, generated_at, supplement request IDs, read state.
Freeze the range at creation. User can choose yesterday/Friday/last interaction/7 days/custom.
Bound external clock skew; show fallback range when inference is uncertain.

Initial recap uses durable status, GitHub, decisions, commands, knowledge, artifacts and health.
Order: needs attention; outcomes; current work; risks; decisions; knowledge; artifacts. Do not drop
unresolved blockers during long-range summarization.

Provenance types: durable_record, coordinator_report, command_center_synthesis with citations.
Merge related evidence by stable identifiers/references before using bounded temporal similarity.
Do not merge ambiguous distinct outcomes.

At most one supplement per eligible project coordinator, not per worker. Bind coordinator generation,
project/installation, recap range, known project-only evidence, item budget and expiry. Ask only for
material gaps. If the coordinator is absent, show durable recap immediately.

Example supplement response:

```json
{
  "material_update": true,
  "items": [{
    "kind": "current_blocker",
    "summary": "The fixture needs an approved runtime profile.",
    "impact": "The next remote attempt cannot start.",
    "recommended_next_action": "Select an existing compatible profile.",
    "durable_references": []
  }]
}
```

An empty response uses false and an empty items array, without a noisy "no updates" card.
Pre-claim coordinator replacement cancels/recreates explicitly; post-claim replacement terminates
that supplement as unavailable and does not accept two responses.
Late-before-expiry supplements append with provenance and unread state. After caught-up, label
added_after_recap; carry unread older supplements separately into the next recap. Expired responses
are rejected. Never rewrite already-read narrative silently or move the next absence boundary.

Catch Up and weekly reports share evidence, not time-window inference or delivery acknowledgments.

## Human scenarios

Find a blocked project among busy projects; locate its host; inspect exact diff; answer a question
on phone; reconnect without duplicate send; see outdated evidence; hide without pausing; pause
without losing edits; navigate map-equivalent actions with keyboard; review unread late supplements.
Measure rendering with realistic counts before promising fluid large-fleet performance.

The first meaningful IDE test must also exercise actual orchestration: direct Sol on an issue,
observe multiple real role-scoped workers and their progress on the board, click each tile to
read/message that agent, answer a blocking question, inspect checks/review and human test steps,
and verify the resulting delivery. Replace a worker or coordinator and confirm continuity without
full transcript replay. A single starter button, fixture graph or successful ACP reply is only
component evidence, not acceptance of this operator workflow.
