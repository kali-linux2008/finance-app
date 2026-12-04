import { POSITIONS, type Position } from '../../data/sample';
import { isBroad, spread } from '../spread';

const pos = (tk: string, value: number, extra: Partial<Position> = {}): Position =>
  ({ id: tk.toLowerCase(), tk, name: tk, cls: 'Aandeel', cat: 'eq', src: 'T212', value, tile: 1, ...extra }) as Position;

describe('spreiding', () => {
  it('kijkt alleen naar beleggingen, niet naar bankgeld of goud', () => {
    const s = spread(POSITIONS)!;
    const invest = POSITIONS.filter((p) => p.cat === 'eq' || p.cat === 'cr').reduce((a, p) => a + p.value, 0);
    expect(s.total).toBeCloseTo(invest);
    expect(s.slices.some((x) => x.tk === 'RABO' || x.tk === 'XAU')).toBe(false);
    expect(s.stocksPct + s.cryptoPct).toBeCloseTo(100);
    expect(s.checks.map((c) => c.id)).toEqual(['broad', 'single', 'crypto', 'effective']);
  });

  it('herkent brede ETFs', () => {
    expect(isBroad({ cls: 'ETF', name: 'Vanguard FTSE All-World' })).toBe(true);
    expect(isBroad({ cls: 'ETF', name: 'iShares Core S&P 500' })).toBe(true);
    expect(isBroad({ cls: 'ETF', name: 'VanEck Defense' })).toBe(false);
    expect(isBroad({ cls: 'Aandeel', name: 'MSCI World' })).toBe(false);
  });

  it('beoordeelt één aandeel als geconcentreerd en een wereld-ETF als goed', () => {
    const one = spread([pos('ASML', 10000)])!;
    expect(one.level).toBe('geconcentreerd');
    expect(Math.round(one.effective)).toBe(1);
    expect(one.headline).toMatch(/ASML/);
    const etf = spread([pos('VWCE', 9000, { cls: 'ETF', name: 'Vanguard FTSE All-World' }), pos('ASML', 500), pos('BTC', 500, { cls: 'Crypto', cat: 'cr' })])!;
    expect(etf.level).toBe('goed');
    expect(etf.effective).toBeGreaterThan(20);
  });

  it('telt hetzelfde aandeel bij twee brokers als één positie', () => {
    const s = spread([pos('BTC', 600, { cat: 'cr', cls: 'Crypto' }), { ...pos('BTC', 400, { cat: 'cr', cls: 'Crypto' }), id: 'btc2' }, pos('ASML', 1000)])!;
    expect(s.slices.map((x) => [x.tk, Math.round(x.pct)])).toEqual([['BTC', 50], ['ASML', 50]]);
  });

  it('geeft niets zonder beleggingen', () => {
    expect(spread([pos('RABO', 1000, { cat: 'cash', cls: 'Cash' })])).toBeNull();
  });
});

test('elke positie krijgt een kleur: breed fonds prima, grote losse positie rood', () => {
  const s = spread([
    { id: 'a', tk: 'VWCE', name: 'Vanguard FTSE All-World', cls: 'ETF', cat: 'eq', value: 6000 },
    { id: 'b', tk: 'BTC', name: 'Bitcoin', cls: 'Crypto', cat: 'cr', value: 2500 },
    { id: 'c', tk: 'ASML', name: 'ASML', cls: 'Aandeel', cat: 'eq', value: 1500 },
  ] as never)!;
  const lv = Object.fromEntries(s.slices.map((x) => [x.tk, x.level]));
  expect(lv).toEqual({ VWCE: 'goed', BTC: 'geconcentreerd', ASML: 'redelijk' });
});
