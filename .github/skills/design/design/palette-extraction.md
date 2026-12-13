# Palette Extraction

Extract a color palette from an image the user provides and turn it into named, usable
palette options using color theory. This produces **palette token values**, not an HTML
artifact (the design-agent palette-demo/preview tooling is not used in this repo).

## When to Use

- The user provides an image and wants to derive a palette from it
- When establishing color direction from a piece of visual inspiration
- When you need concrete light/dark token sets rooted in real source colors

## Input

The user provides an **image** (a path or an attached image). Optionally, a reference to
an existing palette set to extend.

## Process

### Step 1: Examine the Image

Read the image and identify:
- **Dominant colors** (3-5) — the colors that occupy the most visual area
- **Accent colors** (1-3) — smaller but visually prominent colors that create contrast or interest
- **Neutral colors** (1-2) — background tones, shadows, or muted supporting colors

For each color, note the approximate hex value.

### Step 2: Build Palette Options

Using the Color Theory skill (`.github/skills/design/color-theory.md`), expand the
extracted colors into palette options. **Default to 3-4 options** when the user doesn't
specify a count — not all extracted colors harmonize well, and providing options lets the
user react to concrete choices. If the user explicitly asks for one palette, give them one
and let them iterate from there.

Each palette must include **both light and dark mode** variants. This is not optional —
every palette ships with both modes.

### Image Extraction Rules

When extracting colors from an image:

- You may extract 1, 2, or all 3 chromatic values. You do NOT need to use all extracted colors if the harmony doesn't call for them.
- **Monochromatic palettes use one hue.** Do not force a second extracted color into a monochromatic palette — that breaks the harmony. Generate secondary and accent as tints/shades of the single extracted hue.
- If an extracted color is close to a harmony position but not exact (within ~10° of hue), you may adjust it to fit. If it's further than 10°, either adjust the color or choose a different extraction.
- If the image yields colors that don't form any clean harmony, say so — offer the best-fit harmony and name it honestly (see Color Theory skill, "Harmony Latitude").

### Building Palette Options

Each palette should:

- Be rooted in the colors actually found in the image
- **Choose the harmony based on the extracted colors and design intent** — do not pick harmonies randomly. Read the Color Theory skill's "Harmony Selection" section. If extracted colors are close together on the wheel, analogous is the natural fit — don't force complementary. If they span wide angles, triadic or split-complementary may work. The harmony must be justified by what the colors suggest, not picked from a rotation.
- **Derive neutrals from the chromatic palette** — see the Color System skill for the layering stack and neutral derivation rules. All neutrals carry the dominant hue at 3-8% saturation.
- **Check undertone consistency** — all chromatic colors in a palette should share the same warm or cool undertone. A warm coral paired with a cool navy looks muddy unless the temperature clash is intentional and named. See the Color Theory skill's "Undertone Rule."
- Include a full set of values for **light mode**: primary, primaryHover, primaryActive, onPrimary, secondary, secondaryHover, onSecondary, accent, accentHover, onAccent, bg, surface, surfaceAlt, text, textMuted, border (16 tokens)
- Include a full set of values for **dark mode**: same 16 tokens, transformed per the Color System skill rules
- **Generate interaction tokens** (hover/active) using the Color System skill's lightness shift formula, then store as concrete hex values. See the "Generate Then Edit" workflow in the Color System skill.
- Get a descriptive name that evokes the mood (e.g., "Coastal Fog", "Warm Terracotta", "Deep Forest")
- **Do NOT include success/warning/error** — these are system-level semantic colors, not palette tokens (see Color System skill)

### Contrast Verification (Blocking)

**Before presenting any palette to the user**, verify contrast ratios and neutral-layer separation for both light and dark modes. This is a blocking step — palettes that fail are not ready.

#### Foreground Readability

| Pair | Minimum |
|------|---------|
| Text on Background | 4.5:1 |
| Text on Surface | 4.5:1 |
| Text-muted on Surface | 4.5:1 |
| onPrimary on Primary | 4.5:1 |
| onSecondary on Secondary | 4.5:1 |
| onAccent on Accent | 4.5:1 |
| Border on Background | 3:1 |
| Border on Surface | 3:1 |

#### Neutral-Layer Separation

| Pair | Dark Mode Minimum | Light Mode Minimum |
|------|-------------------|--------------------|
| Surface vs. Background (ΔL) | ≥ 12% | ≥ 4% |
| Surface-alt vs. Background (ΔL) | ≥ 6% | ≥ 2% |
| Surface vs. Surface-alt (ΔL) | ≥ 4% | ≥ 2% |

Use HSL L% as a proxy. If the dark-mode surface fails the ΔL gate, lift surface lightness until it passes, then re-derive dependent tokens (border, text-muted) from the adjusted surface.

Use the Contrast Ratio skill's method. If any pair fails, adjust the palette before presenting.

### Step 3: Present the Palette(s)

Deliver each option to the user as **concrete values**, not an HTML artifact:

- The extracted source colors (hex + a short name each), so the user sees what you pulled.
- Per option: name, the chosen harmony (and why), a one-line mood/use description, and the
  full **16-token light set** and **16-token dark set** as hex values.
- The 8 visible roles to summarize per mode: Primary, Secondary, Accent, Background,
  Surface, Text, Muted Text, Border (richer harmonies may split Accent into Accent
  Warm/Cool or add a Tertiary).
- A note of the 60-30-10 distribution intent (background / secondary / accent).

Present them so the user can pick one and iterate ("use option 2", "make the accent
warmer"). The chosen palette's tokens feed the app's Tailwind/Fluent theme — there is no
separate demo page to generate or register.

## Output Quality

- Extracted colors should genuinely match the source image — don't invent colors
- Palettes should be distinct from each other (different harmony strategies produce different results)
- Every palette must include both light and dark mode with verified contrast ratios
- Names should be evocative and specific, not generic ("Warm Palette 1")
- Each palette should include a description explaining the mood and when to use it
- No emoji in token output
