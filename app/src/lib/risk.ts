// Stresstest en weerbaarheid (in de geest van Ray Dalio: wees voorbereid op elk klimaat) en
// kosten (John Bogle: kosten zijn het enige rendement dat je zeker weet). Puur rekenwerk, te testen.
import type { Category, Position } from '../data/sample';
import { monthFactor, monthsToTarget } from './goals';
import { CATEGORY_NAMES, sumCategory } from './portfolio';

// ---------- Stresstest ----------

export type Scenario = {
  id: string;
  name: string;
  /** Wanneer dit ongeveer zo gebeurde. */
  when: string;
  /** Verandering in % per klasse (negatief = verlies). Cash bij inflatie = verlies aan koopkracht. */
  shock: Record<Category, number>;
  note: string;
};

/** Ruwe dalingen zoals ze historisch voorkwamen (top tot dal). Geen voorspelling. */
export const SCENARIOS: Scenario[] = [
  { id: 'crash', name: 'Beurscrash', when: 'zoals 2008', shock: { eq: -40, cr: -60, cash: 0, gold: 5 }, note: 'Wereldwijde aandelen verloren in 2008–2009 ongeveer 40–55% van top tot dal.' },
  { id: 'corona', name: 'Plotselinge paniek', when: 'zoals maart 2020', shock: { eq: -34, cr: -50, cash: 0, gold: -3 }, note: 'In vijf weken daalde de S&P 500 34%; binnen een half jaar stond hij weer op de top.' },
  { id: 'crypto', name: 'Cryptowinter', when: 'zoals 2022', shock: { eq: -10, cr: -75, cash: 0, gold: 0 }, note: 'Bitcoin daalde in 2022 ongeveer 75% vanaf de top van november 2021.' },
  { id: 'inflatie', name: 'Hoge inflatie', when: 'zoals 2022', shock: { eq: -18, cr: -60, cash: -10, gold: 0 }, note: 'Aandelen en obligaties daalden samen; spaargeld verloor ongeveer 10% koopkracht.' },
];

export type StressResult = {
  before: number;
  after: number;
  /** Verlies in euro (negatief getal). */
  change: number;
  changePct: number;
  byClass: { cls: Category; name: string; before: number; change: number }[];
};

export function stress(list: Position[], s: Scenario): StressResult {
  const byClass = CATEGORY_NAMES.map(([cls, name]) => {
    const before = sumCategory(list, cls);
    return { cls, name, before, change: (before * s.shock[cls]) / 100 };
  });
  const before = byClass.reduce((a, r) => a + r.before, 0);
  const change = byClass.reduce((a, r) => a + r.change, 0);
  return { before, after: before + change, change, changePct: before ? (change / before) * 100 : 0, byClass };
}

/** Maanden tot je weer op `target` staat, met maandinleg en verwacht rendement (max. 60 jaar). */
export const recoveryMonths = (after: number, target: number, monthly: number, yearlyPct: number) =>
  monthsToTarget(after, monthly, yearlyPct, target);

/** Hoeveel maanden later je je FIRE-doel haalt na zo'n klap. */
export function fireDelay(total: number, after: number, monthly: number, yearlyPct: number, fire: number): number {
  return monthsToTarget(after, monthly, yearlyPct, fire) - monthsToTarget(total, monthly, yearlyPct, fire);
}

/** Het scenario met het grootste verlies. */
export function worstCase(list: Position[]): { scenario: Scenario; result: StressResult } {
  return SCENARIOS.map((scenario) => ({ scenario, result: stress(list, scenario) })).sort((a, b) => a.result.change - b.result.change)[0];
}

// ---------- Weerbaarheid ----------

export type Level = 'sterk' | 'redelijk' | 'kwetsbaar';
export type Check = { id: string; label: string; value: string; level: Level; why: string };

const lvl = (v: number, good: number, ok: number, higherIsBetter = false): Level =>
  higherIsBetter ? (v >= good ? 'sterk' : v >= ok ? 'redelijk' : 'kwetsbaar') : v <= good ? 'sterk' : v <= ok ? 'redelijk' : 'kwetsbaar';
const p1 = (v: number) => `${v.toFixed(1).replace('.', ',')}%`;

/** Vier eenvoudige, uitlegbare toetsen. Een brede ETF telt als gespreid; één aandeel of munt niet. */
export function resilience(list: Position[], bufferTarget: number): { checks: Check[]; score: number; level: Level } {
  const total = list.reduce((a, p) => a + p.value, 0);
  const invested = list.filter((p) => p.cat === 'eq' || p.cat === 'cr');
  const investedTotal = invested.reduce((a, p) => a + p.value, 0);
  const single = invested.filter((p) => p.cls !== 'ETF').sort((a, b) => b.value - a.value)[0];
  const singlePct = single && total ? (single.value / total) * 100 : 0;
  const cryptoPct = total ? (sumCategory(list, 'cr') / total) * 100 : 0;
  const etfPct = investedTotal ? (invested.filter((p) => p.cls === 'ETF').reduce((a, p) => a + p.value, 0) / investedTotal) * 100 : 0;
  const cash = sumCategory(list, 'cash');
  const bufferPct = bufferTarget ? (cash / bufferTarget) * 100 : 100;

  const checks: Check[] = [
    { id: 'single', label: 'Grootste losse positie', value: single ? `${single.tk} · ${p1(singlePct)}` : '—', level: lvl(singlePct, 10, 20),
      why: 'Eén aandeel of munt kan bijna helemaal wegvallen. Boven 10% van je vermogen voel je dat flink.' },
    { id: 'crypto', label: 'Crypto-aandeel', value: p1(cryptoPct), level: lvl(cryptoPct, 10, 25),
      why: 'Crypto daalde in elke cryptowinter 70–85%. Houd het op een deel dat je zo\'n klap kunt laten zitten.' },
    { id: 'etf', label: "Breed gespreid via ETF's", value: p1(etfPct), level: lvl(etfPct, 50, 25, true),
      why: 'Een wereld-ETF spreidt over duizenden bedrijven. Hoe groter dat deel van je belegd vermogen, hoe rustiger.' },
    { id: 'buffer', label: 'Noodbuffer', value: p1(Math.min(bufferPct, 999)), level: lvl(bufferPct, 100, 50, true),
      why: 'Met een volle buffer hoef je in een crash nooit te verkopen om rekeningen te betalen.' },
  ];
  const points = checks.reduce((a, c) => a + (c.level === 'sterk' ? 2 : c.level === 'redelijk' ? 1 : 0), 0);
  const score = Math.round((points / (checks.length * 2)) * 100);
  return { checks, score, level: score >= 75 ? 'sterk' : score >= 45 ? 'redelijk' : 'kwetsbaar' };
}

// ---------- Kosten ----------

/** Lopende kosten (TER, % per jaar) van veelgebruikte ETF's. Onbekende ETF's worden apart genoemd. */
export const TER: Record<string, number> = {
  VWCE: 0.22, VWRL: 0.22, VWRA: 0.22, IWDA: 0.2, EUNL: 0.2, SWDA: 0.2, IUSQ: 0.2, SSAC: 0.2,
  SXR8: 0.07, CSPX: 0.07, VUSA: 0.07, VUAA: 0.07, EMIM: 0.18, IS3N: 0.18, VFEM: 0.22,
  SPYI: 0.17, SPPW: 0.12, XDWD: 0.19, ZPRV: 0.3, IQQH: 0.65,
};

export type FundCost = { tk: string; name: string; value: number; ter: number; yearly: number };

export type Costs = {
  funds: FundCost[];
  /** ETF's waarvan de app de kosten niet kent. */
  unknown: string[];
  /** Fondskosten per jaar in euro. */
  yearly: number;
  /** Fondskosten als % van je hele vermogen. */
  pctOfTotal: number;
};

export function fundCosts(list: Position[]): Costs {
  const total = list.reduce((a, p) => a + p.value, 0);
  const etfs = list.filter((p) => p.cls === 'ETF');
  const funds = etfs
    .filter((p) => TER[p.tk] != null)
    .map((p) => ({ tk: p.tk, name: p.name, value: p.value, ter: TER[p.tk], yearly: (p.value * TER[p.tk]) / 100 }))
    .sort((a, b) => b.yearly - a.yearly);
  const yearly = funds.reduce((a, f) => a + f.yearly, 0);
  return { funds, unknown: etfs.filter((p) => TER[p.tk] == null).map((p) => p.tk), yearly, pctOfTotal: total ? (yearly / total) * 100 : 0 };
}

/** Waarde na `months` maanden met maandinleg en jaarrendement. */
export function futureValue(start: number, monthly: number, yearlyPct: number, months: number): number {
  let v = start;
  for (let m = 0; m < months; m++) v = v * monthFactor(yearlyPct) + monthly;
  return v;
}

/** Wat kosten (in % per jaar van je vermogen) je kosten tot je FIRE-datum: in euro en in maanden. */
export function costImpact(total: number, monthly: number, yearlyPct: number, fire: number, costPct: number) {
  const gross = monthsToTarget(total, monthly, yearlyPct, fire);
  const net = monthsToTarget(total, monthly, yearlyPct - costPct, fire);
  const horizon = Math.min(gross, 720);
  return {
    /** Verschil in vermogen op je (oorspronkelijke) FIRE-datum. */
    euros: futureValue(total, monthly, yearlyPct, horizon) - futureValue(total, monthly, yearlyPct - costPct, horizon),
    months: net - gross,
    /** Hetzelfde over 30 jaar, voor wie zijn FIRE-doel al haalt. */
    euros30: futureValue(total, monthly, yearlyPct, 360) - futureValue(total, monthly, yearlyPct - costPct, 360),
  };
}
