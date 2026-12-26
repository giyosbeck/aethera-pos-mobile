import type {
  AddItemsRequest,
  AlertsResponse,
  ArrivedResponse,
  ReservationItemsRequest,
  ReservationPatch,
  ReservationRequest,
  ReservationResponse,
  ReservationsResponse,
  ReservationSettings,
  AuthStaffResponse,
  BatchesResponse,
  DeletedStaffListResponse,
  BatchRequest,
  BatchResponse,
  BatchTemplateResponse,
  BillsResponse,
  DailyReportResponse,
  DevicesResponse,
  ListedDevice,
  OtkazResponse,
  OmborCountRequest,
  OmborItem,
  OmborResponse,
  SpisatListResponse,
  SpisatRequest,
  SpisatResponse,
  StationDaysResponse,
  Writeoff,
  OtpRequestResponse,
  Staff,
  StaffBody,
  StaffListResponse,
  StaffRow,
  TelegramLink,
  Call,
  CallsResponse,
  CameraAlert,
  RatingsSummary,
  ReportThresholds,
  ChangesResponse,
  CountRequest,
  DeviceKind,
  Health,
  Menu,
  Order,
  OrdersResponse,
  PairResponse,
  PhoneLoginRequest,
  PhoneLoginResponse,
  PinResponse,
  ProductsResponse,
  Purchase,
  PurchaseRequest,
  PurchasesResponse,
  QueueResponse,
  Sale,
  SaleRequest,
  SalesResponse,
  StationFilter,
  StationsResponse,
  StockItem,
  StockRequest,
  StockResponse,
  StopResponse,
  TablesResponse,
  ItemStatusRequest,
} from './contract';
import { call, type Auth, type Transport } from './http';

/** The v1 endpoints as typed functions over one transport + the current device/staff credentials. */
export function createApi(transport: Transport, auth: Auth) {
  const get = <T>(path: string) => call<T>(transport, auth, 'GET', path);
  const post = <T>(path: string, body: unknown = {}) => call<T>(transport, auth, 'POST', path, body);
  const put = <T>(path: string, body: unknown) => call<T>(transport, auth, 'PUT', path, body);
  return {
    health: () => get<Health>('/v1/health'),
    /**
     * `install_id` (the phone's Android ID): kassa 0.1.11 revokes this phone's older pairings with it, so pairing again
     * (another role, a reinstall) leaves one entry in «Qurilmalar». Older kassas ignore the field.
     */
    pair: (code: string, name: string, kind: DeviceKind, installId?: string) =>
      post<PairResponse>('/v1/devices/pair', { code, name, kind, ...(installId ? { install_id: installId } : {}) }),
    pin: (pin: string) => post<PinResponse>('/v1/auth/pin', { pin }),
    /**
     * Phone + PIN (Sinov 2026-12-20): call on a bare api (no `X-Device`); the kassa pairs the device and opens the
     * session. Older kassas answer 404 → pairing. 401 `login_invalid` = wrong number or PIN (not a dead session).
     */
    phoneLogin: (body: PhoneLoginRequest) => post<PhoneLoginResponse>('/v1/auth/login', body),
    logout: () => post<unknown>('/v1/auth/logout'),
    /** This phone's Expo push token, kept with the session (health `push`). Never through the cloud. */
    pushToken: (token: string, lang: 'uz' | 'ru') => put<{ ok: boolean }>('/v1/push-token', { token, lang }),
    /** Kassa 0.1.20+: who is signed in now (its `cloud_role` may arrive after the sign-in, from the cloud sync). */
    session: () => get<{ staff: Staff }>('/v1/session'),
    /** Own PIN (Sinov 2026-12-20): wrong `current` → 403 `pin_invalid`, taken → 409 `pin_taken`; other sessions end. */
    changePin: (current: string, next: string) => post<{ ok: boolean }>('/v1/auth/pin/change', { current, new: next }),
    /** Kassa 0.1.5+ Telegram code login (device token only); older kassas answer 404 → PIN only. */
    loginStaff: () => get<AuthStaffResponse>('/v1/auth/staff'),
    otpRequest: (staffId: string) => post<OtpRequestResponse>('/v1/auth/otp/request', { staff_id: staffId }),
    otpVerify: (staffId: string, code: string) => post<PinResponse>('/v1/auth/otp/verify', { staff_id: staffId, code }),
    /** Kassa 0.1.5+ staff management: director — anyone; manager — waiters and kitchen. */
    staff: () => get<StaffListResponse>('/v1/staff'),
    addStaff: (body: StaffBody) => post<{ staff: StaffRow }>('/v1/staff', body),
    editStaff: (staffId: string, body: StaffBody) => post<{ staff: StaffRow }>(`/v1/staff/${encodeURIComponent(staffId)}`, body),
    telegramLink: (staffId: string) => post<TelegramLink>(`/v1/staff/${encodeURIComponent(staffId)}/telegram-link`),
    /** Staff soft delete (health `staff_delete`): the deleted list, «Oʻchirish» and «Qayta tiklash». */
    deletedStaff: () => get<DeletedStaffListResponse>('/v1/staff?status=deleted'),
    deleteStaff: (staffId: string) => post<{ staff: StaffRow }>(`/v1/staff/${encodeURIComponent(staffId)}/delete`),
    restoreStaff: (staffId: string) => post<{ staff: StaffRow }>(`/v1/staff/${encodeURIComponent(staffId)}/restore`),
    menu: () => get<Menu>('/v1/menu'),
    tables: () => get<TablesResponse>('/v1/tables'),
    order: (id: string) => get<Order>(`/v1/orders/${encodeURIComponent(id)}`),
    myOrders: () => get<OrdersResponse>('/v1/orders?status=open&mine=1'),
    openOrder: (tableId: string, guests: number) => post<Order>('/v1/orders', { table_id: tableId, guests }),
    addItems: (orderId: string, body: AddItemsRequest) => post<Order>(`/v1/orders/${encodeURIComponent(orderId)}/items`, body),
    /** «Stol boʻshadi» (health `free_table`): ends the bill with no payment; sent again, answers the same bill. */
    freeTable: (orderId: string) => post<Order>(`/v1/orders/${encodeURIComponent(orderId)}/free`),
    setItemStatus: (itemId: string, body: ItemStatusRequest) =>
      post<Order>(`/v1/order-items/${encodeURIComponent(itemId)}/status`, body),
    queue: (station: StationFilter) => get<QueueResponse>(`/v1/kitchen/queue?station=${station}`),
    /** Kassa 0.1.3+; 0.1.2 answers 404 (the app falls back to the stations it knows). */
    stations: () => get<StationsResponse>('/v1/stations'),
    /** Kassa 0.1.3+ stop-list: cook, manager, director. */
    setStopped: (itemId: string, stopped: boolean) =>
      post<StopResponse>(`/v1/menu-items/${encodeURIComponent(itemId)}/stop`, { stopped }),
    changes: (since: number) => get<ChangesResponse>(`/v1/changes?since=${since}`),
    /** Kassa 0.1.5+ station sales «Sotuv»; older kassas answer 404 (the app hides the screen). Day = today. */
    stock: (station: string) => get<StockResponse>(`/v1/station-stock?station=${encodeURIComponent(station)}`),
    setStock: (body: StockRequest) => post<StockItem>('/v1/station-stock', body),
    countStock: (body: CountRequest) => post<StockItem>('/v1/station-stock/count', body),
    sales: (station: string) => get<SalesResponse>(`/v1/station-sales?station=${encodeURIComponent(station)}`),
    sell: (body: SaleRequest) => post<Sale>('/v1/station-sales', body),
    voidSale: (saleId: string, reason: string) => post<Sale>(`/v1/station-sales/${encodeURIComponent(saleId)}/void`, { reason }),
    /** Kassa 0.1.7+ «Zagotovka»; older kassas answer 404 (the app hides it, plain «+N» in «Sotuv» stays). Day = today. */
    batches: () => get<BatchesResponse>('/v1/batches'),
    batchTemplate: (menuItemId: string) => get<BatchTemplateResponse>(`/v1/batches/template?menu_item_id=${encodeURIComponent(menuItemId)}`),
    saveBatch: (body: BatchRequest) => post<BatchResponse>('/v1/batches', body),
    products: () => get<ProductsResponse>('/v1/stock-items'),
    /** Kassa 0.1.11+ «Zakupka» (manager, director); older kassas answer 404. Always today's kassa-local day. */
    purchases: () => get<PurchasesResponse>('/v1/purchases'),
    addPurchase: (body: PurchaseRequest) => post<{ purchase: Purchase }>('/v1/purchases', body),
    voidPurchase: (purchaseId: string, reason: string) =>
      post<{ purchase: Purchase }>(`/v1/purchases/${encodeURIComponent(purchaseId)}/void`, { reason }),
    /**
     * Kassa 0.1.13+ station days (also on 0.1.12, with its old carry): the last 7 kassa-local days, newest first; `to` is
     * the kassa's today. `station` omitted = a cook's own, or every station for a manager / the director.
     */
    stationDays: (station?: string) =>
      get<StationDaysResponse>(station ? `/v1/station-days?station=${encodeURIComponent(station)}` : '/v1/station-days'),
    /** Kassa 0.1.13+ «Spisat»: older kassas answer 404 (hide it). Always send the `day` the screen shows. */
    spisat: (body: SpisatRequest) => post<SpisatResponse>('/v1/station-stock/spisat', body),
    spisatList: (day?: string, station?: string) => {
      const query = [day ? `day=${day}` : '', station ? `station=${encodeURIComponent(station)}` : ''].filter(Boolean).join('&');
      return get<SpisatListResponse>(query ? `/v1/station-stock/spisat?${query}` : '/v1/station-stock/spisat');
    },
    voidSpisat: (writeoffId: string, reason: string) =>
      post<{ writeoff: Writeoff }>(`/v1/station-stock/spisat/${encodeURIComponent(writeoffId)}/void`, { reason }),
    /** Kassa 0.1.13+ raw product stock (manager, director); older kassas answer 404. */
    ombor: () => get<OmborResponse>('/v1/ombor'),
    omborCount: (itemId: string, body: OmborCountRequest) => post<{ item: OmborItem }>(`/v1/ombor/${encodeURIComponent(itemId)}/count`, body),
    /** Kassa 0.1.14+ «Bron» (older kassas answer 404). No `day` = the kassa's today (its `day` says which). */
    reservations: (day?: string) => get<ReservationsResponse>(day ? `/v1/reservations?day=${day}` : '/v1/reservations'),
    reserve: (body: ReservationRequest) => post<ReservationResponse>('/v1/reservations', body),
    /** «Keldi»: opens the order (on `tableId`, the bron moves there) and sends every held dish. Pressed again = same order. */
    arrived: (reservationId: string, tableId?: string) =>
      post<ArrivedResponse>(`/v1/reservations/${encodeURIComponent(reservationId)}/arrived`, tableId ? { table_id: tableId } : {}),
    cancelReservation: (reservationId: string, reason: string) =>
      post<ReservationResponse>(`/v1/reservations/${encodeURIComponent(reservationId)}/cancel`, { reason }),
    /** Another table / day / time / guests / note, while booked (any waiter, cashier, manager, director). */
    updateReservation: (reservationId: string, patch: ReservationPatch) =>
      post<ReservationResponse>(`/v1/reservations/${encodeURIComponent(reservationId)}`, patch),
    addReservationItems: (reservationId: string, body: ReservationItemsRequest) =>
      post<ReservationResponse>(`/v1/reservations/${encodeURIComponent(reservationId)}/items`, body),
    removeReservationItem: (reservationId: string, itemId: string) =>
      post<ReservationResponse>(`/v1/reservations/${encodeURIComponent(reservationId)}/items/${encodeURIComponent(itemId)}/remove`),
    reservationSettings: () => get<ReservationSettings>('/v1/reservations/settings'),
    /** Manager, director: minutes before a bron its table starts warning (0–1440). */
    setReservationSettings: (warnMin: number) => post<ReservationSettings>('/v1/reservations/settings', { warn_min: warnMin }),
    /** Kassa 0.1.6+ guest-tablet calls; older kassas answer 404 (the app shows no calls). */
    openCalls: () => get<CallsResponse>('/v1/calls?status=open'),
    callDone: (callId: string) => post<Call>(`/v1/calls/${encodeURIComponent(callId)}/done`),
    /** Kassa 0.1.5+ camera alerts (manager, director). `date` = kassa-local `YYYY-MM-DD`, default today. */
    alerts: (date?: string) => get<AlertsResponse>(date ? `/v1/alerts?date=${date}` : '/v1/alerts'),
    ackAlert: (alertId: string) => post<CameraAlert>(`/v1/alerts/${encodeURIComponent(alertId)}/ack`),
    /** Kassa 0.1.6+ guest ratings (manager, director); both dates inclusive, default today. */
    ratings: (from: string, to: string) => get<RatingsSummary>(`/v1/ratings/summary?from=${from}&to=${to}`),
    /** Kassa 0.1.6+ director's daily report (manager, director); `day` = kassa-local `YYYY-MM-DD`. */
    dailyReport: (day: string) => get<DailyReportResponse>(`/v1/reports/daily?day=${day}`),
    /** Late thresholds in minutes (director only); an omitted field keeps its value. */
    reportSettings: (body: Partial<ReportThresholds>) => post<{ thresholds: ReportThresholds }>('/v1/reports/settings', body),
    /** Kassa 0.1.15+ (manager, director; 404 before): closed bills of a kassa day, newest first, page by page. */
    bills: (day: string, cursor: string | null) => get<BillsResponse>(`/v1/reports/bills?${pageQuery(day, cursor)}`),
    /** Kassa 0.1.15+: who cancelled or discounted what that day (the audit log), newest first. */
    otkaz: (day: string, cursor: string | null) => get<OtkazResponse>(`/v1/reports/otkaz?${pageQuery(day, cursor)}`),
    /** Kassa 0.1.15+: the paired devices, newest pairing first. */
    devices: (cursor: string | null, limit?: number) =>
      get<DevicesResponse>(`/v1/devices?status=active${limit ? `&limit=${limit}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`),
    /** «Uzish»: the device's token and every session on it stop at once (it needs a new 6-digit code). */
    revokeDevice: (deviceId: string) => post<{ device: ListedDevice }>(`/v1/devices/${encodeURIComponent(deviceId)}/revoke`),
  };
}

/** `day` plus the previous page's opaque `next_cursor`, sent back unchanged. */
const pageQuery = (day: string, cursor: string | null) => `day=${day}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;

export type Api = ReturnType<typeof createApi>;

/** React Query keys, in one place so live-change invalidation hits exactly what the screens read. */
export const keys = {
  menu: ['menu'] as const,
  tables: ['tables'] as const,
  myOrders: ['orders', 'mine'] as const,
  order: (id: string) => ['order', id] as const,
  queue: (station: StationFilter) => ['queue', station] as const,
  stations: ['stations'] as const,
  stock: (station: string) => ['stock', station] as const,
  sales: (station: string) => ['sales', station] as const,
  batches: ['batches'] as const,
  batchTemplate: (menuItemId: string) => ['batchTemplate', menuItemId] as const,
  products: ['products'] as const,
  purchases: ['purchases'] as const,
  calls: ['calls'] as const,
  loginStaff: ['loginStaff'] as const,
  staff: ['staff'] as const,
  /** Under `staff`: invalidating the staff list refreshes the deleted list too. */
  deletedStaff: ['staff', 'deleted'] as const,
  alerts: (date: string) => ['alerts', date] as const,
  ratings: (from: string, to: string) => ['ratings', from, to] as const,
  report: (day: string) => ['report', day] as const,
  stationDays: (station: string) => ['stationDays', station] as const,
  spisat: (day: string, station: string) => ['spisat', day, station] as const,
  ombor: ['ombor'] as const,
  reservations: (day: string) => ['reservations', day] as const,
  reservationSettings: ['reservations', 'settings'] as const,
  bills: (day: string) => ['bills', day] as const,
  otkaz: (day: string) => ['otkaz', day] as const,
  devices: ['devices'] as const,
};
