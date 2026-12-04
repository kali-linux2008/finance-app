// Balans: alles wat je hebt en alles wat je schuldig bent op één rij, zoals een bank dat doet.
// Puur rekenwerk, zodat het te testen is.
import type { Outside, Position } from '../data/sample';
import { isBrokerCash } from './wealth';

export type BalanceLine = { key: string; label: string; value: number; sub?: string; free: boolean };
export type Balance = {
  assets: BalanceLine[];
  debts: BalanceLine[];
  totalAssets: number;
  totalDebts: number;
  net: number;
  /** Direct beschikbaar: beleggingen, crypto, goud en bank. */
  free: number;
  /** Vastgezet: pensioen, woning en overige bezittingen. */
  locked: number;
  /** Schulden als deel van je bezittingen, in %. */
  debtRatio: number;
};

const GROUPS: [string, string, (p: Position) => boolean][] = [
  ['invest', 'Beleggingen', (p) => p.cls === 'ETF' || p.cls === 'Aandeel'],
  ['crypto', 'Crypto', (p) => p.cls === 'Crypto'],
  ['gold', 'Goud', (p) => p.cls === 'Goud'],
  ['broker', 'Cash bij je broker', (p) => p.cls === 'Cash' && isBrokerCash(p)],
  ['bank', 'Bank & sparen', (p) => p.cls === 'Cash' && !isBrokerCash(p)],
];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function balance(positions: Position[], outside: Outside | null): Balance {
  const assets: BalanceLine[] = [];
  for (const [key, label, test] of GROUPS) {
    const list = positions.filter(test);
    const value = list.reduce((s, p) => s + (p.value || 0), 0);
    if (list.length && value > 0) {
      const sub = key === 'bank' ? count(list.length, 'rekening', 'rekeningen') : key === 'broker' ? 'Nog niet belegd' : key === 'gold' ? undefined : count(list.length, 'positie', 'posities');
      assets.push({ key, label, value, sub, free: true });
    }
  }
  const o = outside ?? {};
  if (o.pension) assets.push({ key: 'pension', label: 'Pensioen', value: o.pension, sub: o.pensionName, free: false });
  if (o.woz) assets.push({ key: 'home', label: 'Woning', value: o.woz, sub: 'WOZ-waarde', free: false });
  (o.assets ?? []).forEach((a, i) => a.value > 0 && assets.push({ key: `asset-${i}`, label: a.name, value: a.value, free: false }));

  const debts: BalanceLine[] = [];
  if (o.mortgage) debts.push({ key: 'mortgage', label: 'Hypotheek', value: o.mortgage, sub: o.mortgageNote, free: false });
  (o.debts ?? []).forEach((d, i) => d.value > 0 && debts.push({ key: `debt-${i}`, label: d.name, value: d.value, free: false }));

  const sum = (l: BalanceLine[]) => l.reduce((s, x) => s + x.value, 0);
  const totalAssets = sum(assets);
  const totalDebts = sum(debts);
  const free = sum(assets.filter((a) => a.free));
  return {
    assets, debts, totalAssets, totalDebts,
    net: totalAssets - totalDebts,
    free,
    locked: totalAssets - free,
    debtRatio: totalAssets > 0 ? (totalDebts / totalAssets) * 100 : 0,
  };
}

/** Eén zin over je schulden, in gewone taal. */
export function debtNote(b: Balance): string {
  if (!b.totalDebts) return 'Je hebt geen schulden ingevuld.';
  const r = Math.round(b.debtRatio);
  if (b.debts.some((d) => d.key === 'mortgage') && r > 60) {
    return `Je schulden zijn ${r}% van wat je hebt, vooral door je hypotheek. Dat is gewoon bij een (nieuwe) woning en daalt naarmate je aflost.`;
  }
  if (r <= 30) return `Je schulden zijn ${r}% van wat je hebt. Dat is laag en gezond.`;
  return `Je schulden zijn ${r}% van wat je hebt. Aflossen van dure leningen levert vaak meer op dan beleggen.`;
}
