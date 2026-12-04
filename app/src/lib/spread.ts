// Spreiding: hoe goed je beleggingen (aandelen, ETF's, crypto) over verschillende dingen verdeeld zijn.
// Bankgeld telt hier niet mee: dat is geen belegging. Puur rekenwerk, zodat het te testen is.
import type { Position } from '../data/sample';

/** Fondsen die zelf al over honderden tot duizenden bedrijven spreiden. */
const BROAD = /all[- ]?world|msci world|ftse|s&p ?500|total (world|market)|acwi|developed world|emerging|stoxx 600|core msci/i;

export const isBroad = (p: Pick<Position, 'cls' | 'name'>) => p.cls === 'ETF' && BROAD.test(p.name);

/** Een brede ETF telt bij het "effectief aantal" als zoveel losse posities. */
const BROAD_WEIGHT = 25;

export type SpreadLevel = 'goed' | 'redelijk' | 'geconcentreerd';
export type SpreadCheck = { id: string; label: string; value: string; level: SpreadLevel; tip: string };
/** `level`: groen = prima, goud = aan de grote kant, rood = te groot. Een breed fonds is altijd prima. */
export type Slice = { id: string; tk: string; name: string; value: number; pct: number; broad: boolean; level: SpreadLevel };

export type Spread = {
  total: number;
  /** Per positie, grootste eerst. */
  slices: Slice[];
  stocksPct: number;
  cryptoPct: number;
  broadPct: number;
  /** Hoeveel gelijke posities je spreiding waard is (hoger = beter gespreid). */
  effective: number;
  score: number;
  level: SpreadLevel;
  checks: SpreadCheck[];
  headline: string;
};

const p1 = (v: number) => `${Math.round(v)}%`;

function lvl(v: number, good: number, ok: number, higherIsBetter = false): SpreadLevel {
  if (higherIsBetter) return v >= good ? 'goed' : v >= ok ? 'redelijk' : 'geconcentreerd';
  return v <= good ? 'goed' : v <= ok ? 'redelijk' : 'geconcentreerd';
}

export function spread(positions: Position[]): Spread | null {
  const list = positions.filter((p) => (p.cat === 'eq' || p.cat === 'cr') && p.value > 0);
  const total = list.reduce((s, p) => s + p.value, 0);
  if (!list.length || total <= 0) return null;

  // Dezelfde munt of hetzelfde aandeel bij twee brokers telt als één positie.
  const byTk = new Map<string, Slice>();
  for (const p of list) {
    const cur = byTk.get(p.tk);
    if (cur) cur.value += p.value;
    else byTk.set(p.tk, { id: p.id, tk: p.tk, name: p.name, value: p.value, pct: 0, broad: isBroad(p), level: 'goed' });
  }
  const slices = [...byTk.values()]
    .map((s) => {
      const pct = (s.value / total) * 100;
      return { ...s, pct, level: s.broad ? ('goed' as const) : lvl(pct, 10, 20) };
    })
    .sort((a, b) => b.value - a.value);

  const cryptoPct = (list.filter((p) => p.cat === 'cr').reduce((s, p) => s + p.value, 0) / total) * 100;
  const broadPct = slices.filter((s) => s.broad).reduce((s, x) => s + x.pct, 0);
  // Effectief aantal = 1 / Σ(gewicht²). Een brede ETF verdelen we over BROAD_WEIGHT stukjes.
  const hhi = slices.reduce((s, x) => {
    const w = x.pct / 100;
    return s + (x.broad ? (w * w) / BROAD_WEIGHT : w * w);
  }, 0);
  const effective = hhi > 0 ? 1 / hhi : 0;
  const single = slices.find((s) => !s.broad);

  const checks: SpreadCheck[] = [
    {
      id: 'broad', label: "Breed via ETF's", value: p1(broadPct), level: lvl(broadPct, 50, 25, true),
      tip: "Een wereld- of S&P 500-ETF spreidt over honderden bedrijven tegelijk. Dat is de makkelijkste manier om goed gespreid te zijn.",
    },
    {
      id: 'single', label: 'Grootste losse positie', value: single ? `${single.tk} · ${p1(single.pct)}` : '—', level: single ? lvl(single.pct, 10, 20) : 'goed',
      tip: 'Eén bedrijf of munt kan flink dalen. Houd elke losse positie liefst onder de 10% van je beleggingen.',
    },
    {
      id: 'crypto', label: 'Crypto', value: p1(cryptoPct), level: lvl(cryptoPct, 15, 30),
      tip: 'Crypto beweegt veel harder dan aandelen. Een kleiner deel maakt je beleggingen rustiger.',
    },
    {
      id: 'effective', label: 'Effectief aantal posities', value: effective >= 99 ? '99+' : String(Math.round(effective)), level: lvl(effective, 20, 8, true),
      tip: 'Zoveel even grote posities is je spreiding waard. Een brede ETF telt als veel posities tegelijk.',
    },
  ];

  const points = { goed: 25, redelijk: 13, geconcentreerd: 0 };
  const score = checks.reduce((s, c) => s + points[c.level], 0);
  const level: SpreadLevel = score >= 75 ? 'goed' : score >= 45 ? 'redelijk' : 'geconcentreerd';
  // Het belangrijkste aandachtspunt eerst: één grote positie weegt zwaarder dan te weinig ETF's.
  const order = ['single', 'crypto', 'broad', 'effective'];
  const byPriority = [...checks].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const weakest = byPriority.find((c) => c.level === 'geconcentreerd') ?? byPriority.find((c) => c.level === 'redelijk');
  const headline = level === 'goed'
    ? 'Je bent goed gespreid. Een tegenvaller bij één bedrijf of munt kun je makkelijk opvangen.'
    : weakest?.id === 'single' ? `Veel hangt af van ${single?.tk}. Bijkopen in een brede ETF maakt je minder afhankelijk.`
      : weakest?.id === 'crypto' ? 'Crypto is een groot deel van je beleggingen. Dat maakt de schommelingen groot.'
        : weakest?.id === 'broad' ? "Je spreiding hangt vooral aan losse aandelen. Een wereld-ETF erbij spreidt meteen over duizenden bedrijven."
          : 'Je spreiding kan beter: verdeel nieuwe inleg over meer en bredere beleggingen.';
  return { total, slices, stocksPct: 100 - cryptoPct, cryptoPct, broadPct, effective, score, level, checks, headline };
}
