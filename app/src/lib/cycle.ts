// Cyclus-thermometer, naar Howard Marks: je kunt de markt niet voorspellen, maar wel weten waar je
// in de cyclus staat. Hier eenvoudig en uitlegbaar: hoe ver onder de top, en hoe hard het afgelopen jaar
// steeg. Crypto beweegt ruwweg twee keer zo hard, dus daar gelden ruimere grenzen. Puur rekenwerk.
import type { Market } from './api';

export type Phase = 'euforie' | 'normaal' | 'correctie' | 'angst';

export type Reading = {
  phase: Phase;
  label: string;
  /** 0 = diepe angst, 1 = euforie: positie op de thermometer. */
  heat: number;
  /** Wat dit voor een belegger met een lange horizon betekent. */
  text: string;
};

const LABEL: Record<Phase, string> = { euforie: 'Euforie', normaal: 'Normaal', correctie: 'Correctie', angst: 'Angst' };

export function reading(m: Pick<Market, 'id' | 'drawdown' | 'change1y'>): Reading {
  const k = m.id === 'btc' ? 2 : 1;
  const dd = m.drawdown;
  const up = m.change1y ?? 0;
  let phase: Phase;
  if (dd >= -3 * k && up >= 25 * k) phase = 'euforie';
  else if (dd >= -10 * k) phase = 'normaal';
  else if (dd >= -25 * k) phase = 'correctie';
  else phase = 'angst';

  // Warmte: lineair van de diepste daling (−50%, bij crypto −80%) naar de top, plus wat voor een sterk jaar.
  const floor = m.id === 'btc' ? -80 : -50;
  const heat = Math.max(0, Math.min(1, (1 - dd / floor) * 0.8 + Math.max(0, Math.min(up / (50 * k), 1)) * 0.2));

  const text = {
    euforie: 'Dicht bij de top na een sterk jaar. Dit is het moment voor voorzichtigheid: geen extra risico nemen, en zeker niet lenen om bij te kopen.',
    normaal: 'Geen bijzonder moment. Gewoon je plan volgen en blijven inleggen.',
    correctie: 'Een flinke daling vanaf de top. Voor wie lang belegt is dit goedkoper inkopen; verkopen maakt het verlies vast.',
    angst: 'Diep onder de top. Historisch waren dit de beste momenten om te blijven inleggen, al voelt het andersom.',
  }[phase];
  return { phase, label: LABEL[phase], heat, text };
}

/** Voorbeelddata (geen echte koersen). */
export const SAMPLE_MARKETS: Market[] = [
  { id: 'spx', name: 'S&P 500', price: 680.7, ath: 689.2, athT: Date.UTC(2026, 9, 9) / 1000, drawdown: -1.23, change1y: 14.8 },
  { id: 'btc', name: 'Bitcoin', price: 91810, ath: 126270, athT: Date.UTC(2025, 9, 6) / 1000, drawdown: -27.29, change1y: 38.1 },
];
