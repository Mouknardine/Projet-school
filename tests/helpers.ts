import type { LiveQuote } from '../server/market/yahoo.ts';
import { MARKET_INDEX } from '../server/trading/rule.ts';
import { stockOf, UNIVERSE } from '../shared/universe.ts';

/** Une suite de `n` cours qui monte (ou baisse) du même montant chaque jour. */
export const line = (start: number, step: number, n: number) => Array.from({ length: n }, (_, i) => start + i * step);

const DAY = 86_400_000;

interface MarketOptions {
  /** Actions qui montent chaque jour de ce montant (les autres restent à 100). */
  rising?: Record<string, number>;
  /** Prix du moment (sinon : la dernière clôture). */
  prices?: Record<string, number>;
  /** Actions sans aucun cours. */
  absent?: string[];
  open?: boolean;
  /** Montée quotidienne du S&P 500. */
  index?: number;
}

/** Une fausse bourse : les options peuvent changer entre deux passages du bot. */
export function fakeMarket(now: number, options: MarketOptions = {}) {
  const market = { ...options, now, calls: [] as string[][] };
  const known = new Set([MARKET_INDEX, 'USDCHF=X', 'EURCHF=X', ...UNIVERSE.map((s) => s.symbol)]);
  const quote = (symbol: string): LiveQuote => {
    const fx = symbol.endsWith('=X');
    const step = symbol === MARKET_INDEX ? (market.index ?? 0.1) : (market.rising?.[symbol] ?? 0);
    const closes = (fx ? line(symbol.startsWith('USD') ? 0.8 : 0.95, 0, 5) : line(100, step, 252)).map((close, i, all) => ({ time: market.now - (all.length - i) * DAY, close }));
    const region = stockOf(symbol)?.market;
    const last = closes[closes.length - 1].close;
    return {
      symbol,
      name: symbol,
      currency: fx || region === 'CH' ? 'CHF' : region === 'EU' ? 'EUR' : 'USD',
      exchange: '',
      price: market.prices?.[symbol] ?? last,
      priceTime: market.now,
      previousClose: last,
      marketOpen: market.open ?? false,
      session: null,
      closes,
    };
  };
  const fetchQuotes = async (symbols: string[]) => {
    market.calls.push(symbols);
    return new Map(symbols.filter((s) => known.has(s) && !market.absent?.includes(s)).map((s) => [s, quote(s)]));
  };
  return Object.assign(market, { fetchQuotes });
}
