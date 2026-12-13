# Self-Critique

A mandatory evaluation gate between "build done" and "show user." This is not optional — every layout, comp, template, or visual artifact must pass self-critique before the user sees it.

**Why this exists:** The agent's natural loop is build → present → wait for user feedback → fix → present again. This makes the user do critique work the agent should be doing. Self-critique forces the agent to find problems *before* the user has to.

---

## How Rules in This Skill Work

Every rule carries four parts:

1. **The principle** — the directional truth being captured
2. **The scope where it applies** — the conditions under which the rule is binding
3. **The scope where it does NOT apply** — the conditions under which the rule should be ignored
4. **A counter-example** — a correct design move that a naïve reading of the rule would forbid

A rule without (3) and (4) will be over-applied. When evaluating a design choice against any rule below, first check whether the current situation falls within the rule's scope. If it falls within the "does not apply" scope, the rule is not relevant — do not force it.

---

## When to Run

- After building or modifying any comp, page, template, or visual artifact
- After taking a screenshot for verification
- Before saying "refresh" or presenting work to the user

Self-critique is distinct from **render verification** (did the CSS render correctly?) and runs *after* it. Verification checks that the build is correct. Critique checks that the design is good.

---

## Observation Transcript — Required Before Any Critique

Before writing **any** judgment about a rendered screenshot, produce a structured **observation transcript**. This is a separate generation pass that takes the image as the primary input. No prose, no judgments, no reference to the spec or intent — just descriptions of what is actually in the image.

**Why this exists:** The default generation order is: compose a description from the spec → glance at the image to "confirm" → report the spec-derived description as observation. This produces confident-sounding text that bypasses fresh perception. The transcript forces the correct order: look → describe → then compare to intent.

### Transcript Format

```
Observation transcript — {filename}, {mode}

{Section name}:
  - "{element}" position: x ≈ {value}, y ≈ {value}
  - Spacing between {A} and {B}: ~{N}px
  - Visual weight: {description without judgment}
  ...
```

**Format requirements:**
- Per-element entries
- Position descriptions in approximate pixel terms or relative-to-container terms
- **No judgment vocabulary** ("good", "right", "clean", "off", "correct", "proper")
- **No reference to the spec or intent** — describe what IS, not what SHOULD BE
- One transcript per screenshot

**Scope where it applies:** Any critique, self-critique, or VERIFIED claim about a rendered comp.
**Scope where it does NOT apply:** Critique of code (no image involved), brief writing (image doesn't exist yet), purely conceptual discussion.
**Counter-example:** If the user asks "should the title be 17px or 16px?" — that's a conceptual decision, no transcript needed.

### DOM Measurements

For positional, sizing, or alignment claims, supplement the visual transcript with **DOM bounding-box measurements** using Playwright's `evaluate` to query element positions:

```js
// Example: extract bounding boxes for chrome elements
const selectors = ['.status-bar__time', '.status-bar__icons', '.np__back', '.np__queue'];
const boxes = {};
for (const sel of selectors) {
  const el = document.querySelector(sel);
  if (el) boxes[sel] = el.getBoundingClientRect();
}
return boxes;
```

DOM measurements are the closest thing to ground truth the harness has. The DOM doesn't lie about bounding boxes. Use them for:
- Cross-screen consistency claims (do chrome elements match across screens?)
- Positional alignment claims (is element X actually at the left edge?)
- Sizing claims (is the art actually 280px wide?)

DOM measurements are not required for aesthetic/perceptual claims (visual weight, balance, mood) — those remain transcript-based.

### Critique Claims Must Cite the Transcript

Every positional, sizing, color, or perceptual claim in a critique must reference a specific transcript observation:

> **Invalid:** *"Status bar alignment is correct."*
> **Valid:** *"Status bar shows icons clustered at center of bar (transcript: status-bar L2-3), not edge-aligned. This contradicts the spec (`justify-content: space-between`)."*

If a claim has no transcript or DOM-measurement reference, the claim is unverified by format — regardless of any VERIFIED tag.

---

## The Critique Questions

Answer each question in writing. Do not skip any. If you cannot answer a question, that itself is diagnostic — you don't understand the composition well enough to present it.

### Focal Point and Hierarchy

1. **Where does the eye land first?** Is that the intended focal point?
2. **Is there a single focal point, or are multiple zones competing?** If two areas have equal visual weight and neither is subordinate, the hierarchy is broken.
3. **What is the eye's path through the layout?** First → second → third. If you can't trace a clear path, the hierarchy is ambiguous.

### Rest and Rhythm

4. **Where is the eye allowed to rest?** Every composition needs rest zones — areas of intentional emptiness where the eye can pause. If the answer is "nowhere," the design is too dense.
5. **What is the rhythm of element weights top to bottom?** Describe it in shorthand (e.g., `xl-sm-md-sm-lg-xl`). If the rhythm is monotone (e.g., `md-md-md-md`), the composition is flat.
6. **Are any two adjacent elements the same visual weight?** If yes, is that intentional (comparison/peers) or a hierarchy failure?

### Subtraction

7. **What could I remove without losing meaning?** Name at least one element. If you can't find anything, you haven't looked hard enough.
8. **Does any element exist only because the space looked empty?** Filling empty space is decoration, not design. Empty space that serves hierarchy is a feature, not a bug.
9. **What am I NOT including from the obvious solution, and why?** Conscious exclusion is a design decision. If nothing was excluded, you built the first thing that came to mind.

### Overall Assessment

10. **Would a senior designer call this "balanced" or "busy"?** Be honest.

### Trope and Mechanism Check

11. **Are any aesthetic-only tropes present?** Scan the Trope Catalog skill. For each aesthetic-only trope found, does it have a specific cited reference justifying its use? For context-dependent tropes, is the context justification clear? UX-earned tropes need no justification.

12. **For each element with multiple visual mechanisms, does each mechanism encode a distinct piece of information?**
    - **Applies to:** multiple mechanisms on the *same element* communicating the *same information* (e.g., bold + color + bg fill all saying "selected"). That's redundancy — drop all but the strongest.
    - **Does NOT apply to:** mechanisms encoding *different information dimensions* on the same element. A list row can legitimately carry: (a) selection identity (eq icon swap), (b) playback state (animation), (c) press feedback (bg tint) — each is a different dimension.
    - **Does NOT apply to:** hierarchy chains (title vs. artist). Elements at different importance levels *should* differ in multiple ways (size + weight + color). That's how hierarchy reads. See "Hierarchy vs. Peer Differentiation" below.
    - **Counter-example:** A music player row with an equalizer icon for "currently playing," a subtle bg tint on press, and a different text color for the active track title. Three mechanisms, zero redundancy — each encodes different information.

13. **How many layers between screen edge and primary content?** Count: edge → margin → border → padding → divider → padding → content. Cap: 3 for compact lists, 4 for cards. Above that, justify each layer.

### Reference Comparison

14. **Does this comp resemble its reference, or just its brief?** If a reference board exists, mentally compare the comp to the reference image — not to the composition brief. Ask: "would a designer recognize these as the same family?" If the reference shows zero dividers and the comp has dividers, that is a failure regardless of what the brief said. The reference image is the outside voice that breaks the closed loop.

### Perceptual Verification

15. **For each perceptual claim in this critique, does it include a measured quantity from the transcript or DOM measurement?**
    - A claim may be tagged VERIFIED only if it includes a **measured quantity**: `"VERIFIED: status-bar time at x=24px (DOM), aligns with .np__back at x=24px"`.
    - **Adjective-only verifications** ("aligned", "centered", "consistent", "correct") are auto-downgraded to INFERRED and must be re-evaluated with measurements before presenting.
    - Claims about mood, vibe, or atmospheric qualities have no measurable referent and remain INFERRED by definition — do not force measurements on them.
    - **Applies to:** positional, sizing, color, and typographic claims.
    - **Does NOT apply to:** aesthetic/atmospheric claims ("feels balanced", "reads as calm").

16. **For every weight contrast declared in the brief, can you actually see the difference in the rendered output?** If title is declared 600 and body 400 but the rendered text looks the same weight, one of: the typeface doesn't carry the delta at this size, the size difference is doing all the work (making weight decorative), or the delta needs to be wider (e.g., 700 vs. 400). A weight contrast in the brief but invisible in the rendering makes the brief fiction.

17. **For each icon in the comp, would a user who has never seen this app know what it means?** Does it match the visual conventions of recognized icon sets (Fluent, Material, Lucide, Phosphor)? Custom-drawn glyphs must be justified — the bias should be toward recognized icon sets.

### Scope Check

18. **Are you flagging state-default choices as defects in an isolated comp?** Do not flag filled-vs-outline icons, default-vs-error states, empty-vs-populated lists, or signed-in-vs-signed-out as defects unless the comp explicitly claims to represent a specific state. In isolated comps (visual exploration), state defaults are design choices, not defects.

### Fix Verification

19. **For every "I fixed X" claim, have you stated both the prior failure and the current measured state?** A "fixed" claim requires:
    - The failure mode that previously existed (e.g., "icons clustered at center of status bar, x≈145-175")
    - The current state with a measurement (e.g., "9:41 now at x=24, icons at x=270")
    - Without both parts, the "fixed" claim is unverified by format.

### Interactive Component Check

20. **Can the cursor reach every popover and click its interactive elements without losing hover?** If any popover (palette strip swatches, color-chip popovers) is unreachable because the cursor crosses a gap and loses hover state, the hover bridge is missing or clipped by `overflow: hidden`. Test by hovering a swatch, then moving the cursor to the popover's hex-copy button.

---

## The One-Weakness Rule

If you cannot find **at least one weakness** in your own work, the answer is "you have not looked hard enough." Re-run the critique. Every design has trade-offs — if you can't name them, you don't understand the design well enough.

Finding weaknesses is not failure — it's craft. A designer who can articulate the limitations of their own work is more trustworthy than one who presents everything as flawless.

---

## Critique Output Format

Write the critique as a brief internal note (not shown to the user unless asked). Example:

```
SELF-CRITIQUE:
- Eye lands on the album art (correct — it's the focal point)
- The track list and progress bar compete — both are medium weight. The progress bar should be subordinate.
- Rest zone: generous space above the album art works well
- Rhythm: lg-sm-md-md-sm — the two adjacent md elements (track list + controls) flatten the bottom half
- Could remove: the "Up Next" strip adds density without being essential to the primary task
- Weakness: controls bar feels heavy relative to its importance — could reduce to icon-only
```

This takes 60 seconds and catches the problems the user would otherwise have to flag.

---

## Subtraction Pass

After self-critique, before presenting, run a subtraction pass:

1. **Identify 1-3 elements that could be removed** — not should, *could*
2. **Describe what the design would look like without each one** — does it still work? Is it better?
3. **Justify why each element earns its place** — or remove it

The instinct when building is to add. Every empty area feels like a problem to solve. The subtraction pass counteracts this by making removal a positive, named step in the workflow.

**Elements that commonly fail the subtraction test:**
- Decorative dividers between sections that spacing alone could separate
- Labels that duplicate what the visual already communicates (e.g., a "Search" label next to a search icon in a search field)
- Background fills or cards that exist to "organize" content that proximity already groups
- "Up Next" or "Related" sections added because the bottom of the screen looked empty
- Frosted glass, gradients, or visual effects added for polish rather than function

---

## Verify vs. Evaluate — Two Distinct Steps

These are separate operations. The agent has been collapsing them and shipping the design step.

### Verify (Render Check)

- Did the CSS render correctly?
- Is there overflow, clipping, or broken layout?
- Do contrast ratios pass WCAG AA?
- Are all palette tokens resolving?
- Are interactive states working?
- **Edge-to-content layer count:** count decorative layers between screen edge and primary content. ≤3 for compact lists, ≤4 for cards. Above that, justify each layer.
- **Translucent thin-element check:** any element thinner than 4px in any dimension (scrubbers, playheads, dividers, hairline borders) must use solid colors, not translucent/alpha colors. Depending on background, translucent thin elements fall below contrast threshold or visually disappear. Dial to perceived translucency by adjusting value/lightness on a solid color instead.
- **Cross-screen consistency:** are chrome regions (status bar, bottom nav, headers) using consistent margins, padding, and internal layout across all screens in the comp set? This gate may not be marked complete unless the same turn includes a **tool call that produced evidence** — DOM measurement table, side-by-side screenshot, or programmatic comparison. Pure-text "yes" answers do not satisfy the gate. If inconsistent, fix before presenting.
- **Perceptual typography check:** for every weight contrast declared in the brief (e.g., "title 600, body 400"), look at the rendered output. Can you actually see the weight difference? If not, increase the weight delta, switch typeface, or remove the weight claim from the brief.
- **Glyph semantic check:** for each icon, name what it represents. Does the rendered glyph match recognized icon set conventions? If custom-drawn and ambiguous, replace with a recognized icon set.

This is mechanical. It checks that the *build* is correct.

### Evaluate (Design Critique)

- Does the focal point work?
- Is the hierarchy clear?
- Is the rhythm varied and intentional?
- Are there rest zones?
- Could something be removed?
- Does this serve the user's task?
- Are any aesthetic-only tropes present without cited justification?
- Is the comp consistent with its reference board (not just its brief)?

This is compositional. It checks that the *design* is good.

**Both are required before presenting.** Verification without evaluation produces comps that render correctly but don't work as designs. The user then has to do the evaluation the agent skipped.

---

## Trope Retrospective

After presenting work and before closing the task, list every trope from the Trope Catalog that appeared in the final comp, tagged by category:

- **UX-earned tropes used:** acknowledge them. No justification needed — these are conventions users expect.
- **Context-dependent tropes used:** brief justification — what about this context made it the right choice?
- **Aesthetic-only tropes used:** named design reason required with a specific cited reference. If no justification exists, flag as a default-to-watch for the next iteration.

This builds a track record across sessions of which aesthetic-only tropes the agent defaults to — making the pattern visible instead of forgotten between conversations. Over time, the retrospective reveals whether the same tropes keep recurring (indicating a deeper default that needs addressing) or whether the catalog is working (aesthetic-only tropes appear only when justified).

---

## Recurring-Issue Tracker

After presenting, list any issue flagged in this comp that was also flagged in a prior critique round. For each recurring issue, choose exactly one:

1. **Fix it now** — and do it before closing.
2. **Formally accept it as out-of-scope** — with a one-line reason. It will not be flagged again.
3. **Replace the approach** — the previous approach isn't working. Change strategy fundamentally, not incrementally.

**Re-flagging a recurring issue without choosing one of these three is forbidden.** Repeated flagging without action is performative — it substitutes the appearance of critique for the work of critique.

**Effort-to-delta budget:** Any element flagged in 3+ critique rounds without resolution must be resolved this turn, formally scoped out, or replaced with a fundamentally different approach. No additional re-flagging permitted.

---

## False-VERIFIED Log

When the user catches a claim that was tagged VERIFIED but was factually wrong on visual inspection, append an entry to `.github/reports/false-verified-log.md` (create from `.github/schemas/false-verified-log-template.md` if it doesn't exist). Each entry records:

- The claim Klee made
- The actual state in the screenshot
- The category of error (positional alignment, color contrast, typography weight, spacing, etc.)
- What prior Klee was riding (spec-derived assumption, prior-turn narrative, etc.)
- The user signal that caught it

Over time, this log reveals which categories of claim Klee most often false-verifies. The categories with the most entries are the bias surfaces that need the most aggressive procedural gates — and become inputs for future harness rounds.
