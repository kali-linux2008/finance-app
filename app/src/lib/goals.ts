// FIRE-projectie: elke maand rendement erbij plus de maandinleg, tot het doel is bereikt.
const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** Aantal maanden tot `target` (max. 60 jaar). */
/** Groei per maand bij een rendement per jaar: 7% per jaar is 0,565% per maand, niet 7/12 = 0,583%. */
export const monthFactor = (yearlyPct: number) => (1 + yearlyPct / 100) ** (1 / 12);

export function monthsToTarget(start: number, monthly: number, yearlyPct: number, target: number): number {
  let v = start;
  let m = 0;
  while (v < target && m < 720) {
    v = v * monthFactor(yearlyPct) + monthly;
    m++;
  }
  return m;
}

/** "mrt 2049": de maand waarin het doel wordt bereikt (vanaf nu + m maanden). */
export function reachLabel(months: number, from = new Date()): string {
  if (months >= 720) return 'Niet binnen 60 jaar';
  if (months === 0) return 'nu al';
  const d = new Date(from.getFullYear(), from.getMonth() + months, 1);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Waarde per maand tot het doel (plus een jaar), max. 40 jaar; voor de grafiek. */
export function projection(start: number, monthly: number, yearlyPct: number, target: number): number[] {
  const out = [start];
  let v = start;
  const cap = Math.min(monthsToTarget(start, monthly, yearlyPct, target) + 12, 480);
  for (let m = 0; m < cap; m++) {
    v = v * monthFactor(yearlyPct) + monthly;
    out.push(v);
  }
  return out;
}

/** Mijlpalen: wanneer je 25, 50 en 75% van je doel haalt (of "gehaald"). */
export function milestones(start: number, monthly: number, yearlyPct: number, target: number, from = new Date()) {
  return [0.25, 0.5, 0.75].map((f) => {
    const m = monthsToTarget(start, monthly, yearlyPct, target * f);
    return { label: `${f * 100}%`, when: start >= target * f ? 'gehaald' : reachLabel(m, from) };
  });
}

/** Hoeveel maanden tot de buffer vol is bij een vast bedrag per maand. */
export const bufferMonths = (saved: number, target: number, perMonth: number) =>
  saved >= target ? 0 : perMonth > 0 ? Math.ceil((target - saved) / perMonth) : Infinity;
