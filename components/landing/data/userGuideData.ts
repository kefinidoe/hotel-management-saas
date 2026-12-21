export type GuideRoleId =
  | "owner"
  | "receptionist"
  | "housekeeper"
  | "waiter"
  | "accountant"
  | "technician";

export interface GuideQuickStartStep {
  step: string;
  title: string;
  summary: string;
  whereToGo: string;
}

export interface GuideRolePlaybook {
  id: GuideRoleId;
  label: string;
  tagline: string;
  focusAreas: string[];
  dailyChecklist: string[];
  tip: string;
}

export interface GuideStep {
  title: string;
  detail: string;
}

export interface GuideCallout {
  kind: "tip" | "important" | "safety";
  title: string;
  body: string;
}

export interface GuideSection {
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  audience: string;
  whereToGo: string;
  steps: GuideStep[];
  callout?: GuideCallout;
  subItems?: { label: string; description: string }[];
}

export interface GuideFaq {
  id: string;
  question: string;
  answer: string;
  sectionId: string;
}

export const guideQuickStartSteps: GuideQuickStartStep[] = [
  {
    step: "01",
    title: "Set up rooms & room types",
    summary:
      "Create room categories (Single, Deluxe, Suite) and assign real room numbers so staff never guess which room is which.",
    whereToGo: "Dashboard -> Rooms",
  },
  {
    step: "02",
    title: "Configure Pricing & Rates",
    summary:
      "Pick only the rules your property uses: occupancy rates, meal plans, seasonal/weekend adjustments, extra beds, children, and taxes.",
    whereToGo: "Administration -> Pricing & Rates",
  },
  {
    step: "03",
    title: "Invite staff with exact roles",
    summary:
      "Give every team member their own login scoped to their department so financial reports and rate settings stay protected.",
    whereToGo: "Administration -> Staff",
  },
  {
    step: "04",
    title: "Manage stays & walk-ins",
    summary:
      "Check arrivals in, book walk-ins with visible room types, post restaurant charges to rooms, and move departed rooms to cleaning automatically.",
    whereToGo: "Operations -> Front Desk",
  },
  {
    step: "05",
    title: "Settle folios & review reports",
    summary:
      "Record payments accurately, keep guest balances separate from credits, and close out shifts with clear revenue and audit visibility.",
    whereToGo: "Finance -> Folios & Reports",
  },
];

export const guideRolePlaybooks: GuideRolePlaybook[] = [
  {
    id: "owner",
    label: "Owner / Admin",
    tagline: "Full visibility across rates, staff permissions, billing, and property performance.",
    focusAreas: ["Pricing & Rates", "Staff & Roles", "Reports", "Audit Trail", "Branding"],
    dailyChecklist: [
      "Review Today's Arrivals, Departures, and Occupancy on the Dashboard.",
      "Check open guest balances and any reservations flagged for pricing review after date changes.",
      "Approve rate changes, staff role updates, or payment reversals with a clear written reason.",
      "Spot-check Revenue, Expense, and Kitchen Wastage reports at shift end.",
    ],
    tip: "Avoid sharing one owner login across the reception desk. Individual logins make every action traceable in the append-only Audit Log.",
  },
  {
    id: "receptionist",
    label: "Receptionist",
    tagline: "Run fast check-ins, walk-ins, room assignments, extensions, and guest checkouts.",
    focusAreas: ["Front Desk", "Walk-In Modal", "Guest Folios", "Payments"],
    dailyChecklist: [
      "Open Front Desk to inspect arriving guests, in-house stays, and scheduled departures.",
      "Use Walk-in for same-day guests; verify room type, occupancy, meal plan, and guest count before confirming.",
      "Collect deposits or full settlement on the guest folio and confirm Balance reaches zero before checkout.",
      "After checkout, verify the room moves automatically into Housekeeping's cleaning queue.",
    ],
    tip: "Every room card on Walk-in shows both the room number and room type name (for example, Room 10 — Deluxe) so you never have to guess.",
  },
  {
    id: "housekeeper",
    label: "Housekeeper",
    tagline: "Turn departed rooms around quickly from dirty to inspected and ready for sale.",
    focusAreas: ["Housekeeping Board", "Room Readiness", "Maintenance Handoff"],
    dailyChecklist: [
      "Check rooms entering Needs Cleaning automatically after guest checkouts.",
      "Move rooms to Cleaning as work begins so reception knows they are in progress.",
      "Advance completed rooms through Inspection and Ready so Front Desk can sell them immediately.",
      "Report any broken fixtures directly to Maintenance instead of leaving verbal notes.",
    ],
    tip: "Never mark a room Ready before inspection if it still needs repair — open a Maintenance ticket so it can be held Out of Order cleanly.",
  },
  {
    id: "waiter",
    label: "Waiter / POS",
    tagline: "Take dining orders quickly without losing uncollected restaurant bills at checkout.",
    focusAreas: ["Restaurant POS", "Menu Items", "Charge to Room", "Pay Now"],
    dailyChecklist: [
      "Select the menu category and items to build each guest order.",
      "Choose Pay Now for walk-in diners settling directly at the counter.",
      "Choose Charge to Room for in-house guests so the dining bill posts directly to their open folio.",
      "Double-check the guest room before confirming Charge to Room so charges never land on the wrong stay.",
    ],
    tip: "Charges posted to a guest folio appear immediately at Front Desk, eliminating missing paper dockets when guests check out.",
  },
  {
    id: "accountant",
    label: "Accountant",
    tagline: "Reconcile folios, monitor taxes and expenses, and verify immutable payment records.",
    focusAreas: ["Folios & Payments", "Expenses", "Reversals", "Financial Reports"],
    dailyChecklist: [
      "Track Charges, Amount Paid, Outstanding Balance, and Guest Credit separately on open folios.",
      "Verify M-Pesa/card/cash payment references against daily bank or till statements.",
      "Record corrections through formal audited reversals or closed-folio adjustments instead of editing history.",
      "Reconcile operating expenses and purchasing bills before closing the month.",
    ],
    tip: "Completed payments and closed folios are protected against silent edits or deletion — every correction stays permanently auditable.",
  },
  {
    id: "technician",
    label: "Technician",
    tagline: "Resolve room repairs fast while protecting Front Desk from double-booking faulty rooms.",
    focusAreas: ["Maintenance Board", "Out-of-Order Holds", "Repair Tracking"],
    dailyChecklist: [
      "Review new repair tickets by priority and affected room number.",
      "Ensure rooms with safety or comfort issues are placed Out of Order until repaired.",
      "Update ticket progress across each stage so managers and reception see live status.",
      "Close the ticket once verified so the room can return to Housekeeping and back to Available.",
    ],
    tip: "Out-of-Order holds prevent reception from accidentally checking a guest into a room undergoing repairs.",
  },
];

export const pricingOrderSteps: { step: string; label: string; note: string }[] = [
  { step: "1", label: "Nights & capacity check", note: "Validates check-in/out dates and guest limits for the room occupancy." },
  { step: "2", label: "Base nightly rate", note: "Uses room type x occupancy rate, or legacy base rate when occupancy mode is off." },
  { step: "3", label: "Seasonal & weekend rules", note: "Applied in priority order; % and fixed stack, SET_RATE replaces that night." },
  { step: "4", label: "Meal plan charge", note: "Calculated per person per night, per night, or per stay." },
  { step: "5", label: "Child pricing", note: "Applies configured age-band rules when enabled." },
  { step: "6", label: "Extra beds", note: "Checks room-type rule first, falling back to hotel-wide rule." },
  { step: "7", label: "Discount", note: "Fixed and/or percentage discount, capped so subtotal never goes negative." },
  { step: "8", label: "Taxes & service charges", note: "Inclusive taxes break out of total; exclusive taxes add on top." },
];

export const guideSections: GuideSection[] = [
  {
    id: "getting-started",
    eyebrow: "Section 01",
    title: "Getting started & workspace access",
    summary:
      "Imarisha Lodge System isolates every hotel into its own workspace with role-based logins so staff only see the tools their job requires.",
    audience: "Owner, Admin, All Staff",
    whereToGo: "Sign In -> Workspace -> Administration -> Staff",
    steps: [
      {
        title: "Sign in to your property workspace",
        detail:
          "Use the Sign In button on the homepage with your work email and password. If you manage multiple hotels, select the property you want to work on first.",
      },
      {
        title: "Create one account per team member",
        detail:
          "Open Administration -> Staff to assign each person a department role: Owner, Admin, Manager, Receptionist, Accountant, Housekeeper, Waiter, Cashier, or Technician.",
      },
      {
        title: "Add your hotel branding",
        detail:
          "Upload your hotel logo, contact details, currency, and timezone in Settings so receipts, folios, and dashboards reflect your property cleanly.",
      },
    ],
    callout: {
      kind: "safety",
      title: "Keep logins personal",
      body: "Never share an Owner or Manager login at reception. Every reservation change, payment reversal, and rate update records the exact signed-in user in the Audit Log.",
    },
  },
  {
    id: "rooms",
    eyebrow: "Section 02",
    title: "Rooms, room types & live statuses",
    summary:
      "Room types define what you sell (Single, Deluxe, Family Suite). Rooms are the physical doors reception assigns to guests.",
    audience: "Owner, Admin, Manager",
    whereToGo: "Dashboard -> Rooms",
    steps: [
      {
        title: "Create Room Types first",
        detail:
          "Set clear names like Standard Single, Deluxe Queen, or Executive Suite. These names appear on Walk-in room cards right beneath each room number.",
      },
      {
        title: "Add each physical room",
        detail:
          "Link every room number (for example, 101, 102, 201) to its Room Type so availability, pricing, and housekeeping handoffs stay accurate.",
      },
      {
        title: "Monitor live room readiness",
        detail:
          "Rooms move cleanly between Available, Occupied, Needs Cleaning, Being Cleaned, and Out of Order so reception always knows what can be sold right now.",
      },
    ],
    callout: {
      kind: "tip",
      title: "Clear naming saves check-in errors",
      body: "Short, recognizable room type names (Single, Twin, Deluxe, Suite) make the Walk-in room picker quick to scan during busy arrivals.",
    },
  },
  {
    id: "pricing",
    eyebrow: "Section 03",
    title: "Pricing & Rates — flexible for any hotel",
    summary:
      "One modular pricing engine serves simple guesthouses, city business hotels, and full-service resorts. Turn on only the tabs your property needs.",
    audience: "Owner, Admin, Manager",
    whereToGo: "Administration -> Pricing & Rates",
    subItems: [
      { label: "Room rates", description: "Nightly price for each Room Type x Occupancy combination." },
      { label: "Occupancy options", description: "Define Single, Double, Triple, or Family capacity limits." },
      { label: "Meal plans", description: "BB, HB, or FB billed per person/night, per night, or per stay." },
      { label: "Seasonal & weekend", description: "Date-range and weekday adjustments (%, fixed, or override rate)." },
      { label: "Dynamic pricing", description: "Custom override layer that can replace the base model when enabled." },
      { label: "Extra beds & children", description: "Max extra beds per room plus child age-band rates." },
      { label: "Taxes & service", description: "VAT, levies, or service charges — tax-inclusive or added on top." },
      { label: "Settings", description: "Master switches turning each pricing module on or off per hotel." },
    ],
    steps: [
      {
        title: "Start simple in Settings",
        detail:
          "Enable only the modules your hotel charges for (for example, Occupancy rates + Meal plans + Taxes). Leave unused rules switched off to keep reception screens uncluttered.",
      },
      {
        title: "Configure rates on each active tab",
        detail:
          "Fill in Room rates for each occupancy option, then add Meal plans, Seasonal/Weekend rules, Extra beds, Child age bands, and Taxes as needed.",
      },
      {
        title: "Prices freeze automatically when booked",
        detail:
          "When a reservation is created, version 1 of its full breakdown is saved permanently. Updating your hotel's rates next month never changes existing guest bookings.",
      },
    ],
    callout: {
      kind: "important",
      title: "Want BOTH Occupancy and Meal plans at walk-in?",
      body: "Use the Meal plans tab inside Administration -> Pricing & Rates and keep the separate legacy Meal Pricing toggle turned off. Activating the legacy modular Meal Pricing mode replaces Occupancy tiers by design.",
    },
  },
  {
    id: "front-desk",
    eyebrow: "Section 04",
    title: "Reservations, walk-ins, reschedules & extensions",
    summary:
      "All quotes and totals are computed on the server — receptionists focus on welcoming guests accurately instead of doing manual math.",
    audience: "Receptionist, Manager",
    whereToGo: "Operations -> Front Desk",
    steps: [
      {
        title: "Book a walk-in or arrival",
        detail:
          "Select an available room card (showing both Room Number and Room Type), pick occupancy and meal plan if enabled, verify adult/child count, and review the live price breakdown before confirming.",
      },
      {
        title: "Apply approved discounts carefully",
        detail:
          "Discounts are validated on the server and capped so a stay total can never become negative. All pricing lines appear clearly on the breakdown.",
      },
      {
        title: "Handle date changes & stay extensions safely",
        detail:
          "Moving dates keeps the frozen booking price and flags the stay for review instead of silently changing the guest's agreed total. Extending a stay records the added nights cleanly on an extension record.",
      },
      {
        title: "Reprice unpaid bookings (Management only)",
        detail:
          "If a booking has zero folio charges and zero payments, management can reprice it from the Front Desk arrival card with a required written reason. Once charged or paid, repricing is locked.",
      },
    ],
    callout: {
      kind: "tip",
      title: "Check-out hands off automatically",
      body: "Completing checkout closes the guest stay and queues the room straight into Housekeeping so nothing waits on a phone call.",
    },
  },
  {
    id: "folios",
    eyebrow: "Section 05",
    title: "Guest folios, payments & reversals",
    summary:
      "Open and closed folios track Charges, Amount Paid, Outstanding Balance, and Guest Credit separately so accounts stay crystal clear.",
    audience: "Receptionist, Cashier, Accountant, Manager",
    whereToGo: "Finance -> Folios",
    steps: [
      {
        title: "Review folio lines before taking payment",
        detail:
          "Room nights, meal plans, extra beds, taxes, and any Charge to Room restaurant orders appear on one unified folio.",
      },
      {
        title: "Record payments with clear references",
        detail:
          "Select the payment method (Cash, M-Pesa, Card, Bank Transfer) and include the transaction reference code so reconciliation is effortless.",
      },
      {
        title: "Correct mistakes through reversals, never edits",
        detail:
          "Completed payments and closed folios are immutable to prevent silent tampering. If a payment was recorded incorrectly, use an audited reversal with a written reason.",
      },
    ],
    callout: {
      kind: "safety",
      title: "Why closed folios are locked",
      body: "Database-level protections guarantee that historical financial totals cannot be altered or deleted quietly — protecting both the hotel owner and the cashier during audits.",
    },
  },
  {
    id: "housekeeping-maintenance",
    eyebrow: "Section 06",
    title: "Housekeeping & Maintenance boards",
    summary:
      "Keep room turnover and repair holds visible in real time without radios, sticky notes, or missed handovers.",
    audience: "Housekeeper, Technician, Manager, Receptionist",
    whereToGo: "Operations -> Housekeeping / Maintenance",
    steps: [
      {
        title: "Housekeeping 4-stage flow",
        detail:
          "Departed rooms automatically enter Needs Cleaning -> Cleaning -> Inspection -> Ready. Once Ready, Front Desk can immediately check in the next guest.",
      },
      {
        title: "Maintenance 4-stage board",
        detail:
          "Log plumbing, electrical, or AC issues as repair tickets and set faulty rooms Out of Order so reception cannot accidentally assign them.",
      },
      {
        title: "Return repaired rooms safely",
        detail:
          "When maintenance finishes, close the ticket and route the room through Housekeeping if cleaning is required before reopening it for sale.",
      },
    ],
  },
  {
    id: "pos-inventory",
    eyebrow: "Section 07",
    title: "Restaurant POS, kitchen recipes & inventory",
    summary:
      "Connect dining orders directly to guest folios and track storeroom stock, purchasing, and wastage in the same workspace.",
    audience: "Waiter, Cashier, Storekeeper, Manager",
    whereToGo: "Dining -> POS & Operations -> Inventory",
    steps: [
      {
        title: "Take dining orders (Pay Now or Charge to Room)",
        detail:
          "For walk-in diners, collect immediately with Pay Now. For staying guests, choose Charge to Room to post the order directly onto their open folio.",
      },
      {
        title: "Link menu items to recipes",
        detail:
          "Map ingredients to menu items so kitchen usage and inventory counts reflect real service.",
      },
      {
        title: "Log purchases, stock moves & wastage",
        detail:
          "Record incoming stock, internal transfers, and spoilage with accountable staff members so food-cost leaks surface early.",
      },
    ],
  },
  {
    id: "reports-audit",
    eyebrow: "Section 08",
    title: "Reports, audit trail & daily close checklist",
    summary:
      "Owners and managers can review operations quickly without chasing spreadsheets across departments.",
    audience: "Owner, Admin, Manager, Accountant",
    whereToGo: "Finance -> Reports & Administration -> Audit Log",
    steps: [
      {
        title: "Verify daily revenue & occupancy",
        detail:
          "Compare rooms sold, collected payments (split by method), open folio balances, and restaurant totals at the end of every shift.",
      },
      {
        title: "Check expenses & wastage",
        detail:
          "Review approved expenses and recorded kitchen wastage alongside sales so profit margins stay visible.",
      },
      {
        title: "Review the append-only Audit Log",
        detail:
          "Every sensitive event — logins, repricings, payment reversals, role edits, and logo uploads — is recorded permanently and cannot be edited or deleted.",
      },
    ],
  },
];

export const guideFaqs: GuideFaq[] = [
  {
    id: "occupancy-missing",
    question: "Why did Occupancy disappear on the Walk-in screen when I activated Meal Pricing?",
    answer:
      "The standalone legacy Meal Pricing mode replaces Occupancy tiers by design. To use BOTH Occupancy and Meal plans together, turn off that legacy Meal Pricing mode and configure your Meal plans tab inside Administration -> Pricing & Rates.",
    sectionId: "pricing",
  },
  {
    id: "room-type-walkin",
    question: "How do receptionists know whether Room 10 is Single or Deluxe on Walk-in?",
    answer:
      "Each room card in the Walk-in picker displays the room type name right below the room number (for example, Room 10 — Deluxe), using the exact name configured under Rooms -> Room Types.",
    sectionId: "rooms",
  },
  {
    id: "cannot-reprice",
    question: "Why can't I reprice an existing reservation?",
    answer:
      "For financial safety, a booking can only be repriced by management before any folio charge or payment is recorded. Multi-room bookings also cannot be repriced in one step so the system never silently reprices only one room.",
    sectionId: "front-desk",
  },
  {
    id: "closed-folio-locked",
    question: "Why won't the system let me edit or delete a completed payment or closed folio?",
    answer:
      "Completed payments and closed folios are protected by database-level immutability rules to stop silent tampering. Use an audited payment reversal or closed-folio adjustment with a written reason instead.",
    sectionId: "folios",
  },
  {
    id: "room-not-available",
    question: "Why isn't a checked-out room showing as Available yet?",
    answer:
      "After checkout, rooms move automatically to Needs Cleaning in Housekeeping. Once staff advance it through Cleaning and Inspection to Ready, it appears Available at Front Desk again.",
    sectionId: "housekeeping-maintenance",
  },
  {
    id: "different-hotel-types",
    question: "Can a small guesthouse and a large resort both use the same Pricing & Rates page?",
    answer:
      "Yes. Small properties can leave most toggles switched off and use simple room rates, while larger resorts can turn on Occupancy options, Meal plans, Seasonal/Weekend rules, Extra beds, Child age bands, and Taxes independently.",
    sectionId: "pricing",
  },
  {
    id: "video-walkthrough",
    question: "Is there a video walkthrough or live demo available?",
    answer:
      "This interactive guide is kept fast and searchable so staff on any connection can check answers immediately — and you can print it as a PDF cheat sheet. If you prefer a guided walkthrough, request a live demo from our homepage.",
    sectionId: "getting-started",
  },
];
