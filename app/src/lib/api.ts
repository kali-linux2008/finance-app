// Praten met je eigen Meridian-server. Elk verzoek heeft een tijdslimiet en een begrijpelijke foutmelding.
import type { Category, NamedAmount, Outside, Position, Source } from '../data/sample';
import type { ServerManual, ServerOrder } from './rebalance';
import type { Profile, Strategy, StrategyState } from './strategy';
import type { Period } from './series';
import { connectionSafety } from './security';
import type { Candle, OrderType, Quote, Side } from './trade';

export type ServerConfig = { url: string; token: string };

export type PortfolioResponse = {
  asOf: number;
  total: number;
  dayChange: number | null;
  invested: number;
  cost: number;
  positions: Position[];
  sources: Source[];
  outside: Outside | null;
  warnings: string[];
};

export type Point = { t: number; v: number };

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/** "192.168.1.20:8000" → "http://192.168.1.20:8000" (zonder / aan het eind). */
export function normalizeUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  return url;
}

async function request<T>(url: string, init: RequestInit = {}, timeoutMs = 15000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: ctrl.signal });
  } catch {
    throw new ApiError('Server niet bereikbaar. Staat hij aan en zit je telefoon op hetzelfde netwerk?');
  } finally {
    clearTimeout(timer);
  }
  let body: { detail?: string } & Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    // geen JSON: dan is dit waarschijnlijk niet de Meridian-server
  }
  if (!res.ok) throw new ApiError(typeof body.detail === 'string' ? body.detail : `Server gaf fout ${res.status}`, res.status);
  return body as T;
}

const auth = (cfg: ServerConfig) => ({ headers: { Authorization: `Bearer ${cfg.token}` } });

export async function checkServer(url: string): Promise<void> {
  const h = await request<{ name?: string }>(`${url}/api/health`, {}, 8000);
  if (h.name !== 'meridian') throw new ApiError('Op dit adres draait geen Meridian-server.');
}

export async function pairDevice(url: string, code: string, device: string): Promise<string> {
  // Je sleutel geeft toegang tot handelen. Nooit leesbaar over het open internet sturen.
  if (connectionSafety(url) === 'open') {
    throw new Error('Dit adres is onversleuteld via internet. Gebruik je Tailscale-adres (100.…) of een https-adres.');
  }
  const r = await request<{ token: string }>(`${url}/api/koppel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: code.replace(/\s/g, ''), device }),
  });
  return r.token;
}

export const getPortfolio = (cfg: ServerConfig, refresh = false) =>
  request<PortfolioResponse>(`${cfg.url}/api/portfolio${refresh ? '?refresh=true' : ''}`, auth(cfg), 30000);

export const getHistory = async (cfg: ServerConfig, period: Period) =>
  (await request<{ points: Point[] }>(`${cfg.url}/api/history?period=${period}`, auth(cfg))).points;

/** Tijdgewogen rendement (index, start 100) zonder je inleg, met de S&P 500 in euro ernaast. */
export type Performance = {
  points: Point[]; bench: Point[]; twr: number | null; annual: number | null; years: number;
  benchName: string; benchTwr: number | null;
};
export const getPerformance = (cfg: ServerConfig, period: Period) =>
  request<Performance>(`${cfg.url}/api/prestatie?period=${period}`, auth(cfg), 20000);

/** Hoe ver een markt onder zijn top staat (cyclus-thermometer). */
export type Market = { id: 'spx' | 'btc'; name: string; price: number; ath: number; athT: number; drawdown: number; change1y: number | null };
export const getCycle = async (cfg: ServerConfig) =>
  (await request<{ markets: Market[] }>(`${cfg.url}/api/cyclus`, auth(cfg), 20000)).markets;

export const getCandles = async (cfg: ServerConfig, ccy: string, period: Period) =>
  (await request<{ points: Point[] }>(`${cfg.url}/api/candles/${encodeURIComponent(ccy)}?period=${period}`, auth(cfg), 20000)).points;

// Handelen (oefenaccount). De server controleert alles nog een keer; de app is alleen het scherm.
export type TradeInfo = { connected: { t212: boolean; okx: boolean }; live: boolean; dayMax: number; usedToday: number };
export type OrderResult = { ok: boolean; demo: boolean; broker: string; brokerName: string; orderId: string | null; qty: number | null; limit: number | null; message: string | null };
export type OpenOrder = {
  id: string; broker: 't212' | 'okx'; symbol: string; tk: string; side: 'kopen' | 'verkopen'; type: 'markt' | 'limiet';
  qty: number; filled: number; limit: number | null; cur?: string; status: string; created: string | number | null;
};
export type Broker = { id: 't212' | 'okx'; name: string; connected: boolean; demo: boolean; error: string | null };

const post = (cfg: ServerConfig, body: unknown) => ({
  method: 'POST',
  headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const getTradeQuote = (cfg: ServerConfig, posId: string) =>
  request<Quote>(`${cfg.url}/api/handel/positie/${encodeURIComponent(posId)}`, auth(cfg), 30000);

export const getOhlc = async (cfg: ServerConfig, ccy: string) =>
  (await request<{ candles: (Candle & { t: number })[] }>(`${cfg.url}/api/candles/${encodeURIComponent(ccy)}/ohlc`, auth(cfg))).candles;

export const placeOrder = (cfg: ServerConfig, o: { posId: string; side: Side; amount: number; type: OrderType; limitPct: number; requestId: string }) =>
  request<OrderResult>(`${cfg.url}/api/handel/order`, post(cfg, o), 30000);

export const getOrders = (cfg: ServerConfig) =>
  request<{ orders: OpenOrder[]; brokers: Broker[] }>(`${cfg.url}/api/handel/orders`, auth(cfg), 30000);

export const cancelOrder = (cfg: ServerConfig, id: string) =>
  request<{ ok: boolean }>(`${cfg.url}/api/handel/orders/annuleer`, post(cfg, { id }), 30000);

export const amendOrder = (cfg: ServerConfig, id: string, limit: number) =>
  request<{ ok: boolean; id: string }>(`${cfg.url}/api/handel/orders/limiet`, post(cfg, { id, limit }), 30000);

// Periodiek inleggen
export type PlanLine = { posId: string; amount: number; tk?: string; name?: string };
export type Plan = { active: boolean; day: number; lines: PlanLine[] };
export type PlanRun = {
  month: string; at: number; total: number; ok: boolean; message: string | null;
  lines: (PlanLine & { ok: boolean; message: string | null })[];
};
export type PlanState = { plan: Plan; total: number; enabled: boolean; monthMax: number; nextRun: number | null; runs: PlanRun[] };

export const getPlan = (cfg: ServerConfig) => request<PlanState>(`${cfg.url}/api/plan`, auth(cfg));

export const savePlan = (cfg: ServerConfig, plan: Plan) =>
  request<PlanState>(`${cfg.url}/api/plan`, { ...post(cfg, plan), method: 'PUT' }, 30000);


// Meldingen (de app haalt ze zelf op)
export type ServerEvent = { id: number; at: number; title: string; body: string; kind: 'ok' | 'warning' | 'info' | 'csv' };

export const getEvents = async (cfg: ServerConfig, after = 0) =>
  (await request<{ events: ServerEvent[] }>(`${cfg.url}/api/meldingen?na=${after}`, auth(cfg), 15000)).events;

// App-updates: de nieuwste APK die op je server is gebouwd.
export type AppBuild = { versionCode: number; version: string; built: number | null; size: number; sha256: string | null };

export const getAppBuild = async (cfg: ServerConfig) =>
  (await request<{ available: AppBuild | null }>(`${cfg.url}/api/app`, auth(cfg), 10000)).available;

// Koersalerts en volglijst (eigen bezit en crypto via OKX)
export type PriceAlert = {
  id: string; key: string; tk: string; name: string; cur: string;
  dir: 'boven' | 'onder'; price: number; repeat: boolean; created: number; armed?: boolean;
};
export type PriceQuote = { key: string; tk: string; name: string; price: number; cur: string; chg: number | null; cat?: string; own?: boolean; alerts: PriceAlert[] };
export type WatchItem = { key: string; tk: string; name: string; cat?: string; price: number | null; cur: string | null; chg: number | null; spark: number[] | null };
export type WatchState = { items: WatchItem[]; alerts: PriceAlert[] };
export type SearchResult = { key: string; tk: string; name: string; cat: string; own: boolean };

export const getQuote = (cfg: ServerConfig, key: string) =>
  request<PriceQuote>(`${cfg.url}/api/koers?key=${encodeURIComponent(key)}`, auth(cfg), 30000);

export const getAlerts = async (cfg: ServerConfig) =>
  (await request<{ alerts: PriceAlert[] }>(`${cfg.url}/api/alerts`, auth(cfg))).alerts;

export const addAlert = (cfg: ServerConfig, a: { key: string; dir: 'boven' | 'onder'; price: number; repeat: boolean }) =>
  request<{ alert: PriceAlert; alerts: PriceAlert[] }>(`${cfg.url}/api/alerts`, post(cfg, a), 30000);

export const removeAlert = async (cfg: ServerConfig, id: string) =>
  (await request<{ alerts: PriceAlert[] }>(`${cfg.url}/api/alerts/verwijder`, post(cfg, { id }))).alerts;

export const getWatch = (cfg: ServerConfig) => request<WatchState>(`${cfg.url}/api/volglijst`, auth(cfg), 30000);

export const addWatch = (cfg: ServerConfig, key: string) => request<WatchState>(`${cfg.url}/api/volglijst`, post(cfg, { key }), 30000);

export const removeWatch = (cfg: ServerConfig, key: string) =>
  request<WatchState>(`${cfg.url}/api/volglijst/verwijder`, post(cfg, { key }), 30000);

export const searchInstruments = async (cfg: ServerConfig, q: string) =>
  (await request<{ results: SearchResult[] }>(`${cfg.url}/api/zoek?q=${encodeURIComponent(q)}`, auth(cfg), 20000)).results;

// Rabobank-CSV: saldi uit een gedownload bestand (bijv. je spaarrekening).
export type CsvState = {
  accounts: { iban: string; balance: number; date: string; kind?: string | null }[];
  uploaded: number | null; reminder: string; found?: number; newTransactions?: number; card?: { last4: string; owed: number; date: string | null };
};

export const getBankCsv = (cfg: ServerConfig) => request<CsvState>(`${cfg.url}/api/bank/csv`, auth(cfg));

export const uploadBankCsv = (cfg: ServerConfig, text: string) =>
  request<CsvState>(`${cfg.url}/api/bank/csv`, post(cfg, { text }), 30000);

/** Rekeningafschrift (PDF) uit de Rabo-app. Op de telefoon gaat het bestand rechtstreeks van schijf naar de server. */
export async function uploadBankPdf(cfg: ServerConfig, uri: string, native: boolean): Promise<CsvState> {
  const url = `${cfg.url}/api/bank/pdf`;
  const headers = { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/pdf' };
  if (!native) return request<CsvState>(url, { method: 'POST', headers, body: await (await fetch(uri)).blob() }, 120000);
  const FS = await import('expo-file-system/legacy');
  let res: { status: number; body: string };
  try {
    res = await FS.uploadAsync(url, uri, { httpMethod: 'POST', uploadType: FS.FileSystemUploadType.BINARY_CONTENT, headers });
  } catch {
    throw new ApiError('Server niet bereikbaar. Staat hij aan en zit je telefoon op hetzelfde netwerk?');
  }
  let body: { detail?: string } & Record<string, unknown> = {};
  try {
    body = JSON.parse(res.body);
  } catch {
    // geen JSON
  }
  if (res.status >= 400) throw new ApiError(typeof body.detail === 'string' ? body.detail : `Server gaf fout ${res.status}`, res.status);
  return body as unknown as CsvState;
}

// Herbalanceren: doel per klasse, en wat je moet doen om daar te komen.
export type RebalanceState = {
  targets: Record<Category, number> | null;
  current: Record<Category, number>;
  amount?: number;
  buyOnly: { cls: Category; name: string; amount: number }[] | null;
  proposals: { orders: ServerOrder[]; manual: ServerManual[] } | null;
};
export type RebalanceResult = ServerOrder & { ok: boolean; message: string | null };

export const getRebalance = (cfg: ServerConfig) => request<RebalanceState>(`${cfg.url}/api/herbalanceren`, auth(cfg), 30000);

export const saveTargets = (cfg: ServerConfig, targets: Record<Category, number>) =>
  request<{ targets: Record<Category, number> }>(`${cfg.url}/api/herbalanceren`, { ...post(cfg, { targets }), method: 'PUT' });

export const executeRebalance = (cfg: ServerConfig, orders: ServerOrder[], requestId: string) =>
  request<{ results: RebalanceResult[]; ok: boolean }>(`${cfg.url}/api/herbalanceren/uitvoeren`, post(cfg, { orders, requestId }), 120000);

// Meldingen-instellingen: welke soorten aan staan en je FIRE-doel.
export type NotifySettings = {
  types: Record<string, boolean>;
  labels: Record<string, string>;
  goal: number;
  move: number;
  csvReminder: string;
};

export const getNotifySettings = (cfg: ServerConfig) => request<NotifySettings>(`${cfg.url}/api/meldingen/instellingen`, auth(cfg));

export const saveNotifySettings = (cfg: ServerConfig, s: { types?: Record<string, boolean>; goal?: number; move?: number }) =>
  request<NotifySettings>(`${cfg.url}/api/meldingen/instellingen`, { ...post(cfg, s), method: 'PUT' });

// Strategieën: BTC-ladder met ATH-pot (de server voert hem uit op OKX).
export type NewStrategy = {
  name?: string; btc: number; avgPrice?: number; monthly: number; day: number; profile: Profile;
  anchorAth: number; extendedAth: number; maxOrder: number; ladder: { price: number; pct: number }[];
  tranches: number[]; executeNow: number[];
};

export const getStrategies = (cfg: ServerConfig) => request<StrategyState>(`${cfg.url}/api/strategie`, auth(cfg), 30000);

export const createStrategy = (cfg: ServerConfig, s: NewStrategy) =>
  request<Strategy>(`${cfg.url}/api/strategie`, post(cfg, s), 30000);

export const updateStrategy = (cfg: ServerConfig, id: string, change: { active?: boolean; monthly?: number; maxOrder?: number; profile?: Profile }) =>
  request<Strategy>(`${cfg.url}/api/strategie/${encodeURIComponent(id)}`, { ...post(cfg, change), method: 'PUT' });

export const deleteStrategy = (cfg: ServerConfig, id: string) =>
  request<{ ok: boolean }>(`${cfg.url}/api/strategie/${encodeURIComponent(id)}/verwijder`, post(cfg, {}));

// Profiel: naam en doelen (op de server bewaard).
export type UserProfile = { name: string; monthly: number; returnPct: number; buffer: number; fire: number };

export const getProfile = (cfg: ServerConfig) => request<UserProfile>(`${cfg.url}/api/profiel`, auth(cfg));

export const saveProfile = (cfg: ServerConfig, change: Partial<UserProfile>) =>
  request<UserProfile>(`${cfg.url}/api/profiel`, { ...post(cfg, change), method: 'PUT' });

// Bank: per maand waar je geld heen ging, en de transacties van één maand.
// Gekoppelde telefoons: bekijken en er één ontkoppelen (bijv. als je telefoon kwijt is).
export type Device = { id: string; name: string; created: number; lastSeen: number | null; current: boolean };
export const getDevices = (cfg: ServerConfig) => request<{ devices: Device[] }>(`${cfg.url}/api/apparaten`, auth(cfg));
export const removeDevice = (cfg: ServerConfig, id: string) =>
  request<{ devices: Device[] }>(`${cfg.url}/api/apparaten/${encodeURIComponent(id)}`, { ...auth(cfg), method: 'DELETE' });

export type BankCategory = 't212' | 'okx' | 'abo' | 'eigen' | 'in' | 'uit';
export type BankMonth = { month: string } & Record<BankCategory, number>;
export type BankSummary = {
  categories: Record<BankCategory, string>; months: BankMonth[]; invested: Record<'t212' | 'okx' | 'abo', number>;
  since: string | null; count: number; current: string;
};
export type BankTx = { date: string; amount: number; name: string | null; descr: string | null; cat: BankCategory; group?: string | null; account: string };
export type Spending = { group: string; name: string; amount: number };

export const getBankSummary = (cfg: ServerConfig, months = 12) =>
  request<BankSummary>(`${cfg.url}/api/bank/overzicht?maanden=${months}`, auth(cfg));

export type Recurring = { name: string; group: string; groupName: string; amount: number; perMonth: number; months: number; last: string; next: string | null };
export type RecurringState = { items: Recurring[]; perMonth: number; perYear: number; since: string };
export const getRecurring = (cfg: ServerConfig) => request<RecurringState>(`${cfg.url}/api/bank/vast`, auth(cfg));

/** Wat je zelf invult: goud, pensioen, woning, overige bezittingen en schulden. */
export type ManualState = {
  gold_grams: number;
  pension: { name: string; value: number } | null;
  home: { woz: number; mortgage: number; note: string } | null;
  assets: NamedAmount[];
  debts: NamedAmount[];
};
export const getManual = (cfg: ServerConfig) => request<ManualState>(`${cfg.url}/api/handmatig`, auth(cfg));
export const saveManual = (cfg: ServerConfig, change: Partial<ManualState>) =>
  request<ManualState>(`${cfg.url}/api/handmatig`, { ...post(cfg, change), method: 'PUT' });

export const getBankMonth = (cfg: ServerConfig, month: string) =>
  request<{ transactions: BankTx[]; spending: Spending[] }>(`${cfg.url}/api/bank/transacties?maand=${month}`, auth(cfg));

// Inkomen (dividend van Trading 212), Box 3 en het jaaroverzicht.
export type Dividend = { tk: string; date: string; amount: number };
export type IncomeState = {
  months: { month: string; amount: number }[];
  byTicker: { tk: string; total: number; count: number; last: string }[];
  expected: { month: string; tk: string; amount: number }[];
  total12m: number; recent: Dividend[]; connected: boolean; error: string | null;
};
export type Box3State = {
  year: number;
  peil: { bank: number | null; other: number | null; total: number; at: number; exact: boolean; splitGuessed?: boolean } | null;
  params: { free: number; bank: number; other: number; rate: number } | null;
  estimate: { grondslag: number; rendement: number; effectief: number; belastbaar: number; voordeel: number; belasting: number } | null;
  current: { bank: number; other: number; total: number } | null;
};
export type ReportMonth = { month: string; start: number | null; end: number | null; inleg: number; dividend: number; in: number; uit: number; result: number | null };
export type Report = {
  year: number; months: ReportMonth[]; start: number | null; end: number | null; inleg: number; dividend: number;
  in: number; uit: number; result: number | null; resultPct: number | null;
};

export const getIncome = (cfg: ServerConfig) => request<IncomeState>(`${cfg.url}/api/inkomen`, auth(cfg), 30000);
export const getBox3 = (cfg: ServerConfig, year?: number) => request<Box3State>(`${cfg.url}/api/box3${year ? `?jaar=${year}` : ''}`, auth(cfg), 30000);
export const getReport = (cfg: ServerConfig, year: number) => request<Report>(`${cfg.url}/api/rapport?jaar=${year}`, auth(cfg), 30000);
