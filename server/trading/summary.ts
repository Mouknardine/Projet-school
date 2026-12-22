// Calcul des chiffres clés affichés dans l'application.

import type { Bot, BotSummary, Position } from '../../shared/types.ts';
import { stockOf } from '../../shared/universe.ts';
import type { BotState, Repo } from '../repo.ts';
import { swissTime, weekdaysBetween } from '../time.ts';
import { ruleOf } from './engine.ts';
import { stopLossPrice } from './portfolio.ts';
import { yearlyVolatilityPct } from './stats.ts';

export async function positionsView(repo: Repo, bot: Bot, state: BotState, now: number): Promise<Position[]> {
  const today = swissTime(now).day;
  return (await repo.getPositions(bot.id)).map((p) => {
    // Cours dans la devise de l'action × taux de change → valeur dans la devise du compte.
    const price = p.lastPrice ?? p.entryPrice;
    const marketValue = p.qty * price * p.lastFx;
    const unrealizedPnl = marketValue - p.costBasis;
    const prev = state.prevClose[p.symbol];
    const stock = stockOf(p.symbol);
    return {
      ...p,
      name: stock?.name ?? state.names[p.symbol] ?? p.symbol,
      sector: stock?.sector ?? null,
      marketValue,
      unrealizedPnl,
      unrealizedPnlPct: p.costBasis > 0 ? (unrealizedPnl / p.costBasis) * 100 : 0,
      dayChangePct: prev ? (price / prev - 1) * 100 : null,
      stopLossPrice: stopLossPrice(p.entryPrice, bot.stopLossPct),
      daysHeld: weekdaysBetween(swissTime(p.openedAt).day, today),
      maxDays: bot.strategy === 'momentum' ? ruleOf(bot).maxDays : null,
      spark: state.spark[p.symbol] ?? [],
      marketOpen: state.marketOpen[p.symbol] ?? null,
    };
  });
}

/** Début de la journée en Suisse (à une heure près lors des changements d'heure, sans effet : les bourses sont fermées). */
export function startOfDay(now: number): number {
  return now - swissTime(now).minutes * 60_000 - (now % 60_000);
}

export async function computeSummary(repo: Repo, bot: Bot, now = Date.now()): Promise<BotSummary> {
  // Toutes les lectures partent ensemble : la réponse n'attend que la plus lente.
  const [held, totals, history, before, maxDrawdownPct] = await Promise.all([
    repo.getPositions(bot.id),
    repo.tradeTotals(bot.id),
    repo.listEquity(bot.id, bot.createdAt, now, 1000),
    repo.lastEquity(bot.id, startOfDay(now)),
    repo.maxDrawdown(bot.id, bot.initialCapital),
  ]);
  const positionsValue = held.reduce((a, p) => a + p.qty * (p.lastPrice ?? p.entryPrice) * p.lastFx, 0);
  const equity = bot.cash + positionsValue;
  const pnl = equity - bot.initialCapital;
  const dayBase = before?.equity ?? bot.initialCapital;
  const benchmark = history[history.length - 1]?.benchmark ?? null;

  return {
    equity,
    cash: bot.cash,
    positionsValue,
    pnl,
    pnlPct: (pnl / bot.initialCapital) * 100,
    dayPnl: equity - dayBase,
    dayPnlPct: (equity / dayBase - 1) * 100,
    benchmarkPnlPct: benchmark !== null ? (benchmark / bot.initialCapital - 1) * 100 : null,
    feesPaid: totals.fees,
    tradesCount: totals.count,
    closedTrades: totals.closed,
    winRate: totals.closed ? (totals.wins / totals.closed) * 100 : null,
    avgWinPct: totals.avgWinPct,
    avgLossPct: totals.avgLossPct,
    maxDrawdownPct,
    volatilityPct: yearlyVolatilityPct(history),
  };
}
