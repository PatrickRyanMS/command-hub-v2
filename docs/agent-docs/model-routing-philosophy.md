# Model Routing Philosophy: Spend Tokens Freely, Spend Dollars Carefully

> **Evidence:** a tracked model-quality experiment (70 logged review passes plus implementation
> runs, 2026-09-02 → 2026-10-07), the project's written model-role policy, routing decisions made on
> 2026-11-07, 2026-11-18, 2026-11-20, and 2026-12-11, and day-to-day coordinator observations.
> **Audience:** humans and agents who want to design their own routing rules.
>
> ⚠️ **Current vs. historical:** the Sep–Oct experiment predates both MAI and Gemini 4 models. Its
> historical Gemini numbers are for retired **Gemini 3.7 Flash** / **Gemini 3.1 Pro**. On 2026-11-07
> MAI (`mai-code-2` / `mai-code-2-flash`) became the cross-family reviewer/implementer. On
> **2026-12-11**, routing re-opened to **Gemini 4** (`gemini-4-neon`, `gemini-4-carbon`,
> `gemini-4-hydrogen`) for evaluation alongside GPT and MAI (skipping deprecated `gemini-4-argon`
> and superseded `gemini-3.8-flash`). Keep the Sep–Oct scorecard only for its general lessons, not
> to judge Gemini 4.

---

## 1. The core idea

Agentic development is token-hungry, and that's fine. Reading code, exploring, drafting, re-running
reviews and writing tests are what make the work good. **The goal is not to use fewer tokens; it is
to make sure most tokens are cheap tokens.**

Three principles follow:

1. **Expensive models decide; cheap models do.** The most expensive model in the loop (the
   interactive coordinator) should spend its tokens on judgment: scope, trade-offs, fact-checking,
   and choosing what happens next. Bulk reading, writing, coding and summarizing go to cheaper tiers.
2. **Route by task class, not by "best model."** No single leaderboard exists. A model that is
   excellent at reviewing can be poor at implementing, and vice versa. Pick the *cheapest model
   that is reliable for that specific role*.
3. **Raise effort before raising model class.** When a cheaper model struggles, first give it more
   reasoning effort, more context, or a tighter brief. Escalate to a pricier model only when that
   fails, with evidence.

### The measurement that drove this (2026-11-05)

Usage showed roughly **59M tokens on the coordinator model versus 10M on GPT worker models**. The
coordinator runs on the most expensive model by choice (Claude Opus 5.5, because it produced better
orchestration than GPT-5.6 Sol in practice). So the coordinator was doing ~85% of the token volume at
the highest price. The fix was not "use fewer tokens"; it was **"move volume off the coordinator."**

---

## 2. Role assignments

| Role | Model (ID) | Why this tier |
| --- | --- | --- |
| **Interactive coordinator / orchestrator** | Human's choice (e.g., Gemini 4 Neon `gemini-4-neon` or Claude Opus 5.5) | Best orchestration quality observed; expensive, so it delegates by default |
| **Hard reasoning, architecture, lifecycle debugging, convergence, tough rubber duck** | GPT Sol (`gpt-6.1-sol` / current Sol) or **Gemini 4 Neon** (`gemini-4-neon`, under eval 2026-12-11) | Strongest at cross-cutting invariants, full-repo audits, and root-cause diagnosis; wasteful on routine edits |
| **Deliberate deep audit / pre-Astra escalation** | **Gemini 4 Carbon** (`gemini-4-carbon`, under eval 2026-12-11) | Slower, deeper thinking tier (~$4/$20 vs. Astra's ~$10/$50); cross-family audit option when Sol/Neon gets stuck |
| **Default implementation worker** | GPT Terra (`gpt-6.1-terra` / current Terra) | Balanced price/quality ($1/$5); broad throughput; responds well to precise feedback |
| **Cross-family implementation workers** | MAI-Code-2 (`mai-code-2`) and **Gemini 4 Hydrogen** (`gemini-4-hydrogen`, $1.50/$7.50, under eval 2026-12-11) | Comparable balanced tier in other model families; fast parallel worker option and role-swap bug-fixers |
| **Cross-family reviewers & rubber ducks** | MAI-Code-2-Flash (`mai-code-2-flash`), **Gemini 4 Hydrogen** (`gemini-4-hydrogen`), and **Gemini 4 Neon** (for architectural/complex critique) | Different model families from GPT implementers; pair across GPT ↔ MAI ↔ Gemini 4 |
| **Second reviewer for high-risk changes / reviewer of MAI- or Gemini-authored code** | GPT Terra (`explore` profile) or a third eligible family | Covers the other family |
| **Mechanical, reporting, summarizing, screenshots, status text** | GPT Luna (`gpt-5.6-luna` / `gpt-6-luna`) | Cheapest reliable tier ($0.10–$0.20 / $0.50–$1.20) when output can be checked mechanically; **no Gemini 4 equivalent** in this price bracket |
| **Narrow, grep-heavy exploration fallback** | GPT-5.4 Mini (`gpt-5.4-mini`) | High precision on focused source checks; not a general reviewer |
| **Last-resort escalation / bounded audit** | GPT Astra (`gpt-6-astra`, `gpt-6.2-astra`) | Most expensive ($10/$50); human-approved, evidence-gated only |
| *Excluded / retired Gemini* | *`gemini-4-argon` (deprecated Dec 15, 2026), `gemini-3.8-flash` (superseded by Hydrogen), `gemini-3.7-flash` (historical)* | *Do not route* |

Repository rule: delegated agents and reviewers are OpenAI GPT, MAI, or Gemini 4 (`neon`, `carbon`,
`hydrogen`) models. Anthropic and Grok/xAI models are not used for delegated work in this
repository. The coordinator model is a separate, explicit human choice. Pick the current version
within each family; the role matters more than the version number.

### Why MAI joined (2026-11-07) and Gemini 4 returned (2026-12-11)

The reason for a non-GPT reviewer is **family bias**. If Terra writes code and another GPT model
reviews it, both share the same blind spots. Gemini 3.7 Flash filled that slot until it left the
Copilot SDK; MAI-Code-2-Flash and MAI-Code-2 then filled both cross-family review and second-implementer
roles, enabling the role-swap rule in §4.4. On 2026-12-11, the Gemini 4 lineup (`gemini-4-neon`,
`gemini-4-carbon`, `gemini-4-hydrogen`) became available in the CLI and was added across matching
slots for live evaluation alongside GPT and MAI (providing a third independent model family for
reviews, rubber ducks, and deep audits). Early 2026-12-11 results: `gemini-4-neon` achieved 100%
verified precision across a 4-pass full-repo audit and complex E2E/frame-sync root-cause traces;
`gemini-4-hydrogen` proved fast and clean in `worktree-worker`, with cross-family `mai-code-2-flash`
review still catching real concurrency/allowlist gaps as expected.

### Default delegation table (what the coordinator hands off)

| Work | Delegate to |
| --- | --- |
| Any code or test edit, even a one-liner | Terra (worker profile with no shell/Git) |
| Reading/describing screenshots and images | Luna: short factual description |
| Large lists (backlogs, inventories) and backlog ranking | Luna: ranked shortlist with reasons |
| Large files, diffs, multi-file exploration | Luna (read-only explore): summary with file:line pointers |
| Drafting issue / PR / status text | Luna drafts; coordinator fact-checks |
| Prose clarity pass | Luna in a tool-less "clarity editor" profile |
| Independent code review | MAI-Code-2-Flash (if GPT-authored) or Terra (if MAI-authored); add Terra on high-risk GPT work |
| Fix for a bug the reviewer found | The *other* family (role swap, §4.4) |

**The coordinator keeps:** decisions and scope, Git/validation/merge commands (workers have no
shell), short targeted reads to verify a worker's claim, and final fact-checking.

---

## 3. What the experiment showed (strengths and weaknesses)

The experiment logged every substantive delegated run: role, task, first-pass result, rework,
confirmed findings, false positives, false-CLEANs, later misses and disposition. Tokens, cost and
usually wall-clock time were **not** reliably available, so treat these as qualitative evidence plus
review-precision counts. **This is not a normalized benchmark**; scopes were mixed.

> **Era note:** this scorecard is from Sep–Oct 2026, before MAI joined. Use it for the *lessons*
> (reviewers find real bugs but CLEAN isn't proof; hallucination risk; precision vs. recall), not
> to choose Gemini. MAI's evidence (§3a) is newer and less formally measured.

### Reviewer scorecard (aggregate review passes, Sep–Oct 2026)

| Model | Passes | Claims | Confirmed | False positives | Precision | CLEAN verdicts | False-CLEANs | Later misses |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gemini 3.7 Flash | 40 | 36 | 34 | 2 | 94.4% | 25 | 8 | 47 |
| GPT-5.4 Mini | 11 | 20 | 19 | 1 | 95.0% | 1 | 1 | 23 |
| GPT-5.4 | 16 | 24 | 21 | 3 | 87.5% | 5 | 1 | 2 |
| Gemini 3.1 Pro Preview (retired) | 3 | 6 | 3 | 3 | 50% | 0 | 0 | 7 |

**How to read this:** when these reviewers *report* a problem, it is usually real (~88–95%
precision). But **a CLEAN verdict is not proof**: Gemini produced 8 false-CLEANs out of 25 CLEANs,
and reviewers routinely missed things that execution (lint, typecheck, unit, packaged E2E) later
caught. Reviews complement execution; they never replace it.

### Per-model notes

**GPT-5.6 Sol (hard reasoning)**
- ✅ Strong convergence reasoning; found cross-cutting lifecycle/state bugs; reconciled invariants
  across components; diagnosed packaged/E2E failures without weakening the gates.
- ✅ Rescued Terra implementations that needed lifecycle or test-validity corrections.
- ⚠️ Inefficient for routine bounded edits (explicit conclusion of the experiment).
- ⚠️ Has made workflow-coordination and test-integration mistakes, plus one false hypothesis and
  one stale-artifact rerun. Claimed completion still needs executed validation.
- Routing: extra-high effort for architecture/convergence; require review when test setup spans
  multiple layers.

**GPT-5.6 / 6.1 Terra (implementation)**
- ✅ Broad, useful implementations: renderer, data-model and UI foundations; persisted modes,
  curve math, unit safety, focused tests.
- ✅ Excellent at applying precise review feedback, often fixing all findings in one follow-up.
- ⚠️ Subtle defects in math, display, state restoration, lifecycle, performance budgets, error
  paths, and test validity. High effort did *not* remove the need for review and execution.
- ⚠️ A recent run is a typical example: the implementation was correct, but it exceeded a
  size budget enforced by another test and missed one test file elsewhere that asserted the old
  wording. Both were caught only by the full suite. Workers without a shell can't see repo-wide
  fallout.
- Routing: medium effort for ordinary bounded work; high effort for lifecycle, performance-sensitive
  or edge-case-heavy tasks; always followed by independent review and executed validation.

**GPT-5.6 Luna (mechanical / reporting)**
- ✅ Precise, cheap diagnostics, summaries and small edits *when given exact files and targets*.
- ⚠️ Once failed to locate an explicitly named file; once introduced factual drift in a clarity
  pass. Today it softened "stopped steering toward" into "discouraged", which the coordinator
  corrected.
- Rule: never let Luna own root cause, architecture, security or ambiguous requirements. Its output
  should be checkable mechanically or fact-checked by the coordinator.

**Gemini 3.7 Flash (historical cross-family reviewer, Sep–Nov 2026; no longer routed)**
- ✅ Found 8 raster-import integration defects in one pass; surfaced 11 material architecture
  concerns on an epic plan; caught a mathematical contradiction in a spec; found 4 core/test
  defects before release.
- ✅ Showed the value of a *different family* reviewer: it caught blind spots a GPT reviewer would
  share with a GPT implementer. MAI now fills this slot.
- ⚠️ 8 false-CLEANs (returned CLEAN before lint/type/unit failures); once misread an already-correct
  shader line; 4 no-response runs; its architectural *remedies* were sometimes over-specific and
  needed coordinator judgment rather than literal adoption. Expect the same failure modes from any
  reviewer.

**GPT-5.4 Mini (narrow exploration)**
- ✅ 95% claim precision on focused security/parser/accessibility source reviews.
- ⚠️ Returned CLEAN while a test hardcoded a nonexistent ID; misses fixture/lint/typecheck issues;
  weak when correctness depends on execution. Kept only as a narrow fallback.

**GPT-5.4 (historical baseline)**: useful architecture and hardening findings; also overstated
unreachable concerns and missed two animation-frame races later caught by packaged E2E.

**Gemini 3.1 Pro Preview (retired)**: cited three code paths that didn't exist (hallucination) on
its first pass; recovered after challenge. 50% precision, so it was dropped.

**GPT-6 Astra**: no samples in the experiment. Since then it has been used only as a bounded,
approved *audit*: in Nov 2026 a GPT-6.2 Astra audit found a root cause after repeated review rounds
kept finding new edge cases. Quality is still not inferred from general reputation; it stays gated.

### 3a. MAI models (Nov 2026 onward, from PR records and session notes, not a formal experiment)

**MAI-Code-2-Flash (cross-family reviewer)**
- ✅ Regularly finds real, specific defects in GPT-authored work. Examples from PR records: two
  ordering issues in an install-update flow, both confirmed fixed on follow-up; a scrub
  position that ignored the timeline's coordinate mapping; an ungroup edge case at the
  artboard root.
- ✅ Gives clean "no findings" passes on narrow, well-scoped reviews, and pairs well with a Terra
  second review on risky changes ("cross-family review: MAI, plus Terra").
- ✅ Works in the read-only `safe-reviewer` profile, where Terra refused paths.
- ⚠️ Same caveat as every reviewer: CLEAN is not acceptance. Executed validation still found issues
  after clean reviews.

**MAI-Code-2 (cross-family implementer)**
- ✅ Judged comparable to Terra in capability and cost in Nov 2026 testing. It has implemented
  trace-quality fixes, test runs against isolated environments, and reviewer-requested fixes.
- ⚠️ Once edited 12 files and returned **no summary**, so the coordinator had to send a Sol review
  just to learn what changed. Always require a per-file change summary in the prompt.
- ⚠️ Less tracked history than Terra; keep executed validation and a Terra review on its output.

### Operational quirks worth knowing

- **Agent profile × model interactions matter.** A read-only "safe-reviewer" profile running Terra
  refused both absolute and relative paths. The same Terra model worked fine in the "explore"
  profile, and safe-reviewer worked with MAI-Code-2-Flash. Profile and model are separate controls;
  test the combination.
- **Workers compose bad paths.** One worker built a duplicated-segment path. Now every worker prompt
  lists *every* readable/editable file as an exact full path ("use exactly as written; never
  prefix a slash").
- **No-response runs happen.** Retry once with a narrower scope rather than escalating.

---

## 4. Rules an agent can adopt

### 4.1 Classify, then route
1. Classify the task: *implementation, review, mechanical/reporting, exploration, or orchestration.*
2. Pick the cheapest model with demonstrated reliability **for that class**.
3. Never compare models across classes as if on one leaderboard.

### 4.2 Keep the expensive context small
- The coordinator never views whole logs, large files, images or diffs when a cheaper agent can
  summarize them. It greps summary lines and verifies specific claims.
- Output-heavy work (test logs, image analysis, large JSON, research) goes to a sub-agent that
  returns a short summary.
- Watch the coordinator's context: warn at ~60%, stop and write a restart note by ~70%. A fresh
  session with a good handoff is cheaper than a bloated one.

### 4.3 Escalate on evidence, not frustration
- **Effort before model class:** raise reasoning effort or context, or tighten the brief, before
  switching to a pricier model.
- **Two-strike rule:** after two failed attempts at the same outcome, stop iterating. Get a
  cross-family rubber-duck review (MAI for GPT work) plus a stronger-model audit, and question the
  tests and harness ("are we testing the right thing?") before trying more fixes.
- **Frontier escalation (Astra-class)** requires all of: two materially different failed fixes on
  the same normalized failure; a written invariant and case matrix; a cross-family review that
  didn't resolve it; and still no progress after that. Then present **one** bounded request to a
  human with exact files, scope, launches and duration. Never put the frontier model in a generic
  fallback or retry list.

### 4.4 Review across model families, swap roles on fixes, and never trust CLEAN alone
- **Cross-family pairing:** GPT-authored → MAI-Code-2-Flash reviews; MAI-authored → Terra reviews;
  high-risk GPT work gets both MAI and Terra. Mixed authorship → the family least involved.
- **Role swap on bug fixes (2026-11-18):** when the reviewer finds a bug, the *reviewer's family
  writes the fix* and the original author's family reviews it. For example, Terra writes, MAI finds
  a bug, MAI writes the fix, Terra reviews. Neither family ends up only checking its own habits.
- **Three-round cap:** if the third review round on the same code still finds new, narrower
  edge cases, file them as a follow-up issue instead of starting another fix loop (unless they're
  blocking or unsafe).
- Use read-only reviewer profiles; never grant shell or write access just because a model is
  trusted. Test the profile × model combination (see quirks).
- Treat review findings as hypotheses the coordinator adjudicates, and CLEAN as "no known
  problems." **Executed validation is the acceptance gate.**
- Effort: at least medium for every spawned agent; high for lifecycle, shared state, performance,
  test validity or error paths; extra-high for architecture and convergence.

### 4.5 Make cheap output verifiable
- Cheap models should produce output that a test, a diff or a grep can check.
- Draft-then-verify for prose: Luna drafts, the coordinator checks facts. A clarity pass must not
  change facts.

### 4.6 Measure, but time-box the measuring
- Log a run when it would change a routing decision: model, role, effort, task class, first-pass
  usability, rework, confirmed and false findings, later misses, disposition.
- Mark unknowns as unknown; never invent tokens, cost or success.
- **Stop when it stops paying.** This project logged model quality from Sep 2 to Oct 7, then
  stopped: "That task has outlived its usefulness and is just a waste of tokens now." The routing
  had stabilized. Restart only for a new model or a suspected regression, ideally as a controlled
  same-task comparison.
- Record the model **and reasoning effort** on every agent turn that produces user-facing output,
  so quality changes can be attributed to the model or the build. Today we couldn't tell whether a
  better drawing came from an older build or a stronger model.

### 4.7 Price is rationale, not a hard-coded selector
- Relative pricing at policy time: Luna is materially cheaper than GPT-5.4 Mini; Terra is the
  balanced tier, with MAI-Code-2 found comparable to it; Sol is the difficult-reasoning tier; Astra
  is ~2.5× Sol per token, before workload and cache differences.
- Refresh the live model catalog before any cost-sensitive exception; availability and prices
  change. Resolve models at launch time and never silently substitute a prohibited one.

---

## 5. A template for writing your own routing rules

```markdown
## Roles
| Task class | Default model | Effort | Escalate to | Escalation trigger |
| implementation | <balanced tier> | medium/high | <reasoning tier> | 2 failed fixes on same failure |
| review | <different model family from the author> | medium/high | <second reviewer, other family> | CLEAN contradicted by execution |
| mechanical/reporting | <cheapest tier> | low/medium | <balanced tier> | can't verify output mechanically |
| exploration | <cheapest tier, read-only> | medium | <narrow precise model> | insufficient evidence |
| orchestration | <best judgment model, human-chosen> | n/a | — | — |

## Budget guardrails
- Coordinator share of tokens target: < X% (measure it).
- Coordinator never: views images/large logs, edits code, drafts long prose.
- Every delegated prompt: exact file list, bounded objective, short summary output.

## Evidence
- Log per run: model, role, effort, first-pass usable?, rework, confirmed/false findings, later misses.
- Review routing after N comparable runs per class; stop logging when routing stabilizes.

## Hard rules
- Cross-family review with role swap on fixes. Executed validation is the gate. Frontier model only via approved escalation.
```

**The one-sentence version:** let the expensive model think and decide, let cheap models read,
write and summarize, check cheap output mechanically, review with a different model family (and
let that family write the fix), and escalate only on recorded evidence.
