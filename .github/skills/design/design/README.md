# Design skills

Reference knowledge and process for designing this app's UI — the Electron renderer
(panels, timeline, inspector, layer tree, viewport chrome). Build UI from these skills
rather than ad-hoc, and **default to Microsoft Fluent 2**.

## How to use

- Before designing or changing any UI, consult the relevant skills below **plus** the
  matching system in `../design-systems/` (default `fluent-design-system.md` +
  `fluent-icons.md`; only deviate if the user asks for another system).
- Validate every design against `accessibility.md` and `contrast-ratio.md`.
- Run the `self-critique` gate before presenting a design.

## Foundations (reference knowledge)

| Skill | Use it for |
| --- | --- |
| `ui-design-principles` | core usability & interaction principles |
| `design-composition` | layout, hierarchy, visual structure |
| `color-theory` | color harmony and palette construction |
| `color-system` | the token/layer system and light/dark derivation |
| `typography` | type scale, hierarchy, readability |
| `contrast-ratio` | WCAG contrast math and checks |
| `accessibility` | accessible markup, states, and interaction |
| `responsive-breakpoints` | adaptive layout (here: panels & viewport, not phones) |
| `mobile-design` | touch-first patterns, when relevant |
| `fluent-icons` | sourcing Fluent System Icons as SVGs |
| `trope-catalog` | common UI patterns and conventions |

## Process & critique

| Skill | Use it for |
| --- | --- |
| `self-critique` | verify + evaluate a design before presenting it (the quality gate) |
| `design-reference` | gather and analyze structural/layout precedent to ground and critique decisions |
| `palette-extraction` | derive light/dark color tokens from an image you provide |
| `research` | visual research methods (Pinterest/Behance) for inspiration |

## Design system

Where a skill mentions "the project's design system," it means the system skills in
`../design-systems/` — default **Microsoft Fluent 2** unless you choose another.
