// Is de beurs van een belegging nu open? Crypto handelt altijd; aandelen alleen op werkdagen
// tijdens de openingstijden van hun beurs. Puur en zonder tijdzone-bibliotheek, zodat het te testen is.
// Feestdagen (zoals kerst) kennen we niet: dan zegt de app "open" terwijl de beurs dicht is.
import type { Position } from '../data/sample';

type Zone = 'eu' | 'uk' | 'us';
type Exchange = { name: string; zone: Zone; open: number; close: number }; // minuten na middernacht, lokale tijd

const EX: Record<string, Exchange> = {
  us: { name: 'New York', zone: 'us', open: 9 * 60 + 30, close: 16 * 60 },
  xetra: { name: 'Xetra', zone: 'eu', open: 9 * 60, close: 17 * 60 + 30 },
  ams: { name: 'Amsterdam', zone: 'eu', open: 9 * 60, close: 17 * 60 + 30 },
  par: { name: 'Parijs', zone: 'eu', open: 9 * 60, close: 17 * 60 + 30 },
  mil: { name: 'Milaan', zone: 'eu', open: 9 * 60, close: 17 * 60 + 30 },
  lon: { name: 'Londen', zone: 'uk', open: 8 * 60, close: 16 * 60 + 30 },
};

/** Trading 212-ticker → beurs: AAPL_US_EQ (VS), VWCEd_EQ (Xetra), ASMLa_EQ (Amsterdam), VUSAl_EQ (Londen). */
export function exchangeOf(p: Position): Exchange | null {
  if (p.cat !== 'eq') return null;
  const m = /^t212-(.+)_EQ$/.exec(p.id);
  if (m) {
    if (m[1].endsWith('_US')) return EX.us;
    const suf = m[1].slice(-1);
    if (suf === 'd') return EX.xetra;
    if (suf === 'a') return EX.ams;
    if (suf === 'p') return EX.par;
    if (suf === 'm') return EX.mil;
    if (suf === 'l') return EX.lon;
  }
  return p.cur === 'USD' ? EX.us : EX.xetra;
}

/** UTC-tijdstip van de n-de (of laatste, n = -1) zondag van een maand, om `hourUtc`. */
function sunday(year: number, month: number, n: number, hourUtc: number): number {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1));
    const day = 1 + ((7 - first.getUTCDay()) % 7) + (n - 1) * 7;
    return Date.UTC(year, month, day, hourUtc);
  }
  const last = new Date(Date.UTC(year, month + 1, 0));
  return Date.UTC(year, month, last.getUTCDate() - last.getUTCDay(), hourUtc);
}

/** Verschil met UTC in minuten, met zomertijd. */
export function offset(zone: Zone, t: number): number {
  const y = new Date(t).getUTCFullYear();
  if (zone === 'us') {
    // Tweede zondag maart 02:00 (= 07:00 UTC) tot eerste zondag november 02:00 (= 06:00 UTC).
    const summer = t >= sunday(y, 2, 2, 7) && t < sunday(y, 10, 1, 6);
    return summer ? -4 * 60 : -5 * 60;
  }
  // Europa: laatste zondag maart 01:00 UTC tot laatste zondag oktober 01:00 UTC.
  const summer = t >= sunday(y, 2, -1, 1) && t < sunday(y, 9, -1, 1);
  const base = zone === 'uk' ? 0 : 60;
  return base + (summer ? 60 : 0);
}

export type MarketState = { live: boolean; label: string };

/** Live (open) of dicht, met een korte uitleg. */
export function marketState(p: Position, now = Date.now()): MarketState | null {
  if (p.cat === 'cr') return { live: true, label: '24/7' };
  const ex = exchangeOf(p);
  if (!ex) return null;
  const local = new Date(now + offset(ex.zone, now) * 60_000);
  const wd = local.getUTCDay();
  const min = local.getUTCHours() * 60 + local.getUTCMinutes();
  const open = wd >= 1 && wd <= 5 && min >= ex.open && min < ex.close;
  return { live: open, label: open ? ex.name : `${ex.name} dicht` };
}

/** Winst of verlies op een positie: bedrag en procent ten opzichte van de aankoopprijs. */
export function gainOf(p: Position): { eur: number; pct: number } | null {
  if (!p.cost || p.cost <= 0) return null;
  const eur = p.value - p.cost;
  return { eur, pct: (eur / p.cost) * 100 };
}
