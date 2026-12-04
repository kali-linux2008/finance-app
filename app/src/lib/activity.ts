// Activiteit: geld per maand uit je bankafschrift. Puur (geen React), zodat het te testen is.
import type { BankCategory, BankMonth, BankTx, Recurring, RecurringState, Spending } from './api';

export const FILTERS: [string, string, BankCategory[] | null][] = [
  ['alles', 'Alles', null],
  ['uit', 'Uitgaven', ['uit']],
  ['in', 'Inkomsten', ['in']],
  ['beleggen', 'Beleggen', ['t212', 'okx', 'abo']],
  ['eigen', 'Eigen rekening', ['eigen']],
];

const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const SHORT = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** "2026-11" → "november 2026" (of kort: "nov"). */
export function monthName(key: string, short = false): string {
  const [y, m] = key.split('-').map(Number);
  return short ? SHORT[m - 1] : `${MONTHS[m - 1]} ${y}`;
}

/** Totalen van één maand: wat binnenkwam, wat je uitgaf en wat je belegde. */
export function totals(m: BankMonth | undefined) {
  if (!m) return { income: 0, spent: 0, invested: 0, left: 0 };
  const invested = m.t212 + m.okx + m.abo;
  return { income: m.in, spent: -m.uit, invested, left: m.in + m.uit - invested };
}

/** Spaarquote: welk deel van je inkomen je overhoudt (gespaard of belegd), in %. Null zonder inkomen. */
export function saveRate(t: ReturnType<typeof totals>): number | null {
  if (t.income <= 0) return null;
  return Math.round(((t.income - t.spent) / t.income) * 100);
}

/** Eén zin bij de spaarquote. */
export function saveRateNote(rate: number | null): string {
  if (rate == null) return 'Geen inkomen deze maand.';
  if (rate < 0) return 'Je gaf meer uit dan er binnenkwam.';
  if (rate < 10) return 'Krap: probeer minstens 10% over te houden.';
  if (rate < 25) return 'Gezond. Elke procent meer brengt je doel dichterbij.';
  return 'Sterk: je houdt een groot deel van je inkomen over.';
}

/** Transacties per dag, nieuwste eerst, na filteren. */
export function byDay(txs: BankTx[], cats: BankCategory[] | null) {
  const groups = new Map<string, BankTx[]>();
  for (const t of txs) {
    if (cats && !cats.includes(t.cat)) continue;
    groups.set(t.date, [...(groups.get(t.date) ?? []), t]);
  }
  return [...groups.entries()].map(([date, items]) => ({ date, items }));
}

/** Bovenste uitgaven van een maand, gegroepeerd op naam. */
export function topSpending(txs: BankTx[], n = 5) {
  const per = new Map<string, number>();
  for (const t of txs) if (t.cat === 'uit') per.set(t.name ?? 'Onbekend', (per.get(t.name ?? 'Onbekend') ?? 0) - t.amount);
  return [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, amount]) => ({ name, amount }));
}

/** Voorbeeld voor als er geen server is. */
export function sampleActivity(): { months: BankMonth[]; txs: BankTx[]; spending: Spending[] } {
  const months: BankMonth[] = [
    { month: '2026-10', t212: 375, okx: 125, abo: 0, eigen: 0, in: 2210, uit: -1184 },
    { month: '2026-09', t212: 375, okx: 125, abo: 0, eigen: 0, in: 2190, uit: -1312 },
    { month: '2026-08', t212: 375, okx: 125, abo: 0, eigen: 0, in: 2190, uit: -1096 },
    { month: '2026-07', t212: 375, okx: 125, abo: 0, eigen: 0, in: 3040, uit: -1450 },
    { month: '2026-06', t212: 375, okx: 125, abo: 0, eigen: 0, in: 2190, uit: -1210 },
    { month: '2026-05', t212: 375, okx: 125, abo: 0, eigen: 0, in: 2190, uit: -980 },
  ];
  const t = (date: string, amount: number, name: string, cat: BankCategory, descr: string | null = null): BankTx =>
    ({ date, amount, name, cat, descr, account: 'Betaalrekening ·5988' });
  const txs = [
    t('2026-10-26', -125, 'OKX Europe Limited', 'okx'), t('2026-10-24', -375, 'Trading 212 EU GmbH', 't212'),
    t('2026-10-23', -64.3, 'Albert Heijn', 'uit'), t('2026-10-21', -14.99, 'bol.com', 'uit', 'Abonnement'),
    t('2026-10-20', -300, 'J. de Vries', 'eigen', 'naar: Sparen'), t('2026-10-15', -42.8, 'Jumbo', 'uit'),
    t('2026-10-15', 2210, 'Werkgever BV', 'in', 'Salaris oktober'), t('2026-10-12', -89, 'Menzis', 'uit', 'Zorgverzekering'),
    t('2026-10-08', -27.5, 'Shell', 'uit'), t('2026-10-03', -950, 'Woonstichting', 'uit', 'Huur'),
  ];
  const spending: Spending[] = [
    { group: 'wonen', name: 'Wonen', amount: 950 }, { group: 'boodschappen', name: 'Boodschappen', amount: 107.1 },
    { group: 'verzekering', name: 'Verzekeringen', amount: 89 }, { group: 'vervoer', name: 'Vervoer', amount: 27.5 },
    { group: 'abonnement', name: 'Abonnementen', amount: 14.99 },
  ];
  return { months, txs, spending };
}

/** Voorbeeld van vaste lasten en abonnementen. */
export function sampleRecurring(): RecurringState {
  const items: Recurring[] = [
    { name: 'Woonstichting Thuis', group: 'wonen', groupName: 'Wonen', amount: 812, perMonth: 812, months: 6, last: '2026-10-01', next: '2026-11-01' },
    { name: 'Vattenfall', group: 'wonen', groupName: 'Wonen', amount: 118, perMonth: 118, months: 6, last: '2026-10-20', next: '2026-11-20' },
    { name: 'Zilveren Kruis', group: 'verzekering', groupName: 'Verzekeringen', amount: 147.6, perMonth: 147.6, months: 6, last: '2026-10-01', next: '2026-11-01' },
    { name: 'Odido', group: 'abonnement', groupName: 'Abonnementen', amount: 27.5, perMonth: 27.5, months: 6, last: '2026-10-24', next: '2026-11-24' },
    { name: 'Netflix', group: 'abonnement', groupName: 'Abonnementen', amount: 15.99, perMonth: 15.99, months: 6, last: '2026-10-03', next: '2026-11-03' },
    { name: 'Spotify', group: 'abonnement', groupName: 'Abonnementen', amount: 11.99, perMonth: 11.99, months: 5, last: '2026-10-12', next: '2026-11-12' },
    { name: 'Basic-Fit', group: 'overig', groupName: 'Overig', amount: 29.99, perMonth: 29.99, months: 4, last: '2026-10-07', next: '2026-11-07' },
  ];
  items.sort((a, b) => b.perMonth - a.perMonth);
  const perMonth = Math.round(items.reduce((s, i) => s + i.perMonth, 0) * 100) / 100;
  return { items, perMonth, perYear: Math.round(perMonth * 1200) / 100, since: '2026-04-01' };
}
