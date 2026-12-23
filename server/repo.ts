// Accès aux données : une interface commune, deux implémentations.
//   - db-sqlite.ts   : fichier SQLite local (développement, ordinateur, petit serveur) ;
//   - db-postgres.ts : base Postgres (hébergement en ligne, ex. Supabase).
// Le moteur du bot et l'API ne connaissent que cette interface.

import type {
  Bot,
  BotConfig,
  BotStatus,
  CostLine,
  EquityPoint,
  LogEntry,
  LogLevel,
  NewsAnalysis,
  Plan,
  Scan,
  Side,
  Trade,
  TradeTrigger,
} from '../shared/types.ts';
import { stockOf } from '../shared/universe.ts';

/** Mémoire interne du bot entre deux passages. */
export interface BotState {
  /** Nom, cours, clôture de la veille, dernières clôtures et état de la bourse, par action (pour l'affichage). */
  names: Record<string, string>;
  lastPrice: Record<string, number>;
  prevClose: Record<string, number>;
  spark: Record<string, number[]>;
  marketOpen: Record<string, boolean>;
  currency: Record<string, string>;
  fx: Record<string, number>;
  /** Les achats décidés pour la journée. */
  plan?: Plan | null;
  /** Valeur de référence pour la limite de perte (le capital de départ, ou la valeur au moment d'une relance). */
  floorBase?: number;
  /** Limite de perte atteinte : le bot vend tout, n'achète plus, puis se met en pause. */
  protection?: { since: number; equity: number; base: number } | null;
}

export function parseState(raw: unknown): BotState {
  const s = (typeof raw === 'string' ? JSON.parse(raw) : raw ?? {}) as Partial<BotState>;
  return {
    names: s.names ?? {},
    lastPrice: s.lastPrice ?? {},
    prevClose: s.prevClose ?? {},
    spark: s.spark ?? {},
    marketOpen: s.marketOpen ?? {},
    currency: s.currency ?? {},
    fx: s.fx ?? {},
    plan: s.plan ?? null,
    floorBase: s.floorBase,
    protection: s.protection ?? null,
  };
}

export interface PositionRow {
  symbol: string;
  qty: number;
  /** Devise de cotation de l'action. */
  currency: string;
  /** Prix d'achat dans la devise de l'action, et taux de change à l'achat. */
  entryPrice: number;
  entryFx: number;
  /** Montant payé, tous frais compris, dans la devise du compte. */
  costBasis: number;
  openedAt: number;
  lastPrice: number | null;
  lastPriceAt: number | null;
  lastFx: number;
}

export interface NewTrade {
  time: number;
  symbol: string;
  side: Side;
  qty: number;
  price: number;
  currency: string;
  fxRate: number;
  fees: number;
  costs: CostLine[];
  amount: number;
  pnl: number | null;
  pnlPct: number | null;
  reason: string;
  trigger: TradeTrigger;
  cashAfter: number;
}

export interface TradeTotals {
  count: number;
  fees: number;
  closed: number;
  wins: number;
  avgWinPct: number | null;
  avgLossPct: number | null;
}

/** Résultat d'une analyse des news : réussie (avec tout ce qui a été envoyé et reçu) ou en panne. */
export type NewsDayResult =
  | ({ status: 'done'; error: null; question: string; answer: string } & Pick<
      NewsAnalysis,
      'news' | 'warnings' | 'notes' | 'tokensIn' | 'tokensOut' | 'costChf'
    >)
  | { status: 'error'; error: string };

export interface BlockedPurchase {
  time: number;
  symbol: string;
  account: string;
}

export interface Repo {
  listBots(): Promise<Bot[]>;
  getBot(id: number): Promise<Bot | undefined>;
  insertBot(cfg: BotConfig, startPrices: Record<string, number>, startFx: Record<string, number>, now: number): Promise<number>;
  getBotState(id: number): Promise<BotState>;
  saveBotState(id: number, state: BotState): Promise<void>;
  setBotStatus(id: number, status: BotStatus): Promise<void>;
  setBotName(id: number, name: string): Promise<void>;
  /** Les réglages trouvés par le formulaire. */
  setBotProfile(id: number, params: Record<string, number>, maxLossPct: number): Promise<void>;
  setCash(id: number, cash: number): Promise<void>;
  setBotTick(id: number, time: number, error: string | null): Promise<void>;
  deleteBot(id: number): Promise<void>;
  /** Verrou d'analyse : empêche deux analyses simultanées du même bot (même sur plusieurs serveurs). */
  tryLockBot(id: number, now: number, ttlMs: number): Promise<boolean>;
  unlockBot(id: number): Promise<void>;

  getPositions(botId: number): Promise<PositionRow[]>;
  getPosition(botId: number, symbol: string): Promise<PositionRow | undefined>;
  insertPosition(botId: number, p: PositionRow): Promise<void>;
  deletePosition(botId: number, symbol: string): Promise<void>;
  updatePositionPrice(botId: number, symbol: string, price: number, fx: number, time: number): Promise<void>;
  /** Après une division d'action : même valeur, mais plus d'actions et un prix d'achat plus petit. */
  splitPosition(botId: number, symbol: string, ratio: number): Promise<void>;

  insertTrade(botId: number, t: NewTrade): Promise<number>;
  listTrades(botId: number, symbol?: string): Promise<Trade[]>;
  tradeTotals(botId: number): Promise<TradeTotals>;

  insertEquity(botId: number, p: EquityPoint): Promise<void>;
  /** La courbe du compte entre deux dates, réduite à `points` mesures au plus (la dernière de chaque tranche de temps). */
  listEquity(botId: number, from: number, to: number, points: number): Promise<EquityPoint[]>;
  /** La dernière mesure (avant une date, si elle est donnée). */
  lastEquity(botId: number, before?: number): Promise<EquityPoint | undefined>;
  /** Plus grosse baisse (en %) entre un sommet de la courbe et le creux qui suit. `start` est le capital de départ. */
  maxDrawdown(botId: number, start: number): Promise<number>;

  insertLog(botId: number, level: LogLevel, symbol: string | null, message: string, time?: number): Promise<void>;
  listLogs(botId: number, limit: number, levels?: LogLevel[]): Promise<LogEntry[]>;
  /** Les achats bloqués par une note de l'IA depuis une date, tous comptes confondus. */
  listBlockedPurchases(since: number): Promise<BlockedPurchase[]>;

  /**
   * Réserve l'analyse des news d'un jour. Vrai si c'est à nous de la faire : première demande du jour, ou nouvel essai
   * après une panne (ou une analyse interrompue depuis plus de `staleMs`), dans la limite de `maxAttempts`.
   */
  claimNewsDay(day: string, model: string, now: number, opts: { maxAttempts: number; staleMs: number }): Promise<boolean>;
  finishNewsDay(day: string, result: NewsDayResult): Promise<void>;
  listNewsAnalyses(limit: number): Promise<NewsAnalysis[]>;

  /** Réserve le tri d'un jour de bourse. Vrai si c'est à nous de le faire (première demande, panne ou tri interrompu). */
  claimScan(day: string, now: number, staleMs: number): Promise<boolean>;
  /** Enregistre le tri (null : il a échoué, il pourra être refait). */
  finishScan(day: string, scan: Scan | null): Promise<void>;
  hasScan(day: string): Promise<boolean>;
  latestScan(): Promise<Scan | undefined>;

  /** Exécute plusieurs écritures de façon atomique (tout ou rien). */
  transaction<T>(fn: (tx: Repo) => Promise<T>): Promise<T>;
}

type Row = Record<string, any>;

/** Conversion d'une ligne de la table `bots` (identique pour SQLite et Postgres). */
export function botFromRow(r: Row): Bot {
  const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
  return {
    id: Number(r.id),
    name: r.name,
    status: r.status,
    strategy: r.strategy,
    params: json(r.params),
    symbols: json(r.symbols),
    currency: r.currency,
    initialCapital: Number(r.initial_capital),
    cash: Number(r.cash),
    positionSizePct: Number(r.position_size_pct),
    stopLossPct: Number(r.stop_loss_pct),
    takeProfitPct: Number(r.take_profit_pct),
    feePct: Number(r.fee_pct),
    allowFractional: !!r.allow_fractional,
    broker: r.broker ?? 'simple',
    maxLossPct: Number(r.max_loss_pct ?? 0),
    startPrices: json(r.start_prices),
    startFx: json(r.start_fx ?? '{}') ?? {},
    createdAt: Number(r.started_at),
    lastTickAt: r.last_tick_at === null ? null : Number(r.last_tick_at),
    lastError: r.last_error,
  };
}

export function positionFromRow(r: Row): PositionRow {
  return {
    symbol: r.symbol,
    qty: Number(r.qty),
    currency: r.currency ?? '',
    entryPrice: Number(r.entry_price),
    entryFx: Number(r.entry_fx ?? 1),
    costBasis: Number(r.cost_basis),
    openedAt: Number(r.opened_at),
    lastPrice: r.last_price === null ? null : Number(r.last_price),
    lastPriceAt: r.last_price_at === null ? null : Number(r.last_price_at),
    lastFx: Number(r.last_fx ?? 1),
  };
}

export function scanFromRow(r: Row): Scan {
  const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
  return { day: r.day, time: Number(r.time), market: json(r.market), rows: json(r.rows), missing: json(r.missing) };
}

export function tradeFromRow(r: Row): Trade {
  return {
    id: Number(r.id),
    botId: Number(r.bot_id),
    time: Number(r.time),
    symbol: r.symbol,
    name: stockOf(r.symbol)?.name ?? r.symbol,
    side: r.side,
    qty: Number(r.qty),
    price: Number(r.price),
    currency: r.currency ?? '',
    fxRate: Number(r.fx_rate ?? 1),
    fees: Number(r.fees),
    costs: r.costs ? (typeof r.costs === 'string' ? JSON.parse(r.costs) : r.costs) : null,
    amount: Number(r.amount),
    pnl: r.pnl === null ? null : Number(r.pnl),
    pnlPct: r.pnl_pct === null ? null : Number(r.pnl_pct),
    reason: r.reason,
    trigger: r.trigger,
    cashAfter: Number(r.cash_after),
  };
}

export function equityFromRow(r: Row): EquityPoint {
  return { time: Number(r.time), equity: Number(r.equity), cash: Number(r.cash), benchmark: r.benchmark === null ? null : Number(r.benchmark) };
}

export function logFromRow(r: Row): LogEntry {
  return { id: Number(r.id), time: Number(r.time), level: r.level, symbol: r.symbol, message: r.message };
}

export function newsFromRow(r: Row): NewsAnalysis {
  const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
  return {
    day: r.day,
    time: Number(r.time),
    status: r.status,
    model: r.model,
    attempts: Number(r.attempts),
    news: json(r.news),
    warnings: json(r.warnings),
    notes: json(r.notes),
    tokensIn: Number(r.tokens_in),
    tokensOut: Number(r.tokens_out),
    costChf: r.cost_chf === null ? null : Number(r.cost_chf),
    error: r.error,
  };
}
