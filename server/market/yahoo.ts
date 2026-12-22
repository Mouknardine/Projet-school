// Source de données de marché : Yahoo Finance (gratuit, sans clé API).
// Selon la bourse, les cours peuvent être différés d'environ 15 minutes.

import type { Bar, ChartRange, Quote } from '../../shared/types.ts';

const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** Largeur d'une bougie pour chaque période affichée. */
const INTERVALS: Record<ChartRange, string> = { '1d': '5m', '5d': '30m', '1mo': '1d', '6mo': '1d', '1y': '1d' };

export class MarketDataError extends Error {}

export interface Split {
  time: number;
  /** 10 pour une division « 10 pour 1 » : chaque action devient 10 actions, dix fois moins chères. */
  ratio: number;
}

export interface ChartData {
  quote: Quote;
  bars: Bar[];
  splits: Split[];
}

/** Le cours actuel d'une action, avec ses dernières clôtures. */
export interface LiveQuote extends Quote {
  closes: { time: number; close: number }[];
}

async function getJson(path: string): Promise<any> {
  let lastError: unknown;
  for (const host of HOSTS) {
    try {
      const res = await fetch(host + path, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      // Yahoo répond 404 avec un message d'erreur JSON quand le symbole n'existe pas.
      if (res.status === 404) return await res.json().catch(() => null);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  throw new MarketDataError(`Yahoo Finance injoignable (${msg})`);
}

/** Transforme les informations de cotation de Yahoo, complétées par les clôtures connues. */
function quoteFrom(meta: any, closes: { time: number; close: number }[], now: number): Quote {
  const last = closes[closes.length - 1];
  const price: number | undefined = meta.regularMarketPrice ?? last?.close;
  if (price === undefined) throw new MarketDataError(`Aucun cours disponible pour ${meta.symbol ?? 'ce symbole'}`);
  const priceTime = (meta.regularMarketTime ?? (last ? last.time / 1000 : now / 1000)) * 1000;

  // Clôture de la veille : dernier cours d'un jour de bourse antérieur à celui du dernier cours.
  const offset = (meta.gmtoffset ?? 0) * 1000;
  const dayOf = (t: number) => Math.floor((t + offset) / 86_400_000);
  const before = last && closes.findLast((c) => dayOf(c.time) < dayOf(last.time));
  const previousClose: number | null = before?.close ?? meta.chartPreviousClose ?? meta.previousClose ?? null;

  // Le marché est ouvert si l'heure actuelle est dans la séance régulière ET que le cours est récent.
  const period = meta.currentTradingPeriod?.regular;
  const inSession = period ? now >= period.start * 1000 && now < period.end * 1000 : false;

  return {
    symbol: meta.symbol ?? '',
    name: meta.longName ?? meta.shortName ?? meta.symbol ?? '',
    currency: (meta.currency ?? 'USD').toUpperCase(),
    exchange: meta.fullExchangeName ?? meta.exchangeName ?? '',
    price,
    priceTime,
    previousClose,
    marketOpen: inSession && now - priceTime < 45 * 60_000,
    session: period ? { start: period.start * 1000, end: period.end * 1000 } : null,
  };
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Transforme la réponse brute de Yahoo en bougies propres + informations de cotation. */
export function parseChart(json: any, now = Date.now()): ChartData {
  const result = json?.chart?.result?.[0];
  if (!result) {
    const desc = json?.chart?.error?.description;
    throw new MarketDataError(desc ? `Symbole introuvable : ${desc}` : 'Symbole introuvable');
  }
  const q = result.indicators?.quote?.[0] ?? {};
  const byTime = new Map<number, Bar>();
  ((result.timestamp ?? []) as number[]).forEach((t, i) => {
    const bar: Bar = { time: t * 1000, open: q.open?.[i], high: q.high?.[i], low: q.low?.[i], close: q.close?.[i], volume: q.volume?.[i] ?? 0 };
    if ([bar.open, bar.high, bar.low, bar.close].every(isNumber)) byTime.set(bar.time, bar);
  });
  const bars = [...byTime.values()].sort((a, b) => a.time - b.time);
  const splits = Object.values((result.events?.splits ?? {}) as Record<string, { date: number; numerator: number; denominator: number }>)
    .filter((s) => s.numerator > 0 && s.denominator > 0)
    .map((s) => ({ time: s.date * 1000, ratio: s.numerator / s.denominator }));
  return { quote: quoteFrom(result.meta ?? {}, bars, now), bars, splits };
}

/** Lit une réponse groupée : plusieurs actions d'un coup, avec leurs seules clôtures. Une action illisible est simplement absente. */
export function parseSparks(json: any, now = Date.now()): LiveQuote[] {
  const out: LiveQuote[] = [];
  for (const entry of json?.spark?.result ?? []) {
    const r = entry?.response?.[0];
    if (!r?.meta) continue;
    const raw: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
    const closes = ((r.timestamp ?? []) as number[]).flatMap((t, i) => (isNumber(raw[i]) ? [{ time: t * 1000, close: raw[i] as number }] : []));
    try {
      out.push({ ...quoteFrom(r.meta, closes, now), symbol: entry.symbol ?? r.meta.symbol, closes });
    } catch {
      // Action sans aucun cours : ignorée.
    }
  }
  return out;
}

/** Les clôtures définitives : sans le cours du jour tant que la séance n'est pas terminée. */
export function finalCloses(q: LiveQuote, now = Date.now()): number[] {
  const last = q.closes[q.closes.length - 1];
  const inSession = q.session && now >= q.session.start && now < q.session.end;
  const cut = inSession && last && last.time >= q.session!.start - 3_600_000 ? -1 : undefined;
  return q.closes.slice(0, cut).map((c) => c.close);
}

const cache = new Map<string, { at: number; promise: Promise<unknown> }>();

/** Garde une réponse quelques secondes, pour ne pas redemander la même chose à Yahoo. */
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.promise as Promise<T>;
  const promise = load();
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

/** Historique d'une action, pour son graphique. */
export function getChart(symbol: string, range: ChartRange): Promise<ChartData> {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${INTERVALS[range]}&range=${range}&includePrePost=false&events=splits`;
  return cached(`chart|${symbol}|${range}`, 30_000, async () => parseChart(await getJson(path)));
}

/** Yahoo accepte 20 actions par demande groupée. */
const BATCH = 20;

/** Les cours actuels de beaucoup d'actions à la fois. Les actions sans réponse manquent dans le résultat. */
export async function getQuotes(symbols: string[], range: '5d' | '1mo' | '1y' = '5d', ttlMs = 20_000): Promise<Map<string, LiveQuote>> {
  const unique = [...new Set(symbols)];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += BATCH) batches.push(unique.slice(i, i + BATCH));
  const results = await Promise.allSettled(
    batches.map((b) => {
      const path = `/v7/finance/spark?symbols=${b.map(encodeURIComponent).join(',')}&range=${range}&interval=1d`;
      return cached(`spark|${path}`, ttlMs, async () => parseSparks(await getJson(path)));
    }),
  );
  if (results.length > 0 && results.every((r) => r.status === 'rejected')) throw (results[0] as PromiseRejectedResult).reason;
  return new Map(results.flatMap((r) => (r.status === 'fulfilled' ? r.value.map((q) => [q.symbol, q] as const) : [])));
}

/** Symbole Yahoo d'une paire de devises : USDCHF=X donne le nombre de francs pour 1 dollar. */
export const fxSymbol = (from: string, to: string) => `${from}${to}=X`;

/** Taux de change dans une réponse groupée : 1 unité de `from` vaut… unités de `to`. Null s'il manque. */
export function fxRate(quotes: Map<string, LiveQuote>, from: string, to: string): number | null {
  if (from === to) return 1;
  const rate = quotes.get(fxSymbol(from, to))?.price;
  return rate && rate > 0 ? rate : null;
}
