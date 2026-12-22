// Le test sur le passé : rejoue la règle jour par jour sur les vrais cours, avec les vrais frais.
// Les décisions viennent des mêmes fonctions que le bot en direct (rule.ts, costs.ts, portfolio.ts) :
//   - le soir, on classe les actions avec les seules clôtures connues ce soir-là ;
//   - le lendemain, on achète et on vend au cours d'ouverture ;
//   - le stop est vérifié avec le plus bas de la journée.
// Les news ne sont pas rejouées : on n'a pas les news d'époque.

import type { BrokerId, RuleParams } from '../../shared/types.ts';
import { addDays, weekdaysBetween } from '../time.ts';
import { orderCosts } from './costs.ts';
import { sizeOrder, stopLossPrice } from './portfolio.ts';
import { choose, isRising, marketState, measure, slotsFor } from './rule.ts';
import { maxDrawdownPct } from './stats.ts';

/** Les cours d'une action, un jour par case. */
export interface History {
  symbol: string;
  currency: string;
  days: string[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
}

/** Tout ce qui ne dépend pas du compte : le calendrier, les taux de change et le classement de chaque soir. */
export interface World {
  params: RuleParams;
  days: string[];
  stocks: Map<string, History & { index: Map<string, number> }>;
  /** Par jour : 1 unité de la devise en francs. */
  fx: Record<string, number>[];
  /** Par jour : les actions en hausse, de la plus forte à la plus faible. */
  ranking: { symbol: string; swing: number }[][];
  marketOk: boolean[];
  /** Par jour : la valeur du S&P 500 en francs. */
  index: number[];
}

/** Un cours plus vieux que ça (en jours) n'est plus utilisé pour classer une action. */
const MAX_AGE = 5;

export function buildWorld(histories: History[], market: History, fxHistories: Record<string, History>, params: RuleParams, from: string): World {
  const stocks = new Map(histories.map((h) => [h.symbol, { ...h, index: new Map(h.days.map((d, i) => [d, i])) }]));
  const days = [...new Set(histories.flatMap((h) => h.days))].filter((d) => d >= from).sort();
  const world: World = { params, days, stocks, fx: [], ranking: [], marketOk: [], index: [] };

  // Pour chaque série, la position du dernier jour connu avance avec le calendrier.
  const cursor = (h: History) => {
    let i = -1;
    return (day: string) => {
      while (i + 1 < h.days.length && h.days[i + 1] <= day) i++;
      return i;
    };
  };
  const stockAt = histories.map(cursor);
  const marketAt = cursor(market);
  const fxAt = Object.entries(fxHistories).map(([currency, h]) => ({ currency, h, at: cursor(h) }));

  for (const day of days) {
    const oldest = addDays(day, -MAX_AGE);
    const rows: { symbol: string; strength: number; swing: number }[] = [];
    histories.forEach((h, k) => {
      const i = stockAt[k](day);
      if (i < 0 || h.days[i] < oldest) return;
      const m = measure(h.close, params, i);
      if (m && isRising(m)) rows.push({ symbol: h.symbol, strength: m.strength, swing: m.swing });
    });
    world.ranking.push(rows.sort((a, b) => b.strength - a.strength).map(({ symbol, swing }) => ({ symbol, swing })));
    world.fx.push(Object.fromEntries([['CHF', 1], ...fxAt.map(({ currency, h, at }) => [currency, h.close[Math.max(0, at(day))]])]));
    const m = marketAt(day);
    world.marketOk.push(marketState(market.close, params, m)?.ok ?? false);
    world.index.push(market.close[Math.max(0, m)] * world.fx[world.fx.length - 1][market.currency]);
  }
  return world;
}

export interface ReplayOptions {
  /** Positions du premier et du dernier jour dans le calendrier. */
  start: number;
  end: number;
  capital: number;
  broker: BrokerId;
  stopLossPct: number;
  /** Réglages du profil, s'ils sont différents de ceux de la règle. */
  profile?: Partial<RuleParams>;
  /** Si le compte perd plus que ça depuis le départ, tout est vendu et le test s'arrête là. */
  maxLossPct?: number;
  /** Actions que le bot n'a pas le droit d'acheter (pour refaire le test sans les plus grandes gagnantes). */
  without?: ReadonlySet<string>;
}

export interface ReplayTrade {
  symbol: string;
  opened: string;
  closed: string;
  pnl: number;
  pnlPct: number;
  trigger: 'stop_loss' | 'time' | 'protection';
}

export interface Replay {
  equity: number[];
  returnPct: number;
  drawdownPct: number;
  fees: number;
  trades: ReplayTrade[];
  /** Jour où la limite de perte du compte a été atteinte. */
  stoppedOn: string | null;
}

interface Open {
  symbol: string;
  qty: number;
  price: number;
  cost: number;
  opened: string;
  last: number;
}

export function replay(world: World, o: ReplayOptions): Replay {
  const params = { ...world.params, ...o.profile };
  let cash = o.capital;
  let fees = 0;
  let positions: Open[] = [];
  const soldOn = new Map<string, string>();
  const trades: ReplayTrade[] = [];
  const equity: number[] = [];
  let stoppedOn: string | null = null;

  for (let k = o.start; k <= o.end; k++) {
    const day = world.days[k];
    const fx = world.fx[k];
    const priceOf = (symbol: string, field: 'open' | 'low' | 'close') => {
      const h = world.stocks.get(symbol)!;
      const i = h.index.get(day);
      return i === undefined ? null : h[field][i];
    };
    const currencyOf = (symbol: string) => world.stocks.get(symbol)!.currency;
    const costs = (side: 'BUY' | 'SELL', symbol: string, qty: number, price: number) =>
      orderCosts({
        broker: o.broker,
        side,
        symbol,
        qty,
        price,
        quoteCurrency: currencyOf(symbol),
        accountCurrency: 'CHF',
        fxRate: fx[currencyOf(symbol)],
        feePct: 0,
        time: Date.parse(day),
      }).total;
    const valueOf = () => positions.reduce((sum, p) => sum + p.qty * p.last * fx[currencyOf(p.symbol)], cash);
    const close = (p: Open, price: number, trigger: ReplayTrade['trigger']) => {
      const cost = costs('SELL', p.symbol, p.qty, price);
      const net = p.qty * price * fx[currencyOf(p.symbol)] - cost;
      cash += net;
      fees += cost;
      positions = positions.filter((x) => x !== p);
      soldOn.set(p.symbol, day);
      trades.push({ symbol: p.symbol, opened: p.opened, closed: day, pnl: net - p.cost, pnlPct: (net / p.cost - 1) * 100, trigger });
    };

    // La limite de perte a été atteinte la veille : le bot vend tout à l'ouverture, puis ne fait plus rien.
    if (stoppedOn) {
      for (const p of [...positions]) {
        const open = priceOf(p.symbol, 'open');
        if (open !== null) close(p, open, 'protection');
      }
      equity.push(valueOf());
      continue;
    }

    // Le matin : le plan, d'après le classement de la veille au soir.
    const staying = positions.filter((p) => weekdaysBetween(p.opened, day) < params.maxDays).map((p) => p.symbol);
    for (const [symbol, d] of soldOn) if (weekdaysBetween(d, day) > params.restDays) soldOn.delete(symbol);
    const slots = k > 0 ? slotsFor(params, world.marketOk[k - 1]) : 0;
    const plan =
      slots > staying.length
        ? choose({
            rows: world.ranking[k - 1].map(({ symbol, swing }, i) => ({ symbol, rank: i + 1, swing })),
            params,
            held: staying,
            excluded: new Set([...positions.map((p) => p.symbol), ...soldOn.keys(), ...(o.without ?? [])]),
            free: slots - staying.length,
          })
        : [];

    // À l'ouverture : les ventes à durée maximale, puis les achats prévus.
    for (const p of [...positions]) {
      const open = priceOf(p.symbol, 'open');
      if (open === null) continue;
      p.last = open;
      if (weekdaysBetween(p.opened, day) >= params.maxDays) close(p, open, 'time');
    }
    for (const { symbol } of plan) {
      const price = priceOf(symbol, 'open');
      if (price === null || positions.length >= slots) continue;
      const target = (valueOf() * params.positionPct) / 100;
      if (cash < target / 2) continue;
      const order = sizeOrder({ budget: Math.min(target, cash), unitCost: price * fx[currencyOf(symbol)], fractional: true, costOf: (q) => costs('BUY', symbol, q, price) });
      if (!order) continue;
      cash -= order.total;
      fees += order.fees;
      positions.push({ symbol, qty: order.qty, price, cost: order.total, opened: day, last: price });
    }

    // Dans la journée : les stops.
    for (const p of [...positions]) {
      const low = priceOf(p.symbol, 'low');
      if (low === null) continue;
      const stop = stopLossPrice(p.price, o.stopLossPct);
      if (stop !== null && low <= stop) close(p, Math.min(stop, priceOf(p.symbol, 'open')!), 'stop_loss');
      else p.last = priceOf(p.symbol, 'close')!;
    }
    equity.push(valueOf());
    if (o.maxLossPct && valueOf() <= o.capital * (1 - o.maxLossPct / 100)) stoppedOn = day;
  }
  return {
    equity,
    returnPct: (equity[equity.length - 1] / o.capital - 1) * 100,
    drawdownPct: maxDrawdownPct([o.capital, ...equity]),
    fees,
    trades,
    stoppedOn,
  };
}
