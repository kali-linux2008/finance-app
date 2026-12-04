import type { Position } from '../../data/sample';
import { POSITIONS } from '../../data/sample';
import { isBrokerCash, wealth } from '../wealth';

const pos = (id: string, cat: Position['cat'], value: number) => ({ id, cat, value, cls: 'Cash', tk: 'X', name: 'X', src: 'x', tile: 1 }) as Position;

test('beleggen en cash zijn gescheiden, ook cash bij je broker', () => {
  const w = wealth([pos('t212-vwce', 'eq', 1000), pos('okx-BTC', 'cr', 500), pos('t212-cash', 'cash', 50), pos('okx-USDT', 'cash', 20),
    pos('rabo-1', 'cash', 9000), pos('goud', 'gold', 800)]);
  expect(w).toEqual({ total: 11370, invested: 1500, cash: 9070, brokerCash: 70, bank: 9000, other: 800 });
});

test('alleen saldo bij Trading 212 en OKX telt als broker-cash', () => {
  expect(isBrokerCash(pos('t212-cash', 'cash', 1))).toBe(true);
  expect(isBrokerCash(pos('rabocsv-1234', 'cash', 1))).toBe(false);
  expect(isBrokerCash(pos('t212-vwce', 'eq', 1))).toBe(false);
});

test('voorbeelddata klopt op', () => {
  const w = wealth(POSITIONS);
  expect(w.invested + w.cash + w.other).toBeCloseTo(POSITIONS.reduce((s, p) => s + p.value, 0));
  expect(w.brokerCash).toBe(0);
});
