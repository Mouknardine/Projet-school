// Routes de l'API REST utilisées par l'application web.
// Écrite avec Hono, qui fonctionne aussi bien sous Node.js (serveur local) que sous Deno (Supabase Edge Functions).

import crypto from 'node:crypto';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { computeProfile, isComplete, PROFILES, profileParams, type Answers, type ProfileResult } from '../shared/profile.ts';
import type { AppConfig, Bot, BotDetail, BotListItem, ChartRange, EquityPoint, LogLevel, MarketOverview, NewsOverview, StockDetail } from '../shared/types.ts';
import { stockOf, UNIVERSE } from '../shared/universe.ts';
import { fxRate, fxSymbol, getChart, getQuotes, MarketDataError } from './market/yahoo.ts';
import { activeNotes, analyseNews, runEveningAnalysis } from './news/analysis.ts';
import { NEWS_SOURCE } from './news/feeds.ts';
import { DEFAULT_MODEL, type LlmConfig } from './news/infomaniak.ts';
import type { Repo } from './repo.ts';
import { swissTime } from './time.ts';
import { costsSummary } from './trading/costs.ts';
import { currentEquity, sell, symbolsToRead, tickAllBots, tickBot, visiblePlan } from './trading/engine.ts';
import { average, MARKET_INDEX, RULE, STOP_LOSS_PCT } from './trading/rule.ts';
import { computeSummary, positionsView, startOfDay } from './trading/summary.ts';

z.config(z.locales.fr());

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface AppDeps {
  repo: Repo;
  /** Mot de passe administrateur attendu (null = aucun mot de passe, tout le monde peut modifier). */
  adminPassword: () => Promise<string | null>;
  /** Secret attendu par les routes appelées par le planificateur du cloud (null = routes désactivées). */
  cronSecret?: () => Promise<string | null>;
  /** Accès au modèle de langage qui note les news (null = analyse des news désactivée). */
  llm?: LlmConfig | null;
}

const CURRENCY = 'CHF';

const createBotSchema = z.object({
  name: z.string().trim().min(1, 'Donnez un nom au compte').max(60),
  initialCapital: z.number().min(1000, 'Au moins 1 000 francs, sinon les frais mangent tout').max(10_000_000),
  answers: z.record(z.string(), z.string(), 'Le formulaire est obligatoire pour ouvrir un compte'),
});
const patchBotSchema = z.object({
  status: z.enum(['running', 'paused']).optional(),
  name: z.string().trim().min(1).max(60).optional(),
  /** Un formulaire rempli : le bot prend les réglages du nouveau profil. */
  answers: z.record(z.string(), z.string()).optional(),
});

/** Le profil est toujours calculé ici, à partir des réponses : l'application ne peut pas en envoyer un autre. */
function profileFrom(answers: Answers): ProfileResult {
  if (!isComplete(answers)) throw new HttpError(400, 'Il manque des réponses au formulaire');
  return computeProfile(answers);
}

function profileSentence(p: ProfileResult): string {
  const { name, settings } = PROFILES[p.level];
  const calm = settings.maxSwing > 0 ? `, seulement des actions qui bougent de moins de ${settings.maxSwing} % par jour` : '';
  return (
    `Profil trouvé par le formulaire : ${name} (${p.level} sur 5). Le bot prend ${settings.slots} places au maximum (${settings.weakSlots} si le marché est faible)${calm}. ` +
    `Stop à −${STOP_LOSS_PCT} %, vente après ${RULE.maxDays} jours de bourse. Il vend tout si le compte perd ${p.maxLossPct} %.`
  );
}

async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new HttpError(400, 'Requête JSON invalide');
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError(400, result.error.issues.map((i) => i.message).join(' ; '));
  return result.data;
}

/** Une cellule de fichier CSV (séparateur « ; », lisible par Excel). */
function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvFile(c: Context, filename: string, header: string[], rows: unknown[][]): Response {
  return c.body('\ufeff' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\n'), 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
}

const slug = (name: string) => name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest();
const sameSecret = (given: string, expected: string) => crypto.timingSafeEqual(sha256(given), sha256(expected));
const round = (n: number, digits = 2) => Number(n.toFixed(digits));

const DAY_MS = 86_400_000;
/** Nombre de points envoyés pour une courbe du compte. */
const CURVE_POINTS = 400;
const CHART_RANGES: ChartRange[] = ['1d', '5d', '1mo', '6mo', '1y'];
/** Nombre de bougies d'un jour montrées pour chaque période (le reste sert à calculer la moyenne). */
const DAILY_BARS: Partial<Record<ChartRange, number>> = { '1mo': 22, '6mo': 126, '1y': 252 };

export function createApi(deps: AppDeps): Hono {
  const { repo } = deps;
  const api = new Hono();

  api.use(
    '*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'x-admin-password', 'Authorization', 'apikey', 'x-client-info'],
    }),
  );

  /** Si un mot de passe administrateur est configuré, il est exigé pour toute modification. */
  const requireAdmin: MiddlewareHandler = async (c, next) => {
    const expected = await deps.adminPassword();
    if (!expected || sameSecret(c.req.header('x-admin-password') ?? '', expected)) return next();
    return c.json({ error: 'Mot de passe administrateur requis ou incorrect.', authRequired: true }, 401);
  };
  const requireCron: MiddlewareHandler = async (c, next) => {
    const expected = deps.cronSecret ? await deps.cronSecret() : null;
    if (expected && sameSecret(c.req.header('x-cron-secret') ?? '', expected)) return next();
    return c.json({ error: 'Accès refusé' }, 403);
  };

  const loadBot = async (c: Context) => {
    const id = Number(c.req.param('id'));
    const bot = Number.isInteger(id) ? await repo.getBot(id) : undefined;
    if (!bot) throw new HttpError(404, 'Compte introuvable');
    return bot;
  };

  const botDetail = async (id: number): Promise<BotDetail> => {
    const now = Date.now();
    const [found, state] = await Promise.all([repo.getBot(id), repo.getBotState(id)]);
    const bot = found!;
    const [{ plan, draft }, summary, positions] = await Promise.all([visiblePlan(repo, bot, state, now), computeSummary(repo, bot, now), positionsView(repo, bot, state, now)]);
    return {
      bot,
      summary,
      positions,
      plan,
      planDraft: draft,
      lossFloor: bot.maxLossPct > 0 ? (state.floorBase ?? bot.initialCapital) * (1 - bot.maxLossPct / 100) : null,
      protection: state.protection ?? null,
    };
  };

  /** Change le profil d'un compte ouvert. Le bot refait aussitôt son plan, et la limite de perte repart de la valeur actuelle. */
  const applyProfile = async (bot: Bot, profile: ProfileResult) => {
    if (bot.strategy !== 'momentum') throw new HttpError(400, 'Cet ancien placement ne suit pas la règle de trading. Ouvrez un nouveau compte.');
    // Le moteur passe chaque minute et enregistre l'état du compte : on attend son tour pour ne pas écraser ses données.
    for (let i = 0; !(await repo.tryLockBot(bot.id, Date.now(), 30_000)); i++) {
      if (i >= 40) throw new HttpError(409, 'Le bot est en train de travailler. Réessayez dans une minute.');
      await new Promise((r) => setTimeout(r, 250));
    }
    try {
      const [state, fresh] = await Promise.all([repo.getBotState(bot.id), repo.getBot(bot.id)]);
      state.floorBase = await currentEquity(repo, bot.id, fresh!.cash);
      // Le bot s'était arrêté tout seul sur son ancienne limite : il repart avec la nouvelle.
      if (state.protection) await repo.setBotStatus(bot.id, 'running');
      state.protection = null;
      state.plan = null;
      await repo.setBotProfile(bot.id, { ...RULE, ...profileParams(profile) }, profile.maxLossPct);
      await repo.saveBotState(bot.id, state);
      await repo.insertLog(bot.id, 'info', null, profileSentence(profile));
    } finally {
      await repo.unlockBot(bot.id);
    }
    await tickBot(repo, bot.id);
  };

  api.get('/config', async (c) => c.json({ authRequired: !!(await deps.adminPassword()) } satisfies AppConfig));
  api.post('/auth/check', requireAdmin, (c) => c.json({ ok: true }));

  // --- Le marché -----------------------------------------------------------

  /** Toutes les actions que le bot peut acheter : cours du moment, force et place dans le classement. */
  api.get('/market', async (c) => {
    const now = Date.now();
    const quotes = await getQuotes(UNIVERSE.map((s) => s.symbol), '1mo', 60_000);
    const scan = await repo.latestScan();
    const notes = (await activeNotes(repo, now))?.notes ?? {};
    const rowOf = new Map(scan?.rows.map((r) => [r.symbol, r]));
    const body: MarketOverview = {
      time: now,
      scanDay: scan?.day ?? null,
      market: scan?.market ?? null,
      rows: UNIVERSE.map(({ symbol }) => {
        const q = quotes.get(symbol);
        const row = rowOf.get(symbol);
        return {
          symbol,
          price: q?.price ?? null,
          currency: q?.currency ?? null,
          dayChangePct: q?.previousClose ? round((q.price / q.previousClose - 1) * 100) : null,
          marketOpen: q?.marketOpen ?? false,
          spark: (q?.closes ?? []).map((x) => Number(x.close.toPrecision(5))),
          strength: row ? round(row.strength, 1) : null,
          swing: row?.swing ? round(row.swing, 1) : null,
          rank: row?.rank ?? null,
          rating: notes[symbol]?.rating ?? null,
        };
      }),
    };
    return c.json(body);
  });

  api.get('/stocks/:symbol', async (c) => {
    const symbol = c.req.param('symbol').toUpperCase();
    if (!/^[A-Z0-9.\-=^]{1,20}$/.test(symbol)) throw new HttpError(404, 'Action introuvable');
    const range = (c.req.query('range') ?? '6mo') as ChartRange;
    if (!CHART_RANGES.includes(range)) throw new HttpError(400, 'Période inconnue');
    const shown = DAILY_BARS[range];
    const { quote, bars } = await getChart(symbol, shown ? '1y' : range);
    const from = shown ? Math.max(0, bars.length - shown) : 0;
    const closes = bars.map((b) => b.close);
    const scan = await repo.latestScan();
    const row = scan?.rows.find((r) => r.symbol === symbol);
    const analysis = (await repo.listNewsAnalyses(5)).find((a) => a.status === 'done' && a.notes.some((n) => n.symbol === symbol));
    const body: StockDetail = {
      quote: { ...quote, name: stockOf(symbol)?.name ?? quote.name },
      range,
      bars: bars.slice(from),
      trend: shown ? bars.map((_, i) => (i >= RULE.trendDays - 1 ? average(closes, i, RULE.trendDays) : null)).slice(from) : null,
      scan: row ? { ...row, day: scan!.day } : null,
      note: analysis ? { ...analysis.notes.find((n) => n.symbol === symbol)!, day: analysis.day } : null,
    };
    return c.json(body);
  });

  // --- Les comptes ---------------------------------------------------------

  api.get('/bots', async (c) => {
    const items: BotListItem[] = await Promise.all((await repo.listBots()).map(async (bot) => ({ bot, summary: await computeSummary(repo, bot) })));
    return c.json(items);
  });

  /** Ouvre un compte. Le formulaire est obligatoire : c'est lui qui règle le bot. */
  api.post('/bots', requireAdmin, async (c) => {
    const input = await parseBody(c, createBotSchema);
    const profile = profileFrom(input.answers);
    const quotes = await getQuotes([MARKET_INDEX, fxSymbol('USD', CURRENCY)]);
    const index = quotes.get(MARKET_INDEX);
    const fx = fxRate(quotes, 'USD', CURRENCY);
    if (!index || !fx) throw new HttpError(502, 'Les cours ne sont pas disponibles pour le moment. Réessayez dans une minute.');
    const id = await repo.insertBot(
      {
        name: input.name,
        initialCapital: input.initialCapital,
        symbols: [],
        strategy: 'momentum',
        params: { ...RULE, ...profileParams(profile) },
        positionSizePct: RULE.positionPct,
        stopLossPct: STOP_LOSS_PCT,
        takeProfitPct: 0,
        feePct: 0,
        allowFractional: true,
        currency: CURRENCY,
        broker: 'ibkr',
        maxLossPct: profile.maxLossPct,
      },
      { [MARKET_INDEX]: index.price },
      { [MARKET_INDEX]: fx },
      Date.now(),
    );
    await repo.insertLog(id, 'info', null, `Compte ouvert avec ${input.initialCapital.toFixed(2)} ${CURRENCY}. ${profileSentence(profile)}`);
    await tickBot(repo, id);
    return c.json(await botDetail(id), 201);
  });

  api.get('/bots/:id', async (c) => c.json(await botDetail((await loadBot(c)).id)));

  api.patch('/bots/:id', requireAdmin, async (c) => {
    const bot = await loadBot(c);
    const { status, name, answers } = await parseBody(c, patchBotSchema);
    if (name) await repo.setBotName(bot.id, name);
    if (answers) await applyProfile(bot, profileFrom(answers));
    if (status && status !== bot.status) {
      await repo.setBotStatus(bot.id, status);
      await repo.insertLog(bot.id, 'info', null, status === 'paused' ? 'Bot mis en pause : il ne passe plus aucun ordre.' : 'Bot relancé.');
      // Relancé après avoir touché sa limite de perte : la limite repart de la valeur actuelle.
      const state = await repo.getBotState(bot.id);
      if (status === 'running' && state.protection) {
        const equity = await currentEquity(repo, bot.id, bot.cash);
        state.protection = null;
        state.floorBase = equity;
        await repo.saveBotState(bot.id, state);
        await repo.insertLog(
          bot.id,
          'info',
          null,
          `Nouvelle limite de perte : le bot repart de ${equity.toFixed(2)} ${bot.currency} et vendra tout sous ${(equity * (1 - bot.maxLossPct / 100)).toFixed(2)} ${bot.currency}.`,
        );
      }
    }
    return c.json(await botDetail(bot.id));
  });

  api.delete('/bots/:id', requireAdmin, async (c) => {
    await repo.deleteBot((await loadBot(c)).id);
    return c.body(null, 204);
  });

  /** Vente à la main d'une position, au cours actuel (uniquement si sa bourse est ouverte). */
  api.post('/bots/:id/positions/:symbol/close', requireAdmin, async (c) => {
    const bot = await loadBot(c);
    const symbol = c.req.param('symbol')!;
    const position = await repo.getPosition(bot.id, symbol);
    if (!position) throw new HttpError(404, 'Aucune position ouverte sur cette action');
    const quotes = await getQuotes([symbol, fxSymbol(position.currency, bot.currency)]);
    const quote = quotes.get(symbol);
    const fx = quote ? fxRate(quotes, quote.currency, bot.currency) : null;
    if (!quote || !fx) throw new HttpError(502, 'Le cours n’est pas disponible pour le moment. Réessayez dans une minute.');
    if (!quote.marketOpen) throw new HttpError(409, 'La bourse est fermée : impossible de vendre maintenant.');
    const reason = "Vente demandée à la main dans l'application : ce n'est pas une décision du bot.";
    await sell(repo, bot, position, { price: quote.price, currency: quote.currency, fx }, 'manual', reason, Date.now());
    return c.json(await botDetail(bot.id));
  });

  api.get('/bots/:id/trades', async (c) => c.json(await repo.listTrades((await loadBot(c)).id)));

  api.get('/bots/:id/trades.csv', async (c) => {
    const bot = await loadBot(c);
    const header = [
      'Date',
      'Symbole',
      'Nom',
      'Sens',
      'Quantité',
      'Prix',
      'Devise de l’action',
      `Taux de change vers ${bot.currency}`,
      `Frais (${bot.currency})`,
      'Détail des frais',
      `Montant (${bot.currency})`,
      `Résultat (${bot.currency})`,
      'Résultat %',
      'Déclencheur',
      'Raison',
      `Liquidités après (${bot.currency})`,
    ];
    const rows = (await repo.listTrades(bot.id)).reverse().map((t) => [
      new Date(t.time).toISOString(),
      t.symbol,
      t.name,
      t.side === 'BUY' ? 'ACHAT' : 'VENTE',
      t.qty,
      t.price.toFixed(4),
      t.currency || bot.currency,
      t.fxRate.toFixed(6),
      t.fees.toFixed(2),
      t.costs ? costsSummary(t.costs, bot.currency) : '',
      t.amount.toFixed(2),
      t.pnl?.toFixed(2),
      t.pnlPct?.toFixed(2),
      t.trigger,
      t.reason,
      t.cashAfter.toFixed(2),
    ]);
    return csvFile(c, `ordres-${slug(bot.name)}.csv`, header, rows);
  });

  /** La courbe du compte : aujourd'hui, 7 jours, 30 jours ou depuis le début. */
  api.get('/bots/:id/equity', async (c) => {
    const bot = await loadBot(c);
    const now = Date.now();
    const starts: Record<string, number> = { '1d': startOfDay(now), '1w': now - 7 * DAY_MS, '1m': now - 30 * DAY_MS, all: 0 };
    const start = starts[c.req.query('range') ?? 'all'];
    if (start === undefined) throw new HttpError(400, 'Période inconnue');
    const from = Math.max(start, bot.createdAt);
    const points = await repo.listEquity(bot.id, from, now, CURVE_POINTS);
    // Le premier point est la valeur juste avant la période : la variation affichée part donc de la clôture d'avant.
    const before = await repo.lastEquity(bot.id, from);
    const first: EquityPoint = before ? { ...before, time: from } : { time: bot.createdAt, equity: bot.initialCapital, cash: bot.initialCapital, benchmark: bot.initialCapital };
    return c.json([first, ...points.filter((p) => p.time > first.time)]);
  });

  api.get('/bots/:id/logs', async (c) => {
    const bot = await loadBot(c);
    const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 100) || 100));
    const levels = c.req.query('levels')?.split(',') as LogLevel[] | undefined;
    return c.json(await repo.listLogs(bot.id, limit, levels));
  });

  /** Tout le journal du bot : chaque décision, chaque ordre et chaque achat bloqué par les news. */
  api.get('/bots/:id/logs.csv', async (c) => {
    const bot = await loadBot(c);
    const logs = (await repo.listLogs(bot.id, 1_000_000)).reverse();
    const rows = logs.map((l) => [new Date(l.time).toISOString(), l.level, l.symbol, l.message]);
    return csvFile(c, `journal-${slug(bot.name)}.csv`, ['Date', 'Type', 'Symbole', 'Message'], rows);
  });

  /** La valeur du compte à la fin de chaque jour : de quoi refaire tous les calculs du travail écrit. */
  api.get('/bots/:id/equity.csv', async (c) => {
    const bot = await loadBot(c);
    const byDay = new Map<string, EquityPoint>();
    for (const p of await repo.listEquity(bot.id, 0, Date.now(), 20_000)) byDay.set(swissTime(p.time).day, p);
    const rows = [...byDay].map(([day, p]) => [day, p.equity.toFixed(2), p.cash.toFixed(2), p.benchmark?.toFixed(2)]);
    return csvFile(c, `valeur-${slug(bot.name)}.csv`, ['Jour', `Compte (${bot.currency})`, `Liquidités (${bot.currency})`, `Comparaison (${bot.currency})`], rows);
  });

  // --- L'analyse des news --------------------------------------------------

  api.get('/news', async (c) => {
    const limit = Math.min(30, Math.max(1, Number(c.req.query('limit') ?? 7) || 7));
    const analyses = await repo.listNewsAnalyses(limit);
    const body: NewsOverview = {
      enabled: !!deps.llm,
      model: deps.llm?.model ?? DEFAULT_MODEL,
      source: NEWS_SOURCE,
      // Trois articles par action suffisent à l'écran ; tout est dans le fichier CSV.
      analyses: analyses.map((a) => ({ ...a, news: a.notes.flatMap((n) => a.news.filter((x) => x.symbol === n.symbol).slice(0, 3)) })),
    };
    return c.json(body);
  });

  /** Toutes les analyses, une ligne par note : les données du test pour les annexes. */
  api.get('/news.csv', async (c) => {
    const analyses = (await repo.listNewsAnalyses(1000)).reverse();
    const headlines = (a: (typeof analyses)[number], symbol: string | null) =>
      a.news
        .filter((n) => n.symbol === symbol)
        .map((n) => `[${new Date(n.time).toISOString()}] ${n.title} (${n.link})`)
        .join('\n');
    const NOTE = { negative: 'négative', neutral: 'neutre', positive: 'positive' };
    return csvFile(
      c,
      'analyse-des-news.csv',
      ['Soir', 'Heure de l’analyse', 'Modèle', 'État', 'Symbole', 'Nom', 'Note', 'Raison', 'News de l’action', 'Actualité générale', 'Problèmes', 'Prix de l’appel (CHF, hors TVA)'],
      analyses.flatMap((a) => {
        const start = [a.day, new Date(a.time).toISOString(), a.model, a.status];
        const problems = [a.error, ...a.warnings].filter(Boolean).join('\n');
        if (a.status !== 'done') return [[...start, '', '', '', '', '', '', problems, '']];
        return a.notes.map((n) => [...start, n.symbol, n.name, NOTE[n.rating], n.reason, headlines(a, n.symbol), headlines(a, null), problems, a.costChf?.toFixed(5)]);
      }),
    );
  });

  /** Essai à blanc : lit les vraies news des actions prévues et demande de vraies notes, sans rien enregistrer. */
  api.post('/news/test', requireAdmin, async (c) => {
    if (!deps.llm) throw new HttpError(409, "L'analyse des news n'est pas branchée : il manque la clé d'Infomaniak (INFOMANIAK_API_TOKEN).");
    const now = Date.now();
    const symbols = await symbolsToRead(repo, now);
    if (symbols.length === 0) throw new HttpError(409, 'Aucune action à noter pour le moment.');
    try {
      return c.json(await analyseNews(symbols, deps.llm, now));
    } catch (err) {
      throw new HttpError(502, err instanceof Error ? err.message : String(err));
    }
  });

  // --- Planificateur du cloud ----------------------------------------------

  /** Appelée chaque minute (pg_cron sur Supabase) : un passage pour tous les bots, et le tri du soir. */
  api.post('/cron/tick', requireCron, async (c) => c.json(await tickAllBots(repo)));

  /** Appelée plusieurs fois dans la soirée : l'analyse des news ne se fait qu'une fois par jour. */
  api.post('/cron/news', requireCron, async (c) => c.json({ result: deps.llm ? await runEveningAnalysis(repo, deps.llm, symbolsToRead) : 'disabled' }));

  // --- Gestion des erreurs -------------------------------------------------

  api.notFound((c) => c.json({ error: 'Route inconnue' }, 404));
  api.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400);
    if (err instanceof MarketDataError) return c.json({ error: err.message }, 502);
    console.error(err);
    return c.json({ error: 'Erreur interne du serveur' }, 500);
  });

  return api;
}
