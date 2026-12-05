import { GOALS, POSITIONS } from '../../data/sample';
import { costImpact, fireDelay, fundCosts, futureValue, recoveryMonths, resilience, SCENARIOS, stress, worstCase } from '../risk';

const total = POSITIONS.reduce((a, p) => a + p.value, 0);

describe('stresstest', () => {
  it('past per klasse de schok toe', () => {
    const crash = SCENARIOS.find((s) => s.id === 'crash')!;
    const r = stress(POSITIONS, crash);
    expect(r.before).toBeCloseTo(total);
    const eq = r.byClass.find((c) => c.cls === 'eq')!;
    expect(eq.change).toBeCloseTo(-0.4 * eq.before);
    expect(r.byClass.find((c) => c.cls === 'cash')!.change).toBe(0);
    expect(r.after).toBeCloseTo(r.before + r.change);
    expect(r.changePct).toBeLessThan(0);
  });

  it('kiest het zwaarste scenario en rekent vertraging en herstel uit', () => {
    const w = worstCase(POSITIONS);
    for (const s of SCENARIOS) expect(stress(POSITIONS, s).change).toBeGreaterThanOrEqual(w.result.change);
    expect(fireDelay(total, w.result.after, GOALS.monthly, GOALS.returnPct, GOALS.fire)).toBeGreaterThan(0);
    expect(recoveryMonths(w.result.after, total, GOALS.monthly, GOALS.returnPct)).toBeGreaterThan(0);
    expect(recoveryMonths(total, total, GOALS.monthly, GOALS.returnPct)).toBe(0);
  });
});

describe('weerbaarheid', () => {
  it('geeft vier toetsen en een score tussen 0 en 100', () => {
    const r = resilience(POSITIONS, GOALS.buffer);
    expect(r.checks).toHaveLength(4);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
    // Voorbeeld: Bitcoin is de grootste losse positie (ETF's tellen niet mee).
    expect(r.checks[0].value).toMatch(/^BTC/);
    expect(r.checks.find((c) => c.id === 'buffer')!.level).toBe('sterk');
  });
});

describe('kosten', () => {
  it('telt fondskosten op voor bekende ETF\'s', () => {
    const c = fundCosts(POSITIONS);
    expect(c.funds.map((f) => f.tk).sort()).toEqual(['SXR8', 'VWCE']);
    expect(c.yearly).toBeCloseTo(18220 * 0.0022 + 4697 * 0.0007);
    expect(c.unknown).toEqual([]);
  });

  it('noemt onbekende ETF\'s apart', () => {
    const c = fundCosts([{ ...POSITIONS[0], tk: 'ABCD' }]);
    expect(c.unknown).toEqual(['ABCD']);
    expect(c.yearly).toBe(0);
  });

  it('kosten maken je FIRE-datum later en je vermogen kleiner', () => {
    expect(futureValue(1000, 0, 12, 12)).toBeCloseTo(1120); // 12% per jaar is na een jaar precies 12%
    const i = costImpact(total, GOALS.monthly, GOALS.returnPct, GOALS.fire, 0.5);
    expect(i.euros).toBeGreaterThan(0);
    expect(i.months).toBeGreaterThan(0);
    expect(costImpact(total, GOALS.monthly, GOALS.returnPct, GOALS.fire, 0).euros).toBeCloseTo(0);
  });
});
