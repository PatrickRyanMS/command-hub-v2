# Skill: Typography

Reference knowledge for making typographic decisions in UI design. Use this when choosing fonts, setting sizes and spacing, establishing type hierarchy, evaluating readability, or building comps that involve text-heavy layouts.

---

## Why Typography Matters

Typography is the primary vehicle for content. On mobile especially, where screen space is limited and attention spans are short, typographic choices directly impact whether users can read, navigate, and interact with the interface. Poor typography creates friction; good typography is invisible — users absorb content without thinking about the text itself.

---

## Choosing a Typeface

### Serif vs. Sans-Serif

| Category | Characteristics | Best For |
|----------|----------------|----------|
| **Serif** | Decorative strokes on letterforms; thick/thin contrast; traditional feel | Long-form reading, editorial content, brands conveying authority or elegance |
| **Sans-serif** | Clean, simple letterforms; uniform stroke width; modern feel | UI elements, mobile screens, small sizes, low-resolution displays |

**For mobile and UI work, sans-serif is the safer default.** Clean letterforms read well at small sizes on screens. Serif fonts work when screen resolution is high and the brand calls for it.

Avoid overly stylized or decorative fonts (scripts, display faces, Old English). They're hard to read at small sizes and fail on screens.

### System Typefaces

Platform system fonts are designed for their screens and come with no loading cost:
- **iOS**: San Francisco (SF Pro, SF Compact)
- **Android**: Roboto
- **Windows**: Segoe UI
- **Web fallback**: system-ui, -apple-system, sans-serif

Using system fonts guarantees readability on the target platform and loads instantly.

### Font Classification

Understanding font categories helps you make appropriate selections and pair typefaces effectively:

| Category | Characteristics | Best For | Examples |
|----------|----------------|----------|---------|
| **Serif** | Small lines at letter ends, traditional | Long-form reading, editorial, print feel | Georgia, Times, Merriweather |
| **Sans-serif** | Clean, no decorative strokes | UI, screens, modern designs | Inter, Roboto, Helvetica |
| **Slab Serif** | Thick, blocky serifs | Headings, mechanical/industrial feel | Rockwell, Roboto Slab |
| **Monospace** | Fixed-width characters | Code, technical content, tabular data | Consolas, Fira Code, Cascadia Code |
| **Display** | Decorative, attention-grabbing | Headings, logos — use sparingly | Bebas Neue, Playfair Display |
| **Handwriting** | Script or casual writing style | Accents, signatures — very sparingly | Pacifico, Dancing Script |

**Display and handwriting fonts are not for body text.** They are for short runs of text (headings, logos, pull quotes) where their personality adds value without harming readability.

### Imposter Letters

Before committing to a font, check for character confusion. Some fonts make these characters nearly identical:
- Capital **I** vs. lowercase **l** vs. number **1**
- Capital **O** vs. number **0**

This is especially problematic for authentication codes, serial numbers, or any content users need to read precisely. Choose fonts where every character is visually distinct.

**Good examples**: Verdana, Proxima Nova, Roboto — all have distinct letterforms for commonly confused characters.

---

## Font Sizing

### The Core Rule

**Minimum 16px for body copy.** Anything smaller strains readability on mobile screens.

### Type Scale

Use a consistent mathematical ratio to scale from body to headings. Pick a ratio that fits the design's personality:

| Ratio | Value | Sizes from 16px base | Character |
|-------|-------|---------------------|-----------|
| Minor Second | 1.067 | 16, 17, 18, 19, 21 | Subtle, tight — dense UIs |
| Major Second | 1.125 | 16, 18, 20, 23, 26 | Conservative — professional apps |
| **Minor Third** | **1.200** | **16, 19, 23, 28, 33** | **Most versatile — common choice** |
| Major Third | 1.250 | 16, 20, 25, 31, 39 | Clear hierarchy — editorial |
| Perfect Fourth | 1.333 | 16, 21, 28, 37, 50 | Bold, dramatic — marketing |
| Golden Ratio | 1.618 | 16, 26, 42, 68, 110 | Classic, harmonious — hero sections |

**How to build a scale:** Start with body text size (16-18px), pick a ratio, then multiply up for headings and divide down for captions. Use 6-8 sizes total. Name them semantically (xs, sm, base, lg, xl, 2xl, 3xl).

The Minor Third (1.2) is the safest default. It produces enough contrast between levels without dramatic jumps. Use Major Third or Perfect Fourth when you want bolder hierarchy (marketing pages, editorial). Use Major Second for dense UIs where space is tight.

| Element | Size Guideline | Example at 16px body |
|---------|---------------|---------------------|
| **Body copy** | 16px minimum | 16px |
| **Subheading** | ~1.2–1.3× body | 19–21px |
| **Heading** | ~1.3× body (or 1.618× using golden ratio) | 21px (or 26px) |
| **Display / Hero** | 2–3× body | 32–48px |
| **Caption / Metadata** | 0.75–0.875× body | 12–14px |
| **Minimum for any text** | 12px absolute floor | 12px |

**Tools**: Use [Typescale](https://typescale.com/) or [Modular Scale](https://www.modularscale.com/) to visualize and generate a consistent scale.

### Don't Over-Size

On mobile, oversized text wastes precious screen space and forces excessive scrolling. The goal is text large enough to read comfortably and tap accurately — not text that dominates the viewport.

---

## Line Spacing (Leading)

Line spacing controls readability and visual rhythm. Different content types need different spacing.

| Content Type | Line Height | Why |
|-------------|-------------|-----|
| **Body copy** | 1.5–1.6× font size | Generous spacing reduces eye fatigue and prevents crowding |
| **Subheadings** | 1.4× font size | Slightly tighter than body; still needs breathing room |
| **Headings** | 1.2× font size | Tight leading groups multi-line headings as a single visual unit |
| **All-caps headings** | Line gap ≈ 1–1.2× stem width | Keeps uppercase text cohesive without looking cramped |

**Rule of thumb**: If lines of text feel like they're merging together, increase the leading. If they feel disconnected, tighten it.

---

## Typographic Hierarchy

Hierarchy tells users what to read first, what's secondary, and what's supporting detail. Establish it through:

### 1. Size

The most direct hierarchy signal. Bigger = more important. Use your type scale consistently — don't invent sizes ad hoc.

### 2. Weight

- **Bold / Semibold**: Headings, emphasis, CTAs
- **Medium**: Body copy (preferred over Regular/Light for mobile readability)
- **Regular / Light**: Secondary text, captions, metadata

**Tip**: On mobile, favor medium weight over light/regular for body text. Thin strokes disappear on small, bright screens.

### 3. Color and Contrast

- Primary text: High contrast against background (near-black on white, or white on dark)
- Secondary text: Reduced contrast (gray tones)
- Interactive text: Accent color (links, CTAs)
- Disabled text: Very low contrast

Ensure all text meets WCAG AA contrast ratios (4.5:1 for normal text, 3:1 for large text).

### 4. Case

- **Sentence case**: Default for most UI text — natural, easy to read
- **Title Case**: Headings and navigation items
- **ALL CAPS**: Sparingly — buttons, labels, very short headings. All caps reduces readability for longer text and can be misread by screen readers

### 5. Eyebrow Text

A short label above a heading that provides context or categorization (e.g., "NEW FEATURE" above "Introducing Dark Mode"). Eyebrow text:
- Draws attention to the heading below it
- Helps users scan and categorize content quickly
- Should be small, uppercase, and in a secondary color or weight

---

## Font Pairing

### Pairing Principles

| Principle | What It Means | Example |
|-----------|--------------|---------|
| **Contrast** | Pair fonts with distinct characteristics | Serif heading + sans-serif body |
| **Harmony** | Fonts should share similar proportions or mood | Both geometric, or both humanist |
| **Limit pairs** | 2-3 font families maximum | One for headings, one for body |
| **Superfamilies** | Use fonts designed to work together | Merriweather + Merriweather Sans |
| **Same family** | Use different weights and styles within one font | Inter Light headings + Inter Regular body |

### Single Typeface (Recommended for Mobile)

Using one typeface with different weights and sizes is the simplest way to maintain consistency:
- **Bold / Semibold** for headings
- **Medium** for body
- **Regular** for captions and metadata

This approach loads faster (one font family), is always harmonious, and is easier to maintain.

### Two Typefaces

If the brand requires two fonts, pair them with clear contrast:
- **Serif heading + sans-serif body** (classic pairing)
- **Display heading + neutral body** (editorial feel)

**Rules for pairing:**
- Each font must have a distinct role (heading vs. body) — never use two fonts interchangeably
- Ensure sufficient visual contrast between the pair
- Both fonts should share similar **x-height** (the height of lowercase letters) — mismatched x-heights create visual dissonance even when sizes match
- Limit to two typefaces maximum on mobile — more creates visual noise and slows loading
- Define the pairing in a typographic system (which font, weight, size, and spacing for each content type)

### Proven Font Combinations

| Heading | Body | Character | Good For |
|---------|------|-----------|----------|
| Playfair Display | Source Sans Pro | Elegant, editorial | Magazines, blogs |
| Montserrat | Merriweather | Modern, readable | Business, professional |
| Oswald | Lato | Bold, contemporary | Marketing, landing pages |
| Raleway | Open Sans | Clean, minimalist | Tech, startups |
| Poppins | Inter | Geometric, modern | Apps, dashboards |
| Crimson Text | Work Sans | Classic, bookish | Publishing, academia |
| Space Grotesk | Space Mono | Tech, futuristic | Developer tools |

### Pairing Anti-Patterns

- **Two fonts from the same category** (two sans-serifs, two serifs) — usually too similar to create contrast. If you need two sans-serifs, make sure they have very different proportions (geometric vs. humanist).
- **Display + Display** — two attention-grabbing fonts compete. One must be neutral.
- **Fonts with conflicting moods** — a playful handwriting font paired with a rigid geometric sans creates tonal dissonance.
- **Fonts with mismatched x-heights** — even if sizes match, different x-heights make the pairing feel uneven.

---

## Variable Fonts

Variable fonts contain multiple variations (weight, width, slant) in a single file. They offer better performance and more typographic control.

### Why Use Variable Fonts

| Benefit | Explanation |
|---------|-------------|
| **File size** | One file replaces multiple weight files (Inter variable: 1 file vs. 18 static) |
| **Flexibility** | Any value on axis — `font-weight: 450` is valid, not just 400 or 500 |
| **Animation** | Smooth transitions between weights on hover/interaction |
| **Responsive** | Adjust weight or width based on viewport — heavier on mobile for legibility |

### Popular Variable Fonts

| Font | Axes | Source | Best For |
|------|------|--------|----------|
| Inter | Weight, Slant | Google Fonts | UI, body text |
| Roboto Flex | Weight, Width, Optical Size, Grade | Google Fonts | Versatile, UI |
| Source Sans 3 | Weight, Width | Adobe Fonts | Body text, professional |
| Recursive | Weight, Slant, Casual, Monospace | Google Fonts | Code, playful designs |

### When to Use Variable Fonts

- **Always** when the font is available in variable format and you need 2+ weights
- **Especially** for responsive typography where weight needs to adapt to screen size
- **Not worth it** if you only need one weight (a static file is smaller)

**For comps in this harness:** use the system font stack (`system-ui, -apple-system, 'Segoe UI', sans-serif`) unless the design specifically requires a branded typeface. System fonts load instantly and are already variable on most platforms.

---

## Spacing and Layout

### Letter Spacing (Tracking)

- **Body text**: Use the font's default tracking — don't adjust unless there's a readability problem
- **All-caps text**: Add positive tracking (+0.5–1.5px) to improve legibility
- **Large display text**: May benefit from slight negative tracking for visual cohesion

### Word Spacing

Leave at default in almost all cases. Adjusted word spacing usually hurts more than it helps.

### Line Length

- **Mobile portrait**: Rarely a problem due to narrow viewport
- **Mobile landscape / tablet**: Limit to **45–75 characters** per line (including spaces)
- **Desktop**: Same 45–75 character guideline; use max-width containers to prevent lines from stretching too wide

Lines that are too long cause readers to lose their place. Lines that are too short create excessive line breaks and fragmented reading.

### Margins and Padding

Give text room to breathe:
- Adequate margins between text blocks and screen edges
- Clear spacing between headings and body copy (heading should be closer to the content it introduces than to the content above it — proximity principle)
- Consistent vertical rhythm throughout the page

---

## Accessibility

### Screen Readers

Screen readers can struggle with:
- **Serif fonts and italics** — Letterforms that are close together or overlap
- **All caps** — May be read letter-by-letter depending on the reader
- **Very thin / light weights** — Hard for low-vision users even with magnification

**Recommended for screen reader compatibility**: Humanist sans-serif typefaces with large x-heights, ample open space, and unique letter shapes — Calibri, Verdana, Tahoma, Proxima Nova.

### Low Vision and Dyslexia

- Offer a manual font-size adjustment option when possible
- Support dark mode with sufficient text/background contrast
- Avoid justified text alignment — uneven word spacing hurts readability
- Use left-aligned text (for LTR languages) — centered body text is harder to track line-to-line

### Contrast Requirements

| Text Type | Minimum Contrast Ratio (WCAG AA) |
|-----------|-------------------------------|
| Normal text (< 18px) | 4.5:1 |
| Large text (≥ 18px or ≥ 14px bold) | 3:1 |
| UI components and graphical objects | 3:1 |

---

## Typography Checklist

Before presenting a comp or finalizing type decisions, verify:

- [ ] **Body text ≥ 16px** — Readable without zooming on mobile
- [ ] **Hierarchy is clear** — Can you tell heading from body from caption at a glance?
- [ ] **Weight is appropriate** — Medium or heavier for body on mobile; no ultra-light body text
- [ ] **Line height is set** — ~1.5–1.6× for body, ~1.2× for headings
- [ ] **Line length controlled** — 45–75 characters in landscape/tablet/desktop
- [ ] **Font renders clearly** — No imposter letters; characters are distinct
- [ ] **Contrast passes** — Text meets WCAG AA ratios against its background
- [ ] **Max 2 typefaces** — One is preferred; two if brand requires it
- [ ] **Spacing is consistent** — Vertical rhythm, margins, and padding follow a system
- [ ] **Touch targets respected** — Tappable text (links, buttons) meets 44×44pt minimum
- [ ] **Tested on device** — Text looks right on an actual phone screen, not just in a design tool

---

## Quick-Reference Terminology

| Term | Definition |
|------|-----------|
| **Typeface** | A family of fonts sharing a common design (e.g., Roboto) |
| **Font** | A specific weight and style within a typeface (e.g., Roboto Medium Italic) |
| **Serif** | A typeface with small decorative strokes at the ends of letterforms |
| **Sans-serif** | A typeface without decorative strokes; clean, simple letterforms |
| **x-height** | The height of lowercase letters (specifically "x"); larger x-height = better readability at small sizes |
| **Leading** | The vertical space between lines of text (line height) |
| **Tracking** | The uniform spacing between all characters in a block of text |
| **Kerning** | The spacing between specific pairs of characters |
| **Type scale** | A set of harmonious font sizes derived from a consistent ratio |
| **Golden ratio** | The ratio 1:1.618, sometimes used to scale heading size relative to body |
| **Eyebrow text** | A short label above a heading that provides context or categorization |
| **Typographic system** | A defined set of rules for typeface, size, weight, spacing, and color across all content types |
| **Fluid typography** | Text sizing that scales with viewport width (via `clamp()`, `vw` units, etc.) |
| **WCAG** | Web Content Accessibility Guidelines — the standard for accessible design |
