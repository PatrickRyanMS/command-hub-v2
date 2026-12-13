# Color System

How palette tokens map to UI roles, how neutrals are derived, and how light/dark modes transform. This skill covers **application** — choosing which color goes where. For harmony selection and color theory fundamentals, see the Color Theory skill.

---

## Token Taxonomy

A complete palette has two categories: **chromatic tokens** (the palette's identity) and **neutral tokens** (the structural colors that make the UI readable).

### Chromatic Tokens

These come from the chosen color harmony. They give the palette its personality.

| Token | Role | Usage | 60-30-10 Share |
|-------|------|-------|----------------|
| **Primary** | The workhorse color. Most screen time. | Buttons, active tab indicators, links, focus rings, progress bars, selected states | 30% of chromatic usage |
| **onPrimary** | Text/icons on primary backgrounds. | Button labels, icon fills on primary-colored elements | Auto-derived from primary luminance |
| **Secondary** | Supports and complements primary. Adds variety without competing. | Secondary buttons, category markers, alternate sections, supporting UI regions, icon backgrounds | 20-30% of chromatic usage |
| **onSecondary** | Text/icons on secondary backgrounds. | Secondary button labels, text on secondary fills | Auto-derived from secondary luminance |
| **Accent** | The exclamation point. Draws attention to specific elements. | Badges, highlights, promotional callouts, notification dots, CTAs that need to pop against primary | ~10% of chromatic usage |
| **onAccent** | Text/icons on accent backgrounds. | Badge text, accent button labels | Auto-derived from accent luminance |

**Rules for choosing chromatic tokens:**

- **Primary** is the anchor — chosen first. Extracted from an image, selected for a brand, or placed at the harmony starting point.
- **Secondary** is derived from the harmony relationship to primary. Analogous: 20-40° away. Complementary: opposite. Triadic: 120° away. The harmony defines the relationship, but the exact degree can flex ±10° if it produces a better color in context.
- **Accent** is the most distant chromatic color from primary within the harmony. It should create the highest contrast against both primary and secondary. If the harmony only produces two chromatic values (complementary), accent can be a tint or shade of one of them.

### Neutral Tokens

Neutrals are NOT independent choices — they are **derived from the chromatic palette** by desaturating the dominant hue. All neutrals carry the same hue tint (typically primary or secondary) at very low saturation (3-8%). This is what makes the palette feel cohesive rather than having chromatic colors floating on generic grays.

| Token | Role | Usage | Derivation |
|-------|------|-------|------------|
| **Background** | The page canvas. Everything sits on it. | Page fill, scrollable area behind all content | Near-white (light) or near-black (dark) with 3-5% saturation of the dominant hue. NOT pure white — reserve pure white for surfaces. |
| **Surface** | Component and card backgrounds. The interactive layer on top of background. | Cards, modals, sheets, menus, input fields, interactive panels | Visually distinct from background. See layering rules below. |
| **Surface-alt** | Alternate surface for hover states, zebra striping, or nested surfaces. | Hover fills, alternate table rows, secondary panels, nested card regions | Between background and surface in value. Third tier of the layering stack. |
| **Text** | Primary text color. Maximum readability. | Headings, body copy, labels | Near-black (light) or near-white (dark) with slight hue tint. Must pass WCAG AA against both background AND surface. |
| **Text-muted** | Secondary text. Lower prominence but still readable. | Captions, timestamps, helper text, placeholder text, metadata | Mid-value between text and background. Must pass WCAG AA (4.5:1) against surface. |
| **Border** | Structural lines that separate or contain elements. | Card borders, input outlines, dividers, tab underlines | Low-contrast, subtle. Between surface-alt and text-muted in value. |

### Deriving "On" Token Values

The `onPrimary`, `onSecondary`, and `onAccent` values are computed mechanically — the agent does not need to "design" them:

- Compute the chromatic token's **relative luminance**
- If luminance **< 0.18** → use white (`#FFFFFF` in light mode) or the palette's light text equivalent
- If luminance **≥ 0.18** → use dark (the palette's `text` value or near-black)

This threshold produces ~4.5:1 contrast in both directions. Each chromatic token carries its own readable text partner, which means:
- Dark chromatic colors get white text (as before)
- **Bright or vibrant chromatic colors get dark text** — they no longer need to be darkened to hold white text
- Monochromatic palettes can span a wide value range instead of being compressed into a narrow dark band

---

## The Layering Stack

Neutrals form a layering stack from back to front. Each layer is slightly differentiated from the one below it:

```
Background (page canvas)
  └─ Surface-alt (alternate regions, hover states)
       └─ Surface (cards, panels, interactive regions)
            └─ Content (text, icons, controls)
```

This maps to Fluent 2's `NeutralBackground1 → NeutralBackground2 → NeutralBackground3` model.

### Surface Differentiation Rules

The method for differentiating surface from background depends on the background value:

| Background | Surface Direction | Pattern |
|-----------|------------------|---------|
| Tinted near-white (default) | Surface is lighter (pure white or near-white) | Material 3, Fluent layering model |
| Pure white | Surface goes darker, or uses borders/shadows | Apple system set pattern |
| Light gray | Surface is pure white — lighter cards on gray canvas | Apple grouped set pattern |

The rule is **visible separation**, not a fixed lightness direction.

---

## Light and Dark Mode

Light and dark modes are **transformations of the same palette identity**, not independent palettes.

### Chromatic Shifts

| Token | Light → Dark Transformation |
|-------|---------------------------|
| Primary | Increase lightness 10-15%. May increase saturation slightly to maintain vibrancy against dark backgrounds. |
| Secondary | Same approach. Maintain the hue relationship. |
| Accent | Same approach. Should remain the highest-contrast chromatic color in both modes. |
| onPrimary, onSecondary, onAccent | Re-derive from the shifted chromatic token using the luminance threshold. A token that used white text in light mode may flip to dark text in dark mode if its lightness increased past 0.18. |
| primaryHover, primaryActive, secondaryHover, accentHover | Re-derive from the shifted base chromatic token using the same lightness shift formula (see Hover and Active Variants). Do not carry over the light mode hover values — compute fresh from the dark mode base. |

### Neutral Inversions

| Token | Light Mode | Dark Mode |
|-------|-----------|-----------|
| Background | Near-white + hue tint | Near-black + hue tint |
| Surface | White or near-white | Dark gray + hue tint (lighter than background) |
| Surface-alt | Light gray + hue tint | Between background and surface |
| Text | Near-black + hue tint | Near-white + hue tint |
| Text-muted | Mid-gray + hue tint | Mid-gray + hue tint (lighter than dark bg) |
| Border | Light gray + hue tint | Very dark + hue tint |

**The hue tint is consistent across all neutrals in both modes.** Same hue, same low saturation (3-8%).

### Dark Mode Minimum Lightness Delta

Background and surface must be separated by **at least 12% HSL lightness**. Surface-alt sits between them. This ensures visible layer separation on standard monitors without requiring many intermediate tiers. The 3-8% hue tint applied to both layers compresses perceived contrast, so the lightness delta must be wider than untinted systems.

| Token | Target HSL L% | Derivation |
|-------|---------------|------------|
| Background | 4-7% | Near-black + hue tint |
| Surface-alt | 11-14% | Background + ~7% L |
| Surface | 18-22% | Surface-alt + ~7% L |
| **Minimum Δ bg→surface** | **≥ 12%** (target 14-16%) | |

**Why this range:** Apple HIG dark-mode tier separation between `systemBackground` (#000) and `secondarySystemBackground` (#1C1C1E) is ~11% L, but those tiers carry no hue tint. Once a 3-8% hue tint lands on both layers, perceived contrast collapses because the tint compresses the visible gap. Bumping surface up by ~5% L compared to the old targets compensates without making surfaces feel "lifted off the page."

**After adjusting surface values**, re-verify contrast for text and border tokens against the new, lighter surface. Surface moving up means text-on-surface contrast decreases slightly — check that Text, Text-muted, and Border still pass their required ratios.

---

## Hover and Active Variants

Each chromatic token needs hover and active states for interactive elements. These are **explicit tokens** stored as concrete hex values in the palette data — not runtime derivations.

### Interaction Tokens

| Token | Role | Initial Derivation |
|-------|------|--------------------|
| `primaryHover` | Primary hover state | Darken primary 10% (light) / lighten 10% (dark) |
| `primaryActive` | Primary pressed state | Darken primary 18% (light) / lighten 18% (dark) |
| `secondaryHover` | Secondary hover state | Darken secondary 10% (light) / lighten 10% (dark) |
| `accentHover` | Accent hover state | Darken accent 10% (light) / lighten 10% (dark) |

Apply shift percentages **consistently** across primary, secondary, and accent — same percentage, not eyeballed per color.

### Generate Then Edit

Interaction tokens follow a **"generate then edit"** workflow:

1. **Generate** — compute hover/active values from the base chromatic token using the lightness shift formula above
2. **Store** — write all values as concrete hex values in the palette config
3. **Edit** — any value can be individually adjusted after generation (e.g., shifting a hover hue for better accessibility) without affecting other tokens

The formula is a **starting point**, not a constraint. Once values are generated, they are independent — changing `primaryHover` does not affect `primary` or `primaryActive`.

This matters because the palette output is a **design specification** consumed by other agents or engineers. Every color value must be independently adjustable. A runtime derivation formula prevents granular overrides.

---

## What Does NOT Belong in the Palette

### Semantic Colors (Success, Warning, Error)

These are **system-level colors** chosen for universal recognition (green = good, amber = caution, red = problem), not for harmony with the palette. They do NOT belong in palette previews, extraction pages, or color key legends.

**Where they belong:** In the design system specification (Axiom's domain), defined once at the system level, not per-palette.

**In application UI:** Comps and mockups can USE success/warning/error colors in context (a green progress bar, a red validation message), but they should not appear in palette swatches or be presented as part of the palette's identity.

### Palette Preview Tokens

Show only the 8 palette-derived tokens as chips in palette previews and extraction pages. The `on*` tokens don't need their own chips — they're visible as text on their chromatic chip's fill area.

| Show as Chip | In Data but Not as Chip |
|-------------|------------------------|
| Primary, Secondary, Accent | onPrimary, onSecondary, onAccent |
| Background, Surface | Surface-alt |
| Text, Text-muted, Border | primaryHover, primaryActive, secondaryHover, accentHover |

---

## Contrast Verification

Every palette must pass contrast verification before being declared complete. This is not optional.

### Required Checks

| Pair | Minimum Ratio | Context |
|------|--------------|---------|
| Text on Background | 4.5:1 (AA) | Body copy |
| Text on Surface | 4.5:1 (AA) | Card content |
| Text-muted on Surface | 4.5:1 (AA) | Captions, metadata |
| onPrimary on Primary | 4.5:1 (AA) | Primary button labels |
| onSecondary on Secondary | 4.5:1 (AA) | Secondary button labels |
| onAccent on Accent | 4.5:1 (AA) | Accent button labels |
| Border on Background | 3:1 | UI components |
| Border on Surface | 3:1 | Card borders |

### When to Run

- After initial palette generation (before presenting to user)
- After any manual color adjustment
- After generating dark mode variants
- Before declaring a palette complete

Use the contrast ratio skill's `checkContrast(fg, bg, level)` utility or the embeddable debug checker.
