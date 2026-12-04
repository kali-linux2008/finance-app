import { GOALS, POSITIONS } from '../../data/sample';
import { reading, SAMPLE_MARKETS } from '../cycle';
import { letter, type LetterInput } from '../letter';
import { resilience } from '../risk';
import { sampleReport } from '../../screens/Reports';

const base = (): LetterInput => ({
  name: 'Joris de Vries', report: sampleReport(2026), twr: 18.2, benchTwr: 14.8,
  costYearly: 43, costPct: 0.07, resilience: resilience(POSITIONS, GOALS.buffer),
  cycle: reading(SAMPLE_MARKETS[0]), fireReach: 'mrt 2045', fireTarget: 500000,
});

describe('jaarbrief', () => {
  it('begint persoonlijk en vat het jaar samen', () => {
    const l = letter(base());
    expect(l.title).toBe('Jaarbrief 2026');
    expect(l.greeting).toBe('Beste Joris,');
    expect(l.paragraphs[0]).toMatch(/^In 2026 groeide je vermogen van €\s52\.000 naar €\s65\.000\./);
    expect(l.paragraphs.join(' ')).toMatch(/3,4 procentpunt voor/);
    expect(l.paragraphs.join(' ')).toMatch(/in 10 van de 10 maanden in/);
    expect(l.paragraphs.join(' ')).toMatch(/mrt 2045 financieel vrij/);
  });

  it('noemt achterblijven zonder paniek en laat de vergelijking weg zonder benchmark', () => {
    expect(letter({ ...base(), twr: 9, benchTwr: 14 }).paragraphs.join(' ')).toMatch(/5,0 procentpunt achter\. Op één jaar is dat geen reden tot zorg/);
    const l = letter({ ...base(), benchTwr: null });
    expect(l.paragraphs.join(' ')).not.toMatch(/S&P 500/);
    expect(l.figures.find(([k]) => k === 'vs. S&P 500')![1]).toBe('—');
  });

  it('werkt ook zonder verloop', () => {
    const r = { ...sampleReport(2026), start: null, end: null, result: null, resultPct: null };
    const l = letter({ ...base(), report: r, twr: null, benchTwr: null, cycle: null, fireReach: null });
    expect(l.paragraphs[0]).toMatch(/nog te weinig verloop/);
    expect(l.figures[0][1]).toBe('—');
  });
});
