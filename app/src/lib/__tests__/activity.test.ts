import { sampleRecurring, saveRate, saveRateNote, totals } from '../activity';

describe('spaarquote', () => {
  it('rekent wat je overhoudt van je inkomen', () => {
    const t = totals({ month: '2026-10', t212: 375, okx: 125, abo: 0, eigen: 0, in: 2000, uit: -1500 });
    expect(saveRate(t)).toBe(25);
    expect(saveRate(totals(undefined))).toBeNull();
    expect(saveRateNote(-5)).toMatch(/meer uit/);
    expect(saveRateNote(5)).toMatch(/Krap/);
    expect(saveRateNote(30)).toMatch(/Sterk/);
  });

  it('voorbeeld van vaste lasten telt op', () => {
    const r = sampleRecurring();
    expect(r.items[0].name).toBe('Woonstichting Thuis');
    expect(r.perYear).toBeCloseTo(r.perMonth * 12, 1);
  });
});
