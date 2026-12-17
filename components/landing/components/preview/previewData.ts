export type SaaSRouteId =
  | 'dashboard'
  | 'front-desk'
  | 'reservations'
  | 'rooms'
  | 'guests'
  | 'housekeeping'
  | 'maintenance'
  | 'restaurant'
  | 'inventory'
  | 'expenses'
  | 'reports'
  | 'staff'
  | 'pricing'
  | 'audit';

export type RoomStatus = 'READY' | 'OCCUPIED' | 'CLEANING' | 'DIRTY';
export type HousekeepingStage =
  | 'NEEDS_CLEANING'
  | 'IN_PROGRESS'
  | 'READY_FOR_INSPECTION'
  | 'READY';

export interface RoomRecord {
  number: string;
  category: 'Deluxe' | 'Standard' | 'Twin' | 'Suite';
  floor: string;
  status: RoomStatus;
  rate: number;
}

export interface ReservationItem {
  code: string;
  guest: string;
  phone: string;
  room: string;
  category: string;
  mealPlan: string;
  status: 'ARRIVING' | 'CHECKED_IN' | 'CONFIRMED' | 'CHECKOUT_DUE' | 'CHECKED_OUT';
  folioBalance: number;
  charges: number;
  paid: number;
  startDayIdx: number; // 0 = Mon 14 .. 6 = Sun 20
  spanDays: number;
}

export interface HousekeepingTask {
  id: string;
  room: string;
  category: string;
  stage: HousekeepingStage;
  assignee: string;
  priority: 'Normal' | 'Rush';
}

export interface POSMenuItem {
  id: string;
  name: string;
  category: 'Lunch' | 'Breakfast' | 'Drinks';
  price: number;
  stockLinked: boolean;
}

export interface POSActivityRecord {
  id: string;
  title: string;
  channel: string;
  amount: number;
  time: string;
  status: 'Paid' | 'Posted to Folio';
}

export interface InventoryItem {
  sku: string;
  name: string;
  category: string;
  current: string;
  reorder: string;
  status: 'Critical' | 'Low Stock' | 'In Stock';
  value: number;
}

export interface RevenueBarPoint {
  day: string;
  date: string;
  collected: number;
  billed: number;
  payments: number;
  pctHeight: number;
  isToday?: boolean;
}

export const sidebarGroups: Array<{
  title: string;
  items: Array<{ id: SaaSRouteId; label: string }>;
}> = [
  {
    title: 'OVERVIEW',
    items: [{ id: 'dashboard', label: 'Dashboard' }],
  },
  {
    title: 'OPERATIONS',
    items: [
      { id: 'front-desk', label: 'Front Desk' },
      { id: 'reservations', label: 'Reservations' },
      { id: 'rooms', label: 'Rooms' },
      { id: 'guests', label: 'Guests' },
      { id: 'housekeeping', label: 'Housekeeping' },
      { id: 'maintenance', label: 'Maintenance' },
    ],
  },
  {
    title: 'REVENUE',
    items: [
      { id: 'restaurant', label: 'Restaurant' },
      { id: 'inventory', label: 'Inventory' },
      { id: 'expenses', label: 'Expenses' },
      { id: 'reports', label: 'Reports' },
    ],
  },
  {
    title: 'ADMINISTRATION',
    items: [
      { id: 'staff', label: 'Staff' },
      { id: 'pricing', label: 'Pricing & Rates' },
      { id: 'audit', label: 'Audit Trail' },
    ],
  },
];

export const initialRooms: RoomRecord[] = [
  { number: '10', category: 'Deluxe', floor: 'Floor 1', status: 'CLEANING', rate: 12500 },
  { number: '11', category: 'Deluxe', floor: 'Floor 1', status: 'CLEANING', rate: 12500 },
  { number: '12', category: 'Deluxe', floor: 'Floor 1', status: 'DIRTY', rate: 12500 },
  { number: '22', category: 'Standard', floor: 'Floor 2', status: 'READY', rate: 8500 },
  { number: '23', category: 'Deluxe', floor: 'Floor 2', status: 'CLEANING', rate: 12500 },
  { number: '24', category: 'Deluxe', floor: 'Floor 2', status: 'OCCUPIED', rate: 12500 },
  { number: '34', category: 'Twin', floor: 'Floor 3', status: 'READY', rate: 9500 },
  { number: '35', category: 'Standard', floor: 'Floor 3', status: 'READY', rate: 8500 },
  { number: '36', category: 'Standard', floor: 'Floor 3', status: 'DIRTY', rate: 8500 },
  { number: '37', category: 'Deluxe', floor: 'Floor 3', status: 'READY', rate: 12500 },
  { number: '40', category: 'Suite', floor: 'Floor 4', status: 'OCCUPIED', rate: 18500 },
  { number: '51', category: 'Twin', floor: 'Floor 5', status: 'READY', rate: 9500 },
];

export const initialReservations: ReservationItem[] = [
  {
    code: 'IL-4082',
    guest: 'Grace Wanjiku',
    phone: '0712 483 910',
    room: '24',
    category: 'Deluxe',
    mealPlan: 'Half Board',
    status: 'CHECKED_IN',
    charges: 28400,
    paid: 15000,
    folioBalance: 13400,
    startDayIdx: 0,
    spanDays: 4,
  },
  {
    code: 'IL-4085',
    guest: 'Daniel Ochieng',
    phone: '0722 914 205',
    room: '40',
    category: 'Suite',
    mealPlan: 'Bed & Breakfast',
    status: 'CHECKED_IN',
    charges: 41200,
    paid: 41200,
    folioBalance: 0,
    startDayIdx: 1,
    spanDays: 3,
  },
  {
    code: 'IL-4089',
    guest: 'Amina Hassan',
    phone: '0733 601 844',
    room: '34',
    category: 'Twin',
    mealPlan: 'Bed & Breakfast',
    status: 'ARRIVING',
    charges: 19000,
    paid: 9500,
    folioBalance: 9500,
    startDayIdx: 2,
    spanDays: 3,
  },
  {
    code: 'IL-4091',
    guest: 'Peter Mwangi',
    phone: '0701 384 119',
    room: '37',
    category: 'Deluxe',
    mealPlan: 'Room Only',
    status: 'ARRIVING',
    charges: 25000,
    paid: 0,
    folioBalance: 25000,
    startDayIdx: 2,
    spanDays: 2,
  },
  {
    code: 'IL-4076',
    guest: 'Faith Chebet',
    phone: '0790 215 670',
    room: '22',
    category: 'Standard',
    mealPlan: 'Full Board',
    status: 'CHECKOUT_DUE',
    charges: 18500,
    paid: 18500,
    folioBalance: 0,
    startDayIdx: 0,
    spanDays: 3,
  },
  {
    code: 'IL-4094',
    guest: 'David Kimani',
    phone: '0728 552 301',
    room: '51',
    category: 'Twin',
    mealPlan: 'Bed & Breakfast',
    status: 'CONFIRMED',
    charges: 28500,
    paid: 10000,
    folioBalance: 18500,
    startDayIdx: 3,
    spanDays: 3,
  },
];

export const initialHousekeepingTasks: HousekeepingTask[] = [
  {
    id: 'hk-12',
    room: '12',
    category: 'Deluxe',
    stage: 'NEEDS_CLEANING',
    assignee: 'Unassigned',
    priority: 'Rush',
  },
  {
    id: 'hk-36',
    room: '36',
    category: 'Standard',
    stage: 'NEEDS_CLEANING',
    assignee: 'Mercy A.',
    priority: 'Normal',
  },
  {
    id: 'hk-23',
    room: '23',
    category: 'Deluxe',
    stage: 'IN_PROGRESS',
    assignee: 'Esther K.',
    priority: 'Normal',
  },
  {
    id: 'hk-11',
    room: '11',
    category: 'Deluxe',
    stage: 'READY_FOR_INSPECTION',
    assignee: 'Supervisor',
    priority: 'Normal',
  },
  {
    id: 'hk-10',
    room: '10',
    category: 'Deluxe',
    stage: 'READY_FOR_INSPECTION',
    assignee: 'Supervisor',
    priority: 'Normal',
  },
  {
    id: 'hk-22',
    room: '22',
    category: 'Standard',
    stage: 'READY',
    assignee: 'Verified',
    priority: 'Normal',
  },
];

export const posMenuItems: POSMenuItem[] = [
  { id: 'pos-ugali', name: 'Ugali & Nyama Choma', category: 'Lunch', price: 950, stockLinked: true },
  { id: 'pos-tilapia', name: 'Grilled Lake Tilapia', category: 'Lunch', price: 1350, stockLinked: true },
  { id: 'pos-chicken', name: 'Herb Roast Chicken', category: 'Lunch', price: 1100, stockLinked: true },
  { id: 'pos-bfast', name: 'Savannah Full Breakfast', category: 'Breakfast', price: 850, stockLinked: true },
  { id: 'pos-pancake', name: 'Honey Pancakes & Fruit', category: 'Breakfast', price: 650, stockLinked: true },
  { id: 'pos-mango', name: 'Fresh Mango Juice', category: 'Drinks', price: 350, stockLinked: true },
  { id: 'pos-coffee', name: 'Kenyan AA Espresso', category: 'Drinks', price: 300, stockLinked: true },
];

export const initialPOSActivity: POSActivityRecord[] = [
  {
    id: 'ord-1',
    title: 'Restaurant — Grilled Lake Tilapia × 2',
    channel: 'Room 24 · Grace Wanjiku',
    amount: 2700,
    time: '01:18 PM',
    status: 'Posted to Folio',
  },
  {
    id: 'ord-2',
    title: 'Restaurant — Savannah Full Breakfast',
    channel: 'Walk-in Guest · Table 04',
    amount: 850,
    time: '09:42 AM',
    status: 'Paid',
  },
  {
    id: 'ord-3',
    title: 'Restaurant — Fresh Mango Juice × 3',
    channel: 'Room 40 · Daniel Ochieng',
    amount: 1050,
    time: '11:05 AM',
    status: 'Posted to Folio',
  },
];

export const inventoryItems: InventoryItem[] = [
  {
    sku: 'SKU-DELMONTE-4d86c',
    name: 'Delmonte Mango Juice',
    category: 'Drinks',
    current: '1.00 L',
    reorder: '3.00 L',
    status: 'Critical',
    value: 450,
  },
  {
    sku: 'SKU-EGGS-a3927',
    name: 'Farm Fresh Eggs',
    category: 'Dry Goods',
    current: '120 pcs',
    reorder: '30 pcs',
    status: 'In Stock',
    value: 2400,
  },
  {
    sku: 'SKU-TILAPIA-8b102',
    name: 'Fresh Tilapia Fillets',
    category: 'Kitchen Cold',
    current: '4.50 kg',
    reorder: '5.00 kg',
    status: 'Low Stock',
    value: 3825,
  },
  {
    sku: 'SKU-COFFEE-29f11',
    name: 'Kenyan AA Coffee Beans',
    category: 'Beverage',
    current: '8.00 kg',
    reorder: '2.50 kg',
    status: 'In Stock',
    value: 9600,
  },
  {
    sku: 'SKU-OIL-5c410',
    name: 'Sunflower Cooking Oil',
    category: 'Dry Goods',
    current: '4.00 L',
    reorder: '6.00 L',
    status: 'Low Stock',
    value: 1480,
  },
];

export const revenueBars7d: RevenueBarPoint[] = [
  { day: 'Thu', date: '10', collected: 18500, billed: 21000, payments: 3, pctHeight: 42 },
  { day: 'Fri', date: '11', collected: 29400, billed: 32500, payments: 5, pctHeight: 68 },
  { day: 'Sat', date: '12', collected: 41200, billed: 44000, payments: 7, pctHeight: 92 },
  { day: 'Sun', date: '13', collected: 35800, billed: 36200, payments: 6, pctHeight: 80 },
  { day: 'Mon', date: '14', collected: 14200, billed: 16800, payments: 2, pctHeight: 34 },
  { day: 'Tue', date: '15', collected: 21900, billed: 24500, payments: 4, pctHeight: 52 },
  { day: 'Wed', date: '16', collected: 38400, billed: 42100, payments: 6, pctHeight: 88, isToday: true },
];

export const staffMembers = [
  { name: 'Beatrice Njoroge', email: 'beatrice@savannahcrest.co.ke', role: 'Hotel Owner', dept: 'Management', status: 'Active' },
  { name: 'Kelvin Mwangi', email: 'kelvin@savannahcrest.co.ke', role: 'Receptionist', dept: 'Front Desk', status: 'Active' },
  { name: 'Mercy Akinyi', email: 'mercy@savannahcrest.co.ke', role: 'Housekeeper', dept: 'Housekeeping', status: 'Active' },
  { name: 'Brian Kiprop', email: 'brian@savannahcrest.co.ke', role: 'Cashier', dept: 'Restaurant POS', status: 'Active' },
];

export const auditEntries = [
  { when: 'Today, 1:21 PM', action: 'Guest checked in', actor: 'Kelvin Mwangi', subject: 'Reservation IL-4082 · Rm 24' },
  { when: 'Today, 1:18 PM', action: 'POS order posted to folio', actor: 'Brian Kiprop', subject: 'Folio Rm 24 · KES 2,700' },
  { when: 'Today, 12:45 PM', action: 'Housekeeping status changed', actor: 'Mercy Akinyi', subject: 'Room 11 → Inspection' },
  { when: 'Today, 11:10 AM', action: 'Folio payment recorded', actor: 'Kelvin Mwangi', subject: 'M-Pesa · KES 15,000' },
];

export const calendarDays = [
  { label: 'MON', num: '14' },
  { label: 'TUE', num: '15' },
  { label: 'WED', num: '16' },
  { label: 'THU', num: '17' },
  { label: 'FRI', num: '18' },
  { label: 'SAT', num: '19' },
  { label: 'SUN', num: '20' },
];

export function formatKes(amount: number) {
  return `KES ${amount.toLocaleString('en-US')}`;
}
