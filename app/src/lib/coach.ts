// Gedragscoach in het handelsvenster, naar de principes van Warren Buffett: koop iets dat je tien jaar
// zou houden, wees voorzichtig als anderen hebberig zijn en hebberig als anderen angstig zijn, en verkoop
// omdat het bedrijf verandert, niet omdat de koers beweegt. Puur rekenwerk, zodat het te testen is.
import type { Position } from '../data/sample';
import type { Side } from './trade';

export type CoachKind = 'sell' | 'fomo' | 'concentration';

export type Coach = {
  kind: CoachKind;
  title: string;
  /** Uitleg, één zin per regel. */
  lines: string[];
  /** Verkopen: eerst een reden kiezen. */
  needReason: boolean;
  /** Koersverandering waar de waarschuwing op gebaseerd is, in % (of null). */
  move: number | null;
  /** Over welke periode `move` gaat. */
  moveLabel: string | null;
};

export type CoachInput = {
  side: Side;
  pos: Position;
  amount: number;
  /** Je totale vermogen. */
  total: number;
};

/** Daling waarbij we van een "paniekmoment" spreken. */
export const DROP_MONTH = -10;
export const DROP_DAY = -5;
/** Stijging waarbij we waarschuwen voor najagen. */
export const RISE_MONTH = 20;
export const RISE_DAY = 8;
/** Eén aandeel of munt boven dit deel van je vermogen is veel. */
export const MAX_SINGLE = 20;

/** Grootste relevante beweging: een maand als die bekend is (voorbeelddata), anders vandaag. */
function move(p: Position): { pct: number | null; label: string | null; month: boolean } {
  if (p.returns) return { pct: p.returns[2], label: 'afgelopen maand', month: true };
  if (p.dayChange != null) return { pct: p.dayChange, label: 'vandaag', month: false };
  return { pct: null, label: null, month: false };
}

const p0 = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}%`;

export function coachFor({ side, pos, amount, total }: CoachInput): Coach | null {
  const m = move(pos);
  if (side === 'verkopen') {
    const dropped = m.pct != null && m.pct <= (m.month ? DROP_MONTH : DROP_DAY);
    return {
      kind: 'sell',
      title: dropped ? `${pos.tk} staat ${p0(m.pct!)} ${m.label}` : 'Waarom verkoop je?',
      lines: dropped
        ? ['Verkopen na een daling is de duurste fout die beleggers maken: je zet een tijdelijk verlies vast.', 'Kies eerlijk waarom je verkoopt.']
        : ['Een goede verkoop heeft een reden die je over een jaar nog steeds goed vindt.'],
      needReason: true,
      move: m.pct,
      moveLabel: m.label,
    };
  }
  const rose = m.pct != null && m.pct >= (m.month ? RISE_MONTH : RISE_DAY);
  if (rose) {
    return {
      kind: 'fomo',
      title: `${pos.tk} staat ${p0(m.pct!)} ${m.label}`,
      lines: [
        'Je koopt na een sterke stijging. Dat voelt veilig, maar dan betaal je de hoogste prijs.',
        'Overweeg een limietorder iets onder de koers, of spreid je aankoop over een paar maanden.',
      ],
      needReason: false,
      move: m.pct,
      moveLabel: m.label,
    };
  }
  const weight = total + amount > 0 ? ((pos.value + amount) / (total + amount)) * 100 : 0;
  if (pos.cls !== 'ETF' && (pos.cat === 'eq' || pos.cat === 'cr') && weight > MAX_SINGLE) {
    return {
      kind: 'concentration',
      title: `${pos.tk} wordt ${weight.toFixed(0)}% van je vermogen`,
      lines: [
        `Boven ${MAX_SINGLE}% in één aandeel of munt hangt een groot deel van je toekomst aan één verhaal.`,
        'Weet je zeker dat je dit begrijpt, en kun je het hebben als het halveert?',
      ],
      needReason: false,
      move: null,
      moveLabel: null,
    };
  }
  return null;
}

export type Reason = 'paniek' | 'nodig' | 'balans' | 'verhaal' | 'winst';

export const REASONS: [Reason, string][] = [
  ['paniek', 'De koers daalt en ik word onrustig'],
  ['nodig', 'Ik heb het geld nodig'],
  ['balans', 'Herbalanceren naar mijn doel'],
  ['verhaal', 'Mijn reden om te kopen klopt niet meer'],
  ['winst', 'Winst veiligstellen'],
];

/** Seconden bedenktijd voor je door kunt bij een paniekverkoop. */
export const PANIC_WAIT = 15;

export type Advice = { text: string; tone: 'stop' | 'think' | 'ok'; waitSec: number };

/** Wat de coach zegt bij je reden. `crypto` kiest het historische voorbeeld. */
export function adviceFor(reason: Reason, opts: { crypto: boolean; bufferSaved: number; bufferTarget: number }): Advice {
  switch (reason) {
    case 'paniek':
      return {
        tone: 'stop',
        waitSec: PANIC_WAIT,
        text: opts.crypto
          ? 'Bitcoin daalde al vier keer meer dan 75% en herstelde tot nu toe elke keer, al is dat geen garantie. Wie in de dip verkocht, miste het herstel. Laat het een nacht liggen.'
          : 'Wereldwijde aandelen herstelden na elke grote crash, al duurde het soms jaren. Wie in de paniek verkocht, miste het herstel. Wees hebberig als anderen angstig zijn: laat het een nacht liggen.',
      };
    case 'nodig':
      return {
        tone: opts.bufferSaved >= opts.bufferTarget ? 'think' : 'ok',
        waitSec: 0,
        text: opts.bufferSaved >= opts.bufferTarget
          ? 'Je noodbuffer is vol. Kun je het eerst daaruit betalen en je beleggingen laten staan?'
          : 'Logisch. Geld dat je binnen vijf jaar nodig hebt, hoort niet in aandelen of crypto.',
      };
    case 'balans':
      return { tone: 'ok', waitSec: 0, text: 'Goed: dit is een plan, geen gevoel. Herbalanceren dwingt je duur te verkopen en goedkoop bij te kopen.' };
    case 'verhaal':
      return { tone: 'ok', waitSec: 0, text: 'Dat is de beste reden om te verkopen: het bedrijf of het verhaal is veranderd, niet alleen de koers.' };
    case 'winst':
      return {
        tone: 'think',
        waitSec: 0,
        text: 'In Nederland betaal je Box 3 over je vermogen, niet over winst: verkopen levert geen belastingvoordeel op. Een goede belegging laat je liefst renderen.',
      };
  }
}
