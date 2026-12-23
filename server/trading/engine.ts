// Le moteur du bot en direct. Toutes les 60 secondes, pour chaque bot :
//   1. le matin (dès 7 h), il décide les achats du jour à partir du tri de la veille, du profil et des notes des news ;
//   2. il lit les cours réels de ses positions et des actions à acheter ;
//   3. il vend : limite de perte du compte, stop de chaque position, durée maximale ;
//   4. il achète les actions prévues dès que leur bourse ouvre ;
//   5. il enregistre chaque ordre avec sa raison, et la valeur du compte.
//
// Les anciens placements (« buy_hold ») passent par le même chemin, mais ne connaissent que la limite de perte.

import type { Bot, NoteAccount, Pick, Plan, Scan, TradeTrigger } from '../../shared/types.ts';
import { profileOf } from '../../shared/profile.ts';
import { stockOf } from '../../shared/universe.ts';
import { fxRate, fxSymbol, getChart, getQuotes, type LiveQuote, type Split } from '../market/yahoo.ts';
import { activeNotes, noteSentence } from '../news/analysis.ts';
import type { BotState, PositionRow, Repo } from '../repo.ts';
import { addDays, isWeekday, previousWeekday, shortDay, swissTime, weekdaysBetween } from '../time.ts';
import { costsSummary, orderCosts } from './costs.ts';
import { sizeOrder, stopLossPrice } from './portfolio.ts';
import { buyReason, choose, MARKET_INDEX, protectionReason, ruleOf, slotsFor, stopReason, timeReason } from './rule.ts';
import { ensureScan, scanIfDue, type FetchQuotes } from './scan.ts';

/** Ce dont le moteur a besoin de l'extérieur : remplacé par des données fixes dans les tests. */
export interface EngineDeps {
  fetchQuotes: FetchQuotes;
  fetchSplits: (symbol: string) => Promise<Split[]>;
  now: () => number;
}

const LIVE: EngineDeps = {
  fetchQuotes: getQuotes,
  fetchSplits: async (symbol) => (await getChart(symbol, '1mo')).splits,
  now: Date.now,
};

const money = (n: number, currency: string) => `${n.toFixed(2)} ${currency}`;
const qtyStr = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(4));
const rateStr = (from: string, to: string, fx: number) => (from === to ? '' : ` (1 ${from} = ${fx.toFixed(4)} ${to})`);
const nameOf = (symbol: string, fallback = symbol) => stockOf(symbol)?.name ?? fallback;
const dayOf = (t: number) => swissTime(t).day;

/** Cours d'une action : prix dans sa devise et taux de change vers la devise du compte. */
export interface MarketPrice {
  price: number;
  currency: string;
  fx: number;
}

/** Valeur totale du compte : liquidités + positions au dernier cours et au dernier taux connus. */
export async function currentEquity(repo: Repo, botId: number, cash: number): Promise<number> {
  return (await repo.getPositions(botId)).reduce((sum, p) => sum + p.qty * (p.lastPrice ?? p.entryPrice) * p.lastFx, cash);
}

// ---------------------------------------------------------------------------
// Les ordres
// ---------------------------------------------------------------------------

/** Achète une position. Renvoie faux si l'argent disponible ne suffit pas. */
export async function buy(repo: Repo, bot: Bot, symbol: string, mp: MarketPrice, reason: string, now: number): Promise<boolean> {
  return repo.transaction(async (tx) => {
    const fresh = (await tx.getBot(bot.id))!;
    const target = ((await currentEquity(tx, bot.id, fresh.cash)) * bot.positionSizePct) / 100;
    // Une place vient de se libérer mais l'argent de la vente n'est pas encore là : on attend.
    if (fresh.cash < target / 2) return false;
    const costOf = (qty: number) =>
      orderCosts({
        broker: bot.broker,
        side: 'BUY',
        symbol,
        qty,
        price: mp.price,
        quoteCurrency: mp.currency,
        accountCurrency: bot.currency,
        fxRate: mp.fx,
        feePct: bot.feePct,
        time: now,
      });
    const order = sizeOrder({ budget: Math.min(target, fresh.cash), unitCost: mp.price * mp.fx, fractional: bot.allowFractional, costOf: (q) => costOf(q).total });
    if (!order) return false;
    const costs = costOf(order.qty);
    const cashAfter = fresh.cash - order.total;
    await tx.setCash(bot.id, cashAfter);
    await tx.insertPosition(bot.id, {
      symbol,
      qty: order.qty,
      currency: mp.currency,
      entryPrice: mp.price,
      entryFx: mp.fx,
      costBasis: order.total,
      openedAt: now,
      lastPrice: mp.price,
      lastPriceAt: now,
      lastFx: mp.fx,
    });
    await tx.insertTrade(bot.id, {
      time: now,
      symbol,
      side: 'BUY',
      qty: order.qty,
      price: mp.price,
      currency: mp.currency,
      fxRate: mp.fx,
      fees: costs.total,
      costs: costs.lines,
      amount: order.total,
      pnl: null,
      pnlPct: null,
      reason,
      trigger: 'signal',
      cashAfter,
    });
    await tx.insertLog(
      bot.id,
      'trade',
      symbol,
      `ACHAT de ${qtyStr(order.qty)} ${nameOf(symbol)} à ${money(mp.price, mp.currency)}${rateStr(mp.currency, bot.currency, mp.fx)} : total ${money(order.total, bot.currency)}, dont ${money(costs.total, bot.currency)} de frais (${costsSummary(costs.lines, bot.currency)}). Pourquoi : ${reason}`,
      now,
    );
    return true;
  });
}

export async function sell(repo: Repo, bot: Bot, position: PositionRow, mp: MarketPrice, trigger: TradeTrigger, reason: string, now: number): Promise<void> {
  await repo.transaction(async (tx) => {
    const fresh = (await tx.getBot(bot.id))!;
    const costs = orderCosts({
      broker: bot.broker,
      side: 'SELL',
      symbol: position.symbol,
      qty: position.qty,
      price: mp.price,
      quoteCurrency: mp.currency,
      accountCurrency: bot.currency,
      fxRate: mp.fx,
      feePct: bot.feePct,
      time: now,
    });
    const proceeds = position.qty * mp.price * mp.fx - costs.total;
    const pnl = proceeds - position.costBasis;
    const pnlPct = position.costBasis > 0 ? (pnl / position.costBasis) * 100 : 0;
    const cashAfter = fresh.cash + proceeds;
    await tx.setCash(bot.id, cashAfter);
    await tx.deletePosition(bot.id, position.symbol);
    await tx.insertTrade(bot.id, {
      time: now,
      symbol: position.symbol,
      side: 'SELL',
      qty: position.qty,
      price: mp.price,
      currency: mp.currency,
      fxRate: mp.fx,
      fees: costs.total,
      costs: costs.lines,
      amount: proceeds,
      pnl,
      pnlPct,
      reason,
      trigger,
      cashAfter,
    });
    const result = `${pnl >= 0 ? 'gain' : 'perte'} de ${money(Math.abs(pnl), bot.currency)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)} %)`;
    await tx.insertLog(
      bot.id,
      'trade',
      position.symbol,
      `VENTE de ${qtyStr(position.qty)} ${nameOf(position.symbol)} à ${money(mp.price, mp.currency)}${rateStr(mp.currency, bot.currency, mp.fx)} : ${result}, tous frais compris (frais de cette vente : ${money(costs.total, bot.currency)}). Pourquoi : ${reason}`,
      now,
    );
  });
}

// ---------------------------------------------------------------------------
// Les achats prévus
// ---------------------------------------------------------------------------

/** Le bot décide ses achats du jour dès 7 h : toutes les bourses suivies sont encore fermées. */
const PLAN_FROM = 7 * 60;
/** Après 22 h, les bourses sont fermées : un plan pour aujourd'hui n'aurait plus de sens. */
const PLAN_UNTIL = 22 * 60;

/** Choisit les achats d'un jour de bourse. Ne passe aucun ordre : sert aussi à montrer le soir ce qui est prévu pour demain. */
export async function draftPlan(repo: Repo, bot: Bot, scan: Scan, day: string, now: number, extra = 0): Promise<Plan> {
  const params = ruleOf(bot);
  const positions = await repo.getPositions(bot.id);
  // Les positions qui arrivent à leur durée maximale ce jour-là libèrent leur place.
  const staying = positions.filter((p) => weekdaysBetween(dayOf(p.openedAt), day) < params.maxDays).map((p) => p.symbol);
  const slots = slotsFor(params, scan.market.ok);
  const free = Math.max(0, slots - staying.length);
  const base = { day, scanDay: scan.day, marketOk: scan.market.ok, slots, free };
  // Sans formulaire rempli, le bot ne sait pas quel risque prendre : il n'achète rien.
  if (free === 0 || !profileOf(bot)) return { ...base, picks: [] };

  const resting = (await repo.listTrades(bot.id))
    .filter((t) => t.side === 'SELL' && weekdaysBetween(dayOf(t.time), day) <= params.restDays)
    .map((t) => t.symbol);
  const notes = await activeNotes(repo, now);
  const rowOf = new Map(scan.rows.map((r) => [r.symbol, r]));
  const ranked = scan.rows.filter((r) => r.rank !== null).length;
  const picks = choose({
    rows: scan.rows,
    params,
    held: staying,
    excluded: new Set([...positions.map((p) => p.symbol), ...resting]),
    isBlocked: (s) => notes?.notes[s]?.rating === 'negative',
    free: free + extra,
  }).map(({ symbol, blocked }): Pick => {
    const row = rowOf.get(symbol)!;
    const stock = stockOf(symbol)!;
    const news = notes ? ` ${noteSentence(notes, symbol)}` : '';
    return {
      symbol,
      name: stock.name,
      sector: stock.sector,
      rank: row.rank!,
      strength: row.strength,
      status: blocked ? 'blocked' : 'pending',
      reason: buyReason(row, ranked, params) + news,
    };
  });
  return { ...base, picks };
}

/** Le matin d'un jour de bourse : décide les achats, une seule fois. */
async function planTheDay(repo: Repo, bot: Bot, state: BotState, deps: EngineDeps): Promise<void> {
  const now = deps.now();
  const { day, minutes } = swissTime(now);
  if (!isWeekday(day) || minutes < PLAN_FROM || minutes >= PLAN_UNTIL || state.plan?.day === day) return;
  const scan = await ensureScan(repo, now, deps.fetchQuotes);
  if (!scan || scan.day < previousWeekday(day)) return;
  for (const p of state.plan?.picks ?? []) {
    if (p.status === 'pending') await repo.insertLog(bot.id, 'info', p.symbol, `Achat prévu le ${shortDay(state.plan!.day)} pas fait : la bourse est restée fermée ou aucune place ne s'est libérée.`, now);
  }
  const plan = await draftPlan(repo, bot, scan, day, now);
  state.plan = plan;
  const list = (status: Pick['status']) => plan.picks.filter((p) => p.status === status).map((p) => `${p.name} (n° ${p.rank})`).join(', ');
  const market = plan.marketOk
    ? ''
    : ` Marché faible : le S&P 500 (${scan.market.price.toFixed(0)}) est sous sa moyenne des ${ruleOf(bot).marketDays} derniers jours (${scan.market.average.toFixed(0)}), le bot se limite à ${plan.slots} position${plan.slots > 1 ? 's' : ''}.`;
  const buys = plan.free === 0 ? 'aucun achat, toutes les places sont prises' : `${plan.free} place${plan.free > 1 ? 's' : ''} libre${plan.free > 1 ? 's' : ''}, achats prévus : ${list('pending') || 'aucun'}`;
  await repo.insertLog(bot.id, 'signal', null, `Plan du jour, d'après le tri du ${shortDay(plan.scanDay)} : ${buys}.${market}`, now);
  for (const p of plan.picks) if (p.status === 'blocked') await repo.insertLog(bot.id, 'signal', p.symbol, `Achat de ${p.name} bloqué par les news. ${p.reason}`, now);
}

// ---------------------------------------------------------------------------
// La limite de perte du compte
// ---------------------------------------------------------------------------

/** Si le compte a trop baissé, le bot passe en mode protection : il va tout vendre. */
async function checkLossLimit(repo: Repo, bot: Bot, state: BotState, now: number): Promise<void> {
  if (!(bot.maxLossPct > 0) || state.protection || (await repo.getPositions(bot.id)).length === 0) return;
  const equity = await currentEquity(repo, bot.id, bot.cash);
  const base = state.floorBase ?? bot.initialCapital;
  if (equity > base * (1 - bot.maxLossPct / 100)) return;
  state.protection = { since: now, equity, base };
  await repo.insertLog(bot.id, 'warn', null, `${protectionReason(equity, base, bot.maxLossPct, bot.currency)} Le bot vend tout dès que les bourses sont ouvertes, puis se met en pause.`, now);
}

/** Tout est vendu : le bot se met en pause, l'argent reste en liquidités. */
async function endProtectionIfDone(repo: Repo, bot: Bot, state: BotState, now: number): Promise<void> {
  if (!state.protection || (await repo.getPositions(bot.id)).length > 0) return;
  const { cash } = (await repo.getBot(bot.id))!;
  await repo.setBotStatus(bot.id, 'paused');
  await repo.insertLog(bot.id, 'warn', null, `Tout est vendu : le bot se met en pause avec ${money(cash, bot.currency)} en liquidités. Vous pouvez le relancer quand vous voulez.`, now);
}

// ---------------------------------------------------------------------------
// La comparaison
// ---------------------------------------------------------------------------

/**
 * La valeur du même capital sans le bot.
 *   - Bot de trading : tout sur le S&P 500 depuis le premier jour, converti dans la devise du compte.
 *   - Anciens placements : les mêmes actions achetées à parts égales au départ (frais d'achat compris), puis gardées.
 */
export function benchmarkValue(bot: Bot, lastPrices: Record<string, number>, lastFx: Record<string, number> = {}, currencies: Record<string, string> = {}): number | null {
  const symbols = bot.strategy === 'momentum' ? [MARKET_INDEX] : bot.symbols;
  const share = bot.initialCapital / symbols.length;
  let total = 0;
  for (const s of symbols) {
    const p0 = bot.startPrices[s];
    const p = lastPrices[s];
    if (!p0 || !p) return null;
    const fx0 = bot.startFx[s] ?? 1;
    const fx = lastFx[s] ?? fx0;
    if (bot.strategy === 'momentum') return share * (p / p0) * (fx / fx0);
    const quoteCurrency = currencies[s] ?? bot.currency;
    const order = sizeOrder({
      budget: share,
      unitCost: p0 * fx0,
      fractional: true,
      costOf: (qty) => orderCosts({ broker: bot.broker, side: 'BUY', symbol: s, qty, price: p0, quoteCurrency, accountCurrency: bot.currency, fxRate: fx0, feePct: bot.feePct }).total,
    });
    total += share - (order?.total ?? 0) + (order?.qty ?? 0) * p * fx;
  }
  return total;
}

/** Les devises des bourses suivies. */
const CURRENCIES = ['USD', 'EUR', 'CHF'];
export const fxSymbols = (account: string) => CURRENCIES.filter((c) => c !== account).map((c) => fxSymbol(c, account));

// ---------------------------------------------------------------------------
// Un passage complet
// ---------------------------------------------------------------------------

const SNAPSHOT_WHEN_CLOSED_MS = 30 * 60_000;
const LOCK_TTL_MS = 2 * 60_000;
/** Un cours qui change autant entre deux passages est sans doute une division d'action : on vérifie avant de vendre. */
const SPLIT_JUMP = 1.45;

/** Corrige une position après une division d'action. Sans ça, le bot croirait à une chute et vendrait. */
async function applySplits(repo: Repo, bot: Bot, position: PositionRow, price: number, deps: EngineDeps): Promise<void> {
  const before = position.lastPrice ?? position.entryPrice;
  if (Math.max(before / price, price / before) < SPLIT_JUMP) return;
  const since = position.lastPriceAt ?? position.openedAt;
  for (const s of await deps.fetchSplits(position.symbol)) {
    // Yahoo date la division du matin où elle s'applique : elle doit être plus récente que notre dernier cours connu.
    if (dayOf(s.time) <= dayOf(since)) continue;
    await repo.splitPosition(bot.id, position.symbol, s.ratio);
    await repo.insertLog(bot.id, 'info', position.symbol, `${nameOf(position.symbol)} a divisé ses actions (1 devient ${s.ratio}) : la position est corrigée, sa valeur ne change pas.`, deps.now());
  }
}

/** Un passage pour un bot. Un bot en pause suit toujours les cours, mais ne passe aucun ordre. */
export async function tickBot(repo: Repo, botId: number, given: Partial<EngineDeps> = {}): Promise<void> {
  const deps = { ...LIVE, ...given };
  // Verrou en base : deux passages du même bot ne peuvent pas se chevaucher (même sur plusieurs serveurs).
  if (!(await repo.tryLockBot(botId, deps.now(), LOCK_TTL_MS))) return;
  try {
    const bot = await repo.getBot(botId);
    if (!bot) return;
    const now = deps.now();
    const trading = bot.strategy === 'momentum';
    const running = bot.status === 'running';
    const state = await repo.getBotState(botId);
    const errors: string[] = [];

    // 1. Les achats du jour.
    if (trading && running && !state.protection && profileOf(bot)) {
      try {
        await planTheDay(repo, bot, state, deps);
      } catch (err) {
        errors.push(`Tri des actions impossible : ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const today = dayOf(now);
    const pending = () => (state.plan?.day === today ? state.plan.picks.filter((p) => p.status === 'pending') : []);

    // 2. Les cours.
    const held = (await repo.getPositions(botId)).map((p) => p.symbol);
    const watched = [...new Set([...held, ...pending().map((p) => p.symbol), ...(trading ? [MARKET_INDEX] : bot.symbols)])];
    let quotes = new Map<string, LiveQuote>();
    try {
      quotes = await deps.fetchQuotes([...watched, ...fxSymbols(bot.currency)], '1mo');
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
    const prices = new Map<string, MarketPrice & { open: boolean }>();
    const missing: string[] = [];
    for (const symbol of watched) {
      const q = quotes.get(symbol);
      const fx = q && fxRate(quotes, q.currency, bot.currency);
      if (!q || !fx) {
        missing.push(symbol);
        continue;
      }
      prices.set(symbol, { price: q.price, currency: q.currency, fx, open: q.marketOpen });
      const position = await repo.getPosition(botId, symbol);
      if (position) {
        await applySplits(repo, bot, position, q.price, deps);
        await repo.updatePositionPrice(botId, symbol, q.price, fx, q.priceTime);
      }
      state.names[symbol] = nameOf(symbol, q.name);
      state.lastPrice[symbol] = q.price;
      if (q.previousClose) state.prevClose[symbol] = q.previousClose;
      state.spark[symbol] = q.closes.slice(-30).map((c) => c.close);
      state.marketOpen[symbol] = q.marketOpen;
      state.currency[symbol] = q.currency;
      state.fx[symbol] = fx;
    }
    if (missing.length && errors.length === 0) errors.push(`Cours indisponibles : ${missing.join(', ')}`);

    if (running) {
      // 3. Les ventes.
      await checkLossLimit(repo, bot, state, now);
      const { maxDays } = ruleOf(bot);
      for (const p of await repo.getPositions(botId)) {
        const mp = prices.get(p.symbol);
        if (!mp?.open) continue;
        const stop = stopLossPrice(p.entryPrice, bot.stopLossPct);
        const days = weekdaysBetween(dayOf(p.openedAt), today);
        if (state.protection)
          await sell(repo, bot, p, mp, 'protection', protectionReason(state.protection.equity, state.protection.base, bot.maxLossPct, bot.currency), now);
        else if (stop !== null && mp.price <= stop) await sell(repo, bot, p, mp, 'stop_loss', stopReason(mp.price, p.entryPrice, bot.stopLossPct), now);
        else if (trading && days >= maxDays) await sell(repo, bot, p, mp, 'time', timeReason(days, mp.price, p.entryPrice), now);
      }
      await endProtectionIfDone(repo, bot, state, now);

      // 4. Les achats.
      if (!state.protection) {
        for (const pick of pending()) {
          const mp = prices.get(pick.symbol);
          if (!mp?.open) continue;
          if ((await repo.getPositions(botId)).length >= state.plan!.slots) break;
          if (await buy(repo, bot, pick.symbol, mp, pick.reason, now)) pick.status = 'bought';
        }
      }
    }
    await repo.saveBotState(botId, state);

    // 5. La valeur du compte.
    const error = errors.length ? errors.join(' ; ') : null;
    if (error && error !== bot.lastError) await repo.insertLog(botId, 'error', null, error, now);
    const fresh = (await repo.getBot(botId))!;
    const last = await repo.lastEquity(botId);
    const anyOpen = [...prices.values()].some((p) => p.open);
    if (anyOpen || !last || now - last.time >= SNAPSHOT_WHEN_CLOSED_MS) {
      await repo.insertEquity(botId, {
        time: now,
        equity: await currentEquity(repo, botId, fresh.cash),
        cash: fresh.cash,
        benchmark: benchmarkValue(fresh, state.lastPrice, state.fx, state.currency),
      });
    }
    await repo.setBotTick(botId, now, error);
  } finally {
    await repo.unlockBot(botId);
  }
}

/** Un passage pour tous les bots, l'un après l'autre. Le soir, il fait d'abord le tri de l'univers. */
export async function tickAllBots(repo: Repo): Promise<{ bots: number; errors: string[] }> {
  const bots = await repo.listBots();
  const errors: string[] = [];
  const attempt = async (what: string, run: () => Promise<unknown>) => {
    try {
      await run();
    } catch (err) {
      errors.push(`${what} : ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  if (bots.some((b) => b.strategy === 'momentum' && b.status === 'running')) await attempt('Tri du soir', () => scanIfDue(repo));
  for (const bot of bots) await attempt(`#${bot.id}`, () => tickBot(repo, bot.id));
  return { bots: bots.length, errors };
}

// ---------------------------------------------------------------------------
// Ce que montre l'application, et ce que lit l'IA le soir
// ---------------------------------------------------------------------------

/** Le plan à montrer : celui d'aujourd'hui, puis, dès que le tri du soir est fait, le projet pour la prochaine séance. */
export async function visiblePlan(repo: Repo, bot: Bot, state: BotState, now: number): Promise<{ plan: Plan | null; draft: boolean }> {
  if (!profileOf(bot) || bot.status !== 'running' || state.protection) return { plan: null, draft: false };
  const scan = await repo.latestScan();
  if (!scan || (state.plan && scan.day < state.plan.day)) return { plan: state.plan ?? null, draft: false };
  return { plan: await draftPlan(repo, bot, scan, nextSession(now, state), now), draft: true };
}

/** La prochaine séance qui n'a pas encore de plan. */
function nextSession(now: number, state: BotState): string {
  const { day, minutes } = swissTime(now);
  let d = minutes >= PLAN_UNTIL || state.plan?.day === day ? addDays(day, 1) : day;
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

/** Quelques remplaçantes de plus que de places libres : si une note bloque un achat, la suivante a aussi été lue par l'IA. */
const SPARE_PICKS = 4;

/** Les actions que l'IA doit noter ce soir, avec les comptes concernés : celles en portefeuille et celles que le bot pourrait acheter demain. */
export async function symbolsToRead(repo: Repo, now: number): Promise<Map<string, NoteAccount[]>> {
  const bots = (await repo.listBots()).filter((b) => b.strategy === 'momentum' && b.status === 'running');
  const symbols = new Map<string, NoteAccount[]>();
  if (bots.length === 0) return symbols;
  const add = (symbol: string, account: NoteAccount) => symbols.set(symbol, [...(symbols.get(symbol) ?? []), account]);
  const scan = await ensureScan(repo, now).catch(() => repo.latestScan());
  for (const bot of bots) {
    const held = new Set((await repo.getPositions(bot.id)).map((p) => p.symbol));
    for (const symbol of held) add(symbol, { id: bot.id, held: true });
    if (!scan) continue;
    const plan = await draftPlan(repo, bot, scan, nextSession(now, await repo.getBotState(bot.id)), now, SPARE_PICKS);
    for (const p of plan.picks) if (!held.has(p.symbol)) add(p.symbol, { id: bot.id, held: false });
  }
  return symbols;
}
