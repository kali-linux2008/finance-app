// Cijfers voor de widgets op je startscherm. Puur rekenwerk, zodat het te testen is.
import { GOALS, type Position } from '../data/sample';
import { EURO, MINUS, num, pct as fmtPct } from '../lib/format';
import { monthsToTarget } from '../lib/goals';

export type Goals = { monthly: number; returnPct: number; fire: number };

export type WidgetData = {
  total: number;
  /** Verandering vandaag in euro, of null als de bron dat niet weet. */
  delta: number | null;
  at: number;
  /** Koersverloop van vandaag (max. 40 punten). */
  spark: number[];
  movers: { tk: string; pct: number }[];
  /** Netto vermogen (alles min schulden), als dat bekend is. */
  net?: number | null;
  /** Deze maand uit je bankafschrift: over na uitgaven en beleggen, en de spaarquote. */
  month?: { left: number; rate: number | null } | null;
  /** De eerstvolgende vaste last. */
  nextBill?: { name: string; date: string; amount: number } | null;
  /** Marktcyclus: S&P 500 en Bitcoin. */
  markets?: { name: string; label: string; heat: number; drawdown: number }[];
};

export type WidgetView = {
  total: string;
  deltaLine: string;
  pctText: string;
  up: boolean;
  time: string;
  spark: number[];
  movers: { tk: string; pct: string; up: boolean }[];
  fire: { pct: number; label: string };
  net: string | null;
  month: { left: string; leftUp: boolean; rate: string } | null;
  nextBill: { name: string; when: string; amount: string } | null;
  markets: { name: string; label: string; heat: number; sub: string }[];
};

const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

const HIDDEN = `${EURO}••••`;

/** Elke n-de waarde, zodat de widget niet te veel punten hoeft te tekenen. */
export function downsample(arr: number[], max = 40): number[] {
  if (arr.length <= max) return arr;
  const step = (arr.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => arr[Math.round(i * step)]);
}

/** De drie grootste bewegers van vandaag (alleen posities met een koers). */
export function topMovers(positions: Pick<Position, 'tk' | 'dayChange' | 'price'>[], n = 3): { tk: string; pct: number }[] {
  const seen = new Set<string>();
  return positions
    .filter((p) => p.price && typeof p.dayChange === 'number')
    .sort((a, b) => Math.abs(b.dayChange!) - Math.abs(a.dayChange!))
    .filter((p) => (seen.has(p.tk) ? false : (seen.add(p.tk), true)))
    .slice(0, n)
    .map((p) => ({ tk: p.tk, pct: p.dayChange! }));
}

const two = (n: number) => String(n).padStart(2, '0');

export function view(d: WidgetData, privacy: boolean, goals: Goals = GOALS): WidgetView {
  const start = d.delta == null ? null : d.total - d.delta;
  const pctv = d.delta != null && start ? (d.delta / start) * 100 : 0;
  const up = (d.delta ?? 0) >= 0;
  const money = (v: number) => (privacy ? HIDDEN : EURO + num(v));
  const signed = (v: number) => (privacy ? HIDDEN : `${v >= 0 ? '+' : MINUS}${EURO}${num(Math.abs(v))}`);
  const t = new Date(d.at);
  const months = monthsToTarget(d.total, goals.monthly, goals.returnPct, goals.fire);
  const now = new Date(d.at);
  const year = new Date(now.getFullYear(), now.getMonth() + months, 1).getFullYear();
  const firePct = Math.min(100, Math.max(0, (d.total / goals.fire) * 100));
  return {
    total: money(d.total),
    deltaLine: d.delta == null ? 'vandaag onbekend' : `${signed(d.delta)} · ${fmtPct(pctv)} vandaag`,
    pctText: d.delta == null ? '—' : fmtPct(pctv),
    up,
    time: `${two(t.getHours())}:${two(t.getMinutes())}`,
    spark: d.spark,
    movers: d.movers.map((m) => ({ tk: m.tk, pct: fmtPct(m.pct), up: m.pct >= 0 })),
    fire: {
      pct: firePct,
      label: `${money(d.total)} van ${EURO}${num(goals.fire / 1000)}k${months < 720 ? ` · ${year}` : ''}`,
    },
    net: d.net == null ? null : money(d.net),
    month: d.month ? { left: signed(d.month.left), leftUp: d.month.left >= 0, rate: d.month.rate == null ? '—' : `${d.month.rate}%` } : null,
    nextBill: d.nextBill
      ? (() => {
          const b = new Date(`${d.nextBill.date}T12:00:00`);
          return { name: d.nextBill.name, when: `${b.getDate()} ${MONTHS[b.getMonth()]}`, amount: privacy ? HIDDEN : `${EURO}${num(d.nextBill.amount, 2, 2)}` };
        })()
      : null,
    markets: (d.markets ?? []).map((m) => ({
      name: m.name, label: m.label, heat: Math.min(1, Math.max(0, m.heat)),
      sub: m.drawdown > -0.5 ? 'op de top' : `${num(Math.abs(m.drawdown), 0, 0)}% onder de top`,
    })),
  };
}

/** SVG voor een sparkline (goud, Privé-stijl). */
export function sparkSvg(arr: number[], w: number, h: number, stroke = '#E2C78F'): string {
  const pts = arr.length > 1 ? arr : [0, 0];
  const mn = Math.min(...pts);
  const mx = Math.max(...pts);
  const y = (v: number) => (h - 2 - ((v - mn) / (mx - mn || 1)) * (h - 4)).toFixed(1);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * w).toFixed(1)} ${y(v)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/** SVG voor de voortgangsring van het FIRE-doel. */
export function ringSvg(pctv: number, size: number): string {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const len = (Math.max(pctv, 0.5) / 100) * c;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(226,199,143,0.16)" stroke-width="5"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#E2C78F" stroke-width="5" stroke-linecap="round" stroke-dasharray="${len.toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
}

/** SVG voor de cyclus-thermometer: balk van angst (koel) naar euforie (warm) met een gouden stip. */
export function gaugeSvg(heat: number, w: number): string {
  const h = 14;
  const x = Math.min(w - 7, Math.max(7, heat * w));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#8FA8D8"/><stop offset="0.35" stop-color="#7FD1A0"/><stop offset="0.65" stop-color="#A8A091"/><stop offset="1" stop-color="#F0937F"/></linearGradient></defs><rect x="0" y="5" width="${w}" height="4" rx="2" fill="url(#g)" opacity="0.6"/><circle cx="${x.toFixed(1)}" cy="7" r="5" fill="#0C0B08" stroke="#E2C78F" stroke-width="2"/></svg>`;
}
