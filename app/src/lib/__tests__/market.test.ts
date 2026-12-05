import type { Position } from '../../data/sample';
import { exchangeOf, gainOf, marketState, offset } from '../market';

const eq = (id: string, cur: 'EUR' | 'USD' = 'EUR') => ({ id, tk: 'X', name: 'X', cls: 'ETF', cat: 'eq', src: '', value: 120, cost: 100, tile: 1, cur }) as Position;
const at = (iso: string) => Date.parse(iso);

describe('beurstijden', () => {
  it('herkent de beurs uit de Trading 212-ticker', () => {
    expect(exchangeOf(eq('t212-AAPL_US_EQ'))?.name).toBe('New York');
    expect(exchangeOf(eq('t212-VWCEd_EQ'))?.name).toBe('Xetra');
    expect(exchangeOf(eq('t212-ASMLa_EQ'))?.name).toBe('Amsterdam');
    expect(exchangeOf(eq('t212-VUSAl_EQ'))?.name).toBe('Londen');
    expect(exchangeOf(eq('aapl', 'USD'))?.name).toBe('New York');
  });

  it('rekent met zomer- en wintertijd', () => {
    expect(offset('eu', at('2026-01-15T12:00:00Z'))).toBe(60);
    expect(offset('eu', at('2026-07-15T12:00:00Z'))).toBe(120);
    expect(offset('us', at('2026-01-15T12:00:00Z'))).toBe(-300);
    expect(offset('us', at('2026-07-15T12:00:00Z'))).toBe(-240);
    // VS al zomertijd (8 mrt 2026), Europa nog niet (29 mrt): de beurs in New York opent dan om 14:30 NL-tijd.
    expect(offset('us', at('2026-03-10T15:00:00Z'))).toBe(-240);
    expect(offset('eu', at('2026-03-10T15:00:00Z'))).toBe(60);
  });

  it('weet of de beurs open is', () => {
    const vwce = eq('t212-VWCEd_EQ');
    expect(marketState(vwce, at('2026-12-04T10:00:00Z'))?.live).toBe(true); // vrijdag 11:00
    expect(marketState(vwce, at('2026-12-04T17:00:00Z'))?.live).toBe(false); // 18:00, dicht
    expect(marketState(vwce, at('2026-12-05T10:00:00Z'))?.live).toBe(false); // zaterdag
    const aapl = eq('t212-AAPL_US_EQ', 'USD');
    expect(marketState(aapl, at('2026-12-04T14:00:00Z'))?.live).toBe(false); // 9:00 New York
    expect(marketState(aapl, at('2026-12-04T14:30:00Z'))?.live).toBe(true); // 9:30
    expect(marketState(aapl, at('2026-12-04T21:00:00Z'))?.live).toBe(false); // 16:00
    expect(marketState({ ...vwce, cat: 'cr' }, at('2026-12-05T03:00:00Z'))).toEqual({ live: true, label: '24/7' });
  });

  it('winst of verlies op de aankoopprijs', () => {
    expect(gainOf(eq('x'))).toEqual({ eur: 20, pct: 20 });
    expect(gainOf({ ...eq('x'), cost: undefined })).toBeNull();
  });
});
