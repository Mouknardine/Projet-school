// Le calendrier du bot, en heure suisse.

const clock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Zurich',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export interface SwissTime {
  /** « 2027-01-18 » */
  day: string;
  /** « Mon », « Tue »… */
  weekday: string;
  /** Minutes depuis minuit. */
  minutes: number;
}

export function swissTime(now: number): SwissTime {
  const p = Object.fromEntries(clock.formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, weekday: p.weekday, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const noon = (day: string) => Date.parse(`${day}T12:00:00Z`);

/** Décale une date de `n` jours (calculé sur la date, donc juste aussi aux changements d'heure). */
export const addDays = (day: string, n: number) => new Date(noon(day) + n * 86_400_000).toISOString().slice(0, 10);

export const isWeekday = (day: string) => ![0, 6].includes(new Date(noon(day)).getUTCDay());

export function previousWeekday(day: string): string {
  let d = addDays(day, -1);
  while (!isWeekday(d)) d = addDays(d, -1);
  return d;
}

export function nextWeekday(day: string): string {
  let d = addDays(day, 1);
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

/** Nombre de jours de semaine depuis une date fixe, jusqu'à `day` compris. */
function weekdayCount(day: string): number {
  const sinceMonday = Math.floor(noon(day) / 86_400_000) + 3; // le 1er janvier 1970 était un jeudi
  return Math.floor(sinceMonday / 7) * 5 + Math.min((sinceMonday % 7) + 1, 5);
}

/** Nombre de jours de bourse entre deux dates (du lundi au mardi : 1 ; du vendredi au lundi : 1). Les jours fériés comptent. */
export const weekdaysBetween = (from: string, to: string) => Math.max(0, weekdayCount(to) - weekdayCount(from));

/** « 2027-01-18 » → « 18.01 » */
export const shortDay = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}`;
