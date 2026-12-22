// Les news économiques lues chaque soir : les flux RSS de Yahoo Finance (un flux par valeur, plus l'actualité générale).
// Ces flux sont publiés par Yahoo pour être relus ailleurs, à trois conditions : ne pas modifier le contenu,
// citer la source et mettre le lien vers l'article (conditions d'utilisation de Yahoo, partie « RSS Feeds »).

import type { NewsItem } from '../../shared/types.ts';

export const NEWS_SOURCE = 'Yahoo Finance (flux RSS)';

/** Flux de l'actualité générale : bourse américaine et bourse européenne. */
export const GENERAL_FEEDS = ['^GSPC', '^STOXX50E'];

const HOUR_MS = 3_600_000;
const MAX_PER_SYMBOL = 8;
const MAX_PER_GENERAL_FEED = 8;
const PARALLEL = 6;

export interface CollectedNews {
  items: NewsItem[];
  /** Flux qui n'ont pas répondu : gardés avec l'analyse, pour savoir ce que le modèle n'a pas vu. */
  warnings: string[];
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (whole, hex, dec, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? whole;
      const code = hex ? parseInt(hex, 16) : Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Transforme un flux RSS en liste de news, de la plus récente à la plus ancienne. */
export function parseRss(xml: string, symbol: string | null): NewsItem[] {
  const items: NewsItem[] = [];
  for (const [, body] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (name: string) => decode(body.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? '');
    const title = tag('title');
    const link = tag('link');
    const time = Date.parse(tag('pubDate'));
    if (!title || !/^https?:\/\//.test(link) || !Number.isFinite(time)) continue;
    items.push({ symbol, title, summary: tag('description'), link, time });
  }
  return items.sort((a, b) => b.time - a.time);
}

async function readFeed(feed: string, symbol: string | null, max: number, since: number, now: number, fetchFn: FetchFn): Promise<NewsItem[]> {
  const res = await fetchFn(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(feed)}&region=US&lang=en-US`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TradeBot)', Accept: 'application/rss+xml, text/xml' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  if (!xml.includes('<rss')) throw new Error("la réponse n'est pas un flux RSS");
  return parseRss(xml, symbol)
    .filter((n) => n.time > since && n.time <= now)
    .slice(0, max);
}

/** Les news des dernières `hours` heures : l'actualité générale, puis celles de chaque valeur suivie. */
export async function collectNews(symbols: string[], now: number, hours: number, fetchFn: FetchFn = fetch): Promise<CollectedNews> {
  const jobs = [
    ...GENERAL_FEEDS.map((feed) => ({ feed, symbol: null as string | null, max: MAX_PER_GENERAL_FEED })),
    ...symbols.map((s) => ({ feed: s, symbol: s as string | null, max: MAX_PER_SYMBOL })),
  ];
  const items: NewsItem[] = [];
  const warnings: string[] = [];
  for (let i = 0; i < jobs.length; i += PARALLEL) {
    const batch = jobs.slice(i, i + PARALLEL);
    const results = await Promise.allSettled(batch.map((j) => readFeed(j.feed, j.symbol, j.max, now - hours * HOUR_MS, now, fetchFn)));
    results.forEach((r, k) => {
      if (r.status === 'fulfilled') items.push(...r.value);
      else warnings.push(`News de ${batch[k].feed} illisibles : ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
    });
  }
  // Aucun flux n'a répondu : mieux vaut réessayer plus tard que demander au modèle de noter sans rien lui montrer.
  if (warnings.length === jobs.length) throw new Error(`Aucun flux de news n'a répondu (${warnings[0]})`);
  return { items, warnings };
}
