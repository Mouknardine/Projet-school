import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createSqliteRepo } from '../server/db-sqlite.ts';
import type { Repo } from '../server/repo.ts';
import { benchmarkValue, symbolsToRead, tickBot, visiblePlan } from '../server/trading/engine.ts';
import { MARKET_INDEX, RULE } from '../server/trading/rule.ts';
import { ensureScan } from '../server/trading/scan.ts';
import { computeSummary, positionsView } from '../server/trading/summary.ts';
import { PROFILES } from '../shared/profile.ts';
import type { BotConfig } from '../shared/types.ts';
import { fakeMarket } from './helpers.ts';

/** Lundi 18 janvier 2027, 16 h en Suisse : New York et l'Europe sont ouvertes. */
const MONDAY = Date.parse('2027-01-18T15:00:00Z');
const DAY = 86_400_000;
const MINUTE = 60_000;

const RISING = { NVDA: 1, AMD: 0.9, MU: 0.8, AAPL: 0.7, JPM: 0.6, 'NESN.SW': 0.5 };

async function openAccount(repo: Repo, over: Partial<BotConfig> = {}, now = MONDAY) {
  const id = await repo.insertBot(
    {
      name: 'Test',
      initialCapital: 10_000,
      symbols: [],
      strategy: 'momentum',
      params: { ...RULE, profile: 5 },
      positionSizePct: 12.5,
      stopLossPct: 8,
      takeProfitPct: 0,
      feePct: 0,
      allowFractional: true,
      currency: 'CHF',
      broker: 'ibkr',
      maxLossPct: 20,
      ...over,
    },
    { [MARKET_INDEX]: 125.1 },
    { [MARKET_INDEX]: 0.8 },
    now,
  );
  return id;
}

function setup(options: Parameters<typeof fakeMarket>[1] = {}) {
  const repo = createSqliteRepo(':memory:');
  const market = fakeMarket(MONDAY, { rising: { ...RISING }, open: true, ...options });
  const splits: Record<string, { time: number; ratio: number }[]> = {};
  const tick = async (id: number, now: number) => {
    market.now = now;
    await tickBot(repo, id, { fetchQuotes: market.fetchQuotes, fetchSplits: async (s) => splits[s] ?? [], now: () => now });
  };
  return { repo, market, splits, tick };
}

const held = async (repo: Repo, id: number) => (await repo.getPositions(id)).map((p) => p.symbol).sort();

describe('le bot en direct', () => {
  it('achète les actions les plus fortes, deux par secteur, avec la raison et les vrais frais', async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    assert.deepEqual(await held(repo, id), ['AAPL', 'AMD', 'JPM', 'NESN.SW', 'NVDA']); // MU serait la troisième puce
    const nvda = (await repo.listTrades(id)).find((t) => t.symbol === 'NVDA')!;
    assert.match(nvda.reason, /^N° 1 sur 6 actions en hausse : \+\d+ % en 6 mois\./);
    assert.deepEqual(nvda.costs!.map((c) => c.kind), ['commission', 'fx']);
    assert.ok(nvda.amount <= 1250 && nvda.amount > 1249, `${nvda.amount}`);
    assert.equal(nvda.fxRate, 0.8);
    const s = await computeSummary(repo, (await repo.getBot(id))!, MONDAY);
    assert.ok(Math.abs(s.pnl + s.feesPaid) < 1e-6); // au départ, seuls les frais ont coûté
    const [equity] = await repo.listEquity(id, 0, MONDAY, 100);
    assert.ok(Math.abs(equity.equity - s.equity) < 1e-6);
  });

  it("n'achète rien tant que le formulaire n'est pas rempli", async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo, { params: { ...RULE } });
    await tick(id, MONDAY);
    assert.deepEqual(await held(repo, id), []);
    assert.equal((await visiblePlan(repo, (await repo.getBot(id))!, await repo.getBotState(id), MONDAY)).plan, null);
    // Le formulaire est rempli : dès le passage suivant, le bot achète avec les réglages du profil.
    await repo.setBotProfile(id, { ...RULE, ...PROFILES[2].settings, profile: 2 }, 10);
    await tick(id, MONDAY + MINUTE);
    assert.deepEqual(await held(repo, id), ['AAPL', 'AMD', 'NVDA']);
  });

  it('un profil prudent prend moins de places, chacune de la même taille', async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo, { params: { ...RULE, ...PROFILES[1].settings, profile: 1 } });
    await tick(id, MONDAY);
    assert.deepEqual(await held(repo, id), ['AMD', 'NVDA']);
    const s = await computeSummary(repo, (await repo.getBot(id))!, MONDAY);
    assert.ok(Math.abs(s.cash - 7500) < 5, `${s.cash}`); // deux huitièmes du compte en bourse, le reste en liquidités
  });

  it("n'achète qu'une fois par jour, et rien le week-end", async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY - DAY); // dimanche
    assert.equal((await repo.listTrades(id)).length, 0);
    await tick(id, MONDAY);
    await tick(id, MONDAY + MINUTE);
    assert.equal((await repo.listTrades(id)).length, 5);
  });

  it("attend l'ouverture de la bourse", async () => {
    const { repo, market, tick } = setup({ open: false });
    const id = await openAccount(repo);
    await tick(id, MONDAY - 8 * 3_600_000);
    assert.equal((await repo.listTrades(id)).length, 0);
    assert.equal((await repo.getBotState(id)).plan!.picks.filter((p) => p.status === 'pending').length, 5);
    market.open = true;
    await tick(id, MONDAY);
    assert.equal((await repo.listTrades(id)).length, 5);
    assert.ok((await repo.getBotState(id)).plan!.picks.every((p) => p.status === 'bought'));
  });

  it('se limite à 4 positions quand le S&P 500 est sous sa moyenne de 100 jours', async () => {
    const { repo, tick } = setup({ index: -0.1 });
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    assert.deepEqual(await held(repo, id), ['AAPL', 'AMD', 'JPM', 'NVDA']);
    const plan = (await repo.listLogs(id, 10)).find((l) => l.message.startsWith('Plan du jour'))!;
    assert.match(plan.message, /4 places libres.*Marché faible : le S&P 500 .* le bot se limite à 4 positions/);
  });

  it('vend au stop quand une action perd 8 %, et ne la rachète pas dans la foulée', async () => {
    const { repo, market, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    const { entryPrice } = (await repo.getPosition(id, 'NVDA'))!;
    market.prices = { NVDA: entryPrice * 0.93 };
    await tick(id, MONDAY + MINUTE);
    assert.ok(await repo.getPosition(id, 'NVDA'));
    market.prices = { NVDA: entryPrice * 0.919 };
    await tick(id, MONDAY + 2 * MINUTE);
    const [sale] = await repo.listTrades(id);
    assert.equal(sale.trigger, 'stop_loss');
    assert.ok(sale.pnl! < 0);
    assert.match(sale.reason, /soit −8 % depuis l'achat/);
    market.prices = {};
    await tick(id, MONDAY + DAY);
    assert.deepEqual(await held(repo, id), ['AAPL', 'AMD', 'JPM', 'MU', 'NESN.SW']); // MU prend la place
  });

  it('vend après 10 jours de bourse, même en gain', async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    await tick(id, MONDAY + 11 * DAY); // vendredi de la deuxième semaine : 9 jours de bourse
    assert.equal((await repo.listTrades(id)).filter((t) => t.side === 'SELL').length, 0);
    await tick(id, MONDAY + 14 * DAY);
    const sales = (await repo.listTrades(id)).filter((t) => t.side === 'SELL');
    assert.equal(sales.length, 5);
    assert.ok(sales.every((t) => t.trigger === 'time' && /10 jours de bourse/.test(t.reason)));
    assert.deepEqual(await held(repo, id), ['MU']); // les autres se reposent 5 jours
  });

  it('en pause, il suit les cours mais ne passe aucun ordre', async () => {
    const { repo, market, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    await repo.setBotStatus(id, 'paused');
    market.prices = { NVDA: 10 };
    await tick(id, MONDAY + MINUTE);
    assert.equal((await repo.listTrades(id)).length, 5);
    assert.equal((await repo.getPosition(id, 'NVDA'))!.lastPrice, 10);
  });

  it('limite de perte du compte : vend tout, puis se met en pause', async () => {
    const { repo, market, tick } = setup();
    const id = await openAccount(repo, { maxLossPct: 5, stopLossPct: 0 });
    await tick(id, MONDAY);
    market.prices = Object.fromEntries((await repo.getPositions(id)).map((p) => [p.symbol, p.entryPrice * 0.9]));
    await tick(id, MONDAY + MINUTE);
    const bot = (await repo.getBot(id))!;
    assert.equal(bot.status, 'paused');
    assert.deepEqual(await held(repo, id), []);
    assert.equal((await repo.listTrades(id))[0].trigger, 'protection');
    assert.ok((await repo.getBotState(id)).protection);
  });

  it('une division d’action ne déclenche pas le stop', async () => {
    const { repo, market, splits, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    const before = (await repo.getPosition(id, 'NVDA'))!;
    market.prices = { NVDA: before.entryPrice / 10 };
    splits.NVDA = [{ time: MONDAY + DAY - 3_600_000, ratio: 10 }];
    await tick(id, MONDAY + DAY);
    const after = (await repo.getPosition(id, 'NVDA'))!;
    assert.ok(Math.abs(after.qty - before.qty * 10) < 1e-9);
    assert.ok(Math.abs(after.entryPrice - before.entryPrice / 10) < 1e-9);
    assert.equal(after.costBasis, before.costBasis);
  });

  it('cours indisponibles : le bot le note, ne vend rien et continue', async () => {
    const { repo, market, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    market.absent = ['NVDA'];
    await tick(id, MONDAY + MINUTE);
    assert.match((await repo.getBot(id))!.lastError!, /Cours indisponibles : NVDA/);
    assert.ok(await repo.getPosition(id, 'NVDA'));
    market.absent = [];
    await tick(id, MONDAY + 2 * MINUTE);
    assert.equal((await repo.getBot(id))!.lastError, null);
  });

  it('un ancien placement garde ses actions et ne rachète rien', async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo, { strategy: 'buy_hold', symbols: ['AAPL', 'NESN.SW'], params: {}, stopLossPct: 0, broker: 'yuh' });
    await repo.insertPosition(id, { symbol: 'AAPL', qty: 5, currency: 'USD', entryPrice: 200, entryFx: 0.8, costBasis: 810, openedAt: MONDAY - 60 * DAY, lastPrice: 200, lastPriceAt: MONDAY - DAY, lastFx: 0.8 });
    await tick(id, MONDAY);
    assert.equal((await repo.listTrades(id)).length, 0);
    assert.deepEqual(await held(repo, id), ['AAPL']);
    const [p] = await positionsView(repo, (await repo.getBot(id))!, await repo.getBotState(id), MONDAY);
    assert.equal(p.maxDays, null);
    assert.equal(p.name, 'Apple');
  });

  it('le verrou empêche deux passages en même temps', async () => {
    const { repo, tick } = setup();
    const id = await openAccount(repo);
    assert.equal(await repo.tryLockBot(id, MONDAY, 60_000), true);
    await tick(id, MONDAY + 1000);
    assert.equal((await repo.getBot(id))!.lastTickAt, null);
    await tick(id, MONDAY + 120_000); // verrou expiré
    assert.equal((await repo.getBot(id))!.lastTickAt, MONDAY + 120_000);
  });

  it('une transaction échouée est annulée entièrement', async () => {
    const { repo } = setup();
    const id = await openAccount(repo);
    await assert.rejects(
      repo.transaction(async (tx) => {
        await tx.setCash(id, 1);
        throw new Error('panne');
      }),
    );
    assert.equal((await repo.getBot(id))!.cash, 10_000);
  });
});

describe('ce que montre le bot', () => {
  it('le soir, il annonce les achats prévus pour le lendemain', async () => {
    const { repo, market, tick } = setup();
    const id = await openAccount(repo);
    await tick(id, MONDAY);
    const show = async (now: number) => visiblePlan(repo, (await repo.getBot(id))!, await repo.getBotState(id), now);
    const day = await show(MONDAY + MINUTE);
    assert.equal(day.draft, false);
    assert.equal(day.plan!.day, '2027-01-18');
    const night = Date.parse('2027-01-18T21:20:00Z');
    market.now = night;
    await ensureScan(repo, night, market.fetchQuotes);
    const evening = await show(night);
    assert.equal(evening.draft, true);
    assert.equal(evening.plan!.day, '2027-01-19');
    assert.deepEqual(evening.plan!.picks.map((p) => p.symbol), []); // MU serait une troisième puce, le reste est déjà détenu
    assert.equal(evening.plan!.free, 3);
    // L'IA lit les news des positions.
    assert.deepEqual([...(await symbolsToRead(repo, night)).keys()].sort(), ['AAPL', 'AMD', 'JPM', 'NESN.SW', 'NVDA']);
    // Un seul appel sert à tous les comptes : pour un nouveau compte encore vide, la même action est un achat possible.
    const second = await openAccount(repo);
    assert.deepEqual(new Set((await symbolsToRead(repo, night)).get('NVDA')), new Set([{ id, held: true }, { id: second, held: false }]));
  });

  it('compare le compte au S&P 500, en francs', async () => {
    const { repo } = setup();
    const bot = (await repo.getBot(await openAccount(repo)))!;
    assert.equal(benchmarkValue(bot, { [MARKET_INDEX]: 125.1 }, { [MARKET_INDEX]: 0.8 }), 10_000);
    const up = benchmarkValue(bot, { [MARKET_INDEX]: 125.1 * 1.1 }, { [MARKET_INDEX]: 0.88 })!;
    assert.ok(Math.abs(up - 12_100) < 1e-6); // +10 % de l'indice et +10 % du dollar
  });

  it('compare un ancien placement aux mêmes actions gardées sans rien faire', async () => {
    const { repo } = setup();
    const id = await openAccount(repo, { strategy: 'buy_hold', symbols: ['A', 'B'], broker: 'simple' });
    const bot = { ...(await repo.getBot(id))!, startPrices: { A: 100, B: 50 }, startFx: {} };
    assert.ok(Math.abs(benchmarkValue(bot, { A: 110, B: 45 })! - 10_000) < 1);
    assert.equal(benchmarkValue(bot, { A: 110 }), null);
  });

  it('mesure la plus grosse baisse et réduit la courbe sans perdre la fin', async () => {
    const { repo } = setup();
    const id = await openAccount(repo);
    const values = [10_000, 12_000, 9_000, 13_000, 11_700];
    for (let i = 0; i < values.length; i++) await repo.insertEquity(id, { time: MONDAY + i * MINUTE, equity: values[i], cash: 0, benchmark: null });
    assert.ok(Math.abs((await repo.maxDrawdown(id, 10_000)) - 25) < 1e-9);
    assert.ok(Math.abs((await repo.maxDrawdown(id, 18_000)) - 50) < 1e-9);
    const small = await repo.listEquity(id, MONDAY, MONDAY + 4 * MINUTE, 2);
    assert.deepEqual(small.map((p) => p.equity), [9_000, 11_700]);
    assert.equal((await repo.lastEquity(id, MONDAY + 2 * MINUTE))!.equity, 12_000);
  });
});
