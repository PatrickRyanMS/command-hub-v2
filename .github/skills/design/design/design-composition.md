# Skill: Design Composition

Reference knowledge for arranging visual elements into effective, intentional layouts. Use this when building comps, evaluating designs, or discussing layout and visual structure with the user.

---

## What Is Composition?

Composition is the arrangement of visual elements to create harmony, guide attention, and communicate a message. Good composition makes a design feel intentional — every element has a purpose and a place. Bad composition feels cluttered, confusing, or invisible (the eye glazes over it).

---

## 7 Core Principles

### 1. Balance

Distributing visual weight so the design feels stable. Balance doesn't mean equal — it means equally distributed visual signal. In a balanced design, no one area draws the eye so strongly that other areas become invisible (even if some elements carry more weight as focal points).

**Symmetrical balance**: Elements are mirrored across a center axis. Quiet, formal, stable. Good for login screens, centered hero sections, and interfaces that need to feel orderly and trustworthy.

**Asymmetrical balance**: Uneven distribution that still feels balanced. A large element on one side offset by smaller elements on the other. Dynamic, engaging, energetic. Creates a sense of movement. More visually interesting but harder to execute — balance depends on visual weight, not element count.

**Radial balance**: Elements radiate outward from a central point. Always draws the eye to the center. Good for dashboards with a central metric, circular navigation, or any layout where one element anchors everything around it.

**Mosaic (crystallographic) balance**: Even distribution of visual weight with no single focal point. Creates an "allover" pattern where no element dominates. Think Pinterest boards, image galleries, or tiled layouts. Useful when browsing is the primary task and no item should be privileged.

**The axis test**: Draw an imaginary vertical (or horizontal) axis through the center of your layout. Check if visual signal is equally distributed on both sides. It's the area each element occupies that matters, not the number of elements.

**How to use it**: When using asymmetry, offset a bold/large element with several smaller, lighter elements. This creates balance without predictability. Choose the balance type based on what you want to convey — symmetrical for trust, asymmetrical for energy, radial for focus, mosaic for exploration.

#### Optical Balance vs. Mechanical Balance

Equal CSS values do not produce equal visual weight. Spacing, alignment, and centering must be evaluated *optically* — how they look — not just numerically.

**Content density affects perceived space.** A 1rem gap next to a dense row of elements (chips, buttons, icons) reads as exactly 1rem. The same 1rem gap next to a thin label occupying 10% of the line width reads as much more — because the empty 90% of the label line joins the gap, amplifying the perceived space. Dense elements absorb adjacent whitespace; sparse elements amplify it.

**The matting principle.** In physical art framing, the bottom mat is cut wider than the top. This isn't arbitrary — content placed at the geometric center of a frame appears to sag below the optical center. Cards, panels, and containers follow the same rule: slightly heavier bottom padding lifts content to where the eye expects the center to be. Equal top and bottom padding makes dense bottom content (bars, action rows, footers) feel like it's pressing against the edge.

**Hard edges need breathing room.** Elements with strong horizontal lines — full-width bars, dividers, dense rows — create visual tension when they sit close to container borders. More space resolves that tension. Elements that fade into whitespace (short labels, descriptions with trailing negative space) create no such tension and need less margin.

**Evaluate optically, not numerically.** When assessing spacing:
- Ask what each zone *looks like*, not how many pixels it measures
- Identify the heaviest visual element and give it the most margin
- Check if content feels optically centered — cover the top and bottom and ask "does this sit in the visual middle?"
- Recognize that sparse elements (thin labels, lone icons) make adjacent gaps feel larger than they are

### 2. Visual Hierarchy

Guiding the viewer's eye to the most important elements first, then second, then third. Hierarchy is established through:

- **Size**: Larger elements are seen first. Use no more than **3 size levels** (body, subheading, heading) — more than 3 creates noise rather than hierarchy.
- **Placement**: Top-left (in LTR layouts) gets attention first; center commands focus
- **Contrast**: High-contrast elements pull the eye. Use no more than **3 contrast variations** — if everything is contrasted, nothing stands out.
- **Color**: Saturated or warm colors advance; muted or cool colors recede. It's not the absolute color that creates hierarchy but the **contrast between the element and its context** (background + nearby elements).
- **Weight**: Bold text, thick borders, and solid fills read before light/thin elements
- **Isolation**: Elements with more space around them receive more attention — white space amplifies visual weight

**Concrete limits**: A clean design uses a maximum of **2 dominant elements** (so they stand out and reinforce hierarchy), **3 size levels**, and **3 contrast levels**. More than this produces the "equal-weight syndrome" where everything competes and nothing leads.

**How to use it**: Design the headline at roughly double the size of the subhead. Scale body text down further. Use a contrasting accent color for the primary call-to-action. Before building, explicitly decide what the viewer should see first, second, and third — then verify the visual weight matches that order.

### 3. Contrast

Creating visual difference between elements to establish emphasis and readability. Contrast can come from:

- **Color**: Light vs. dark, warm vs. cool, saturated vs. muted
- **Size**: Large vs. small
- **Weight**: Bold vs. light typography
- **Shape**: Geometric vs. organic, angular vs. rounded
- **Texture**: Smooth vs. rough, flat vs. dimensional
- **Typography**: Serif vs. sans-serif, structured vs. handwritten

**How to use it**: Go beyond just color contrast. Pair a sleek sans-serif with a handwritten script. Mix flat UI elements with subtle shadows. Contrast in multiple dimensions creates richer designs.

### 4. Repetition

Reusing visual elements (colors, shapes, spacing, icons, patterns, typography) to create consistency and rhythm. Repetition builds familiarity and reinforces the design's identity.

**How to use it**: Repeat design elements like icons, shapes, or colors across the layout — even in unexpected places. This keeps the design cohesive while creating pleasant rhythm. In UI: consistent button styles, consistent card layouts, consistent icon weights.

### 5. Emphasis (Focal Point)

Every design needs a star — the one element the viewer should see first. Emphasis ensures the most important element dominates without competing.

**How to use it**: Surround the focal point with generous white space. This creates instant emphasis without flashy effects. Reduce visual noise around the key element — sometimes removing things is more powerful than adding them.

### 6. Unity

Every element should feel like it belongs to the same design. Unity comes from consistency in:

- Color palette (3-5 colors max)
- Typography (1-2 font families)
- Spacing rhythm (consistent padding/margins)
- Visual style (consistent border radii, shadow depths, icon weights)

**How to use it**: Stick to a limited, consistent set of design tokens. If the card has 8px radius, every card has 8px radius. If the primary CTA is blue, every primary CTA is blue. Unity is discipline.

### 7. Proportion and Scale

The relative size of elements to each other. Proportion creates hierarchy, contrast, and visual harmony.

**How to use it**: Use oversized elements strategically — a hero image or bold headline — to grab attention. Then balance with smaller, detailed elements that draw the viewer in. Avoid making everything the same size — similar scale = flat hierarchy = nothing stands out.

---

## Composition Techniques

### Gestalt Principles

The brain groups visual elements automatically. These principles operate in a hierarchy of strength — when cues conflict, higher-ranked principles override lower ones:

1. **Uniform connectedness** (strongest): Elements connected by a visual line, path, or shared container are perceived as related — even if other elements are closer. In UI: connecting lines between steps in a wizard, or a progress bar linking stages.
2. **Common region**: Elements within the same bounded area are perceived as grouped. The basis of card-based layouts, dashboard panels, and sectioned content. Use sparingly — overusing boxed regions clutters the interface and muddies hierarchy.
3. **Proximity**: Elements close together are perceived as related. Group related items; separate unrelated ones. The fastest way to communicate "these things go together" without needing borders or labels. Tighter spacing = more related.
4. **Similarity**: Elements that look alike (same color, shape, size, weight) are perceived as belonging together. Conversely, making an element visually different is how you create a focal point — but contrast only works when there's a pattern to contrast against.
5. **Continuity**: The eye follows lines and curves. Elements arranged along a line or curve are perceived as more related than elements off the path. Align elements along invisible lines to create flow. The lines don't need to touch elements for the connection to be perceived.
6. **Common fate**: Elements that move together are perceived as grouped. In UI: cards sliding in the same direction, icons shifting together to reveal options.
7. **Closure**: The brain fills in gaps — you can suggest shapes without drawing them completely. Partial images that extend beyond the screen edge prompt scrolling because the brain wants to complete them. A fully visible image doesn't create the same pull.
8. **Figure/ground**: The eye separates foreground figures from background. Typically, the smaller element is perceived as the figure and the larger as the ground. Contrast is the most effective lever — light vs. dark establishes what's "on top."
9. **Parallelism**: Elements that are parallel to each other are perceived as more related than non-parallel elements.

**When cues conflict, composition breaks.** If color suggests one grouping, spacing suggests another, and alignment suggests a third, users experience friction. All relational cues in a layout must be consistent — they should reinforce the same groupings, not compete.

### Geometric vs. Visual Center

The geometric center of a layout is the mathematical middle. The **visual center** is slightly above that — roughly 1/3 from the top. Placing key elements at the visual center feels more natural and balanced than dead center.

### Static vs. Dynamic Composition

**Static**: Structured, grid-aligned, stable. Elements sit on clear horizontal and vertical axes. Best for: professional, corporate, formal contexts. Communicates reliability and order.

**Dynamic**: Angled, overlapping, energetic. Elements break the grid, use diagonals, or overlap boundaries. Best for: creative, youthful, action-oriented contexts. Communicates energy and movement.

Choose based on the mood the design needs to convey. Most UI comps will lean static, but hero sections, landing pages, and marketing components can benefit from dynamic composition.

### Open vs. Closed Composition

**Open**: Elements extend beyond the frame or imply continuation. Feels expansive, immersive, and inviting. Good for lifestyle scenes, hero sections, and immersive experiences.

**Closed**: All elements are contained within the frame. Self-sufficient and focused. Good for cards, modals, contained UI components, and formal layouts.

---

## Negative Space (White Space)

Negative space is not wasted space — it's an active compositional element that shapes perception, creates structure, and directs attention. It is the **primary grouping tool** — use it before reaching for containers, borders, or backgrounds.

### What Negative Space Does

- **Creates implicit groups**: Tighter spacing between elements signals relationship; wider spacing signals separation. This is the Gestalt principle of proximity in action — and it's the first tool for organizing content, not containers.
- **Amplifies attention**: Elements with more space around them receive more visual weight and attention. Isolating a CTA button with generous margins makes it a focal point without changing its size or color.
- **Establishes rhythm**: Consistent spacing intervals create a visual pulse that makes the layout feel intentional. Inconsistent spacing blurs relationships and leaves users unsure of what belongs with what.
- **Communicates sophistication**: Generous negative space signals confidence — the design doesn't need to fill every pixel to justify its existence.

### Micro vs. Macro Negative Space

**Micro negative space**: Spacing within and between small elements — line height in text, padding inside components, margins between form labels and fields, gaps between list items. Micro space determines readability and component density. Example: a form label should be closer to its input field than to the previous field's input — this micro-spacing signals which label belongs to which field.

**Macro negative space**: Separation between major page sections, margins around content areas, breathing room around hero elements. Macro space establishes the page's structural skeleton — it defines what the major groupings are before any content is read.

### Space Before Containers

When elements need to be grouped, try spacing alone first. If spacing doesn't create sufficient visual separation, add a background or border — but these are supplementary to space, not replacements for it. Overusing boxed regions creates visual clutter and muddies hierarchy.

**Rule of thumb**: When a design feels cluttered, the answer is usually to remove elements or add spacing — not to add borders, cards, or background fills around existing elements.

---

## Applying Composition to Comps

When building design comp variations, use these principles as variation dimensions:

| Dimension | Variation A | Variation B |
|-----------|-------------|-------------|
| **Balance** | Symmetrical, centered | Asymmetric, offset |
| **Hierarchy** | Large headline, stacked | Smaller headline, side-by-side |
| **Contrast** | High contrast, bold | Low contrast, subtle |
| **Density** | Spacious, generous whitespace | Compact, information-dense |
| **Composition** | Static, grid-aligned | Dynamic, angled/overlapping |
| **Framing** | Closed, contained in cards | Open, bleeding to edges |

Don't just change colors between comps — vary the **compositional strategy** so each comp represents a genuinely different design approach.

---

## Eye Flow and Reading Patterns

Composition controls where the eye goes. When composition fails to guide the eye, users fall back to default scanning patterns that skip large amounts of content. Understanding these patterns helps you design against them.

### The F-Pattern (a Failure Mode)

The F-pattern is **not a design pattern to follow** — it's what happens when design fails to guide the eye. NNGroup's eyetracking research shows: users read across the top, read a shorter horizontal line below, then scan down the left edge. The result: content on the right side of the page is systematically skipped.

The F-pattern emerges when three conditions are present:
1. Text has little or no formatting (no headings, bold, bullets, or visual breaks)
2. The user is trying to be efficient
3. The user isn't committed enough to read every word

**The F-pattern is bad for users and businesses.** It means important content gets skipped based solely on position. Good design prevents it.

### Preventing Scanning Fallback

These techniques break the F-pattern and give the designer control over eye flow:

- **Front-load key information** — first two paragraphs, first two words of each heading
- **Use headings and subheadings** that are visually distinct from body text. Start them with the most information-carrying words.
- **Bold key words and phrases** within body text
- **Use bullets and numbered lists** for sequences and groups
- **Visually group related content** with borders, backgrounds, or spacing
- **Cut unnecessary content** — less text means less scanning

### Other Scanning Patterns

| Pattern | Behavior | When It Occurs |
|---------|----------|----------------|
| **Layer-cake** | Eyes scan headings only, skip body text | Well-structured content with clear headings |
| **Spotted** | Eyes jump to specific targets (links, numbers, specific words) | User searching for something specific |
| **Marking** | Eyes stay in one spot while scrolling | Common on mobile |
| **Bypassing** | Eyes skip the first word(s) of each line | Lines start with the same repeated words |
| **Commitment** | Eyes fixate on nearly everything | Rare — requires high motivation |

### The Z-Pattern and Gutenberg Diagram

For pages with minimal text (landing pages, splash screens), the eye follows a Z-path: top-left → top-right → diagonally to bottom-left → bottom-right. The Gutenberg diagram maps this into four quadrants:

| | Left | Right |
|---|---|---|
| **Top** | Primary optical area (seen first) | Strong fallow area |
| **Bottom** | Weak fallow area (least seen) | Terminal area (final resting point) |

Reading gravity pulls diagonally from top-left to bottom-right. Place the most important content at the start of the Z, and the primary CTA at the terminal point (bottom-right).

---

## Compositional Frameworks

### Rule of Thirds

Divide the canvas into a 3x3 grid. Place key elements at the four intersection points, not dead center. This creates more dynamic compositions than centering. In UI: hero images, featured content, and primary CTAs benefit from off-center placement at these intersections.

### Golden Ratio (1:1.618)

The golden ratio creates proportional relationships that feel naturally balanced. In UI, it translates most practically to:
- **Sidebar-to-content width ratios** (~38% / 62%)
- **Typography relationships** — line height, line width, and font size in golden ratio proportions produce readable text with natural rhythm
- **Spacing progressions** — each spacing level ~1.6x the previous

Don't force it. The golden ratio is a starting point for proportions, not a sacred rule. If 60/40 works better for the content, use 60/40.

### Grid-Based Composition

Grids provide the "clear underlying geometry" that makes interfaces feel coherent. Even when content changes, a strong spatial rhythm gives the user something stable to orient around. But a grid is infrastructure, not composition — placing elements on a grid is necessary but not sufficient. The compositional decisions are: which grid cells receive emphasis, which are left empty, and how elements relate across the grid.

---

## Relational Composition

Elements don't just sit on a grid — they relate to each other. A composition that only considers individual element placement without considering relationships between elements will feel disconnected and static. This is the most commonly skipped step — agents go straight to placing elements in HTML without considering how those elements interact visually.

### Implied Lines and Visual Connections

Elements create invisible connections through:
- **Shared edges or baselines** — elements aligned to the same invisible line feel related even if separated by space
- **Directional cues** — an arrow, a pointing shape, or even the direction a figure is facing creates a visual path to the next element
- **Continuation** — the eye follows smooth paths between elements. A row of cards creates a horizontal line; stacking creates a vertical one. Use these lines intentionally.

### Tension and Proximity

When two elements are close but not touching, the space between them creates tension — the eye moves back and forth between them. This can be used intentionally (to compare two options) or it can be a mistake (two elements competing for attention). Conscious proximity decisions — how close is close enough, how far is separate — are compositional decisions, not CSS decisions.

### The Relationship Audit

Before presenting a layout, for every pair of adjacent elements, ask:
1. **Are these related?** If yes, is their visual treatment (spacing, alignment, styling) consistent with other related pairs?
2. **Do they compete?** If two elements have similar visual weight, is that intentional (comparison) or a hierarchy failure?
3. **Do they connect?** Is there a visual path from one to the next, or does the eye have to "jump" across dead space?

---

## Common Composition Failures

These are the named failure modes. When a comp doesn't work, it's usually one of these.

### Equal-Weight Syndrome

Every element has roughly the same size, color intensity, and spacing. Nothing leads. The viewer doesn't know where to start. This is the most common failure when agents build layouts element-by-element without stepping back to consider the whole.

**Diagnostic**: Squint at the layout or blur it. If everything looks the same at 10px blur, the hierarchy is flat.

**Fix**: Choose one element to dominate. Suppress everything else. A layout needs a star — give it one.

### Missing Focal Point

Related to equal-weight syndrome but distinct: the layout may have variation, but nothing is clearly the most important element. The eye wanders without anchoring.

**Diagnostic**: Ask "what do I see first?" If the answer is "everything at once" or "nothing in particular," there's no focal point.

**Fix**: Increase size, contrast, or isolation of the primary element. Reduce the visual weight of competing elements.

### Competing Visual Cues

Color suggests one grouping, spacing suggests another, and alignment suggests a third. The Gestalt principles are fighting each other instead of reinforcing the same structure.

**Diagnostic**: Describe the layout's groupings based only on spacing. Then describe them based only on color. Then based only on alignment. If you get three different answers, the cues are competing.

**Fix**: Pick one grouping strategy and make all cues reinforce it.

### Overuse of Containers

Every section wrapped in a card, every group in a bordered box, every category in a colored region. The result is a layout full of boxes that all compete equally.

**Fix**: Remove containers and try spacing alone. Add containers back only where spacing is insufficient. Each container you add reduces the visual distinction of every other container.

### Content Ignoring Template

The template is well-designed, but the content that fills it breaks the composition. A news photo with extremely strong colors dominates the page even if it illustrates a secondary story. A short label in a wide column creates unintended negative space.

**Fix**: Evaluate composition with real content, not placeholder text. Content is a compositional element — it has visual weight, and it must be designed for, not poured into a template.

### The Squint Test

Squint at your layout or apply a progressive blur (5px, 10px, 20px). At each level:
- **5px**: Can you distinguish the major sections?
- **10px**: Can you identify the focal point? Does the hierarchy read correctly?
- **20px**: Is the overall balance visible? Are there dead zones or heavy spots?

What stands out at each blur level reveals whether your hierarchy works. If the layout turns into an undifferentiated blur at 10px, the composition is flat.

---

## Composition Checklist

Before presenting a comp, verify:

- [ ] **Focal point is clear** — Can the viewer instantly identify the most important element?
- [ ] **Hierarchy reads correctly** — Does the eye travel in the intended order? (headline → supporting text → CTA → details)
- [ ] **Balance feels right** — Does the design feel stable, or does one area feel heavy/empty?
- [ ] **Contrast is sufficient** — Are key elements distinguishable? Is text readable against its background?
- [ ] **Repetition creates rhythm** — Are recurring elements (buttons, cards, icons) consistent?
- [ ] **Unity holds** — Does every element feel like it belongs to the same design?
- [ ] **Negative space is intentional** — Is spacing creating groups and emphasis, or just filling gaps?
- [ ] **Scale creates interest** — Is there meaningful size variation, or does everything compete equally?
- [ ] **Relationships are clear** — Do adjacent elements relate to each other through alignment, proximity, or visual connection?
- [ ] **Squint test passes** — At 10px blur, can you identify the focal point and read the hierarchy?

---

## Composition Self-Check — Required Before Presenting

**This is not optional.** Every layout — whether a new comp, a page template, a structural change, or any visual artifact — must pass this self-check before the user sees it. Do not skip this because the HTML is correct. Structure is necessary but not sufficient. Composition is the design work.

The question is never "does this look good?" — it's **"does this work?"** A composition works when the visual weight serves the content hierarchy and the viewer's eye goes to the right place at the right time. A composition doesn't work when elements compete, key actions are buried, or emphasis is arbitrary. This is objective, not aesthetic.

### Step 1: Define the Hierarchy

Before writing HTML, explicitly state:
- What is the **primary content** the viewer should see first?
- What is **supporting/reference** content?
- What are **controls** (toggles, buttons)?
- What is **context** (headers, labels, metadata)?

This ordering determines visual weight allocation. Primary gets the most emphasis. Supporting gets less. Controls are compact. Context is minimal.

### Step 2: Check Visual Weight

After building the layout, evaluate each element's visual weight:

| Factor | High Weight (pulls focus) | Low Weight (recedes) |
|--------|--------------------------|----------------------|
| **Color saturation** | Full saturation | Muted/desaturated |
| **Size** | Larger elements | Smaller elements |
| **Density** | Tightly packed content | Sparse content with whitespace |
| **Contrast** | High contrast against background | Low contrast blends in |
| **Vertical extent** | Taller columns | Shorter elements |
| **Position** | Left/top (read first in LTR) | Right/bottom (secondary) |

Ask: **Does the weight distribution match the hierarchy from Step 1?** If a reference sidebar has more visual weight than the primary content, the composition is wrong — regardless of whether the CSS is correct.

### Step 3: Check for Competing Elements

Scan for:
- **Redundant indicators** — two elements communicating the same information (e.g., a "Save" button AND a save icon in the toolbar, or a status badge AND a status label both showing the same state)
- **Competing focal points** — two areas of equal visual weight that split the viewer's attention
- **Disconnected controls** — UI controls that float away from the content they affect

### Step 4: Check Negative Space

- Does whitespace contribute to the hierarchy or create dead zones?
- Are sparse elements (thin labels, short text) amplifying adjacent spacing?
- Are dense elements (bars, filled areas) absorbing their margins?
- Does the visual center of gravity feel intentional?

### Step 5: Evaluate as a Viewer

Before presenting, answer these five questions:

1. **What does the eye see first?** Is that the right thing?
2. **What feels heaviest?** Should it be?
3. **Where does the layout feel unbalanced?** Top-heavy? Left-heavy? Hollow in the middle?
4. **Does anything compete for attention that shouldn't?**
5. **Would someone seeing this for the first time understand the hierarchy immediately?**

If any answer reveals a mismatch between visual weight and content hierarchy, fix it before presenting.

### Step 5b: Squint Test

Squint at the layout or mentally blur it. At 10px blur, you should still be able to:
- Identify the focal point
- Read the hierarchy (what's first, second, third)
- See the major groupings

If the layout turns into an undifferentiated blur, the composition is flat. Fix it before moving on.

### Step 5c: Relationship Check

For every pair of adjacent elements:
- **Are related elements visually connected?** Through shared alignment, proximity, or styling?
- **Are unrelated elements visually separated?** Through spacing, contrast, or containment?
- **Do all grouping cues reinforce the same structure?** Or do color, spacing, and alignment suggest different groupings?

### Step 6: Task-Based Evaluation

The previous steps evaluate composition in the abstract — hierarchy, weight, balance. This step evaluates whether the layout **serves the user's actual task.**

1. **What is the user doing with this layout?** Not "viewing content" — be specific: "comparing plan tiers to choose one," "scanning a table to find a specific row," "filling out a form while referencing help text," "browsing products to add to cart."

2. **What elements does the user need to see simultaneously?** Those elements must be in close physical proximity. If the user needs to glance between a data chart and its filter controls, putting them in different visual zones (top strip vs. sidebar) breaks the task flow — even if the composition looks balanced.

3. **Does the spatial arrangement match the task flow?** If the user's task is "look at A, glance at B, look back at A" — then A and B must be close enough to glance between without scanning the page. If the task is "read A, then scroll to B" — proximity matters less.

4. **Novelty bias check: are you selecting this option because it serves the user's task, or because it looks more sophisticated?** Layered backgrounds, asymmetric zones, and visual dynamism can be attractive — but if they separate elements the user needs to see together, they're actively harmful. Function over novelty.

5. **Simplicity check: is this the simplest layout that serves the hierarchy?** The simplest layout that works is usually the correct one. Complexity must be justified by a functional need ("the user needs to compare four items simultaneously, so a grid is necessary") — not by aesthetic preference ("a grid looks more interesting than a stack").

### When in Doubt, Rough It Out

When composition is uncertain, **rough out the layout before building.** A 15-minute pass with proportional blocks reveals structural problems that 2 hours of CSS iteration cannot. Do this any time the layout involves spatial relationships between elements — even two elements in a single column.

---

## Quick-Reference Terminology

| Term | Definition |
|------|-----------|
| **Balance** | Distribution of visual weight across a layout |
| **Symmetry** | Mirror-image balance across a center axis |
| **Asymmetry** | Uneven distribution that still feels balanced |
| **Radial balance** | Elements radiating from a central point |
| **Mosaic balance** | Even weight distribution with no single focal point |
| **Visual hierarchy** | The order in which the eye reads elements |
| **Contrast** | Difference between elements that creates emphasis |
| **Repetition** | Reuse of visual elements for consistency and rhythm |
| **Emphasis** | Making the focal point dominate the design |
| **Unity** | Consistency that makes every element feel related |
| **Proportion** | Relative size of elements to each other |
| **Focal point** | The single most important element in the design |
| **Negative space** | Empty space used as an active compositional element |
| **Micro space** | Spacing within and between small elements (line height, padding, gaps) |
| **Macro space** | Separation between major page sections |
| **Gestalt** | Perceptual grouping principles (proximity, similarity, closure, etc.) |
| **Figure/ground** | Brain's separation of foreground elements from background |
| **Uniform connectedness** | Strongest Gestalt cue — elements linked by lines/paths are grouped |
| **Common region** | Elements inside the same boundary are grouped |
| **Visual center** | Slightly above geometric center — feels more natural |
| **Static composition** | Grid-aligned, stable, structured |
| **Dynamic composition** | Angled, energetic, breaks the grid |
| **Open composition** | Elements extend beyond the frame |
| **Closed composition** | All elements contained within the frame |
| **F-pattern** | Default scanning behavior when design fails to guide the eye |
| **Z-pattern** | Eye flow for minimal-text pages: top-left → top-right → bottom-left → bottom-right |
| **Gutenberg diagram** | Four-quadrant reading gravity model |
| **Rule of thirds** | Place key elements at 3×3 grid intersections, not dead center |
| **Golden ratio** | 1:1.618 proportional relationship for balanced compositions |
| **Implied line** | Invisible visual path created by alignment or directional cues |
| **Equal-weight syndrome** | Composition failure where all elements compete equally |
| **Squint test** | Blur diagnostic — hierarchy should survive 10px blur |
