// Mise en forme des nombres et des dates, à la suisse : 12'345.67 et 18.01.2027.

const formats = new Map<number, Intl.NumberFormat>();

export function num(n: number, digits = 2): string {
  let f = formats.get(digits);
  if (!f) formats.set(digits, (f = new Intl.NumberFormat('de-CH', { minimumFractionDigits: digits, maximumFractionDigits: digits })));
  return f.format(n).replace('-', '−');
}

/** Cours d'une action : plus de décimales quand elle ne vaut presque rien. */
export const price = (n: number) => num(n, Math.abs(n) < 5 ? 3 : 2);

const signed = (n: number, text: string) => (n > 0 ? `+${text}` : text);

/** Évite « −0.00 » et « +0.00 » : une variation trop petite pour être vue est nulle. */
const visible = (n: number, digits: number) => (Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n);

export function pct(n: number, digits = 1): string {
  const v = visible(n, digits);
  return `${signed(v, num(v, digits))}\u00a0%`;
}

export function change(n: number, digits = 2): string {
  const v = visible(n, digits);
  return signed(v, num(v, digits));
}

/** Vert pour un gain, rouge pour une perte. Le signe est toujours écrit : la couleur n'est jamais seule. */
export function tone(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || visible(n, digits) === 0) return 'text-ink-2';
  return n > 0 ? 'text-up' : 'text-down';
}

const TZ = 'Europe/Zurich';
const part = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('fr-CH', { timeZone: TZ, ...options });
  return (t: number) => f.format(t);
};
export const time = part({ hour: '2-digit', minute: '2-digit' });
export const date = part({ day: '2-digit', month: '2-digit', year: 'numeric' });
export const dayMonth = part({ day: 'numeric', month: 'short' });
export const dateTime = (t: number) => `${dayMonth(t)}, ${time(t)}`;

const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
export const swissDay = (t: number) => isoDay.format(t);

/** « 2027-01-18 » → « lundi 18 janvier », « aujourd'hui » ou « demain ». */
export function dayName(day: string, now = Date.now()): string {
  if (day === swissDay(now)) return "aujourd'hui";
  if (day === swissDay(now + 86_400_000)) return 'demain';
  if (day === swissDay(now - 86_400_000)) return 'hier';
  return longDay(Date.parse(`${day}T12:00:00Z`));
}
const longDay = part({ weekday: 'long', day: 'numeric', month: 'long' });

const conjunction = new Intl.ListFormat('fr', { type: 'conjunction' });
/** « A, B et C ». */
export const list = (names: string[]) => conjunction.format(names);

export function ago(t: number | null, now: number): string {
  if (!t) return 'jamais';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 90) return "à l'instant";
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} jours`;
}

/** Espaces insécables : un « % » ou un « : » ne se retrouve jamais seul au début d'une ligne. */
export const nbsp = (text: string) => text.replace(/S&P 500/g, 'S&P\u00a0500').replace(/ (%|CHF|USD|EUR|:|;|\?|!|»)/g, '\u00a0$1').replace(/« /g, '«\u00a0');
