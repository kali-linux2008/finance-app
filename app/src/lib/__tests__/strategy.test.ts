import { DEFAULT_LADDER, preview, rebuy, sampleState, tranchePrices } from '../strategy';

describe('BTC-ladder', () => {
  it('rekent de verkoopladder uit zoals in het plan', () => {
    const p = preview(0.021667, DEFAULT_LADDER);
    // Tabel in het plan (die rondt de BTC af, vandaar een paar cent verschil).
    [173.33, 339.08, 654.98, 921.74, 1146.38, 1362.04].forEach((v, i) => expect(Math.abs(p.rows[i].pot - v)).toBeLessThan(0.05));
    expect(p.rest).toBeCloseTo(0.007188, 5);
    expect(p.rows[5].restPct).toBeCloseTo(33.2, 1);
  });

  it('terugkopen in drie delen onder de top', () => {
    expect(tranchePrices(120000, [0.17, 0.29, 0.42])).toEqual([99600, 85200, 69600]);
    expect(rebuy(2262.04, [100000, 85000, 70000])).toBeCloseTo(0.027182, 5);
  });

  it('voorbeelddata is halverwege de ladder', () => {
    const s = sampleState().strategies[0];
    expect(s.ladder.filter((r) => r.status === 'uitgevoerd')).toHaveLength(3);
    expect(s.pot).toBeCloseTo(654.98, 1);
  });
});
