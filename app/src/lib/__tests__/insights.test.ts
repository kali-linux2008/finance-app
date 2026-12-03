import { POSITIONS } from '../../data/sample';
import { insights } from '../insights';

describe('inzichten', () => {
  it('verdeelt naar klasse, bron en valuta en telt op tot 100%', () => {
    const i = insights(POSITIONS);
    for (const list of [i.byClass, i.bySource, i.byCurrency]) {
      expect(list.reduce((a, s) => a + s.pct, 0)).toBeCloseTo(100, 5);
    }
    expect(i.byClass[0].label).toBe("Aandelen & ETF's");
    expect(i.byCurrency.map((s) => s.label)).toEqual(expect.arrayContaining(['EUR', 'USD', 'Crypto']));
    expect(i.top).toHaveLength(5);
    expect(i.top5).toBeGreaterThan(0);
    expect(i.top5).toBeLessThanOrEqual(100);
  });
});
