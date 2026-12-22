// Le tri du soir : mesure toutes les actions de l'univers et les classe. Il se fait une seule fois par jour de bourse,
// après la fermeture de New York, et il est gardé en base pour pouvoir vérifier chaque choix plus tard.

import type { Scan } from '../../shared/types.ts';
import { UNIVERSE } from '../../shared/universe.ts';
import { finalCloses, getQuotes, type LiveQuote } from '../market/yahoo.ts';
import type { Repo } from '../repo.ts';
import { isWeekday, previousWeekday, swissTime } from '../time.ts';
import { MARKET_INDEX, marketState, measure, rankRows, RULE } from './rule.ts';

/** Le tri part à 22 h 10, heure suisse : la bourse américaine ferme à 22 h (21 h pendant trois semaines en mars). */
const SCAN_MINUTES = 22 * 60 + 10;
/** Un tri « en cours » depuis plus longtemps que ça a été interrompu. */
const STALE_MS = 3 * 60_000;

/** Le dernier jour de bourse dont les cours sont définitifs. */
export function lastClosedDay(now: number): string {
  const { day, minutes } = swissTime(now);
  return isWeekday(day) && minutes >= SCAN_MINUTES ? day : previousWeekday(day);
}

export type FetchQuotes = (symbols: string[], range?: '5d' | '1mo' | '1y') => Promise<Map<string, LiveQuote>>;

/** Mesure et classe tout l'univers, sans rien enregistrer. */
export async function runScan(day: string, now: number, fetchQuotes: FetchQuotes = getQuotes): Promise<Scan> {
  const quotes = await fetchQuotes([MARKET_INDEX, ...UNIVERSE.map((s) => s.symbol)], '1y');
  const index = quotes.get(MARKET_INDEX);
  const market = index && marketState(finalCloses(index, now), RULE);
  if (!market) throw new Error("L'indice S&P 500 n'a pas de cours utilisable");
  const missing: string[] = [];
  const measured = UNIVERSE.flatMap(({ symbol }) => {
    const q = quotes.get(symbol);
    const m = q && measure(finalCloses(q, now), RULE);
    if (m) return [{ symbol, ...m }];
    missing.push(symbol);
    return [];
  });
  // Un tri sur la moitié de l'univers donnerait un faux classement : mieux vaut réessayer.
  if (measured.length < UNIVERSE.length * 0.8) throw new Error(`Trop de cours manquants (${missing.length} sur ${UNIVERSE.length})`);
  return { day, time: now, market, rows: rankRows(measured), missing };
}

/** Le tri du dernier jour de bourse terminé : le fait s'il manque. Null s'il est en cours ailleurs ou en panne. */
export async function ensureScan(repo: Repo, now = Date.now(), fetchQuotes: FetchQuotes = getQuotes): Promise<Scan | null> {
  const day = lastClosedDay(now);
  if (await repo.hasScan(day)) return (await repo.latestScan()) ?? null;
  if (!(await repo.claimScan(day, now, STALE_MS))) return null;
  try {
    const scan = await runScan(day, now, fetchQuotes);
    await repo.finishScan(day, scan);
    return scan;
  } catch (err) {
    await repo.finishScan(day, null);
    throw err;
  }
}

/** Fait le tri s'il est temps, sans relire celui qui est déjà en base (appelé chaque minute). */
export async function scanIfDue(repo: Repo, now = Date.now()): Promise<void> {
  if (!(await repo.hasScan(lastClosedDay(now)))) await ensureScan(repo, now);
}
