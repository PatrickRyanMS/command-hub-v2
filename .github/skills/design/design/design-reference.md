# Design Reference Board

Build **design reference boards** — curated collections of structural and layout inspiration gathered from Pinterest and Behance. Reference boards are about **how other designers solve the same spatial problem**, not aesthetic mood. They exist to ground layout decisions in real-world precedent before building UI layouts.

Reference boards are about **structure**, not aesthetic mood (color, texture, vibe). They establish structural vocabulary (spacing, hierarchy, component placement, interaction patterns).

---

## When to Build a Reference Board

- Before building any layout that involves spatial decisions you haven't made before
- When you're uncertain about how to arrange elements — comparison layouts, legends, sidebars, multi-panel views
- When you've attempted a layout and it failed — stop, gather references, understand why other solutions work
- When the user describes a layout type you don't have visual memory of

**Reference boards are not optional for novel layouts.** A layout is "novel" if you can't point to an existing template or previous comp in this project that solves the same spatial problem. If you're building something you haven't built before, look at how others have done it first.

### Reference Observations as Reusable Vocabulary

Reference analysis is not a one-off — the **observations** you write become reusable
spatial vocabulary you can cite in later design and critique work.

- Capture observations as durable notes, named by **layout type**, not by feature (e.g.,
  "dashboard filter panel", not "settings v2")
- Before designing a layout, reuse relevant prior observations rather than re-deriving them
- Keep observations specific and measurement-backed (see Analysis, below) so they hold up
  as evidence in the self-critique gate

---

## How Reference Boards Differ from Mood Boards

| Aspect | Mood Board | Reference Board |
|--------|-----------|-----------------|
| **Purpose** | Establish visual tone and direction | Establish spatial vocabulary and layout precedent |
| **What you're looking at** | Color, texture, typography, atmosphere | Spacing, hierarchy, component placement, proportions |
| **Search terms** | Abstract/emotional: "calm minimal aesthetic" | Structural/specific: "dashboard data table filter layout", "pricing page comparison grid" |
| **Categories** | Aesthetic axes (color, mood, materials) | Layout aspects (spacing, hierarchy, composition, interaction) |
| **Output** | Direction statement: "warm, minimal, soft gradients" | Spatial observations: "filter sidebars work at 240-280px", "card grids need 24px+ gap at 3-col" |
| **When in workflow** | Before design doc or exploration | Before laying out a new UI |
| **Sources** | Pinterest (aesthetic-heavy) | Behance (process/layout-heavy) + Pinterest |

---

## Workflow Position

Gather and analyze references **before making spatial decisions** — before laying out a new
or previously-failed UI. Structural literacy first, build second.

---

## Search Strategy

### 1. Define the Layout Problem

Before searching, write a clear statement of the spatial problem. Be specific:

- **Bad:** "I need a settings page"
- **Good:** "I need a settings page with categorized sections, toggle controls, and a search bar. Categories are collapsible. Some settings have descriptions, others are just label + control. The page needs to handle 30+ settings without overwhelming the user."

A second example:
- **Bad:** "I need a dashboard"
- **Good:** "I need a dashboard with a summary stats bar at the top, a primary chart (line/bar, ~60% width), a secondary chart or table alongside it, and a filter panel that persists while scrolling the content area."

This statement drives search queries and helps evaluate whether a reference is relevant.

### 2. Plan Search Axes

Break the layout problem into 3-5 structural aspects. Each becomes a search category:

| Aspect | What You're Looking For | Example Queries |
|--------|------------------------|-----------------|
| **Overall Composition** | How the full page is arranged | "dashboard layout chart sidebar", "settings page categories design" |
| **Component Relationships** | How related elements are grouped and connected | "filter panel data table relationship UI", "form section grouping layout" |
| **Spacing & Proportion** | How elements are spaced relative to each other | "card grid spacing responsive", "sidebar main content proportion" |
| **Interaction Pattern** | How hover states, expandable sections, or detail views work | "collapsible settings section UI", "expandable card detail view" |
| **Similar Templates** | Direct precedent — other designers solving the same problem | "analytics dashboard layout", "admin settings page design" |

### 3. Search Across Both Sources

For each category, search **both** Pinterest and Behance. See the Research skill for Behance and Pinterest search mechanics.

**Pinterest queries** work better with visual/descriptive terms:
- "clean dashboard design dark mode"
- "settings page UI minimal modern"

**Behance queries** work better with process/technical terms:
- "SaaS dashboard design case study", "admin panel UX"
- "design system documentation layout", "enterprise settings page"

### 4. Select for Structure, Not Aesthetics

When choosing which images to save, evaluate based on **spatial decisions**, not visual style:

**Save this:** A dashboard layout with clear chart-to-sidebar proportions, well-spaced stat cards, and visible filter placement — even if the visual design is dated.

**Skip this:** A beautiful gradient wash with artistic typography — if it doesn't teach you anything about element placement.

Ask: *"Does this image teach me something about how to place elements on my page?"*

---

## Analysis: Extract Structural Observations

**This is the critical step.** Collecting images without analyzing them is pointless — you'll build from memory anyway. The analysis translates visual precedent into actionable spatial decisions.

### Write Moves, Not Proportions

Observations must be **specific decisions** with measurements, not generic adjectives. Generic vocabulary ("clean," "minimal," "spacious," "modern") does not distinguish one reference from another and cannot constrain the build.

**Bad observations** (floor-not-ceiling vocabulary):
```
- Spotify list view is clean and minimal
- The layout uses spacious cards
- Navigation is simple and unobtrusive
```

**Good observations** (specific moves with measurements):
```
- Spotify list: zero dividers, no row backgrounds, selection = title weight
  semibold + green title color, 56px row height, 40px square art flush-left,
  12px gap art→title, 16px right padding to duration
- Apple Music list: 64px rows, NO alternating bg, selected row = single blue
  tint (no accent bar, no border, no weight change), art 48px with 4px radius
- Card grid: 3 columns, 24px gap, cards have bg fill only (no border, no shadow),
  16px internal padding, title 15px semibold, body 13px regular
```

If you can't write observations at this level of specificity, you haven't actually looked at the reference. The board fails review.

### What to Observe

For each reference image, extract:

- **Selection/state mechanisms:** How does the reference communicate selected, hover, active, disabled? How many mechanisms does it stack? (Most good references use ONE.)
- **Edge-to-content layers:** Count the layers between screen edge and primary content. How many are decorative vs. structural?
- **Divider strategy:** Are there explicit dividers? Or does spacing alone create separation?
- **Container strategy:** Cards with borders? Background fills? Shadows? How many container mechanisms stack?
- **Specific measurements:** Row heights, gaps, padding, font sizes, icon sizes, art sizes. Numbers, not adjectives.

### Theme Identification

Look across all references and identify recurring patterns:

- **Spacing patterns:** "8 of 10 dashboard examples use 16-24px gaps between stat cards"
- **Hierarchy patterns:** "Filter panels are always narrower than the main content area"
- **Placement patterns:** "Summary stats sit above the charts, not beside them"
- **Proportion patterns:** "Sidebars claim 20-25% of viewport width; main content gets the rest"
- **Mechanism patterns:** "7 of 10 list references use ONE selection mechanism; only 2 stack two"

### Outlier Analysis

Find the 1-2 references that break the pattern and analyze WHY they work despite being different:

- *"This one puts filters horizontally above the table instead of in a sidebar — it works because there are only 3 filter options, so the vertical sidebar would waste space."*

### Document Observations

Write a synthesis capturing specific spatial measurements and decisions:

```markdown
## Spatial Observations

- Stat card row: 3-4 cards, each ~200-280px wide, 16-24px gap
- Chart area claims 55-65% of the row when paired with a secondary panel
- Filter sidebar: 240-280px fixed width, scrolls independently
- Section headers: 20-28px font, 32-48px bottom margin to first content
- Card grid: 3 columns at 1200px, 2 at 900px, 1 at 600px — with 24px gap
- Data table rows: 48-56px height for comfortable click targets
- Action buttons in table rows: right-aligned, appear on hover in most examples
- Selection: 8/10 use single mechanism (bg tint); 2/10 add weight change
- Containers: bg fill only (no border) in 7/10; border + fill in 2/10; shadow in 1/10
- Edge-to-content: typically 3 layers (margin → padding → content)
```

**These observations become CSS values and constraint checks.** They replace guesswork with evidence and give the self-critique gate something concrete to compare against.

---

## Ethical Guidelines

**Do not copy designs.** The reference board exists to understand structural patterns, not to reproduce someone else's visual work.

- **Extract principles, not pixels.** Learn "legends work at 60% phone height" — don't copy the exact layout.
- **Synthesize from multiple references.** No single reference should dominate your solution. Combine observations from 5+ sources.
- **Outliers are for understanding, not cloning.** When you find a unique approach, understand *why* it works — then decide whether the principle applies.

---

## Anti-Patterns

| Anti-Pattern | Why It Fails | Do This Instead |
|-------------|-------------|-----------------|
| Skip reference, build from CSS knowledge | Technically valid but visually wrong layouts | Always gather references for novel layouts |
| Copy one reference directly | Plagiarism, won't fit your specific constraints | Synthesize themes from 5+ references |
| Collect references but don't analyze them | Images sit in a folder, you build from memory anyway | Write observations.md before touching code |
| Only search Pinterest | Aesthetic-heavy, weak on process/structure | Always include Behance for layout reference |
| Search too broadly | "cool UI design" returns noise | Be specific to your spatial problem |
| Search too narrowly | Only finding exact matches limits vocabulary | Include adjacent problem spaces |

---

## Completeness Checklist

Before building from a reference board:

- [ ] Layout problem clearly stated
- [ ] 3-5 structural categories searched
- [ ] Both Pinterest and Behance used
- [ ] 4-8 images per category downloaded
- [ ] Images selected for structural value, not aesthetics
- [ ] Theme identification completed (3+ recurring patterns noted)
- [ ] Outlier analysis completed (1-2 pattern-breakers studied)
- [ ] `observations.md` written with specific spatial measurements and principles
- [ ] Observations reference specific images as evidence
- [ ] Ready to build — observations translate directly to layout decisions
