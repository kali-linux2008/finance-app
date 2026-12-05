// Kerncijfers zoals professionals ze lezen (rendement, volatiliteit, max. daling, Sharpe, vs. markt)
// en de korte "briefing" op het Overzicht. Puur rekenwerk, zodat het te testen is.
// Let op: het verloop van je vermogen bevat ook stortingen. Bij echte data zijn deze cijfers dus een
// benadering, totdat de server een tijdgewogen rendement bijhoudt.
import type { Category, Position } from '../data/sample';
import { rows, shift, type Targets, current } from './rebalance';

/** Risicovrije rente voor de Sharpe-ratio, in % per jaar (ongeveer de spaarrente). */
export const RISK_FREE = 2;

/** Rendement in % van het eerste naar het laatste punt. */
export function totalReturn(arr: number[]): number | null {
  if (arr.length < 2 || !arr[0]) return null;
  return (arr[arr.length - 1] / arr[0] - 1) * 100;
}

/** Jaarlijkse volatiliteit in %: standaardafwijking van de stapjes, opgeschaald naar een jaar. */
export function volatility(arr: number[], perYear: number): number | null {
  if (arr.length < 3) return null;
  const steps: number[] = [];
  for (let i = 1; i < arr.length; i++) if (arr[i - 1]) steps.push(arr[i] / arr[i - 1] - 1);
  if (steps.length < 2) return null;
  const mean = steps.reduce((a, r) => a + r, 0) / steps.length;
  const variance = steps.reduce((a, r) => a + (r - mean) ** 2, 0) / (steps.length - 1);
  return Math.sqrt(variance) * Math.sqrt(perYear) * 100;
}

/** Grootste daling vanaf een top, in % (negatief of 0). */
export function maxDrawdown(arr: number[]): number | null {
  if (arr.length < 2) return null;
  let peak = arr[0];
  let worst = 0;
  for (const v of arr) {
    peak = Math.max(peak, v);
    if (peak) worst = Math.min(worst, (v / peak - 1) * 100);
  }
  return worst;
}

/** (rendement − risicovrij) / volatiliteit. */
export function sharpe(returnPct: number | null, volPct: number | null, rf = RISK_FREE): number | null {
  if (returnPct == null || !volPct) return null;
  return (returnPct - rf) / volPct;
}

export type Metrics = {
  /** Rendement over de periode, in %. */
  ret: number | null;
  /** Verschil met de benchmark in procentpunt, of null zonder benchmark. */
  alpha: number | null;
  vol: number | null;
  mdd: number | null;
  sharpe: number | null;
};

export type Pt = { t: number; v: number };
const YEAR_S = 365.25 * 86400;

/** Eén punt per dag (de laatste meting), zodat de vele metingen van vandaag niet zwaarder tellen. */
export function daily(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const prev = out[out.length - 1];
    if (prev && Math.floor(prev.t / 86400) === Math.floor(p.t / 86400)) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

/** Jaarlijkse volatiliteit in % uit metingen met tijdstip; werkt ook als er dagen ontbreken. */
export function volatilityTimed(points: Pt[]): number | null {
  if (points.length < 3) return null;
  let sum = 0;
  let years = 0;
  for (let i = 1; i < points.length; i++) {
    const dt = (points[i].t - points[i - 1].t) / YEAR_S;
    if (dt <= 0 || !points[i - 1].v || points[i].v <= 0) continue;
    const r = Math.log(points[i].v / points[i - 1].v);
    sum += r * r;
    years += dt;
  }
  return years > 0 ? Math.sqrt(sum / years) * 100 : null;
}

/** Kerncijfers uit het tijdgewogen verloop van de server (met tijdstippen). `years`: hoe lang de reeks is. */
export function metricsFromPoints(pfRaw: Pt[], benchRaw: Pt[]): Metrics & { years: number } {
  const pf = daily(pfRaw);
  const bench = benchRaw.length === pfRaw.length ? daily(benchRaw) : [];
  const years = pf.length > 1 ? (pf[pf.length - 1].t - pf[0].t) / YEAR_S : 0;
  const ret = totalReturn(pf.map((p) => p.v));
  const b = bench.length === pf.length ? totalReturn(bench.map((p) => p.v)) : null;
  const vol = volatilityTimed(pf);
  // Sharpe vraagt een rendement per jaar. Onder een half jaar is omrekenen naar een jaar niet eerlijk.
  const annual = ret != null && years >= 0.5 ? ((1 + ret / 100) ** (1 / years) - 1) * 100 : null;
  return { ret, alpha: ret != null && b != null ? ret - b : null, vol, mdd: maxDrawdown(pf.map((p) => p.v)), sharpe: sharpe(annual, vol), years };
}

/** Alle kerncijfers uit een jaarreeks (`perYear` = aantal punten per jaar, bijv. 52 voor weken). */
export function metrics(pf: number[], bench: number[], perYear: number): Metrics {
  const ret = totalReturn(pf);
  const b = bench.length === pf.length ? totalReturn(bench) : null;
  const vol = volatility(pf, perYear);
  return { ret, alpha: ret != null && b != null ? ret - b : null, vol, mdd: maxDrawdown(pf), sharpe: sharpe(ret, vol) };
}

export type Briefing = {
  /** Hoofdzin (schuin gedrukt op het scherm). */
  headline: string;
  /** Bedrag dat herbalanceren zou verschuiven, of null als alles binnen je doel valt. */
  shift: number | null;
  /** Naar welke klasse het geld zou gaan (de grootste achterstand). */
  to: string | null;
  from: string | null;
};

const share1 = (v: number) => v.toFixed(1).replace('.', ',');
const lower = (s: string) => (s === "Aandelen & ETF's" ? 'aandelen en ETF’s' : s.toLowerCase());

/** Korte notitie zoals een private banker die schrijft: hoe je het doet en wat er afwijkt van je doel. */
export function briefing(positions: Position[], targets: Targets, alpha: number | null, benchName: string): Briefing {
  const list = rows(current(positions), targets);
  const parts: string[] = [];
  if (alpha != null && Math.abs(alpha) >= 0.1) {
    parts.push(`Je portefeuille ligt ${share1(Math.abs(alpha))} procentpunt ${alpha >= 0 ? 'voor op' : 'achter op'} de ${benchName}.`);
  }
  const off = list.filter((r) => !r.within).sort((a, b) => Math.abs(b.pct - b.target) - Math.abs(a.pct - a.target));
  const worst = off[0];
  if (worst) {
    parts.push(`${worst.name} is nu ${share1(worst.pct)}% van je vermogen, ${worst.pct > worst.target ? 'boven' : 'onder'} je doel van ${worst.target}%.`);
  } else {
    parts.push('Je verdeling ligt overal binnen 2 procentpunt van je doel.');
  }
  if (!worst) return { headline: parts.join(' '), shift: null, to: null, from: null };
  const to = [...list].sort((a, b) => b.diff - a.diff)[0];
  const from = [...list].sort((a, b) => a.diff - b.diff)[0];
  return { headline: parts.join(' '), shift: shift(list), to: lower(to.name), from: lower(from.name) };
}

/** Per klasse het huidige % en je doel-%, voor de balken met doelstreepje. */
export function allocationVsTarget(positions: Position[], targets: Targets): { cls: Category; name: string; value: number; pct: number; target: number }[] {
  return rows(current(positions), targets).map(({ cls, name, value, pct, target }) => ({ cls, name, value, pct, target }));
}
