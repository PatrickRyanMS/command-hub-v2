# Trope Catalog

A categorized inventory of recurring design patterns, organized by whether they earn their place through usability, context, or neither. This is not a blacklist — some tropes are **user-expectation patterns** that drive usability. Others are **aesthetic defaults** the agent reaches for from training data with no usability payoff.

The catalog forces one question on every design choice:

> *Did I pick this because it's a trope, or because it works for the problem? If it's a trope and it's aesthetic-only, what's my real reason?*

**This catalog is the harness's accumulated immune memory.** It grows over time as new patterns are identified.

---

## Tag System

Every entry is tagged with one of three categories:

| Tag | Meaning | Threshold to use |
|-----|---------|------------------|
| **UX-earned** | User expectation makes the pattern more usable than alternatives. Users have learned this convention. | Use freely. No justification needed. |
| **Context-dependent** | Useful in some contexts, costly in others. The pattern works when conditions are right. | Justify by context, not aesthetics. Name what about this context makes it the right choice. |
| **Aesthetic-only** | No usability payoff. Pure visual default from training data. | Strong design reason required with a specific cited reference, or pick something else. |

---

## How to Use This Catalog

1. **Before building:** Scan the relevant domain sections. Know which defaults you're likely to reach for.
2. **During the composition brief:** If an aesthetic-only or context-dependent trope appears in your plan, declare it and justify it. UX-earned tropes need no justification.
3. **During self-critique:** Check the comp against the catalog. Any aesthetic-only trope present without specific reference justification is flagged for removal.
4. **After presenting:** Run the trope retrospective (see Self-Critique skill). Scope to aesthetic-only and context-dependent tropes.

---

## Navigation and Wayfinding

### UX-earned

- Hamburger icon (☰) top-left for menu on mobile
- Profile avatar / account icon top-right
- Logo top-left as home link
- Tab bar with 3-5 destinations at bottom of mobile screen
- Breadcrumbs for multi-level navigation
- Back arrow / chevron top-left for screen-level back navigation
- Sticky/fixed header for primary navigation
- Bottom sheet for contextual actions on mobile
- Sidebar navigation on desktop for app-level sections
- Active tab/nav item highlighted (color, weight, or underline — pick one)

### Context-dependent

- Hamburger on desktop — justified for secondary/admin navigation, not for primary site nav where horizontal works
- Sticky footer CTA bar — justified for conversion-critical flows (checkout, signup), decoration on content pages
- Floating action button (FAB) — justified when there's a single dominant creation action (compose, add), not as a catch-all
- Mega menu / flyout navigation — justified for large information architectures (e-commerce categories), overkill for simple sites
- Sidebar + top nav simultaneously — justified for complex apps with two navigation hierarchies, redundant otherwise

### Aesthetic-only

- Status bar / nav bar competing visually with content — navigation should recede, not match content weight
- Navigation with gradient backgrounds or heavy decoration — nav is infrastructure, not a feature
- Icon-only navigation without labels — users can't reliably decode abstract icons without text

---

## Lists and Tables

### UX-earned

- Row height ≥44px for touch targets on mobile
- Sort indicators (arrow/chevron) in column headers
- Checkbox left-aligned for bulk selection
- Sticky column headers on scrollable tables
- Ellipsis truncation with tooltip for overflow text
- Alternating row backgrounds for wide data tables (≥5 columns) — aids horizontal scanning
- Inline editing triggered by click/tap on editable cells

### Context-dependent

- Row dividers — justified in data-dense tables where spacing alone can't separate, decoration in simple lists where spacing works
- Alternating row backgrounds on narrow lists (2-3 columns) — unnecessary; spacing and alignment handle it
- Expandable/accordion rows — justified when detail is too much for the row but too little for a detail page
- Drag handles for reorderable lists — justified when order is user-determined, decoration otherwise

### Aesthetic-only

- Vertical accent bar on selected list/nav item — the default AI move for "show which item is active." Real products use weight, color, or background — rarely a decorative bar
- Row dividers + alternating row background + selected highlight all at once — pick ONE selection mechanism
- Multiple stacked layers between screen edge and content — cap at ≤3 for compact lists (see edge-to-content audit in Self-Critique skill)
- Numbered rows in lists where order isn't meaningful
- Full table outline (border around the entire table) combined with internal dividers — pick container or dividers, not both

---

## Cards and Containers

### UX-earned

- Cards for discrete, scannable content units (products, articles, profiles)
- Image top / content bottom card layout — follows natural scanning (image draws, text explains)
- Card click/tap as primary interaction (entire card is the target)

### Context-dependent

- Card with shadow — justified when elevation hierarchy exists (content floats above background), decoration when all cards are at the same level
- Card with border — justified when cards are on a same-shade background, unnecessary when bg contrast already separates
- Card with rounded corners — context of the overall border-radius language; large radii can feel toy-like in data-heavy UIs
- Card with hover elevation change — justified for interactive cards, visual noise on static content
- Masonry/Pinterest layout — justified for variable-height media content, disorienting for uniform content

### Aesthetic-only

- Container with both fill AND border — pick one mechanism to communicate "this is a container"
- Card with shadow + border + bg shift stacked — three mechanisms saying the same thing
- Background fills or cards wrapping content that proximity already groups — if spacing communicates the grouping, the container is decorative noise
- Cards with decorative corner badges/ribbons
- Glass/frosted blur as default card surface

---

## Forms and Inputs

### UX-earned

- Label above input (not placeholder-only) — accessibility requirement
- Required field indicator (asterisk or "required" text)
- Inline validation messages below the field
- Disabled state (reduced opacity + not-allowed cursor)
- Password show/hide toggle
- Clear button (✕) in search fields
- Submit button right-aligned or full-width on mobile

### Context-dependent

- Floating labels — good for dense forms where vertical space matters, risky for accessibility (small text, animation)
- Multi-step wizard with progress indicator — justified for ≥5 fields with logical groupings, overkill for short forms
- Toggle switch vs. checkbox — toggle for immediate-effect settings, checkbox for apply-on-submit forms
- Character counter — justified for constrained fields (tweets, bios), noise on unconstrained fields

### Aesthetic-only

- Inputs with both underline AND border — pick one field boundary mechanism
- Gradient or colored input borders at rest (not focus)
- Oversized custom radio/checkbox replacements that don't improve usability
- Animated input focus transitions that delay interaction

---

## Buttons and Actions

### UX-earned

- Primary CTA visually dominant (filled, high contrast)
- Secondary actions subordinate (outlined, ghost, or text-only)
- Destructive actions in red/danger color
- Loading state with spinner or skeleton on async actions
- Disabled state for invalid/incomplete conditions
- Button labels as verbs ("Save", "Delete", "Send") not nouns ("Submission")
- Primary CTA bottom-right of dialog (Western LTR convention)

### Context-dependent

- Icon-only buttons — justified for well-known actions (close, favorite, share) with tooltip, risky for ambiguous actions
- Ghost/text buttons — justified as tertiary actions, confusing when used for primary actions
- FAB (floating action button) — justified for single dominant action, not as a button style

### Aesthetic-only

- Gradient buttons paired with gradient backgrounds — two competing gradients flatten hierarchy
- Pill-shaped buttons as default — pills are fine for tags and filters, not a universal button shape
- Multiple equal-weight CTAs side by side — "Sign Up" and "Learn More" at the same visual weight forces the user to parse both. Pick a primary.
- Animated button backgrounds/borders at rest (not hover)
- Custom-drawn glyphs that don't match recognized icon set conventions — the bias should be toward Fluent, Material, Lucide, or Phosphor icons. Custom SVG geometry for standard actions (play, pause, skip, search) must be justified; a recognized icon set communicates more reliably.

---

## Dashboards and Data

### UX-earned

- KPI/summary stats at the top of dashboards
- Chart + filter in close proximity (filter affects chart → keep together)
- Tooltip on chart hover for exact values
- Consistent axis labeling and units
- Legend for multi-series charts

### Context-dependent

- Sidebar filter panel — justified for ≥4 filter dimensions, wasteful for 1-2 filters (use inline/horizontal)
- Dashboard grid of equal-sized tiles — justified for monitoring (all metrics equally important), wrong when metrics have clear hierarchy
- Sparklines in table cells — justified for trend context, noise when the trend isn't actionable
- Real-time data animations — justified for monitoring dashboards, distracting for analysis dashboards

### Aesthetic-only

- Decorative chart backgrounds (gradients behind bar charts)
- 3D chart effects (perspective, faux-depth on pie charts)
- Circular/radial progress bars for values that aren't percentages
- Dashboard widgets with individual shadows + borders + headers when proximity + spacing would group them

---

## Modals and Overlays

### UX-earned

- Close button (✕) top-right of modal
- Backdrop overlay (dimmed background) to establish focus
- Escape key to dismiss
- Focus trap (keyboard focus stays within modal)
- Confirmation dialog for destructive actions

### Context-dependent

- Full-screen modal — justified for complex tasks (editing, composing), heavy-handed for simple confirmations
- Bottom sheet vs. centered modal on mobile — bottom sheet for quick actions, modal for focused tasks
- Stacked/nested modals — almost always a UX failure; justified only for confirmation-within-edit patterns

### Aesthetic-only

- "Glass" frosted blur as modal backdrop — frosted glass is a specific depth decision, not a default surface
- Modal with shadow + border + backdrop blur all stacked — multiple depth mechanisms saying "this is above the page"
- Animated modal entrance with bounce/spring effects — draws attention to the container rather than its content
- Full-width modal on desktop that doesn't need the space

---

## AI and Feature Surfaces

### UX-earned

- Clear indication that content is AI-generated (label, not just an icon)
- Regenerate/retry action for AI outputs
- Feedback mechanism (thumbs up/down, report)
- Source/citation links for AI-generated content

### Context-dependent

- Streaming/typing animation for AI responses — justified for conversational interfaces, unnecessary for batch outputs
- "AI-powered" badge on features — justified for new features users haven't seen, decoration once familiar
- Skeleton loading for AI content — justified for first load, unnecessary for cached/instant content

### Aesthetic-only

- Sparkle icon (✨) on everything AI-related — the universal AI-design trope. Use specific icons that describe the action instead.
- Gradient/iridescent backgrounds on AI surfaces — AI is a capability, not a visual theme
- Generic emoji-as-icon (📊 🚀 ✨) — emoji are not design icons. Use Fluent System Icons or equivalent. Unicode glyphs for UI controls (☰ ‹ › ✕) are acceptable.
- Purple/blue gradient as "AI color" without palette justification

---

## Empty States and Onboarding

### UX-earned

- Illustration or icon explaining why the state is empty
- Primary CTA to resolve the empty state ("Add your first project")
- Brief explanation text (what this area will contain once populated)

### Context-dependent

- Multi-step onboarding tour — justified for complex products, overkill for simple tools
- Tooltip-based feature highlights — justified for new features in existing products, overwhelming on first visit
- Sample/demo data pre-populated — justified for tools where empty state is meaningless (spreadsheet, design tool)

### Aesthetic-only

- Oversized illustration dominating the empty state (illustration > CTA in visual weight)
- Centered hero with tagline + sub-tagline + two equal-weight CTAs — the default AI landing/empty page
- Animated empty state illustrations that loop indefinitely
- "Get started" as button text without specifying what action it triggers

---

## Contrast and Hierarchy Mechanisms

### UX-earned

- Size difference between heading and body text
- Weight difference (bold/semibold) for labels vs. values
- Color contrast for interactive vs. static elements
- Spatial grouping (proximity) for related items

### Context-dependent

- Color as primary hierarchy mechanism — works when the palette supports it, fails in monochromatic designs or for colorblind users
- Opacity/transparency for disabled or secondary content — works visually but can fail contrast requirements

### Aesthetic-only

- Multiple mechanisms on the same element communicating the *same* information — e.g., bold + color + bg fill all saying "selected." If two mechanisms encode the same thing, drop one. (This does NOT apply to mechanisms encoding different information dimensions on the same element, or to hierarchy chains where size + weight + color reinforce importance differences.)
- Decorative dividers between sections that spacing alone could separate
- Frosted glass, gradients, or visual effects added for polish rather than function — if removing the effect doesn't change the information communicated, it's decoration

---

## Mobile-Specific Patterns

### UX-earned

- Pull-to-refresh on scrollable content
- Swipe actions on list items (archive, delete)
- Bottom-anchored primary actions (thumb zone)
- System-native gestures (back swipe, edge swipe)
- Touch targets ≥44×44px

### Context-dependent

- Swipe navigation between screens/tabs — justified for sequential content (onboarding, photos), confusing for non-sequential
- Long-press for secondary actions — justified when primary interaction is clear, hidden otherwise
- Collapsible/expandable sections — justified for long content on small screens, frustrating when content is short enough to show

### Aesthetic-only

- Custom scroll indicators replacing system scrollbars
- Parallax scrolling effects on mobile (performance cost, accessibility issues)
- Edge-to-edge images with no breathing room
- Custom page transition animations that delay navigation

---

## Adding to the Catalog

When you or the user identify a new pattern during a session:

1. Name it specifically (not "make it less AI-looking")
2. Assign a tag: UX-earned, Context-dependent, or Aesthetic-only
3. Describe why it belongs in that category
4. Add it to the appropriate domain section
5. It takes effect immediately for the current session

The catalog should grow across projects. Each entry is a lesson learned.

---

## The Meta-Pattern

The underlying pattern behind aesthetic-only tropes is the same: **reaching for the first solution that comes to mind without asking whether it's the right one.** Every trope in this catalog was once a reasonable design choice in some context. They become problematic when applied automatically, without considering alternatives, without looking at how real products solve the same problem.

The fix is not "avoid these patterns." The fix is "choose these patterns deliberately, with evidence, instead of defaulting to them." UX-earned patterns are defaults because users expect them. Aesthetic-only patterns are defaults because the training data contains them. The distinction matters.
