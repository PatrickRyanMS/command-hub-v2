# Skill: Color Theory

Reference knowledge for making informed color decisions in design work. Use this when choosing color palettes, evaluating comp designs, or discussing color with the user.

---

## Color Properties

Every color has three properties. Use these terms precisely when discussing color.

### Hue

The pure form of a color — its position on the color wheel. Red, blue, green, orange, etc. When we say "color" casually, we usually mean hue.

### Value

How light or dark a color is. Value is modified by adding white, black, or gray:

- **Tint**: Hue + white. Lighter, softer. (Red → pink)
- **Shade**: Hue + black. Darker, deeper. (Red → burgundy)
- **Tone**: Hue + gray. More muted, subtle, sophisticated. (Red → dusty rose)

### Chroma (Saturation)

How pure or intense a color is. High chroma = vivid and saturated. Low chroma = washed out, grayish.

---

## Color Temperature

Colors divide into warm and cool, which drives emotional response.

### Warm Colors

Reds, oranges, yellows. Associated with **energy, brightness, action, urgency**.

### Cool Colors

Blues, greens, purples. Associated with **calm, peace, stability, trust**.

### Undertones Matter

Every specific color has its own warm or cool undertone. There are cool reds (crimson leans blue) and warm greens (chartreuse leans yellow). Always consider the undertone, not just the hue family.

---

## Color Harmonies

Harmonies are color arrangements that are pleasing to the eye. Each has strengths and trade-offs.

### Monochromatic

**One hue** with varying shades, tints, and tones.

- **Strengths**: Clean, polished, consistent. Hard to mess up.
- **Risks**: Can look flat, dull, or hard to read without enough value contrast.
- **Use when**: You want a refined, minimal look. Good for backgrounds, subtle UI.

### Complementary

**Two colors** from opposite sides of the color wheel. (e.g., red + green, blue + orange)

- **Strengths**: High contrast, imagery pops, very readable. Great for logos and CTAs.
- **Risks**: Overuse is visually exhausting. Can feel aggressive.
- **Use when**: You need something to stand out sharply. Action buttons on contrasting backgrounds.

### Split-Complementary

**One dominant color** + the two colors adjacent to its complement.

- **Strengths**: Strong contrast like complementary but with more nuance and variety.
- **Risks**: Harder to balance than complementary.
- **Use when**: You want contrast without the harshness of a straight complementary pair.

### Analogous

**Three colors** adjacent on the color wheel. (e.g., red, orange, yellow)

- **Strengths**: Pleasing, harmonious, easy on the eyes. Very effective for web/UI design.
- **Risks**: Low contrast — can blur together without careful value separation.
- **Best practice**: Apply the **60-30-10 rule** (see below). Use the accent color for action items.
- **Use when**: You want a cohesive, comfortable feel. Great for content-heavy layouts.

### Triadic

**Three colors** evenly spaced around the wheel. (e.g., red, yellow, blue)

- **Strengths**: Bright, dynamic, plenty of contrast while still harmonious.
- **Risks**: Can look juvenile and overwhelming if all three are used at full saturation.
- **Best practice**: Pick one dominant color, use the others sparingly or in softer tints.
- **Use when**: You want vibrancy and energy. Takes skill to pull off well.

### Square

**Four colors** equidistant on the wheel — two complementary pairs.

- **Strengths**: Lots of variety and contrast.
- **Risks**: Hard to balance. Can feel chaotic.
- **Best practice**: One dominant, three supporting. Never equal weight.
- **Use when**: Complex designs that need many distinct color zones.

### Tetradic (Rectangular)

**Four colors** arranged in two complementary pairs that form a rectangle on the wheel.

- **Strengths**: Similar to square but with natural pairing — colors group into two related pairs.
- **Risks**: Same balance challenges as square.
- **Use when**: You need four colors with clear pair relationships.

---

## Harmony Latitude

Strict geometric harmony produces technically correct but sometimes lifeless palettes. The rules should have defined latitude — and deviations must be named honestly.

### Allowed Latitude

| Harmony | Strict Rule | Allowed Flex |
|---------|------------|-------------|
| Monochromatic | Single hue only | **Strict.** One hue. If you need a second hue, it's not monochromatic — call it something else. |
| Analogous | Adjacent hues, within 30° | Up to 60° spread if visually cohesive. If it spans > 60°, call it **split-analogous**. |
| Complementary | Opposite hues, 180° apart | ±15°. A complement at 165° can feel more natural than strict 180°. |
| Split-complementary | Base + two adjacent to its complement | ±10° on the split arms. |
| Triadic | Three hues, 120° apart | ±15° per arm. |

### When to Break Rules

**Acceptable:**
- An extracted color doesn't land exactly on the harmony position but produces a visually superior result
- Strict harmony produces two colors too similar to differentiate in the UI
- The user explicitly directs a deviation

**Not acceptable:**
- Violating the fundamental identity (adding a second hue to monochromatic)
- Accommodating a poorly extracted color that should have been adjusted or discarded
- Breaking without acknowledging — **name the actual harmony you built**, not the one you intended

### Name Honestly

If a palette doesn't fit the strict definition, label it correctly. A blue-violet-pink spread of ~90° is split-analogous, not analogous. A complement at 150° is near-complementary, not complementary. Honest naming prevents confusion when the palette is referenced later.

---

## Harmony Selection — Choosing the Right Harmony for the Colors

**Do not pick harmonies randomly.** The harmony must match both the extracted colors and the design intent. Just because complementary colors exist in an image doesn't mean a complementary harmony is the right choice — complementary palettes are high-energy and high-contrast, which may contradict a calm, cohesive design goal.

### Selection Decision Framework

Before choosing a harmony, answer two questions:

1. **What is the emotional/functional goal of the palette?** (calm, energetic, sophisticated, playful, professional, warm, cool)
2. **What do the extracted colors actually suggest?** (Are they close together on the wheel? Far apart? Clustered in one temperature? Spanning both?)

Then match:

| Goal | Best Harmony | Why | Avoid |
|------|-------------|-----|-------|
| Calm, cohesive, understated | **Monochromatic** or **Analogous** | Low contrast, unified feel. The eye rests. | Complementary (too much tension) |
| Warm and inviting | **Analogous** in warm range | Adjacent warm hues build warmth without competing | Triadic (pulls in cool hues) |
| Cool and professional | **Analogous** in cool range or **Monochromatic** blue/gray | Cohesion + trust associations | Split-complementary (introduces warm accent that may fight the cool message) |
| Energetic, vibrant | **Triadic** or **Split-complementary** | Multiple hues create visual energy | Monochromatic (too restrained) |
| Bold, high-impact | **Complementary** | Maximum contrast. Use sparingly — accent at 10%. | Analogous (not enough contrast for bold) |
| Sophisticated, nuanced | **Split-complementary** | Contrast with less tension than straight complementary | Complementary (too blunt) |
| Playful, dynamic | **Triadic** | Three distinct hues create variety and movement | Monochromatic (too serious) |

### Matching Extracted Colors to Harmonies

When extracting from an image, the colors you find constrain which harmonies are viable. Don't force colors into a harmony they don't fit.

**If extracted colors are within ~30° of each other:**
- Analogous is the natural fit
- Monochromatic if they share a single hue at different values
- Do NOT force complementary — the extracted palette is telling you it's a low-contrast image

**If extracted colors span ~60-120°:**
- Analogous (wide) or split-analogous
- Triadic if a third color at ~120° from the first would work
- Complementary only if two colors are genuinely opposite (~180°)

**If extracted colors are roughly opposite (~150-180°):**
- Complementary is natural — but consider whether the design goal wants that tension
- Split-complementary gives you the contrast without the head-on collision
- If the goal is calm/cohesive, pick ONE of the two opposites as primary and build analogous from it — discard the opposite

**If extracted colors don't form any clean relationship:**
- Say so honestly. "These colors don't form a standard harmony."
- Pick the strongest extracted color as primary and build a harmony from it
- Note which extracted colors were set aside and why

### The Undertone Rule

**Never mix warm and cool undertones within the same harmony level.** Every color has a warm (yellow/red-based) or cool (blue-based) undertone, independent of its hue family. Mixing a warm gray with a cool beige looks muddy and unintentional.

| Color Family | Warm Undertone | Cool Undertone |
|-------------|----------------|----------------|
| Reds | Tomato red, coral | Berry red, crimson |
| Blues | Turquoise, teal | Cobalt blue, navy |
| Greens | Chartreuse, olive | Emerald, mint |
| Grays | Mushroom gray, taupe | Slate gray, silver |
| Whites | Cream, ivory | Bright white, blue-white |

When building a palette from extracted colors:
- Identify the dominant undertone (warm or cool) across the extracted set
- If one extracted color has a conflicting undertone, adjust it to match the dominant temperature or discard it
- Neutrals (background, surface, text, border) should carry the same undertone as the chromatic palette — this is what the Color System skill's "hue tint" rule enforces at the neutral level, but the same principle applies to the chromatic colors themselves

---

## The 60-30-10 Rule

For any palette, distribute color usage proportionally:

| Share | Role | Example |
|-------|------|---------|
| **60%** | Dominant color | Backgrounds, large surfaces |
| **30%** | Supporting color | Secondary elements, containers, cards |
| **10%** | Accent color | CTAs, highlights, interactive elements |

These aren't rigid numbers — they set proportion and balance. Breaking this ratio risks a childish, garish, or unreadable design.

---

## Color Context

Colors appear differently depending on what's next to them. This affects readability and perception.

- A red button on an orange background appears **duller**
- The same red button on a blue/teal background appears **brighter**
- Light text on a light background is unreadable regardless of hue
- High saturation next to high saturation causes visual fatigue

**Always evaluate colors in context** — not in isolation. Test foreground/background combinations for sufficient contrast, especially for accessibility (color blindness).

---

## Color Psychology

Colors carry psychological associations. Consider these when choosing palettes, especially for UI elements where you want to guide user behavior or set a mood.

| Color | Positive Associations | Negative Associations |
|-------|----------------------|----------------------|
| **Red** | Passion, energy, warmth, urgency | Aggression, danger |
| **Orange** | Spontaneity, adventure, warmth, dynamism | Exhibitionism, superficiality |
| **Yellow** | Happiness, creativity, mental stimulation | Impatience, cowardice |
| **Green** | Growth, freshness, harmony, prosperity | Envy, greed |
| **Blue** | Calm, trust, stability, responsibility | Coldness, aloofness |
| **Purple** | Spirituality, imagination, royalty, wisdom | Immaturity, excess |
| **Pink** | Love, comfort, playfulness, sympathy | Childishness |
| **Brown** | Strength, dependability, honesty | Predictability, loneliness |
| **Black** | Power, elegance, formality, authority | Fear, pessimism |
| **White** | Purity, cleanliness, simplicity | Coldness, unfriendliness |
| **Gray** | Neutrality, intellect, sophistication | Boredom, depression |

**Cultural context matters.** Color associations vary by audience, culture, age, and geography. A color that's uplifting in one culture may be somber in another.

---

## Mood Setting

The adjustment of a color (not just its hue) determines the mood it conveys:

| Adjustment | Mood |
|-----------|------|
| **Bright** (high saturation, high value) | Energetic, powerful, exciting |
| **Muted** (lower saturation, toned) | Restful, sophisticated, not stimulating |
| **Light** (tinted, high value) | Gentle, soft, comforting, peaceful |
| **Dark** (shaded, low value) | Serious, intense, professional |

Rarely should designs use pure hues at full saturation. Adjust shade, tint, tone, and temperature to achieve the right contrast and emotional resonance.

---

## Applying Color to Design

When making color decisions, follow this sequence:

1. **Know the audience** — Consider who will see this. Age, preferences, cultural context, and accessibility needs all affect how colors are received.
2. **Set the mood** — What feeling should this design evoke? Energetic? Calm? Professional? Playful? This narrows the palette before you pick specific colors.
3. **Start with words, not colors** — Describe the design's personality in words first ("bold and confident", "minimal and serene"). Then translate those words into color choices.
4. **Pick a harmony** — Choose a color harmony that fits the mood and complexity of the design. Simpler designs → monochromatic or analogous. Dynamic designs → complementary or triadic.
5. **Apply 60-30-10** — Distribute the chosen colors proportionally. Dominant → supporting → accent.
6. **Check context** — Evaluate colors against their backgrounds and neighbors. Ensure sufficient contrast for readability and accessibility.
7. **Iterate** — Draft, review, adjust. Color selection is iterative — expect to refine.

---

## Quick-Reference Terminology

| Term | Definition |
|------|-----------|
| **Hue** | Pure color, position on the color wheel |
| **Value** | Lightness or darkness of a color |
| **Chroma / Saturation** | Intensity or purity of a color |
| **Tint** | Hue + white (lighter) |
| **Shade** | Hue + black (darker) |
| **Tone** | Hue + gray (more muted) |
| **Warm colors** | Reds, oranges, yellows — energy and action |
| **Cool colors** | Blues, greens, purples — calm and stability |
| **Undertone** | The subtle warm or cool bias within a specific color |
| **Complementary** | Opposite on the color wheel |
| **Analogous** | Adjacent on the color wheel |
| **Monochromatic** | One hue, varying value and saturation |
| **Triadic** | Three colors, evenly spaced on the wheel |
| **Accent color** | A contrasting color used sparingly (10%) to draw attention |
| **Neutral** | Muted shades lacking strong color — white, gray, black, beige |
