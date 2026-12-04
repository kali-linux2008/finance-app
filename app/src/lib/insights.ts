// Inzichten: hoe je vermogen verdeeld is (klasse, bron, valuta) en hoe geconcentreerd. Puur rekenwerk.
import type { Position } from '../data/sample';
import { CATEGORY_NAMES } from './portfolio';

export type Slice = { label: string; value: number; pct: number };

function slices(map: Map<string, number>, total: number): Slice[] {
  return [...map.entries()]
    .filter(([, v]) => v > 0.005)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value, pct: total ? (value / total) * 100 : 0 }));
}

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

export function insights(list: Position[]) {
  const total = list.reduce((a, p) => a + p.value, 0);
  const byClass = new Map<string, number>();
  const bySource = new Map<string, number>();
  const byCur = new Map<string, number>();
  for (const p of list) {
    add(byClass, CATEGORY_NAMES.find(([c]) => c === p.cat)?.[1] ?? p.cat, p.value);
    if (p.wallets?.length) p.wallets.forEach((w) => add(bySource, w.name.replace(/ ·.*$/, ''), w.value));
    else add(bySource, p.src, p.value);
    add(byCur, p.cat === 'cr' ? 'Crypto' : p.cat === 'gold' ? 'Goud' : p.cur ?? 'EUR', p.value);
  }
  const invested = list.filter((p) => p.cat === 'eq' || p.cat === 'cr');
  const investedTotal = invested.reduce((a, p) => a + p.value, 0);
  const top = [...invested].sort((a, b) => b.value - a.value).slice(0, 5);
  const top5 = investedTotal ? (top.reduce((a, p) => a + p.value, 0) / investedTotal) * 100 : 0;
  return {
    total, byClass: slices(byClass, total), bySource: slices(bySource, total), byCurrency: slices(byCur, total),
    top: top.map((p) => ({ tk: p.tk, name: p.name, value: p.value, pct: investedTotal ? (p.value / investedTotal) * 100 : 0 })),
    top5, count: invested.length,
  };
}
