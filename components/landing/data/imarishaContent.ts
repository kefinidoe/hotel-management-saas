export interface NavLinkItem {
  label: string;
  href: string;
}

export const navLinks: NavLinkItem[] = [
  { label: 'Product', href: '#product' },
  { label: 'Features', href: '#features' },
  { label: 'Solutions', href: '#solutions' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
];

export interface FrictionPoint {
  id: string;
  title: string;
  problem: string;
  resolution: string;
}

export const operationalGaps: FrictionPoint[] = [
  {
    id: 'scattered-reservations',
    title: 'Guest rates mismatched at check-in',
    problem:
      'Spreadsheets and verbal rate notes allow inconsistent nightly prices and unapproved meal-plan surcharges at reception.',
    resolution:
      'Authoritative room-type tariffs plus modular adult & child meal-plan pricing.',
  },
  {
    id: 'unclear-readiness',
    title: 'Slow checkout-to-ready room handovers',
    problem:
      'Receptionists have to call floors to verify whether departed rooms are cleaned, inspected, or held for repairs.',
    resolution:
      'Departures queue automatically in Housekeeping (Needs Cleaning → Cleaning → Inspection → Ready).',
  },
  {
    id: 'isolated-dining',
    title: 'Missed dining charges at settlement',
    problem:
      'Paper restaurant dockets and separate kitchen logs get misplaced before guest checkout, creating uncollected balances.',
    resolution:
      'Restaurant POS settles directly (Pay Now) or posts straight to an open guest folio (Charge to Room).',
  },
  {
    id: 'fragmented-folios',
    title: 'Blurred folio debts vs guest credits',
    problem:
      'Combining prepayments with unpaid stays in flat ledgers obscures who still owes and who holds credit.',
    resolution:
      'Open & closed guest folios track Charges, Paid, Outstanding Balance, and Guest Credit separately.',
  },
  {
    id: 'delayed-maintenance',
    title: 'Unnoticed room repairs & kitchen wastage',
    problem:
      'Verbal repair requests and unlogged storeroom spoilage silently erode room availability and food margins.',
    resolution:
      '4-stage Maintenance board with Out-of-Order room holds alongside SKU stock, recipes, and wastage logs.',
  },
  {
    id: 'role-blindspots',
    title: 'Unscoped access across shifts',
    problem:
      'Shared logins expose financial reports and rate settings to every counter with zero action accountability.',
    resolution:
      '9 department-scoped roles (Owner, Manager, Receptionist, Housekeeper, Waiter, Technician, Accountant) + append-only audit trail.',
  },
];

export interface AudienceItem {
  id: string;
  title: string;
  summary: string;
  fit: string;
  previewLabel: string;
  previewMetricTitle: string;
  previewMetricValue: string;
  previewRows: Array<{ label: string; state: string }>;
}

export const audienceSegments: AudienceItem[] = [
  {
    id: 'independent',
    title: 'Independent hotels',
    summary:
      'Replace disconnected spreadsheets and shift binders with structured front desk, room-type pricing, and multi-folio workflows.',
    fit: 'Front Desk · Reservations · Folios',
    previewLabel: 'Front Desk Queue',
    previewMetricTitle: 'Arrivals & Departures',
    previewMetricValue: '6 in / 4 out',
    previewRows: [
      { label: 'Booking IL-2041 · Room 104', state: 'Arriving' },
      { label: 'Folio #1 · Suite 202', state: 'Open balance' },
    ],
  },
  {
    id: 'boutique',
    title: 'Boutique properties',
    summary:
      'Configure custom room categories, per-person meal-plan surcharges, and your property logo & currency inside one branded workspace.',
    fit: 'Room Types · Meal Pricing · Property Branding',
    previewLabel: 'Modular Rate Rules',
    previewMetricTitle: 'Configured Plans',
    previewMetricValue: 'RO · BB · HB · FB',
    previewRows: [
      { label: 'Garden Suite · Half Board', state: 'Adult + Child rates' },
      { label: 'Guest Stay #1042', state: 'Checked in' },
    ],
  },
  {
    id: 'resorts',
    title: 'Resorts',
    summary:
      'Keep room wings, restaurant POS (Pay Now & Charge to Room), recipe portions, stock reorder thresholds, and maintenance aligned.',
    fit: 'Restaurant POS · Inventory & Recipes · Maintenance',
    previewLabel: 'POS & Inventory Sync',
    previewMetricTitle: 'Kitchen & Stock',
    previewMetricValue: 'POS + Recipes',
    previewRows: [
      { label: 'Order POS-415 · Charge to Room 104', state: 'Folio posted' },
      { label: 'Stock SKU-108 · Low Stock Alert', state: 'Reorder level' },
    ],
  },
  {
    id: 'lodges',
    title: 'Lodges',
    summary:
      'Give owners and on-site managers clear visibility over occupancy, full-board packages, property expenses, and Excel/PDF/CSV reports.',
    fit: 'Occupancy · Expenses · Exportable Reports',
    previewLabel: 'Management Reports',
    previewMetricTitle: 'Sample Utilisation',
    previewMetricValue: '75% occupied',
    previewRows: [
      { label: 'Cottage Wing · Ready for Inspection', state: 'Housekeeping' },
      { label: 'Expense Ledger · Categorised', state: 'Excel & PDF' },
    ],
  },
  {
    id: 'guest-houses',
    title: 'Guest houses',
    summary:
      'Run reception, 4-stage room turnover, and recorded receipts cleanly—with every core module included from the 1–10 room tier.',
    fit: 'Check-in · Housekeeping · Recorded Payments',
    previewLabel: 'Turnover Kanban',
    previewMetricTitle: 'Post-Checkout Queue',
    previewMetricValue: '18 ready rooms',
    previewRows: [
      { label: 'Room 101 · Standard Single', state: 'Ready' },
      { label: 'Room 106 · Needs Cleaning', state: 'Auto-queued' },
    ],
  },
  {
    id: 'groups',
    title: 'Hospitality groups',
    summary:
      'Standardise hotel-scoped tenant isolation, 9 role permission groups, and append-only audit trails across structured property workspaces.',
    fit: '9 Staff Roles · Audit Trail · Multi-Tenant Scope',
    previewLabel: 'Access Governance',
    previewMetricTitle: 'Role Scopes',
    previewMetricValue: '9 staff roles',
    previewRows: [
      { label: 'Receptionist · Cashier · Waiter', state: 'Scoped access' },
      { label: 'Payment Recorded · Checkout Log', state: 'Audit trail' },
    ],
  },
];

export interface PlatformCluster {
  id: string;
  index: string;
  title: string;
  description: string;
  modules: string[];
  outcome: string;
}

export const platformClusters: PlatformCluster[] = [
  {
    id: 'front-desk-reservations',
    index: '01',
    title: 'Front desk and reservations',
    description:
      'Handle reservations, daily arrivals and departures, check-in/check-out, stay extensions, and room-readiness verification in one queue.',
    modules: ['Reservations', 'Front Desk', 'Check-in / Stay Extensions'],
    outcome: 'Reception teams see exact arrivals, departures, and approved nightly tariffs upfront.',
  },
  {
    id: 'rooms-guests',
    index: '02',
    title: 'Rooms, tariffs and guests',
    description:
      'Organise room numbers by room category, modular adult/child meal pricing, guest stay history, and property branding scoped to your hotel.',
    modules: ['Rooms & Room Types', 'Meal Pricing & Rates', 'Guests & Branding'],
    outcome: 'Consistent nightly rates and guest profiles paired with your hotel name, logo, timezone, and currency.',
  },
  {
    id: 'housekeeping-maintenance',
    index: '03',
    title: 'Housekeeping and maintenance',
    description:
      'Checked-out rooms queue automatically for 4-stage housekeeping turnover while maintenance tracks repair tickets, parts, costs, and Out-of-Order holds.',
    modules: ['Housekeeping (4-stage)', 'Maintenance Tickets', 'Out-of-Order Holds'],
    outcome: 'Front desk never assigns a dirty or out-of-order room—checkout, cleaning, and repairs stay in sync.',
  },
  {
    id: 'restaurant-inventory',
    index: '04',
    title: 'Restaurant POS and inventory',
    description:
      'Take dining orders with Pay Now or Charge to Room checkout backed by recipe portion tracking, supplier purchases, wastage, and stock movement logs.',
    modules: ['Restaurant POS', 'Inventory & Recipes', 'Purchases & Wastage'],
    outcome: 'Every plated order links cleanly to kitchen inventory deductions and guest stay folios.',
  },
  {
    id: 'folios-expenses',
    index: '05',
    title: 'Folios, payments and expenses',
    description:
      'Manage open and closed guest folios with recorded payments, explicit Outstanding Balance vs Guest Credit tracking, and operational hotel expenses.',
    modules: ['Open & Closed Folios', 'Recorded Payments', 'Property Expenses'],
    outcome: 'Accurate shift reconciliation with separate tracking for billed charges, receipts, balances, and expenses.',
  },
  {
    id: 'staff-reports',
    index: '06',
    title: 'Staff roles, audit and reports',
    description:
      'Invite staff into 9 department-scoped roles, inspect append-only audit logs, and export occupancy, POS, stock, and financial reports.',
    modules: ['9 Staff Roles', 'Append-Only Audit Trail', 'Excel, PDF & CSV Exports'],
    outcome: 'Management accountability across every shift without exposing sensitive ledgers to every counter.',
  },
];

export interface FeatureTab {
  id: string;
  label: string;
  title: string;
  summary: string;
  capabilities: string[];
  scopeNote: string;
  previewTitle: string;
  previewColumns: string[];
  previewRows: Array<{
    primary: string;
    secondary: string;
    status: string;
    tone: 'navy' | 'teal' | 'gold' | 'neutral';
    metric: string;
  }>;
}

export const featureTabs: FeatureTab[] = [
  {
    id: 'reservations',
    label: 'Reservations & Front Desk',
    title: 'Manage bookings, arrivals, stay extensions, and readiness checks',
    summary:
      'Keep reception teams aligned on expected arrivals, in-house stays, scheduled departures, and approved nightly room rates.',
    capabilities: [
      'Booking lifecycle tracking (Pending, Confirmed, Checked In, Checked Out)',
      'Front desk arrival, departure, and stay extension workflows',
      'Room-readiness validation before check-in so uncleaned rooms are caught',
      'Server-resolved room-type rates and meal-plan surcharges per booking',
    ],
    scopeNote:
      'Built for direct front-desk and hotel operations inside Imarisha Lodge; external OTA channel-manager integrations are not included unless separately configured.',
    previewTitle: 'Front Desk Queue · Illustrative product preview',
    previewColumns: ['Booking Ref', 'Room / Meal Plan', 'Workflow State', 'Stay Nights'],
    previewRows: [
      {
        primary: 'Booking IL-2041',
        secondary: 'Room 104 · Deluxe Twin (BB)',
        status: 'Arriving today · Ready',
        tone: 'teal',
        metric: '3 nights',
      },
      {
        primary: 'Booking IL-2038',
        secondary: 'Suite 202 · Garden Suite (HB)',
        status: 'Checked in · Folio Open',
        tone: 'navy',
        metric: '5 nights',
      },
      {
        primary: 'Booking IL-2034',
        secondary: 'Room 108 · Standard Double (RO)',
        status: 'Departure due today',
        tone: 'gold',
        metric: '2 nights',
      },
    ],
  },
  {
    id: 'housekeeping',
    label: 'Rooms & Housekeeping',
    title: 'Automatic post-checkout turnover across a 4-stage readiness board',
    summary:
      'When a guest checks out, Imarisha Lodge queues the room automatically so housekeeping and reception share live readiness visibility.',
    capabilities: [
      '4-stage housekeeping board: Needs Cleaning → In Progress → Ready for Inspection → Ready',
      'Room states covering Available, Occupied, Reserved, Dirty, Maintenance, and Out of Order',
      'Room inventory grouped cleanly by configured room types and base rates',
      'Decommissioned rooms excluded from active capacity while preserving stay history',
    ],
    scopeNote:
      'Housekeepers see only room and housekeeping workflows via role-based access control.',
    previewTitle: 'Housekeeping & Room Board · Illustrative product preview',
    previewColumns: ['Room', 'Category', 'Board Stage', 'Room Status'],
    previewRows: [
      {
        primary: 'Room 101',
        secondary: 'Standard Single',
        status: 'Ready for Inspection',
        tone: 'teal',
        metric: 'Dirty → Ready',
      },
      {
        primary: 'Room 106',
        secondary: 'Deluxe Double',
        status: 'Cleaning in Progress',
        tone: 'gold',
        metric: 'Auto-queued',
      },
      {
        primary: 'Suite 201',
        secondary: 'Executive Suite',
        status: 'Ready Rooms',
        tone: 'navy',
        metric: 'Available',
      },
    ],
  },
  {
    id: 'folios',
    label: 'Guest Folios & Payments',
    title: 'Maintain multi-folio guest records with strict balance accounting',
    summary:
      'Keep accommodation nights, restaurant room charges, recorded payments, and closed folio adjustments clear across every shift.',
    capabilities: [
      'Multiple folios per stay shown separately with Open and Closed states',
      'Recorded payment receipts and method tracking (cash, bank, mobile/card receipts)',
      'Separate visibility for Outstanding Balance (debt) and Guest Credit (unnetted)',
      'Audited closed-folio correction workflow for authorised managers',
    ],
    scopeNote:
      'Supports manual payment recording and reconciliation; automated third-party payment gateway payouts or automated refunds are not claimed.',
    previewTitle: 'Guest Folio #1 · IL-2038 · Illustrative product preview',
    previewColumns: ['Entry', 'Category', 'Folio State', 'Sample Amount'],
    previewRows: [
      {
        primary: 'Accommodation · 2 Nights',
        secondary: 'Suite 202 · Half Board',
        status: 'Posted to Folio #1',
        tone: 'navy',
        metric: 'KSh 28,000',
      },
      {
        primary: 'Restaurant POS-412',
        secondary: 'Charge to Room · Dinner',
        status: 'Posted to Folio #1',
        tone: 'teal',
        metric: 'KSh 4,650',
      },
      {
        primary: 'Recorded Payment #819',
        secondary: 'Front desk receipt',
        status: 'Recorded · Open balance',
        tone: 'neutral',
        metric: '-KSh 15,000',
      },
    ],
  },
  {
    id: 'restaurant',
    label: 'Restaurant POS & Inventory',
    title: 'Connect dining orders with recipes, purchases, wastage, and stock alerts',
    summary:
      'Run food and beverage orders with Pay Now or Charge to Room settlement while keeping storeroom stock levels and recipes synchronized.',
    capabilities: [
      'Dual POS settlement: Pay Now (direct receipt) or Charge to Room (active open folio)',
      'Recipe definitions linking menu items to stock deductions and available portions',
      '5-tab inventory workspace: Stock Overview, Recipes, Purchases, Wastage, Stock Movements',
      'Automated stock status thresholds: In Stock, Low Stock, Critical, and Out of Stock',
    ],
    scopeNote:
      'Designed inside Imarisha Lodge with idempotent POS checkout handling so dining and stock teams stay in sync.',
    previewTitle: 'Restaurant POS & Stock · Illustrative product preview',
    previewColumns: ['Order / SKU', 'Channel / Area', 'Status', 'Portions / Total'],
    previewRows: [
      {
        primary: 'Order POS-418',
        secondary: 'Table 04 · Pay Now',
        status: 'Settled directly',
        tone: 'teal',
        metric: 'KSh 3,450',
      },
      {
        primary: 'Order POS-415',
        secondary: 'Room 104 · Charge to Room',
        status: 'Posted to folio',
        tone: 'navy',
        metric: 'KSh 2,400',
      },
      {
        primary: 'SKU-108 · Cooking Oil (5L)',
        secondary: 'Kitchen Storeroom',
        status: 'Low Stock alert',
        tone: 'gold',
        metric: '4 units left',
      },
    ],
  },
  {
    id: 'maintenance',
    label: 'Maintenance & Holds',
    title: 'Track 4-stage repair tickets, parts wait states, and Out-of-Order holds',
    summary:
      'Log room or facility repair tickets, assign technicians, track repair costs, and protect room availability while work is underway.',
    capabilities: [
      '4-stage ticket workflow: Open → In Progress → Waiting Parts → Completed',
      'Assign tickets to Technician staff and record repair descriptions and costs',
      'Place affected rooms in Maintenance or Out-of-Order holds automatically',
      'Room-by-room repair history preserved for property managers',
    ],
    scopeNote:
      'Technicians access Maintenance and Rooms modules directly via role-scoped permissions.',
    previewTitle: 'Maintenance Board · Illustrative product preview',
    previewColumns: ['Ticket', 'Room / Location', 'Stage', 'Logged'],
    previewRows: [
      {
        primary: 'MNT-109 · AC compressor check',
        secondary: 'Room 112 (Maintenance hold)',
        status: 'In Progress',
        tone: 'navy',
        metric: 'Today 09:15',
      },
      {
        primary: 'MNT-107 · Mixer valve replacement',
        secondary: 'Suite 204',
        status: 'Waiting Parts',
        tone: 'gold',
        metric: 'Yesterday',
      },
      {
        primary: 'MNT-104 · Corridor lighting',
        secondary: 'Lobby Wing',
        status: 'Completed',
        tone: 'teal',
        metric: 'Closed',
      },
    ],
  },
  {
    id: 'staff',
    label: '9 Staff Roles & Audit Trail',
    title: 'Scope permissions across 9 hotel roles with an append-only audit trail',
    summary:
      'Invite staff cleanly by role so reception, waiters, housekeepers, technicians, accountants, and managers each see only what they need.',
    capabilities: [
      '9 structured hotel roles: Hotel Owner, Hotel Admin, Manager, Receptionist, Accountant, Housekeeper, Waiter, Cashier, Technician',
      'Hotel-scoped multi-tenant isolation across workspaces and sessions',
      'Append-only Audit Trail recording payments, checkouts with balance, settings, and staff changes',
      'Staff email invitation workflow managed by authorised admins',
    ],
    scopeNote:
      'Authentication, session isolation, and role authorization run server-side inside the Imarisha Lodge application.',
    previewTitle: 'Audit Trail & Role Scopes · Illustrative product preview',
    previewColumns: ['Role / Event', 'Scoped Modules', 'Accountability', 'State'],
    previewRows: [
      {
        primary: 'Receptionist · Cashier',
        secondary: 'Front Desk · Reservations · Folios',
        status: 'Payment recorded',
        tone: 'navy',
        metric: 'Logged',
      },
      {
        primary: 'Housekeeper · Technician',
        secondary: 'Housekeeping · Maintenance · Rooms',
        status: 'Status transition',
        tone: 'teal',
        metric: 'Logged',
      },
      {
        primary: 'Accountant · Manager',
        secondary: 'Reports · Expenses · Audit Trail',
        status: 'Export & review',
        tone: 'neutral',
        metric: 'Audit scoped',
      },
    ],
  },
  {
    id: 'reports',
    label: 'Reports & Expenses',
    title: 'Review occupancy, revenue, stock valuation, and expenses in one view',
    summary:
      'Inspect property-wide billed vs collected totals, restaurant sales by channel, inventory usage/wastage costs, and export Excel, PDF, or CSV reports.',
    capabilities: [
      'Date-range operational reporting in your hotel’s configured timezone',
      'Billed charges vs collected receipts separated cleanly by payment method',
      'Restaurant sales breakdown split across Pay Now vs Charge to Room',
      'Inventory stock value, usage cost, wastage cost, and Excel/PDF/CSV exports',
    ],
    scopeNote:
      'All reports scope strictly to your active hotel tenant and respect financial role permissions.',
    previewTitle: 'Operational & Financial Reports · Illustrative product preview',
    previewColumns: ['Report Summary', 'Scope / Channel', 'Basis', 'Sample Figure'],
    previewRows: [
      {
        primary: 'Stay Occupancy & Billed',
        secondary: 'Standard · Deluxe · Suites',
        status: 'Stay overlap',
        tone: 'navy',
        metric: '75% avg',
      },
      {
        primary: 'Restaurant Sales Mix',
        secondary: 'Pay Now vs Room Charge',
        status: 'Recorded sales',
        tone: 'teal',
        metric: '64% / 24%',
      },
      {
        primary: 'Stock Valuation & Wastage',
        secondary: 'Inventory ledger',
        status: 'Excel · PDF · CSV',
        tone: 'neutral',
        metric: 'Sample ledger',
      },
    ],
  },
  {
    id: 'pricing-meals',
    label: 'Pricing, Meal Plans & Branding',
    title: 'Configure room-type rates, seasonal rules, meal surcharges, and branding',
    summary:
      'Tailor Imarisha Lodge to your property’s exact room categories, seasonal or extra-bed rules, adult/child meal pricing, operational currency, timezone, and logo.',
    capabilities: [
      'Base room-type tariffs paired with seasonal, extra-bed, and modular rate rules',
      'Per-night adult and child surcharges across Room Only, BB, HB, and FB plans',
      'Property Branding settings: hotel name, custom logo, email, phone, and address',
      'Operational currency & timezone configured during onboarding and editable in settings',
    ],
    scopeNote:
      'All rate rules and branding settings live inside your hotel-scoped administration console.',
    previewTitle: 'Modular Room & Meal Pricing · Illustrative product preview',
    previewColumns: ['Room Category', 'Meal Plan Option', 'Surcharge Model', 'Sample Rate'],
    previewRows: [
      {
        primary: 'Standard Double',
        secondary: 'Bed & Breakfast (BB)',
        status: 'Modular rule active',
        tone: 'teal',
        metric: 'KSh 8,500',
      },
      {
        primary: 'Deluxe Twin',
        secondary: 'Half Board (HB)',
        status: 'Adult + child rate',
        tone: 'navy',
        metric: 'KSh 12,400',
      },
      {
        primary: 'Garden Suite',
        secondary: 'Full Board (FB)',
        status: 'Adult + child rate',
        tone: 'neutral',
        metric: 'KSh 18,900',
      },
    ],
  },
];

export interface WorkflowStep {
  step: string;
  title: string;
  description: string;
  detail: string;
}

export const workflowSteps: WorkflowStep[] = [
  {
    step: '01',
    title: 'Register & onboard your hotel',
    description:
      'Create your account and complete property onboarding—setting your hotel name, unique workspace slug, operational currency, and timezone.',
    detail: 'Establishes an isolated, hotel-scoped workspace with your 30-day free trial.',
  },
  {
    step: '02',
    title: 'Configure rooms, meal rates & staff',
    description:
      'Add your room categories, room numbers, modular meal-plan surcharges, custom logo branding, and invite staff across 9 role scopes.',
    detail: 'Reception, housekeeping, dining, maintenance, and accounting each receive scoped access.',
  },
  {
    step: '03',
    title: 'Run connected daily shifts',
    description:
      'Manage arrivals, check-ins, open folios, Pay Now or Room Charge POS orders, 4-stage housekeeping turnover, and maintenance tickets.',
    detail: 'Departures queue rooms for cleaning automatically while POS postings update folios.',
  },
  {
    step: '04',
    title: 'Audit, export & manage growth',
    description:
      'Review recorded payments, Outstanding Balance vs Guest Credit, stock wastage, append-only audit logs, and Excel/PDF/CSV reports.',
    detail: 'Upgrade or adjust your room band cleanly inside the subscription console as you expand.',
  },
];

export interface DepartmentLink {
  id: string;
  from: string;
  to: string;
  relationship: string;
  explanation: string;
}

export const departmentLinks: DepartmentLink[] = [
  {
    id: 'res-room',
    from: 'Reservations & Tariffs',
    to: 'Approved nightly rate & room check',
    relationship: 'Room-type + meal-plan resolution',
    explanation:
      'Booking rates resolve cleanly from configured room types and modular adult/child meal surcharges—never unapproved guest-side guesses.',
  },
  {
    id: 'checkin-stay',
    from: 'Front desk check-in',
    to: 'Active guest stay & open folio',
    relationship: 'Room readiness + folio creation',
    explanation:
      'Check-in validates room readiness first, activates the stay, and anchors accommodation nights, extensions, and recorded receipts to separate guest folios.',
  },
  {
    id: 'checkout-hk',
    from: 'Guest checkout',
    to: '4-stage Housekeeping Kanban',
    relationship: 'Automatic Needs Cleaning trigger',
    explanation:
      'Checking a guest out automatically queues the room in Needs Cleaning so housekeepers move it through Cleaning, Inspection, and Ready.',
  },
  {
    id: 'pos-folio',
    from: 'Restaurant POS & Recipes',
    to: 'Guest Folios & Stock Ledger',
    relationship: 'Charge to Room + portion deduction',
    explanation:
      'POS orders settle via Pay Now or Charge to Room onto an open folio while recipe rules reflect real storeroom stock movements.',
  },
  {
    id: 'maint-avail',
    from: 'Maintenance Tickets',
    to: 'Out-of-Order Room Holds',
    relationship: '4-stage repair tracking',
    explanation:
      'Tickets progress from Open to In Progress, Waiting Parts, and Completed while placing affected rooms on hold so reception never double-assigns them.',
  },
  {
    id: 'roles-access',
    from: '9 Staff Roles',
    to: 'Append-only Audit Trail',
    relationship: 'Department permissions & logging',
    explanation:
      'Every role sees only its required modules while sensitive actions—payments, checkouts with balance, settings, and staff changes—are logged.',
  },
];

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export const faqItems: FaqItem[] = [
  {
    id: 'what-is-imarisha-lodge',
    question: 'What is Imarisha Lodge?',
    answer:
      'Imarisha Lodge is a multi-tenant hotel management SaaS workspace built to help hospitality teams coordinate daily operations—including Front Desk, Reservations, Rooms & Room Types, Guests, 4-stage Housekeeping, 4-stage Maintenance, Restaurant POS, 5-tab Inventory, Expenses, Reports, Staff Permissions, Pricing & Meal Plans, Property Branding, and Audit Trail—from one system.',
  },
  {
    id: 'who-is-it-for',
    question: 'Who is it designed for?',
    answer:
      'Imarisha Lodge serves independent hotels, boutique properties, resorts, lodges, guest houses, and hospitality groups across Kenya, East Africa, wider African markets, and international hospitality businesses.',
  },
  {
    id: 'modules-included',
    question: 'Are Restaurant POS, Inventory, and Reports included on smaller plans?',
    answer:
      'Yes. All 8 core operational modules—Reservations, Guest Folios, Housekeeping, Restaurant POS, Inventory & Recipes, Expenses, Maintenance, and Reports—are included across every room band, including the 1–10 rooms tier.',
  },
  {
    id: 'staff-roles',
    question: 'How do staff roles and access control work?',
    answer:
      'Imarisha Lodge enforces hotel-scoped access across 9 dedicated staff roles: Hotel Owner, Hotel Admin, Manager, Receptionist, Accountant, Housekeeper, Waiter, Cashier, and Technician. Each team member accesses only the modules relevant to their work, and key operational actions are recorded in the append-only Audit Trail.',
  },
  {
    id: 'pricing-model',
    question: 'How is pricing determined and what currencies are supported?',
    answer:
      'Subscriptions scale by active billable room count across 6 bands—from 1–10 rooms (KSh 3,500 / $28 per month) up to 101–200 rooms (KSh 28,000 / $224 per month), plus Custom Quotes for 201+ rooms. Annual billing provides 2 months free (10 months billed per year). Your hotel can record daily operations in your local currency while subscriptions are billed in KES or USD. Displayed rates are baseline schedules pending final commercial approval and tax confirmation.',
  },
  {
    id: 'request-demo',
    question: 'How do I start the 30-day free trial or request a walkthrough?',
    answer:
      'Every room band starts with a 30-day free trial. Clicking Start Free Trial takes your property directly to account registration and guided hotel onboarding (name, workspace slug, currency, and timezone). You can also use the demonstration request form above to book a guided team walkthrough.',
  },
];
