import { OUTSIDE, POSITIONS } from '../../data/sample';
import { balance, debtNote } from '../balance';

describe('balans', () => {
  it('telt alles op een rij en trekt de schulden eraf', () => {
    const b = balance(POSITIONS, OUTSIDE);
    expect(b.assets.map((a) => a.key)).toEqual(['invest', 'crypto', 'gold', 'bank', 'pension', 'home', 'asset-0']);
    expect(b.debts.map((d) => d.label)).toEqual(['Hypotheek', 'Studieschuld']);
    const pos = POSITIONS.reduce((s, p) => s + p.value, 0);
    expect(b.free).toBeCloseTo(pos);
    expect(b.locked).toBe(14300 + 285000 + 9500);
    expect(b.totalDebts).toBe(262400 + 8200);
    expect(b.net).toBeCloseTo(pos + 14300 + 285000 + 9500 - 262400 - 8200);
    expect(b.assets.find((a) => a.key === 'bank')!.sub).toBe('2 rekeningen');
  });

  it('werkt zonder iets buiten je beleggingen', () => {
    const b = balance(POSITIONS, null);
    expect(b.debts).toEqual([]);
    expect(b.locked).toBe(0);
    expect(debtNote(b)).toMatch(/geen schulden/);
    expect(balance([], null).net).toBe(0);
  });

  it('legt de schuldgraad uit in gewone taal', () => {
    expect(debtNote(balance(POSITIONS, OUTSIDE))).toMatch(/hypotheek/);
    expect(debtNote(balance(POSITIONS, { debts: [{ name: 'Lening', value: 1000 }] }))).toMatch(/laag en gezond/);
  });
});
