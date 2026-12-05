import { POSITIONS, TARGETS } from '../../data/sample';
import { allocationVsTarget, briefing, maxDrawdown, metrics, sharpe, totalReturn, volatility } from '../metrics';

describe('kerncijfers', () => {
  it('rekent rendement en grootste daling uit', () => {
    expect(totalReturn([100, 110])).toBeCloseTo(10);
    expect(totalReturn([100])).toBeNull();
    expect(maxDrawdown([100, 120, 90, 130])).toBeCloseTo(-25);
    expect(maxDrawdown([100, 101, 102])).toBe(0);
  });

  it('volatiliteit is 0 bij gelijke stapjes en schaalt met de wortel van het aantal punten per jaar', () => {
    expect(volatility([100, 110, 121, 133.1], 52)).toBeCloseTo(0, 6);
    const a = volatility([100, 102, 99, 103, 100], 1)!;
    expect(volatility([100, 102, 99, 103, 100], 4)).toBeCloseTo(a * 2);
  });

  it('Sharpe trekt de risicovrije rente af', () => {
    expect(sharpe(12, 10, 2)).toBeCloseTo(1);
    expect(sharpe(null, 10)).toBeNull();
    expect(sharpe(5, 0)).toBeNull();
  });

  it('alpha alleen met een benchmark van dezelfde lengte', () => {
    expect(metrics([100, 120], [100, 110], 52).alpha).toBeCloseTo(10);
    expect(metrics([100, 120], [], 52).alpha).toBeNull();
  });
});

describe('briefing', () => {
  it('noemt de grootste afwijking van je doel en wat herbalanceren verschuift', () => {
    const b = briefing(POSITIONS, TARGETS, 2.1, 'S&P 500');
    expect(b.headline).toMatch(/^Je portefeuille ligt 2,1 procentpunt voor op de S&P 500\./);
    expect(b.headline).toMatch(/boven je doel van 20%|onder je doel van/);
    expect(b.shift).toBeGreaterThan(0);
    expect(b.to).toBeTruthy();
  });

  it('zonder afwijking geen voorstel', () => {
    const cur = allocationVsTarget(POSITIONS, TARGETS);
    const exact = Object.fromEntries(cur.map((r) => [r.cls, r.pct])) as typeof TARGETS;
    const b = briefing(POSITIONS, exact, null, 'S&P 500');
    expect(b.shift).toBeNull();
    expect(b.headline).toMatch(/binnen 2 procentpunt/);
  });
});

describe('kerncijfers uit metingen met tijdstip', () => {
  const { daily, volatilityTimed, metricsFromPoints } = require('../metrics');
  const D = 86400;
  it('telt één meting per dag, ook als vandaag vaak gemeten is', () => {
    const pts = [{ t: 0, v: 100 }, { t: D, v: 101 }, { t: 2 * D + 10, v: 102 }, { t: 2 * D + 20, v: 103 }];
    expect(daily(pts).map((p: { v: number }) => p.v)).toEqual([100, 101, 103]);
  });
  it('volatiliteit hangt niet af van hoe vaak er gemeten is', () => {
    // Elke dag afwisselend +1% en -1%: ongeveer 19% per jaar.
    const pts = Array.from({ length: 200 }, (_, i) => ({ t: i * D, v: 100 * (i % 2 ? 1.01 : 1) }));
    const v = volatilityTimed(pts);
    expect(v).toBeGreaterThan(18.5);
    expect(v).toBeLessThan(19.5);
    // Een ontbrekende dag (2 dagen tussen metingen) telt als 2 dagen, niet als 1.
    const gap = pts.filter((_, i) => i !== 5);
    expect(Math.abs(volatilityTimed(gap) - v)).toBeLessThan(1.5);
  });
  it('Sharpe pas na een half jaar, met rendement per jaar', () => {
    const short = metricsFromPoints([{ t: 0, v: 100 }, { t: 30 * D, v: 105 }, { t: 60 * D, v: 110 }], []);
    expect(short.ret).toBeCloseTo(10);
    expect(short.sharpe).toBeNull();
    const yearPts = Array.from({ length: 731 }, (_, i) => ({ t: i * D, v: 100 * 1.1 ** (i / 365.25) * (i % 2 ? 1.005 : 1) }));
    const two = metricsFromPoints(yearPts, []);
    expect(two.years).toBeCloseTo(2, 1);
    expect(two.sharpe).not.toBeNull();
  });
});
