import { reading, SAMPLE_MARKETS } from '../cycle';

const spx = (drawdown: number, change1y: number | null = 0) => reading({ id: 'spx', drawdown, change1y });
const btc = (drawdown: number, change1y: number | null = 0) => reading({ id: 'btc', drawdown, change1y });

describe('cyclus-thermometer', () => {
  it('deelt aandelen in naar afstand tot de top', () => {
    expect(spx(-1, 30).phase).toBe('euforie');
    expect(spx(-1, 10).phase).toBe('normaal');
    expect(spx(-15).phase).toBe('correctie');
    expect(spx(-35).phase).toBe('angst');
  });

  it('geeft crypto ruimere grenzen', () => {
    expect(btc(-15).phase).toBe('normaal');
    expect(btc(-30).phase).toBe('correctie');
    expect(btc(-60).phase).toBe('angst');
    expect(btc(-4, 60).phase).toBe('euforie');
  });

  it('houdt de warmte tussen 0 en 1 en hoger bij de top', () => {
    for (const d of [-90, -50, -20, 0]) {
      const h = spx(d, 80).heat;
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(1);
    }
    expect(spx(-2).heat).toBeGreaterThan(spx(-30).heat);
    expect(spx(-2, null).text.length).toBeGreaterThan(20);
  });

  it('voorbeelddata: S&P normaal, Bitcoin in correctie', () => {
    expect(SAMPLE_MARKETS.map((m) => reading(m).phase)).toEqual(['normaal', 'correctie']);
  });
});
