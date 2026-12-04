// Jaarbrief: je jaar in gewone zinnen, zoals een aandeelhoudersbrief (naar het voorbeeld van Warren
// Buffett): eerlijk over wat goed ging en wat niet, en meten over jaren in plaats van dagen. Puur rekenwerk.
import type { Report } from './api';
import type { Reading } from './cycle';
import { eur, num } from './format';
import type { Check, Level } from './risk';

export type LetterInput = {
  name: string;
  report: Report;
  /** Tijdgewogen rendement over het jaar en dat van de S&P 500, in %. */
  twr: number | null;
  benchTwr: number | null;
  /** Fondskosten per jaar in euro en als % van je vermogen. */
  costYearly: number;
  costPct: number;
  resilience: { score: number; level: Level; checks: Check[] };
  /** Hoe de markt erbij staat (S&P 500), of null. */
  cycle: Reading | null;
  /** "mrt 2045" of null als het doel niet in zicht is. */
  fireReach: string | null;
  fireTarget: number;
};

export type Letter = {
  title: string;
  greeting: string;
  paragraphs: string[];
  /** Kerncijfers bovenaan, zoals in een jaarverslag. */
  figures: [string, string][];
};

const p1 = (v: number) => `${v >= 0 ? '+' : '−'}${num(Math.abs(v), 1, 1)}%`;
const pp = (v: number) => `${num(Math.abs(v), 1, 1)} procentpunt`;

export function letter(i: LetterInput): Letter {
  const r = i.report;
  const first = i.name.split(' ')[0] || 'belegger';
  const months = r.months.length;
  const depositMonths = r.months.filter((m) => m.inleg > 0).length;
  const paragraphs: string[] = [];

  // 1. Het jaar in één alinea.
  if (r.start != null && r.end != null) {
    const grew = r.end >= r.start;
    paragraphs.push(
      `In ${r.year} ${grew ? 'groeide' : 'daalde'} je vermogen van ${eur(r.start)} naar ${eur(r.end)}. ` +
      (r.result != null
        ? `Daarvan was ${eur(r.inleg)} je eigen inleg en ${r.result >= 0 ? `${eur(r.result)} wat je geld zelf verdiende` : `${eur(-r.result)} koersverlies`}` +
          (r.resultPct != null ? ` (${p1(r.resultPct)}).` : '.')
        : `Je legde ${eur(r.inleg)} in.`),
    );
  } else {
    paragraphs.push(`Over ${r.year} is nog te weinig verloop bijgehouden voor een volledig beeld. Je legde ${eur(r.inleg)} in.`);
  }

  // 2. Tegen de markt, met de nuance dat één jaar weinig zegt.
  if (i.twr != null && i.benchTwr != null) {
    const d = i.twr - i.benchTwr;
    paragraphs.push(
      `Gemeten zonder je inleg rendeerden je beleggingen ${p1(i.twr)}, tegen ${p1(i.benchTwr)} voor de S&P 500. ` +
      (Math.abs(d) < 0.5
        ? 'Vrijwel gelijk met de markt: precies wat een breed gespreide belegger mag verwachten.'
        : d > 0
          ? `Je lag ${pp(d)} voor. Mooi, maar één jaar zegt weinig: meet jezelf over vijf jaar, niet over twaalf maanden.`
          : `Je lag ${pp(d)} achter. Op één jaar is dat geen reden tot zorg; wie de markt vijf jaar achterblijft, doet er goed aan meer via een brede ETF te beleggen.`),
    );
  }

  // 3. Discipline: inleggen en dividend.
  paragraphs.push(
    `Je legde in ${depositMonths} van de ${months} maanden in, gemiddeld ${eur(months ? r.inleg / months : 0)} per maand. ` +
    (r.dividend > 0 ? `Je bedrijven keerden ${eur(r.dividend)} aan dividend uit: geld dat binnenkomt zonder dat je iets hoeft te verkopen. ` : '') +
    (depositMonths >= months - 1 && months > 2 ? 'Die regelmaat is je grootste voordeel: je koopt in goede en slechte maanden.' : 'Vaste inleg, elke maand, doet meer dan het juiste moment zoeken.'),
  );

  // 4. Kosten.
  paragraphs.push(
    `Je fondskosten waren ongeveer ${eur(i.costYearly)} per jaar, ${num(i.costPct, 2, 2)}% van je vermogen. ` +
    (i.costPct <= 0.15 ? 'Dat is laag. Houd het zo: elke 0,1% telt over tientallen jaren door.' : 'Kijk of er goedkopere ETF\'s zijn die hetzelfde doen: elke 0,1% telt over tientallen jaren door.'),
  );

  // 5. Weerbaarheid: het zwakste punt eerlijk benoemen.
  const weakest = i.resilience.checks.find((c) => c.level === 'kwetsbaar') ?? i.resilience.checks.find((c) => c.level === 'redelijk');
  paragraphs.push(
    `Je verdeling scoort ${i.resilience.score} van de 100 op weerbaarheid (${i.resilience.level}). ` +
    (weakest ? `Het aandachtspunt: ${weakest.label.toLowerCase()} (${weakest.value}). ${weakest.why}` : 'Op alle punten sterk: zo kun je een crash uitzitten zonder te hoeven verkopen.'),
  );

  // 6. Waar de markt staat, en het doel.
  if (i.cycle) paragraphs.push(`De aandelenmarkt staat nu in de fase "${i.cycle.label.toLowerCase()}". ${i.cycle.text}`);
  if (i.fireReach) paragraphs.push(`Als je zo doorgaat, ben je in ${i.fireReach} financieel vrij (${eur(i.fireTarget)}).`);

  // 7. Het voornemen.
  paragraphs.push(
    'Het belangrijkste besluit voor volgend jaar is waarschijnlijk om weinig te doen: blijven inleggen, de kosten laag houden, ' +
    'en nooit verkopen uit angst. Tijd in de markt doet het werk.',
  );

  const figures: [string, string][] = [
    ['Vermogen eind', r.end != null ? eur(r.end) : '—'],
    ['Resultaat', r.result != null ? `${r.result >= 0 ? '+' : '−'}${eur(Math.abs(r.result))}` : '—'],
    ['Rendement', i.twr != null ? p1(i.twr) : r.resultPct != null ? p1(r.resultPct) : '—'],
    ['vs. S&P 500', i.twr != null && i.benchTwr != null ? `${i.twr - i.benchTwr >= 0 ? '+' : '−'}${num(Math.abs(i.twr - i.benchTwr), 1, 1)} pp` : '—'],
    ['Inleg', eur(r.inleg)],
    ['Dividend', eur(r.dividend)],
  ];

  return { title: `Jaarbrief ${r.year}`, greeting: `Beste ${first},`, paragraphs, figures };
}
