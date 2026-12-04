import { POSITIONS, TOTAL, type Position } from '../../data/sample';
import { adviceFor, coachFor, PANIC_WAIT, REASONS } from '../coach';

const pos = (id: string) => POSITIONS.find((p) => p.id === id)!;
const withMonth = (p: Position, m: number): Position => ({ ...p, returns: [0, 0, m, 0, 0] });

describe('gedragscoach', () => {
  it('vraagt bij elke verkoop om een reden', () => {
    const c = coachFor({ side: 'verkopen', pos: pos('vwce'), amount: 200, total: TOTAL })!;
    expect(c.kind).toBe('sell');
    expect(c.needReason).toBe(true);
    expect(c.title).toBe('Waarom verkoop je?');
  });

  it('noemt de daling als je verkoopt na een flinke dip', () => {
    const c = coachFor({ side: 'verkopen', pos: withMonth(pos('asml'), -14), amount: 200, total: TOTAL })!;
    expect(c.title).toBe('ASML staat −14% afgelopen maand');
    expect(c.move).toBe(-14);
  });

  it('gebruikt bij echte data de dagkoers', () => {
    const live: Position = { ...pos('asml'), returns: undefined, dayChange: -6 };
    expect(coachFor({ side: 'verkopen', pos: live, amount: 200, total: TOTAL })!.title).toBe('ASML staat −6% vandaag');
  });

  it('waarschuwt voor najagen na een sterke stijging', () => {
    const c = coachFor({ side: 'kopen', pos: withMonth(pos('sol'), 25), amount: 100, total: TOTAL })!;
    expect(c.kind).toBe('fomo');
    expect(c.needReason).toBe(false);
  });

  it('waarschuwt als één aandeel of munt te groot wordt, maar niet voor een ETF', () => {
    const big = coachFor({ side: 'kopen', pos: pos('btc'), amount: 2000, total: TOTAL })!;
    expect(big.kind).toBe('concentration');
    expect(coachFor({ side: 'kopen', pos: pos('vwce'), amount: 20000, total: TOTAL })).toBeNull();
    expect(coachFor({ side: 'kopen', pos: pos('aapl'), amount: 100, total: TOTAL })).toBeNull();
  });

  it('geeft bij paniek bedenktijd, bij herbalanceren niet', () => {
    const opts = { crypto: false, bufferSaved: 0, bufferTarget: 15000 };
    expect(adviceFor('paniek', opts).waitSec).toBe(PANIC_WAIT);
    expect(adviceFor('paniek', opts).tone).toBe('stop');
    expect(adviceFor('balans', opts).waitSec).toBe(0);
    expect(adviceFor('nodig', { ...opts, bufferSaved: 20000 }).tone).toBe('think');
    for (const [r] of REASONS) expect(adviceFor(r, opts).text.length).toBeGreaterThan(20);
  });
});
