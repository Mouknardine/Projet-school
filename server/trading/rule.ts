// La règle de trading « Force du moment ». Les mêmes fonctions servent au bot en direct et au test sur le passé.
//
// Chaque soir, après la fermeture de la bourse américaine :
//   1. on mesure la force de chaque action de l'univers : sa hausse sur 126 jours de bourse (environ 6 mois) ;
//   2. on garde celles dont le cours est au-dessus de sa moyenne des 50 ET des 10 derniers jours ;
//   3. on les classe de la plus forte à la plus faible ;
//   4. le lendemain, on achète les premières du classement, 2 par secteur au maximum, s'il reste des places libres.
// Si le S&P 500 est sous sa moyenne des 100 derniers jours, le marché entier est faible : le bot n'utilise alors que
// la moitié de ses places.
//
// Une position est vendue dès que son cours perd 8 %, et de toute façon après 10 jours de bourse.
//
// Le profil trouvé par le formulaire (shared/profile.ts) règle le risque : nombre de places (2 à 8), actions les plus
// agitées écartées, perte maximale du compte. Sans profil, le bot n'achète rien.

import type { Bot, MarketState, RuleParams, ScanRow } from '../../shared/types.ts';
import { stockOf } from '../../shared/universe.ts';
import { dailySwingPct } from './stats.ts';

/** Les réglages communs à tous les comptes, et les places du profil le plus audacieux. */
export const RULE: RuleParams = {
  strengthDays: 126,
  trendDays: 50,
  shortDays: 10,
  marketDays: 100,
  slots: 8,
  weakSlots: 4,
  perSector: 2,
  maxDays: 10,
  restDays: 5,
  positionPct: 12.5,
  maxSwing: 0,
};

export const STOP_LOSS_PCT = 8;

/** La règle d'un compte, avec les réglages de son profil. */
export const ruleOf = (bot: Pick<Bot, 'params'>): RuleParams => ({ ...RULE, ...bot.params });

/** L'indice qui dit si le marché monte, et auquel on compare le bot. */
export const MARKET_INDEX = '^GSPC';

/** Moyenne des `n` cours qui se terminent à l'indice `i`. */
export function average(closes: ArrayLike<number>, i: number, n: number): number {
  let sum = 0;
  for (let k = i - n + 1; k <= i; k++) sum += closes[k];
  return sum / n;
}

export type Measure = Pick<ScanRow, 'price' | 'strength' | 'trend' | 'short' | 'swing'>;

/** Mesure une action à la clôture du jour `i`. Null si son historique est trop court. */
export function measure(closes: ArrayLike<number>, p: RuleParams, i = closes.length - 1): Measure | null {
  if (i < p.strengthDays || i < p.trendDays) return null;
  const price = closes[i];
  return {
    price,
    strength: (price / closes[i - p.strengthDays] - 1) * 100,
    trend: average(closes, i, p.trendDays),
    short: average(closes, i, p.shortDays),
    swing: dailySwingPct(Array.from({ length: p.trendDays + 1 }, (_, k) => closes[i - p.trendDays + k])) ?? 0,
  };
}

/** L'action peut-elle être achetée ? Elle doit monter depuis 6 mois, depuis 50 jours et depuis 10 jours. */
export const isRising = (m: Omit<Measure, 'swing'>) => m.strength > 0 && m.price > m.trend && m.price > m.short;

export function marketState(closes: ArrayLike<number>, p: RuleParams, i = closes.length - 1): MarketState | null {
  if (i < p.marketDays - 1) return null;
  const price = closes[i];
  const avg = average(closes, i, p.marketDays);
  return { price, average: avg, ok: price > avg };
}

/** L'action est-elle assez calme pour le profil ? */
export const isCalmEnough = (p: Pick<RuleParams, 'maxSwing'>, swing: number) => p.maxSwing <= 0 || swing <= p.maxSwing;

/** Nombre de positions permises, selon l'état du marché. */
export const slotsFor = (p: RuleParams, marketOk: boolean) => (marketOk ? p.slots : p.weakSlots);

/** Classe les actions mesurées : les achetables d'abord, de la plus forte à la plus faible. */
export function rankRows(measures: (Measure & { symbol: string })[]): ScanRow[] {
  const sorted = [...measures].sort((a, b) => Number(isRising(b)) - Number(isRising(a)) || b.strength - a.strength);
  let rank = 0;
  return sorted.map((m) => ({ ...m, rank: isRising(m) ? ++rank : null }));
}

export interface ChooseInput {
  /** Classement du soir, déjà trié. */
  rows: Pick<ScanRow, 'symbol' | 'rank' | 'swing'>[];
  params: RuleParams;
  /** Actions qui resteront en portefeuille (elles comptent pour la limite par secteur). */
  held: string[];
  /** Actions qu'on ne rachète pas maintenant : encore détenues, ou vendues il y a trop peu de temps. */
  excluded: ReadonlySet<string>;
  /** Note négative des news : l'achat est bloqué, et la place va à la suivante du classement. */
  isBlocked?: (symbol: string) => boolean;
  free: number;
}

/** Choisit les achats du lendemain dans le classement. Les achats bloqués par les news sont renvoyés aussi, pour être montrés. */
export function choose({ rows, params, held, excluded, isBlocked, free }: ChooseInput): { symbol: string; blocked: boolean }[] {
  const sectors = new Map<string, number>();
  const add = (s: string) => {
    const sector = stockOf(s)?.sector ?? s;
    sectors.set(sector, (sectors.get(sector) ?? 0) + 1);
  };
  held.forEach(add);
  const out: { symbol: string; blocked: boolean }[] = [];
  let left = free;
  for (const row of rows) {
    if (left <= 0 || row.rank === null) break;
    if (excluded.has(row.symbol) || !isCalmEnough(params, row.swing)) continue;
    if ((sectors.get(stockOf(row.symbol)?.sector ?? row.symbol) ?? 0) >= params.perSector) continue;
    const blocked = isBlocked?.(row.symbol) ?? false;
    out.push({ symbol: row.symbol, blocked });
    if (blocked) continue;
    add(row.symbol);
    left--;
  }
  return out;
}

const pct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(0)} %`;

/** L'explication d'un achat, enregistrée avec l'ordre. */
export function buyReason(row: ScanRow, ranked: number, p: RuleParams): string {
  return (
    `N° ${row.rank} sur ${ranked} actions en hausse : ${pct(row.strength)} en ${Math.round(p.strengthDays / 21)} mois. ` +
    `Son cours (${row.price.toFixed(2)}) est au-dessus de sa moyenne des ${p.trendDays} derniers jours (${row.trend.toFixed(2)}) ` +
    `et des ${p.shortDays} derniers jours (${row.short.toFixed(2)}).`
  );
}

export function stopReason(price: number, entryPrice: number, limitPct: number): string {
  return `Stop : le cours est tombé à ${price.toFixed(2)}, soit ${pct((price / entryPrice - 1) * 100)} depuis l'achat (${entryPrice.toFixed(2)}). La limite est de −${limitPct} %.`;
}

export function timeReason(days: number, price: number, entryPrice: number): string {
  return `Durée maximale atteinte : ${days} jours de bourse. Le cours a fait ${pct((price / entryPrice - 1) * 100)} depuis l'achat. Le bot libère la place pour une action plus forte.`;
}

/** La vente de tout le compte, quand il a perdu plus que la limite choisie. */
export function protectionReason(equity: number, base: number, limitPct: number, currency: string): string {
  const loss = (1 - equity / base) * 100;
  return `Limite de perte du compte atteinte : il vaut ${equity.toFixed(2)} ${currency}, soit ${loss.toFixed(1)} % de moins que ${base.toFixed(2)} ${currency}. La limite choisie est de −${limitPct} %.`;
}
