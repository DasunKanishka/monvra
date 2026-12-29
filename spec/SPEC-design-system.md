# Spec: design-system — V2

Status: approved  
Approved: 2026-12-29  
Proposed: 2026-12-29  
Module: `design-system`  
Depends on: —  
Intent: `docs/intent/monvra.md`  
Capability map: `spec/capability-map.md`  
Architecture: `docs/architecture/ARCHITECTURE.md`  
Decisions: `docs/architecture/ARCHITECTURE-DECISIONS.md`  
Design source: Stitch project `Monvra Financial Intelligence Platform`, file `DESIGN.md`, and component sheets `components/badge.html`, `components/button.html`, `components/card.html`, `components/table.html`, `components/tabs.html`

## Assumptions

1. This module owns the visual system only: tokens, typography, icons, and the shared components later screens compose. Routing, navigation, and page layouts belong to `app-shell`. Each later module rebuilds its own screens with these components.
2. The Stitch `DESIGN.md` retrieved on 2026-12-29 is the token source for light and dark. Where that file and a component sheet disagree, the sheet wins for that component. Where either conflicts with an approved V2 decision, the decision wins and the component is adapted in the same style.
3. The current app already has light and dark themes, a theme toggle, self-hosted Inter and Playfair Display, and a small set of primitives: Button, Input, EmptyState, ErrorState, LoadingState. Those primitives are restyled to this spec rather than replaced with a second kit. The shadcn CLI registry stays unused.
4. Fonts and icons are served from the app origin. The Content Security Policy already sets `font-src 'self'`. Google Fonts and the Tailwind CDN used by the Stitch sheets are not loaded.
5. Sample figures on the Stitch sheets (`$3,420.00` and similar) are design examples. This module does not put sample money on any product screen. A development-only gallery may show labelled sample figures.
6. Motion uses CSS transitions that match the design durations. The Motion library stays unused.
7. A charting library is chosen during implementation, after a licence, maintenance, and bundle check, and only if the chart components cannot be drawn as accessible SVG with the tokens. Adding that library is ask-first and is recorded before it lands.
8. Pilot recurring cost stays USD 0 / LKR 0. No paid font, icon, or component service is added.
9. Existing screens keep working after the token change. Their layout is rebuilt in later modules. This module does not restyle every current panel by hand.

Correct these now if any are wrong. Approval of this spec accepts them.

## Objective

Give every later V2 screen one light and one dark visual system that matches the Stitch design, so screens are assembled from shared components instead of one-off styles.

The user of this module is the product owner, reviewing the gallery and the current app locally. Success means the tokens, type, and components exist in both themes, the current app still runs, and no product screen shows sample balances.

## Tech Stack

Unchanged from the foundation: React, Vite, Tailwind CSS v4, Vitest, React Testing Library, Playwright, axe.

New packages, if any, are limited to:

- `@fontsource/source-code-pro`, or an equivalent self-hosted Source Code Pro package, after a licence check
- a self-hosted icon set that can replace the Material Symbols used in the design, after a licence check
- a charting library, only under assumption 7

Each added package must be compatible with `AGPL-3.0-or-later`.

## Commands

```
Install:          pnpm install
Dev:              pnpm dev
Dev UI:           pnpm --filter @monvra/web dev
Build:            pnpm build
Lint:             pnpm lint
Format check:     pnpm format:check
Typecheck:        pnpm typecheck
Unit tests:       pnpm test
E2E tests:        pnpm test:e2e
```

## Project Structure

```
apps/web/src/index.css                      → light and dark tokens, type scale, motion, reduced-motion
apps/web/src/theme/                         → existing theme provider and toggle, kept
apps/web/src/components/ui/                 → shared components
apps/web/src/design-system/                 → development-only gallery
apps/web/src/components/ui/*.test.tsx       → component tests
apps/web/e2e/                               → gallery and theme checks
```

Feature components keep using tokens. They do not introduce one-off hex values.

## Code Style

Strict TypeScript. Named exports. Components take explicit props. Variants use the existing `class-variance-authority` pattern.

```tsx
import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] px-4 text-sm font-medium',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:opacity-90',
        secondary: 'border border-outline-variant bg-surface text-ink',
        tertiary: 'bg-transparent text-muted',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
);
```

Rules:

- Colours, type, spacing, radius, and motion come from tokens named after the Stitch roles (`surface`, `on-surface`, `success`, and the rest), mapped in both themes
- Financial figures use tabular numbers and, in tables, right alignment
- Sentence case for labels and buttons
- A visible brass focus ring on every interactive control
- Interactive cards are a real link or button, not a `div` with `role="button"`

## Components

Built or restyled in this module:

- Button: primary, secondary, tertiary, success, warning, error/destructive, icon, with-icon; default, hover, focus, disabled
- Badge: numeric, success, warning, error, dot
- Card: outlined, action, interactive
- Table: standard, with horizontal scroll on narrow screens, column headers, and right-aligned amounts
- Tabs: horizontal, with tablist, tab, and tabpanel keyboard behaviour
- Form controls: text input, select, textarea, checkbox, radio; label, hint, and error text
- Overlay: modal and drawer, with focus trap, Escape to close, and focus returned to the opener
- Toast: a short status message that does not steal focus
- Chart: bar, line, and allocation chart frames that later modules fill with real series; empty and unavailable states included
- Existing EmptyState, ErrorState, and LoadingState, restyled

`DESIGN.md` also names `table-interactive`, `table-selectable`, and `tabs-with-icon`. Those markers are absent from the sheets retrieved on 2026-12-29. This module ships the sheet variants. A later module that needs a missing variant adds it in the same style.

Touch targets for buttons and inputs stay at least 44px high, matching the current app.

## Testing Strategy

- Unit: token presence is not unit-tested by snapshot of the whole stylesheet. Component tests cover each button variant, badge variant, tab keyboard movement, modal focus trap, and form error association.
- Component: gallery renders in light and dark.
- E2E: gallery opens in development on a desktop viewport and a 390px-wide viewport; theme toggle switches the document class; keyboard can reach the first control; axe reports no serious or critical violations on the gallery in both themes.
- Production build: the gallery route is absent.
- Existing shell tests still pass.

Do not claim a check passed unless it was run.

## Boundaries

- Always: use Stitch tokens; support light and dark; self-host fonts and icons; keep WCAG 2.2 AA contrast for text and controls; honour `prefers-reduced-motion`; keep existing screens functional; run lint, typecheck, unit tests, and build before calling the module done
- Ask first: adding a charting, icon, or font package; changing the Content Security Policy; changing the theme storage key
- Never: load Google Fonts or a CSS CDN; put sample balances on a product screen; rebuild feature screens in this module; add the shadcn registry; commit Stitch HTML or brand source PDFs; show the gallery in production

## Success Criteria

1. Light and dark tokens match the Stitch `DESIGN.md` roles, including semantic success, warning, and error, and the current ad-hoc palette is no longer the source of colour.
2. Playfair Display, Inter, and Source Code Pro render from the app origin. Account identifiers and currency codes can use the mono face.
3. Every component listed above exists, with the variants named, in both themes.
4. Buttons, inputs, tabs, modal, drawer, and interactive cards are keyboard operable and show the brass focus ring.
5. The development gallery shows the components at desktop width and at 390px, in both themes, and axe reports no serious or critical violations.
6. The production build does not include the gallery.
7. The current signed-in app still loads, the theme toggle still works, and existing end-to-end tests pass.
8. `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` succeed.
9. No new paid service is added. Any new package is AGPL-compatible and its licence was checked before it was added.

## Out of Scope (Deferred)

- Router, navigation, and page layouts — `app-shell`
- Rebuilding dashboard, budgets, transactions, and the other product screens — the module that owns each screen
- Feature behaviour, API changes, and sample data in a real workspace
- The local demo account — created later, under gitignored `data/demo/`
- Public website visual polish beyond the shared components — `public-website`

## Open Questions

None blocking. Approval of this spec accepts assumptions 1–9, including choosing a charting library only if accessible SVG charts cannot meet the design.
