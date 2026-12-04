// Waar je vermogen zit, met een duidelijk verschil tussen beleggen en cash.
// Belegd = aandelen, ETF's en crypto. Cash = bank en sparen, plus vrij saldo bij je broker dat nog niet
// belegd is. Puur rekenwerk, zodat het te testen is.
import type { Position } from '../data/sample';

/** Vrij saldo bij Trading 212 of OKX: staat bij je broker, maar is nog geen belegging. */
export const isBrokerCash = (p: Position) => p.cat === 'cash' && /^(t212|okx)/.test(p.id);

export type Wealth = { total: number; invested: number; cash: number; brokerCash: number; bank: number; other: number };

export function wealth(positions: Position[]): Wealth {
  let invested = 0;
  let brokerCash = 0;
  let bank = 0;
  let other = 0;
  for (const p of positions) {
    const v = p.value || 0;
    if (p.cat === 'eq' || p.cat === 'cr') invested += v;
    else if (isBrokerCash(p)) brokerCash += v;
    else if (p.cat === 'cash') bank += v;
    else other += v;
  }
  return { total: invested + brokerCash + bank + other, invested, cash: brokerCash + bank, brokerCash, bank, other };
}
