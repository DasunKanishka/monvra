# Accessibility audit

Target: WCAG 2.2 AA. Browser checks ran on 26 December 2026 in separate headless Google Chrome through Playwright, using an isolated PostgreSQL database and synthetic users.

Playwright starts its own server on `127.0.0.1:4173`, creates a new database, and drops that database when it stops. It uses the local Docker PostgreSQL server by default. Set `MONVRA_E2E_DATABASE_URL` to use another local PostgreSQL server with permission to create databases.

## Core screens

Test: `pnpm --filter @monvra/web exec playwright test e2e/accessibility-core.spec.ts`

The desktop and mobile projects passed. Each project ran 34 axe-core scans, for 68 scans in total, covering light and dark themes. The final scans reported no axe violations, including best-practice rules.

| State | Desktop | Mobile |
| --- | --- | --- |
| Session loading | Pass, light and dark | Pass, light and dark |
| Sign-in and registration, initial and validation errors | Pass, light and dark | Pass, light and dark |
| Authenticator enrollment, setup key, backup codes, and errors | Pass, light and dark | Pass, light and dark |
| Authenticator challenge and error | Pass, light and dark | Pass, light and dark |
| Account settings, preferences, and account deletion error | Pass, light and dark | Pass, light and dark |
| Empty and loading ledger | Pass, light and dark | Pass, light and dark |
| Account, transaction, reconciliation, and import validation errors | Pass, light and dark | Pass, light and dark |
| Populated accounts and transactions, saved draft | Pass, light and dark | Pass, light and dark |
| Active reconciliation with a balance mismatch | Pass, light and dark | Pass, light and dark |
| Import preview and committed import | Pass, light and dark | Pass, light and dark |

### Findings and fixes

- Loading, authenticator enrollment, and authenticator challenge screens lacked a level-one heading. Each now has one.
- Narrow layouts overflowed horizontally. The header now wraps, the content grid can shrink, and mobile navigation uses two columns.
- Animations and transitions continued when reduced motion was requested. They are now disabled for that preference.
- Form-control borders had insufficient contrast against their backgrounds. Control borders now have at least 3:1 contrast in both themes.
- Navigation links and checkbox labels now provide larger pointer targets.
- Form errors, which are announced as alerts, are now also linked to the controls in the corresponding form.
- Changing authentication screens now moves keyboard focus to the main content.
- The mobile import preview broke words across narrow columns. Import tables now scroll within a named, keyboard-focusable region.

### Keyboard and visual checks

These checks were exercised through Playwright keyboard and viewport controls, supplemented by reviewing desktop and mobile screenshots.

- The skip link is the first Tab stop and moves to the main content.
- Registration, authenticator enrollment, and the authenticator challenge were completed with keyboard submission.
- Tabbing through the signed-in page showed a visible focus indicator on each focused control, and each control remained in the viewport.
- Invalid sign-in, registration, authenticator, account, transaction, reconciliation, and import input displayed error messages. The sign-in error is exposed as the description of its fields.
- The import preview region can receive keyboard focus.
- Pages reflowed without horizontal page scrolling at 320 CSS pixels and at 640 × 450 CSS pixels, equivalent to a 1280 × 900 window at 200% zoom.
- With `prefers-reduced-motion: reduce`, no active animations or transitions remained during loading or on the signed-in page.
- The core screens use inline forms and confirmations, such as the password confirmation for account deletion, rather than modal dialogs.

Testing with VoiceOver or another screen reader has not been performed.

## Financial and collaboration modules

Test: `pnpm --filter @monvra/web exec playwright test e2e/accessibility-modules.spec.ts`

The desktop and mobile projects passed. Each project ran 10 axe-core scans, for 20 scans in total. The final scans reported no axe violations.

| State | Desktop | Mobile |
| --- | --- | --- |
| Loading modules | Pass, light and dark | Pass, light and dark |
| Empty budgets, planning, investments, business, intelligence, reports, household, developer platform, and FX | Pass, light and dark | Pass, light and dark |
| Validation errors in each of those modules, including currency conversion | Pass, light and dark | Pass, light and dark |
| Populated modules, report charts and numeric tables, displayed API key, and currency conversion | Pass, light and dark | Pass, light and dark |
| Shared household and displayed invitation | Pass, light and dark | Pass, light and dark |

### Findings and fixes

- Developer-platform errors were not announced to assistive technology. They now use an alert.
- Budget alerts replaced the list semantics of their container. The status region now wraps the list, preserving the list.
- The daily expense heatmap broke dates and amounts into very narrow cells. It now uses wider cells on smaller screens.

### Keyboard and visual checks

- Keyboard activation of the Reports navigation link moved to the reports section.
- Tab and Shift+Tab reached controls in every module, with a visible focus indicator.
- The spending chart has an accessible name, and the adjacent numeric tables contain the corresponding category and daily amounts.
- Empty modules, populated modules, and the shared household reflowed without horizontal page scrolling at 320 CSS pixels and at the 640 × 450 equivalent of 200% zoom.
- With reduced motion enabled, no animations or transitions remained on the populated page.
- These modules use inline forms and actions rather than modal dialogs, so there was no modal focus behavior to check.
