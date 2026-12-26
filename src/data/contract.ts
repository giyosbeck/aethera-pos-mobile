/**
 * Aethera POS LAN API v1 — the shapes from ~/giyos/projects/aethera-pos/contract/api-v1.md, written out as types.
 * The contract file is the source of truth; change this only together with it. Erasable TypeScript only (no enums,
 * no runtime code): scripts/mock-server.mjs loads the demo engine, which imports these, through Node's type stripping.
 */

export type Station = 'oshxona' | 'salat' | 'kabob' | 'tandir' | 'bar';
export type StationFilter = 'all' | Station;
/** `admin` = direktor. `manager` and `salat` and `stopped`/`station` below arrive with kassa 0.1.3; 0.1.2 omits them. */
export type Role = 'waiter' | 'cook' | 'cashier' | 'manager' | 'admin';
/** The cloud's people on a kassa (role `admin` there): the super admin (every restaurant) and the biznes egasi. */
export type CloudRole = 'superadmin' | 'owner';
/**
 * `menu` (kassa 0.1.17): a menu phone / tablet paired with the 6-digit code and no staff login — its `X-Device` alone
 * reads `GET /v1/menu` and the dish photos; every other route answers it 403 `device_kind`.
 */
export type DeviceKind = 'phone' | 'tablet' | 'menu';
export type ItemStatus = 'new' | 'started' | 'ready' | 'served' | 'void';
export type OrderStatus = 'open' | 'closed' | 'void';

/** `staff_id`: on 409 `phone_deleted_staff` (staff soft delete), the deleted person on that number — only when the caller
 * may restore them. */
export type ApiErrorBody = { error: { code: string; message: string }; order_id?: string; staff_id?: string };

/**
 * `phone_login` (Sinov 2026-12-20): the kassa has `POST /v1/auth/login` (phone + PIN). Absent on older kassas.
 * `features_off` (2026-12-20): phone features this restaurant does not use (`purchases`, `batches`, and since
 * 2026-12-21 `calls`, `ratings` = no NFC tags: guest calls and ratings leave «Nazorat»; since 2026-12-25 `sales`,
 * `kitchen`, `cashier`, `stoplist`, `bron`, `report`, `bills`, see `Section` in `version.ts`); absent = none.
 * `staff_delete` (migration v20, 2026-12-20): staff soft delete — «Oʻchirish», «Oʻchirilganlar», «Qayta tiklash». Absent on
 * older kassas (they ignore `?status` and list everyone, so only this key tells).
 */
export type Health = {
  ok: boolean;
  version: string;
  restaurant: string;
  server_time: string;
  phone_login?: boolean;
  features_off?: string[];
  /** 2 = the strict ladder (2026-12-20): each level manages only the levels below it. Absent = the older rules. */
  role_ladder?: number;
  staff_delete?: boolean;
  /** Migration v21 (2026-12-21): `PUT /v1/push-token`. Absent on older kassas: no push from them. */
  push?: number;
  /** «Stol boʻshadi» from the phone (2026-12-26, kassa setting `free_table`). Absent = bills are closed at the kassa. */
  free_table?: boolean;
};

export type PairRequest = { code: string; name: string; kind: DeviceKind };
export type PairResponse = { device_id: string; device_token: string };

/** `station`: a kitchen worker's own screen (salatchi = salat); null/absent = all stations. */
export type Staff = {
  id: string;
  name: string;
  role: Role;
  station?: string | null;
  /**
   * Sinov 2026-12-20: the PIN was given by an admin or the staff import and the person has not changed it yet.
   * Always a boolean on a kassa that has `POST /v1/auth/pin/change`; absent on an older kassa (Namuna) = no PIN change.
   */
  pin_initial?: boolean;
  /**
   * Only in the phone sign-in's answer (the app also sets it on a 403 `pin_change_required`): a manager/director on a
   * given PIN. The session is restricted until `POST /v1/auth/pin/change` succeeds.
   */
  must_change_pin?: boolean;
  /**
   * Kassa 0.1.20+: `superadmin` / `owner` for a person synced from the cloud (role `admin` on the kassa); absent for the
   * restaurant's own staff. Their label follows it, not «Direktor» (owner 2026-12-20).
   */
  cloud_role?: CloudRole | null;
};
export type PinResponse = { token: string; expires_at: string; staff: Staff };

/** `POST /v1/auth/login` (no `X-Device`): the kassa pairs the device and opens the staff session in one call. */
export type PhoneLoginRequest = { phone: string; pin: string; name: string; kind: 'phone' | 'tablet'; install_id?: string };
export type PhoneLoginResponse = { device_token: string; token: string; expires_at: string; staff: Staff; restaurant: string };

/**
 * Telegram code login (kassa 0.1.5; the PIN stays the fallback). `telegram` false at the top = no bot on this kassa;
 * per person false = not linked yet (PIN only for them). The bot is only for these codes.
 */
export type LoginStaff = { id: string; name: string; role: Role; station: string | null; telegram: boolean };
export type AuthStaffResponse = { telegram: boolean; staff: LoginStaff[] };
export type OtpRequestResponse = { sent: boolean; expires_in: number };

/** Staff management (kassa 0.1.5): director — everyone; manager — waiters and kitchen only. No PIN ever comes back. */
/** `cloud_role` `owner`: the biznes egasi from the cloud, listed but managed in the cloud only (the super admin is never listed). */
export type StaffRow = { id: string; name: string; role: Role; station: string | null; active: boolean; telegram: boolean; cloud_role?: CloudRole | null };
export type StaffListResponse = { staff: StaffRow[] };
/**
 * Staff soft delete (migration v20): `GET /v1/staff?status=deleted` — only the deleted (switched off and marked), newest
 * first, each with `deleted_at`. The plain `GET /v1/staff` never lists them. `POST /v1/staff/:id/delete` and
 * `/restore` (no body) answer `{ staff: StaffRow }`. Nothing is ever hard-deleted.
 */
export type DeletedStaffRow = StaffRow & { deleted_at: string };
export type DeletedStaffListResponse = { staff: DeletedStaffRow[] };
/**
 * `pin` empty on edit = keep the old one. `station` counts only for `cook` (null = all stations). `phone` is write-only
 * (never returned): a missing key keeps the stored number, so the app sends it only when a new one was typed.
 */
export type StaffBody = { name: string; role: Role; station: string | null; pin: string; active: boolean; phone?: string };
export type TelegramLink = { code: string; url: string | null; expires_at: string };

export type Portion = { id: string; label: string; price: number };
export type MenuItem = {
  id: string;
  name_uz: string;
  name_ru: string;
  station: Station;
  target_min: number;
  /** Can be ordered now. From 0.1.3: false also while `stopped`. */
  active: boolean;
  /** Stop-list (sold out for now). Absent on kassa 0.1.2 = that kassa has no stop-list. */
  stopped?: boolean;
  portions: Portion[];
  /**
   * Kassa 0.1.17: the dish's photo as a path on the kassa (`/v1/menu/items/{id}/image?v=<hash>`; the hash changes with
   * the photo), null = no photo. Absent on older kassas.
   */
  image?: string | null;
};
export type Category = { id: string; name_uz: string; name_ru: string; sort: number; items: MenuItem[] };
export type Menu = { version: number; categories: Category[] };

export type OpenOrderRef = { id: string; total: number; waiter_id: string; waiter_name: string; opened_at: string };
/**
 * Kassa 0.1.14: the table's bron. `warn: true` = its warning window is open (from `warn_min` before its time until its
 * day ends): show «Bron 16:00 · 10 kishi» and ask «Ha / Yo'q» before opening a bill. A bron never locks the table.
 */
export type TableReservation = {
  id: string; day: string; time: string; guests: number; note: string; created_by_name: string; warn: boolean; warn_min: number;
};
/** `reservation` missing (kassa before 0.1.14) = null. */
export type Table = {
  id: string;
  name: string;
  seats: number;
  open_order: OpenOrderRef | null;
  reservation?: TableReservation | null;
  /**
   * The camera's state for the table while fresh. KULRANG (2026-12-20): `xodim` = staff sitting there. 2026-12-26:
   * `kutmoqda` = guests sat down and no waiter yet, `kechikdi` = the same past the time limit. Missing = normal.
   */
  camera?: string;
};
export type Zone = { id: string; name: string; sort: number; tables: Table[] };
export type TablesResponse = { zones: Zone[] };

export type OrderItem = {
  id: string;
  menu_item_id: string;
  portion_id: string;
  name_uz: string;
  name_ru: string;
  label: string;
  qty: number;
  price: number;
  comment: string;
  station: Station;
  status: ItemStatus;
  sent_at: string;
  started_at: string | null;
  ready_at: string | null;
  served_at: string | null;
  void_reason: string | null;
};

export type Order = {
  id: string;
  table_id: string;
  table_name: string;
  waiter_id: string;
  waiter_name: string;
  status: OrderStatus;
  guests: number;
  opened_at: string;
  closed_at: string | null;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  service_pct: number;
  service: number;
  total: number;
};

export type OrdersResponse = { orders: Order[] };
export type OpenOrderRequest = { table_id: string; guests: number };
export type CartLine = { portion_id: string; qty: number; comment: string };
export type AddItemsRequest = { client_ref: string; items: CartLine[] };

/** Kassa 0.1.14 «Bron»: not an order — its dishes wait on the kassa until «Keldi» sends them (prices of that moment). */
export type ReservationStatus = 'booked' | 'arrived' | 'cancelled';
export type ReservationItem = {
  id: string; menu_item_id: string; portion_id: string; name_uz: string; name_ru: string; label: string; qty: number; price: number; comment: string;
};
export type Reservation = {
  id: string; table_id: string; table_name: string; zone_name: string; day: string; time: string; guests: number; note: string;
  status: ReservationStatus; warn: boolean; warn_min: number; created_by: string; created_by_name: string; created_at: string;
  items: ReservationItem[];
  /** The prices when booked: an estimate (the bill uses the prices at «Keldi»). */
  total: number;
  arrived_at: string | null; arrived_by_name: string | null; order_id: string | null;
  cancelled_at: string | null; cancelled_by_name: string | null; cancel_reason: string | null;
};
export type ReservationRequest = {
  client_ref: string; table_id: string; day: string; time: string; guests: number; note?: string; items?: CartLine[];
};
/** A booked bron changed: any of table / day / time / guests / note (same checks as booking; `note: ''` clears it). */
export type ReservationPatch = { table_id?: string; day?: string; time?: string; guests?: number; note?: string };
/** Dishes added to a booked bron later; `client_ref` like an order's (a retry adds nothing twice). */
export type ReservationItemsRequest = { client_ref: string; items: CartLine[] };
export type ReservationResponse = { reservation: Reservation };
/** `day` = the asked day, or the kassa's today when none was asked. */
export type ReservationsResponse = { day: string; warn_min: number; reservations: Reservation[] };
export type ArrivedResponse = { reservation: Reservation; order: Order };
export type ReservationSettings = { warn_min: number };
/** A bill was opened on a table while its bron warns: the booker (`notify`) gets `message` (not when `by_id` is them). */
export type SeatedEventData = {
  reservation: Reservation; order_id: string; table_name: string; by_id: string; by_name: string; at: string; notify: string; message: string;
};
export type ItemStatusRequest = { status: Exclude<ItemStatus, 'new'>; reason?: string };

export type QueueItem = OrderItem & {
  order_id: string;
  table_name: string;
  waiter_name: string;
  minutes_waiting: number;
  late: boolean;
};
export type QueueResponse = { items: QueueItem[] };

export type StationInfo = { id: string; name_uz: string; name_ru: string };
export type StationsResponse = { stations: StationInfo[] };
export type StopRequest = { stopped: boolean };
export type StopResponse = { id: string; stopped: boolean; version: number };

/**
 * Station sales «Sotuv» (kassa 0.1.5): a station (shashlikchi, somsachi) enters today's «bor son» per dish; waiter
 * orders and takeaway sales take from it. Untracked dish (`tracked: false`) = no limit, as before. Day = kassa date.
 */
export type StockItem = {
  menu_item_id: string;
  name_uz: string;
  station: string;
  tracked: boolean;
  /** 0 when not tracked. */
  start: number;
  to_tables: number;
  takeaway: number;
  /** Kassa 0.1.15+: pieces cooked for a table, then cancelled by a manager / the director (not back in stock); absent before. */
  otkaz?: number;
  remaining: number | null;
  takeaway_sum: number;
  counted: number | null;
  diff: number | null;
  unit_cost: number | null;
};
export type StockTotals = {
  start: number;
  to_tables: number;
  takeaway: number;
  /** Kassa 0.1.15+ (see `StockItem.otkaz`). */
  otkaz?: number;
  remaining: number;
  takeaway_sum: number;
  /** Money the station actually took (after change/discount): handed over separately, not in the kassa «Tushum». */
  takeaway_cash: number;
  sales: number;
};
export type StockResponse = { day: string; station: string; items: StockItem[]; totals: StockTotals };
/** set = «hozir N ta bor», add = another tray (+N), clear = stop tracking this dish today. */
export type StockMode = 'set' | 'add' | 'clear';
export type StockRequest = { menu_item_id: string; qty: number; mode: StockMode };
export type CountRequest = { menu_item_id: string; actual: number };
export type SaleLine = {
  menu_item_id: string;
  portion_id: string;
  name_uz: string;
  label: string;
  station: string;
  qty: number;
  price: number;
  remaining: number | null;
};
export type Sale = {
  id: string;
  client_ref: string;
  day: string;
  /** The dishes' station; null when a sale mixes stations and the seller has none. */
  station: string | null;
  staff_name: string;
  total: number;
  paid: number;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
  lines: SaleLine[];
};
export type SaleRequest = { client_ref: string; items: { portion_id: string; qty: number }[]; paid?: number };
export type SalesResponse = { sales: Sale[] };
export type StockEventData = { day: string; menu_item_id: string; station: string; start: number; remaining: number | null };

/**
 * «Zagotovka» (kassa 0.1.7): the preparer saves a batch from the phone — the products it took and how many pieces it
 * made; the same call adds the pieces to today's «bor son». Quantities are thousandths (`qty_milli` 12000 = 12 kg).
 * Money keys are ABSENT (not null) for cooks and waiters; cashier, manager and director get them.
 */
export type BatchLine = {
  name: string;
  unit: string;
  qty_milli: number;
  unit_price?: number | null;
  price_source?: string;
  cost?: number;
};
export type Batch = {
  id: string;
  day: string;
  menu_item_id: string;
  name: string;
  pieces: number;
  note: string;
  staff_name: string;
  created_at: string;
  lines: BatchLine[];
  ingredients_cost?: number;
  labour?: number;
  other_cost?: number;
  total_cost?: number;
  unit_cost?: number;
  /** Products saved at 0 because no zakupka price exists yet. */
  unpriced?: string[];
};
/** `unit_price`: omitted = the latest zakupka price; a number only from manager/director (a cook gets 400). */
export type BatchRequest = {
  client_ref: string;
  menu_item_id: string;
  pieces: number;
  lines: { name: string; unit: string; qty_milli: number; unit_price?: number }[];
  note?: string;
};
export type BatchResponse = { batch: Batch; stock: StockItem };
export type BatchesResponse = { batches: Batch[] };
export type BatchTemplate = {
  menu_item_id: string;
  name: string;
  pieces: number;
  lines: { name: string; unit: string; qty_milli: number; unit_price?: number | null }[];
};
export type BatchTemplateResponse = { template: BatchTemplate | null };
/** A product of the kassa's ombor; `last_price` only for money roles. */
export type Product = { id: string; name: string; unit: string; last_price?: number | null };
export type ProductsResponse = { items: Product[] };

/** «Zakupka» from the manager's phone (kassa 0.1.11): what was bought today, at what price. `voided` stays listed. */
export type Purchase = {
  id: string;
  day: string;
  stock_item_id: string;
  name: string;
  unit: string;
  qty_milli: number;
  unit_price: number;
  total: number;
  note: string;
  staff_name: string;
  created_at: string;
  voided: boolean;
};
/** Today's purchases (kassa-local day), newest first; `total` = the live ones. */
export type PurchasesResponse = { date: string; purchases: Purchase[]; total: number };
/** A listed product by id, or a product by name (new or known) with its unit; exactly one price form. */
export type PurchaseRequest = { client_ref: string; qty_milli: number; supplier?: string; note?: string } & (
  | { stock_item_id: string }
  | { name: string; unit: string }
) &
  ({ unit_price: number } | { total: number });

/** Guest tablet «call the waiter» / «the bill» (kassa 0.1.6). `waiter_id` null = no order at the table → every waiter. */
export type Call = {
  id: string;
  table_id: string;
  table_name: string;
  zone_name: string;
  kind: 'waiter' | 'bill';
  status: 'open' | 'done';
  at: string;
  last_ring_at: string;
  rings: number;
  waiter_id: string | null;
  waiter_name: string | null;
  done_at: string | null;
  done_by_name: string | null;
  /**
   * Kassa setting `calls_unassigned_to_managers` (Sinov NFC, 2026-12-19): a call at a table with no waiter rings
   * the manager and the director instead of every waiter. Absent elsewhere (Namuna): unchanged.
   */
  to_managers?: true;
};
export type CallsResponse = { calls: Call[] };

/** Camera alerts (kassa 0.1.5), pushed by the camera engine; read and acknowledged by the manager and the director. */
export type AlertLevel = 'info' | 'warn' | 'alarm';

/** `alert.created` data; `to_waiters` + `table` only from a kassa with `camera_alerts_to_waiters` on. */
export type AlertCreatedData = { id: string; kind: string; level: AlertLevel; to_waiters?: true; table?: string };
export type CameraAlert = {
  id: string;
  at: string;
  received_at: string;
  kind: string;
  level: AlertLevel;
  zone: string | null;
  table: string | null;
  camera: string | null;
  title: string;
  text: string;
  /** On the Mac mini in the restaurant: opens only on the restaurant Wi-Fi. */
  clip_url: string | null;
  acked_by: string | null;
  acked_at: string | null;
};
export type AlertsResponse = {
  date: string;
  total: number;
  unacked: number;
  by_kind: { kind: string; level: AlertLevel; count: number; unacked: number }[];
  /** `daily_report` alerts: the camera's end-of-day summary, whole text in `text`. */
  reports: CameraAlert[];
  alerts: CameraAlert[];
};

/** Guest ratings from the tablet (kassa 0.1.6), scores 1–5. */
export type Rating = {
  id: string;
  at: string;
  table_id: string;
  table_name: string;
  order_id: string | null;
  waiter_id: string | null;
  waiter_name: string | null;
  food: number;
  interior: number;
  overall: number;
  waiter: number;
  comment: string;
};
type Averages = { food: number | null; interior: number | null; overall: number | null; waiter: number | null };
export type RatingsSummary = {
  from: string;
  to: string;
  count: number;
  avg: Averages;
  by_waiter: { waiter_id: string | null; waiter_name: string | null; count: number; avg_waiter: number | null; avg_overall: number | null }[];
  latest: Rating[];
};

/** Kassa 0.1.6: the director's day at a glance (manager, director). Money in whole so'm; `*_sec` null when nothing. */
export type ReportThresholds = { delivery_late_min: number; call_late_min: number };
// ---------- Station days and «Spisat» (kassa 0.1.13; older → 404 on the spisat routes) ----------
/** One dish on one kassa-local day: jami = zagotovka + adjusted (+ carried_in from a 0.1.12 day); qoldi may be negative. */
export type DishDay = {
  menu_item_id: string; name_uz: string; carried_in: number; zagotovka: number; adjusted: number; jami: number;
  to_tables: number; takeaway: number; sotildi: number; spisat: number; given_away: number; qoldi: number;
  carried_out: number; hisobsiz: number;
  /** Kassa 0.1.15+: cooked, then cancelled («otkaz»); `qoldi` = jami − sotildi − spisat − otkaz. Absent before. */
  otkaz?: number;
};
/** `open` = today (live numbers, `final: false`), `past` = an earlier day (`final: true`). */
export type StationDay = {
  day: string; station: string; status: 'open' | 'past'; final: boolean; closed_at: string | null; closed_by: string | null;
  spisat: number; hisobsiz: number; items: DishDay[];
};
export type StationDaysResponse = { from: string; to: string; days: StationDay[] };
export type Writeoff = {
  id: string; day: string; menu_item_id: string; name_uz: string; station: string; qty: number; reason: string | null;
  staff_id: string; staff_name: string; created_at: string; voided_at: string | null; voided_by: string | null; void_reason: string | null;
};
export type SpisatRequest = { menu_item_id: string; qty?: number; reason?: string; day?: string; client_ref?: string };
export type SpisatResponse = { writeoff: Writeoff; item: DishDay };
export type SpisatListResponse = { day: string; items: Writeoff[] };

// ---------- Ombor: raw product stock (kassa 0.1.13, manager/director; older → 404) ----------
export type OmborItem = {
  id: string; name: string; unit: string; bought_milli: number; used_milli: number; written_off_milli: number;
  corrected_milli: number; qoldiq_milli: number;
  /** «zakupka yozilmagan: -1 qop» when qoldiq is below zero (the kassa's own text), else null. */
  short: string | null;
  last_count: { qty_milli: number; diff_milli: number; at: string; by: string } | null;
  last_price: number | null; value: number;
};
export type OmborResponse = { since: string; value: number; items: OmborItem[] };
export type OmborCountRequest = { qty_milli: number; note?: string };

export type DailyReport = {
  day: string;
  thresholds: ReportThresholds;
  sales: {
    orders_closed: number; total: number; discounts: number; service: number;
    /** `[method, sum]`: cash, card, click, payme… */
    by_method: [string, number][];
    /** `[waiter name, orders, sum]`. */
    by_waiter: [string, number, number][];
    open_orders: number; open_total: number;
    /** Kassa 0.1.11+: counter sales («Shashlik/somsa sotuvi»), already inside `total`; absent on an older kassa. */
    counter_sales?: number; counter_total?: number;
  };
  stock: {
    start: number; to_tables: number; takeaway: number; remaining: number; takeaway_sum: number; takeaway_cash: number; sales: number; sold_out: number;
    /** Kassa 0.1.15+ (see `StockItem.otkaz`); absent before. */
    otkaz?: number;
  };
  delivery: {
    served: number; avg_sec: number | null; max_sec: number | null; late: number; not_served: number;
    by_waiter: { waiter_id: string | null; waiter_name: string | null; served: number; late: number; avg_sec: number | null }[];
    worst: { table: string; item: string; waiter_name: string | null; ready_at: string; served_at: string; sec: number }[];
  };
  calls: { total: number; answered: number; avg_sec: number | null; max_sec: number | null; late: number; open: number; repeat_rings: number };
  ratings: { count: number; low: number; avg: Averages; by_waiter: RatingsSummary['by_waiter'] };
  camera: { total: number; unacked: number; alarms: number; by_kind: { kind: string; level: AlertLevel; count: number; unacked: number }[]; reports: string[] };
  suspicious: { count: number; void_items: number; void_sum: number; station_sale_voids: number; camera_alarms: number; discounted_orders: number };
  /** Kassa 0.1.13+: every «Spisat» of the day, cancelled ones too; `total` = live ones. Absent on an older kassa. */
  spisat?: { total: number; items: Writeoff[] };
  /** Kassa 0.1.13+: per station the leftover nobody wrote off; `final: false` for today (still live, «hozircha»). */
  unaccounted?: { final: boolean; total: number; stations: { station: string; spisat: number; hisobsiz: number }[] };
  /** Kassa 0.1.15+: the loss line — dishes cooked for a table, then cancelled by a manager / the director. Absent before. */
  otkaz?: { items: number; qty: number; sum: number };
  /**
   * Sinov kassa (2026-12-19): order sent from the app → the waiter's «Olib bordim», for every served dish — in iiko
   * mode nobody presses «Tayyor», so `delivery` stays empty there. Absent on other kassas.
   */
  order_to_table?: {
    served: number; avg_sec: number | null; max_sec: number | null;
    by_table: { table: string; served: number; avg_sec: number | null; max_sec: number | null }[];
    worst: { table: string; item: string; waiter_name: string | null; sent_at: string; served_at: string; sec: number }[];
  };
};
export type DailyReportResponse = { report: DailyReport };

// ---------- Manager's phone: bills, «Otkaz», devices (kassa 0.1.15, manager / director; older → 404 on all four) ----------
/** A closed bill («Tushum» in detail). No bill number exists: `id` is the order id (`GET /v1/orders/:id` = its dishes). */
export type Bill = {
  id: string; table: string; waiter_name: string | null; guests: number; opened_at: string; closed_at: string;
  closed_by: string | null; subtotal: number; discount: number; discount_reason: string | null; service_pct: number;
  service: number; total: number; payments: { method: string; amount: number }[]; receipt_missing: boolean;
};
/** `summary` (= the daily report's `sales`) comes with the first page only; `next_cursor` null = last page (opaque). */
export type BillsResponse = { day: string; next_cursor: string | null; bills: Bill[]; summary: DailyReport['sales'] | null };
/** One audit row: rows written by an older kassa may lack any field; `details` is whatever the kassa stored. */
export type OtkazRow = {
  id: number; at: string; action: string; staff_name: string | null; entity: string | null; entity_id: string | null;
  table: string | null; name: string | null; qty: number | null; amount: number | null; reason: string | null; details: unknown;
};
export type OtkazResponse = { day: string; next_cursor: string | null; items: OtkazRow[] };
/** A paired device as the manager sees it (no token, no install id). `kind` may be newer than this app: show it plain. */
export type ListedDevice = {
  id: string; name: string; kind: string; station: string | null; created_at: string; last_seen_at: string | null;
  revoked_at: string | null; replaced: boolean;
  last_login: { staff_name: string | null; role: string | null; at: string; active: boolean } | null; this_device: boolean;
};
export type DevicesResponse = { next_cursor: string | null; devices: ListedDevice[] };

export type ItemEventData = OrderItem & { order_id: string; table_name: string };
export type ChangeEvent =
  | { seq: number; type: 'item.created' | 'item.status'; at: string; data: ItemEventData }
  | { seq: number; type: 'order.opened' | 'order.closed' | 'order.updated'; at: string; data: Order }
  | { seq: number; type: 'menu.updated'; at: string; data: { version: number } }
  | { seq: number; type: 'tables.updated'; at: string; data: Record<string, never> }
  | { seq: number; type: 'stock.updated'; at: string; data: StockEventData }
  | { seq: number; type: 'station.sale'; at: string; data: Sale }
  /** Kassa-internal (zakupka/partiya): the app ignores it. */
  | { seq: number; type: 'inventory.updated'; at: string; data: unknown }
  | { seq: number; type: 'call.created' | 'call.done'; at: string; data: Call }
  /**
   * No text in the feed (it is not filtered by role): the text comes from `GET /v1/alerts`. Where the restaurant sets
   * `camera_alerts_to_waiters` (Sinov), a `table_unattended` also carries `to_waiters` and the table name.
   */
  | { seq: number; type: 'alert.created'; at: string; data: AlertCreatedData }
  | { seq: number; type: 'alert.acked'; at: string; data: { id: string; by: string } }
  | { seq: number; type: 'rating.created'; at: string; data: { id: string; table_name: string; overall: number } }
  /** Kassa 0.1.13: a «Spisat» or its cancel — refetch the station days. */
  | { seq: number; type: 'stock.spisat'; at: string; data: { id: string; day: string; menu_item_id: string; station: string } }
  /** Kassa 0.1.13: a product's ombor qoldiq changed (count, raw spisat, purchase, batch). */
  | { seq: number; type: 'ombor.updated'; at: string; data: { stock_item_id: string } }
  /** Kassa 0.1.14 «Bron». */
  | { seq: number; type: 'reservation.created' | 'reservation.updated' | 'reservation.arrived' | 'reservation.cancelled'; at: string; data: Reservation }
  | { seq: number; type: 'reservation.seated'; at: string; data: SeatedEventData };
export type ChangesResponse = { seq: number; events: ChangeEvent[] };

/** One HTTP exchange, transport-neutral: the real LAN fetch and the in-app demo engine both answer these. */
export type HttpRequest = {
  method: 'GET' | 'POST' | 'PUT';
  /** Path with query, e.g. `/v1/changes?since=12`. */
  path: string;
  headers: Record<string, string>;
  body?: unknown;
};
export type HttpResponse = { status: number; body: unknown };
