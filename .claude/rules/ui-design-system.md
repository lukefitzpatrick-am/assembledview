---
paths:
  - "{app,components,src}/**/*.{tsx,ts,css}"
---


# AssembledView design system — guardrails

The app is being re-skinned to ONE consolidated visual language (Assembled Media brand:
green-forward, warm sage surfaces, forest-ink sidebar, hairline borders, soft elevation). The
design reference lives in `AssembledView System.dc.html` (outside the repo; a prototype — never copy its markup or
inline styles into the app). Follow these rules on every UI change.

## 1. Tokens only — never raw hex or arbitrary colour

- NEVER write a hex colour, `rgb()`, `rgba()`, or a raw Tailwind palette colour
  (`emerald-500`, `rose-600`, `blue-500`, `amber-400`, `slate-*`, etc.) in a component.
- ALWAYS use the semantic token utilities driven by CSS variables:
  `bg-background`, `text-foreground`, `bg-card`, `border-border`, `bg-primary`,
  `text-muted-foreground`, `bg-surface-panel`, `bg-table-row-hover`, `bg-status-success`,
  `text-status-on-track-fg`, `bg-pacing-behind`, `bg-channel-tv`, etc.
- Status/pacing encoding is fixed across the whole app: Ahead = green, On track = blue,
  Behind = amber, Critical = coral. Use the `pacing-*` / `status-*` tokens, never re-pick a colour.
- Channel/media-type colours come from the `channel-*` tokens only (TV coral, BVOD purple,
  Social sky, Programmatic display amber, Search/OOH green). One source of truth.
- If a colour you need has no token, STOP and add a CSS variable in `app/globals.css` (light + dark)
  plus a mapping in `tailwind.config.cjs`. Do not inline it.

## 2. The prototype's inline styles are SPECS, not code

The `.dc.html` reference uses inline `style="..."` with exact hex/px values intentionally — they
are measurements, not a styling strategy. Translate every one into token classes:
- `border-radius:14px` -> `rounded-card`; `9px` -> `rounded-input`; `18px` -> `rounded-frame`;
  `99px` -> `rounded-pill`.
- `box-shadow: 0 1px 3px...` (cards) -> `shadow-e1`; hover/popover -> `shadow-e2`; hairline -> `shadow-e0`.
- Every number/metric/figure gets the `.num` class (tabular-nums) for column alignment.
- Never paste an inline `style={{ color: '#...' }}`. The only allowed inline styles are dynamic,
  data-driven, non-colour values (e.g. a computed bar `width: ${pct}%`), and even then prefer a
  token for the colour via a CSS variable.

## 3. Reuse existing primitives — do not rebuild

These already exist in `components/ui/` — extend them, do not create parallel components:
- KPI tile -> `MetricCard.tsx`  (add the 3px top accent bar + sparkline + tabular value per spec)
- Pacing bar -> `ProgressBar.tsx`  (repoint tones to `pacing-*` tokens; track = `bg-[var(--fill-track)]`)
- 3px accent strip -> `accent-bar.tsx`  (repoint to brand palette, not the current `#C5D82D` etc.)
- Badge/status pill -> `badge.tsx`; Breadcrumb -> `breadcrumb.tsx`; Tabs -> `tabs.tsx`;
  Toggle/switch -> `switch.tsx`; Table -> `table.tsx` / `sortable-table-header.tsx`;
  Pagination -> `pagination.tsx`; Tooltip -> `tooltip.tsx`; Select/Input -> `select.tsx` / `input.tsx`;
  Skeleton -> `skeleton.tsx`; Sidebar -> `AppSidebar.tsx` + `components/ui/sidebar.tsx`.
- Charts use **Recharts** (already a dependency) coloured by `pacing-*` / `channel-*` CSS vars —
  not inline SVG, not a new chart lib.
- Icons use **lucide-react** at ~1.8px stroke. No new icon set.

## 4. Cover every defined state

A component is not done until it handles the states the spec defines for it:
default, hover, focus (brand-green ring: `focus-visible:ring-ring`), active/selected, disabled,
and for any async surface: empty (icon + message + CTA), loading (skeleton shimmer), error
(coral-tinted card + retry). Light AND dark must both work (dark is the same token column —
verify, don't hardcode a separate palette).

## 5. Interaction patterns

- Settings tabs, notification toggles: local state, controlled, animate the knob/track.
- Create Campaign is a single continuous scroll with a sticky progress rail + scroll-spy — use
  `IntersectionObserver` to set `activeStep` (not a throttled scroll handler). Give each step
  `scroll-margin-top`. CRITICAL: no `overflow:hidden` on any ancestor between the sticky rail and
  the scroll container, or sticky breaks.

## 6. Scope & review

- One screen or one primitive per PR/diff. Keep changes reviewable.
- Do not restructure data fetching or business logic while re-skinning — visual layer only unless
  the task explicitly says otherwise.
- If a change would touch a shared token value (blast radius across many screens), flag it in the
  PR description rather than silently changing it.
- Every clickable element gets the standard interactive-hover treatment (`.interactive` lift for
  cards/panels, button press/lift in `button.tsx`, `.interactive-row` / `.interactive-tint` for rows
  and chips) — tint or lift + transition + cursor-pointer; non-interactive surfaces stay static.

---


# Prototype hex -> token quick map

When recreating a section of `AssembledView System.dc.html`, translate its inline hex values to
these tokens. If a value isn't here, add a CSS variable rather than inlining it.

## Surfaces & text
| Prototype value | Use |
|---|---|
| `#F3F5F1` page bg | `bg-background` / `bg-dashboard-surface` |
| `#FFFFFF` card | `bg-card` / `bg-surface-panel` |
| `#0F1D13` headings/figures | `text-foreground` |
| `#3c4b41` field labels | `text-[var(--text-secondary)]` |
| `#6b7a70` captions | `text-[var(--text-tertiary)]` |
| `#9AA79E` muted | `text-muted-foreground` |
| `#E7EBE3` hairline border | `border-border` |
| `#edf0ea` card inner border | `border-[var(--dashboard-card-inner)]` |
| `#eef1ea` track/segmented fill | `bg-[var(--fill-track)]` |
| `#f5f7f2` row hover | `hover:bg-[var(--row-hover)]` / `bg-table-row-hover` |
| `#e9ede6` canvas | `bg-[var(--canvas)]` |

## Brand / actions
| Prototype value | Use |
|---|---|
| `#008E5E` primary action | `bg-primary text-primary-foreground` |
| `#472477` MBA / accent button | `bg-brand-dark` (or `bg-channel-bvod`) |
| `#B5D337` lime signal / active nav | `bg-accent` / `text-accent` |
| white + `1px #d9ded3` secondary btn | `bg-card border border-border text-[var(--text-secondary)]` |

## Status pills (tint bg + saturated text)
| Status | bg | text |
|---|---|---|
| Ahead | `bg-pacing-ahead-bg` | `text-status-ahead-fg` |
| On track | `bg-pacing-on-track-bg` | `text-status-on-track-fg` |
| Behind | `bg-pacing-behind-bg` | `text-status-behind-fg` |
| Critical | `bg-pacing-critical-bg` | `text-status-critical-fg` |

## Pacing bar / ring value colours
`#008E5E -> pacing-ahead`, `#4F8FCB -> pacing-on-track`, `#E8A317 -> pacing-behind`,
`#E5573E -> pacing-critical`. Track is `bg-[var(--fill-track)]`.

## Channel / media-type tags
| Channel | colour token | tag bg / text |
|---|---|---|
| Television | `bg-channel-tv` | `bg-pacing-critical-bg text-status-critical-fg` |
| BVOD / Prog video | `bg-channel-bvod` | `bg-[rgba(71,36,119,.12)] text-channel-bvod` |
| Social | `bg-channel-social` | `bg-channel-social-bg text-channel-social-fg` |
| Programmatic display | `bg-channel-progDisplay` | `bg-pacing-behind-bg text-status-behind-fg` |
| Search / OOH | `bg-channel-search` | `bg-pacing-ahead-bg text-status-ahead-fg` |

## Radii & elevation
`9px -> rounded-input`, `14px -> rounded-card`, `18px -> rounded-frame`, `99px -> rounded-pill`.
hairline -> `shadow-e0`, card -> `shadow-e1`, hover/popover -> `shadow-e2`,
floating frame -> `shadow-frame`, hero -> `shadow-hero`.

## Numerics
Every figure: add `.num` (`font-variant-numeric: tabular-nums; letter-spacing:-.01em`).
Money/number table columns are right-aligned + `.num`.
