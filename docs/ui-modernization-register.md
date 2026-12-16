# UI modernization register

Presentation-only work: no schema, migration, API, calculation, permission or stored record was changed. The decorative sign-in and registration photograph is AI-generated and does not depict a customer's property.

| Pages / surfaces | Work completed | Verification and remaining work |
| --- | --- | --- |
| Workspace shell and all dashboard modules | Navy/ivory/teal/gold tokens, responsive navigation, card and button treatments, focus styles, table typography, loading and error screens. Shared page headings now identify operations, finance, food and beverage, insights and administration. | Frontend regressions passed. Authenticated viewport-by-viewport review remains outstanding. |
| Front desk, reservations, rooms, guests, check-in, checkout, folios and payments | Shared visual system and operational headings; smaller room grids, wrapped calendar controls, scroll hint and scrollable dialogs. Existing reservations and payment interactions retained. | Automated frontend tests passed. Authenticated visual and end-to-end checks of populated screens, dialogs and all device sizes remain outstanding. |
| Housekeeping and maintenance | Clearer work columns, count pills and empty-state surfaces; shared operation headings. | Frontend lifecycle tests passed. Populated visual and mobile workflow review outstanding. |
| Restaurant POS, inventory and expenses | Distinct module headings, compact responsive grids, more readable inventory metric icons, shared cards/tables/forms. | Existing frontend tests passed. Authenticated visual and workflow review outstanding. |
| Overview and reports | Property snapshot header, existing metrics and occupancy indicator; report charts use revised palette and hover descriptions over existing data. | Frontend/report tests passed. Authenticated visual, keyboard and data-display review outstanding. |
| Staff, settings, pricing, meal pricing, branding, subscription and audit | Shared administration headings, responsive form/cards and status styling. | Frontend tests passed; authenticated visual review, especially long labels and role-specific states, remains outstanding. |
| Platform administration | Shared heading and palette; responsive wrapping for header, tabs and metrics. | Frontend tests passed; platform-admin visual and workflow review outstanding. |
| Sign-in and registration | Matching responsive hospitality layouts with decorative image and existing forms. | Chromium screenshots inspected at desktop and mobile; automated overflow checks at 1440×900, 768×1024 and 375×812 passed. Real sign-in and registration not attempted. |
| Onboarding and hotel selection | Shared tokens, cards and form controls. | Unauthenticated pages loaded at all three viewports without page-level horizontal overflow; no live setup or invitation decisions attempted. |

## Verification and limitations

- Production build, TypeScript and changed-file ESLint passed. Frontend and affected-page suites passed 268 tests; these use isolated fixtures/mocks and do not prove visual correctness.
- This environment has no authenticated hotel session or disposable PostgreSQL service configured. Protected routes redirect to sign-in; their rendered content could not be visually inspected. No production records were read or changed for this work.
- Manual authenticated review at desktop, tablet and mobile widths is still required for **every protected page**, populated/empty/error states, long content, dialog and table layouts, chart accessibility and role-specific interactions. Existing report charts use live scoped data; no fabricated statistics were added.
- Existing visualizations are refined rather than replaced or expanded. A full visual and accessibility audit, including checking text contrast against every contextual background, remains necessary before declaring the entire redesign complete.


## Authenticated responsive audit (disposable CI hotel)

GitHub Actions run `46816191588` successfully authenticated an owner/platform administrator against a newly created, marked local PostgreSQL fixture. At 1440×900, 768×1024 and 375×812, it loaded 19 protected dashboard/platform routes, checked expected routing, headings, page-level overflow and error states, and captured screenshots. At each size it also opened six representative dialogs (walk-in reservation, add room, maintenance ticket, inventory item, expense and staff), checked that each fitted within the viewport and captured screenshots. This is automated geometry and smoke coverage of an otherwise mostly empty fixture, not a manual visual inspection or a complete test of populated data and workflows. Screenshots are retained temporarily in the run's `ui-visual-audit` artifact.

The sandbox could not download that artifact for human inspection because the artifact storage host is inaccessible from this environment. Manual screenshot review, populated states, all modal types, additional role-specific views, full keyboard/accessibility checks and end-to-end mutations remain outstanding. Earlier "authenticated visual review outstanding" entries still apply; the audit does not establish that the full redesign is visually complete. No production hotel data was used.


## Luxury hospitality redesign pass (`ui/luxury-hospitality-redesign`)

Presentation-only upgrade based on `main` (`258d3c4`): no Prisma schema, migration, API route, financial calculation, pricing rule, role/permission check, tenant isolation guard, recovery workflow, or stored record was modified. Unverified historical currency warnings are preserved everywhere.

### Changes applied

- **Design system & typography**: Warm ivory canvas (`#FAF9F6`), pure white elevated cards (`#FFFFFF`), hairline borders (`#EAE9E4`), Deep Navy (`#0B0244`) structural anchors/sidebars, Teal (`#1C989E` / `#0D5A5E` AA buttons), Champagne Gold (`#DB921F`) editorial accents, `Plus Jakarta Sans` + `JetBrains Mono` via `next/font/google`, and `tabular-nums` across financial/table values.
- **Shared primitives (`components/ui/*`)**: `KpiCard`, `ModalDialog` (with `role="dialog"`, `aria-modal="true"`, Escape handling when not busy), `ChartCard` (with accessible **Chart / Data table** toggle preserving negative values), `StatusBadge` (inline icon + text, never color alone), `StateNotice`, and `WorkspaceHeading`.
- **Shell, auth, & PDF mastheads**: Updated `Sidebar`, `Topbar` (functional Workspace Guide popover with Escape/click-outside dismissal), `ImarishaLodgeBrand`, `PropertyLogo`, `app/dashboard/page.tsx` (Deep Navy + Gold hero banner), `app/platform/layout.tsx`, `app/login/page.tsx`, `app/register/page.tsx`, and PDF mastheads in `lib/report-export.ts`, `lib/subscription-export.ts`, and `lib/subscription-invoices.ts` (preserving `BRAND_COLORS.primary = "#0E5968"` for Excel compatibility).
- **Operational, reports, & platform modules**: Upgraded modal backdrops and dialog ARIA attributes across front desk, reservations, rooms, guests, housekeeping, maintenance, restaurant POS, inventory, expenses, staff, audit, pricing, settings, subscription, and platform administration (including accessible `aria-label` close controls on platform modals). Added A4 folio print statement (`Print Statement` button + single DOM + `.print-only` masthead + `.no-print` action controls) to `FolioModal.tsx`. Upgraded `ReportsClient.tsx` charts to Recharts with JSDOM `ResizeObserver` guards, negative-value support, and data-table toggles.

### Verification performed in this environment

- `npx tsc --noEmit`: passed (0 errors).
- `npm run lint`: passed (0 errors; 1 pre-existing `react-hooks/exhaustive-deps` warning in `CreateReservationModal.tsx`).
- Vitest suites run sequentially (no remote DB):
  - `__tests__/frontend/`, `__tests__/dashboard/`, `__tests__/restaurant/`, `__tests__/housekeeping/`: 47 passed files (392 passed tests; 1 pre-existing skipped suite / 7 skipped tests), including new `__tests__/frontend/ui-luxury-primitives.test.tsx`.
  - `__tests__/reports/`, `__tests__/platform/`, `__tests__/subscriptions/`, `__tests__/recovery/`, `__tests__/onboarding/`, `__tests__/settings/`, `__tests__/staff/`, `__tests__/auth/`, `__tests__/expenses/`, `__tests__/inventory/`: 36 passed files (410 passed tests; 10 DB-backed `*-native-prisma` files skipped as configured without native PostgreSQL).
  - `__tests__/pricing/`, `__tests__/reservations/`, `__tests__/rooms/`, `__tests__/utilities/`, `__tests__/validation/`, `__tests__/tenant-isolation/`: 36 passed files (492 passed tests; 6 DB-backed suites skipped).
- `NODE_ENV=production npm run build`: passed cleanly across all 50 routes and API endpoints.
- Isolated headless Chromium check (offline `next start`, zero database connection) on `/login`, `/register`, and `/onboarding` at `1440x900`, `768x1024`, and `375x812`: verified `Plus Jakarta Sans` loaded, `rgb(250, 249, 246)` canvas, zero broken images, zero console/page errors, and zero horizontal overflow.

### Remaining checks

- Authenticated protected routes (`/dashboard/*`, `/platform`), interactive Recharts tooltips/SVGs with live data, and browser A4 print preview for `FolioModal` were not visually rendered against a seeded PostgreSQL instance in this sandbox; run `scripts/ui-visual-audit.mjs` in CI / disposable local PostgreSQL and verify print preview manually before merging.
