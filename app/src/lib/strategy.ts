// BTC-ladder met ATH-pot: types, standaardwaarden en de voorbeeldberekening voor het aanmaakscherm.
// Puur (geen React), zodat het te testen is. De server voert de strategie echt uit.

export type Profile = 'conservatief' | 'gebalanceerd' | 'groei';
export type Phase = 'opbouw' | 'pot' | 'terugkoop';
export type Status = 'wacht' | 'nu' | 'uitgevoerd' | 'overgeslagen';

export type Rung = { step: number; price: number; pct: number; status: Status; at?: number; qty?: number; eur?: number; fill?: number; error?: string };
export type Tranche = { tranche: number; pct: number; price: number | null; status: Status; at?: number; qty?: number; eur?: number; error?: string };
export type Market = { price: number; dayChange?: number | null; rsiWeekly: number | null; sma200Dist: number | null; momentum30: number | null; atrPct: number | null; score: number | null };
export type Strategy = {
  id: string; name: string; active: boolean; created: number; phase: Phase; phaseName: string; profile: Profile;
  anchorAth: number; extendedAth: number; athTarget: number; why?: string; btc: number; avgPrice: number | null; pot: number;
  monthly: number; day: number; lastDca: string | null; maxOrder: number; top: number | null; wide: boolean; cycle: number;
  ladder: Rung[]; tranches: Tranche[]; log: { at: number; text: string; kind: 'info' | 'ok' | 'warning' }[];
  price: number | null; next: string | null; nextDca?: string | null; btcValue: number | null; lastCheck?: number;
};
export type StrategyState = {
  strategies: Strategy[]; market: Market | null;
  okx: { connected: boolean; demo: boolean; live: boolean; btc: number | null };
};

export const PROFILES: [Profile, string, string][] = [
  ['conservatief', 'Conservatief', 'Doel blijft de vorige top'],
  ['gebalanceerd', 'Gebalanceerd', 'Verlengt bij een sterke uitbraak'],
  ['groei', 'Groei', 'Ladder loopt door tot het hoge doel'],
];
export const DEFAULT_LADDER: { price: number; pct: number }[] = [
  { price: 80000, pct: 0.1 }, { price: 85000, pct: 0.1 }, { price: 90000, pct: 0.2 },
  { price: 95000, pct: 0.2 }, { price: 100000, pct: 0.2 }, { price: 120000, pct: 0.2 },
];
export const DEFAULT_TRANCHES = [0.17, 0.29, 0.42];

/** Wat de ladder oplevert als alle treden op hun koers worden geraakt (zoals de tabel in het plan). */
export function preview(btc: number, ladder: { price: number; pct: number }[]) {
  let rest = btc;
  let pot = 0;
  const rows = [...ladder].sort((a, b) => a.price - b.price).map((r) => {
    const sold = rest * r.pct;
    rest -= sold;
    pot += sold * r.price;
    return { ...r, sold, eur: sold * r.price, pot, rest, restPct: btc ? (rest / btc) * 100 : 0 };
  });
  return { rows, pot, rest };
}

/** Terugkoopkoersen onder een top. */
export const tranchePrices = (top: number, pcts: number[]) => pcts.map((p) => Math.round(top * (1 - p) * 100) / 100);

/** Na de top: de pot (plus maanden inleg) in drie delen terug in BTC. */
export function rebuy(pot: number, prices: number[]) {
  const part = pot / prices.length;
  return prices.reduce((a, p) => a + part / p, 0);
}

export const STATUS: Record<Status, string> = { wacht: 'Wacht', nu: 'Nu uitvoeren', uitgevoerd: 'Uitgevoerd', overgeslagen: 'Overgeslagen' };

/** Voorbeeld voor als er geen server is: halverwege de ladder. */
export function sampleState(): StrategyState {
  const now = Date.now() / 1000;
  const ladder: Rung[] = DEFAULT_LADDER.map((r, i) => ({ step: i + 1, ...r, status: i < 3 ? 'uitgevoerd' : 'wacht' }));
  const p = preview(0.021667, DEFAULT_LADDER);
  ladder.slice(0, 3).forEach((r, i) => Object.assign(r, { qty: p.rows[i].sold, eur: p.rows[i].eur, at: now - (3 - i) * 86400 * 9 }));
  return {
    market: { price: 92340, rsiWeekly: 61, sma200Dist: 8.4, momentum30: 6.1, atrPct: 2.6, score: 63 },
    okx: { connected: true, demo: true, live: false, btc: 0.01404 },
    strategies: [{
      id: 'voorbeeld', name: 'BTC-ladder', active: true, created: now - 86400 * 40, phase: 'opbouw', phaseName: 'Opbouw & verkoopladder',
      profile: 'gebalanceerd', anchorAth: 120000, extendedAth: 150000, athTarget: 120000,
      why: 'Gebalanceerd: doel € 120.000 (trendscore 63; verlengen vanaf 75 boven € 115.200).',
      btc: p.rows[2].rest, avgPrice: 60000, pot: p.rows[2].pot, monthly: 125, day: 1, lastDca: null, maxOrder: 1000, top: null,
      wide: false, cycle: 1, ladder,
      tranches: DEFAULT_TRANCHES.map((pct, i) => ({ tranche: i + 1, pct, price: null, status: 'wacht' })),
      log: [
        { at: now - 86400 * 9, text: `Trede 3: ${p.rows[2].sold.toFixed(6)} BTC verkocht voor € 315,90 (demo). Pot € 654,98.`, kind: 'ok' },
        { at: now - 86400 * 18, text: 'Trede 2: 0,001950 BTC verkocht voor € 165,75 (demo). Pot € 339,08.', kind: 'ok' },
      ],
      price: 92340, next: 'Trede 4: 20% verkopen op € 95.000', btcValue: p.rows[2].rest * 92340,
    }],
  };
}
