// Types partagés entre le serveur (API) et l'application web.
// Convention : tous les horodatages sont en millisecondes (epoch UTC).

export type Side = 'BUY' | 'SELL';
export type BotStatus = 'running' | 'paused';
/** « momentum » : le bot de trading. « buy_hold » : les anciens placements, que le bot garde sans rien racheter. */
export type StrategyId = 'momentum' | 'buy_hold';
/** Ce qui a déclenché un ordre : la règle, le stop, la durée maximale, la limite de perte du compte ou une vente à la main. */
export type TradeTrigger = 'signal' | 'stop_loss' | 'take_profit' | 'time' | 'protection' | 'manual';
export type LogLevel = 'info' | 'signal' | 'trade' | 'warn' | 'error';
/** Banque ou courtier dont le bot applique les vrais tarifs (« simple » = un pourcentage fixe). */
export type BrokerId = 'swissquote' | 'postfinance' | 'yuh' | 'ibkr' | 'simple';

/** Une ligne de coût d'un ordre (courtage, change, droit de timbre…), dans la devise du compte. */
export interface CostLine {
  kind: 'commission' | 'fx' | 'stamp' | 'ftt' | 'us_fees' | 'simple';
  label: string;
  amount: number;
  /** Explication du calcul (taux, barème…). */
  detail: string;
}

/** Tarifs d'un courtier, résumés pour l'affichage. */
export interface BrokerInfo {
  id: BrokerId;
  name: string;
  kind: string;
  description: string;
  fees: string[];
  fractional: boolean;
  /** Le courtier est-il suisse ? (droit de timbre fédéral) */
  swiss: boolean;
  source: string;
}

/** Une bougie : ouverture, plus haut, plus bas, clôture et volume sur une période. */
export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Les réglages de la règle de trading. Ils sont copiés dans chaque bot à sa création, puis ne changent plus. */
export interface RuleParams {
  /** La « force » d'une action : sa hausse sur ce nombre de jours de bourse. */
  strengthDays: number;
  /** Le cours doit être au-dessus de ces deux moyennes. */
  trendDays: number;
  shortDays: number;
  /** Le marché est « faible » si le S&P 500 est sous sa moyenne sur ce nombre de jours. */
  marketDays: number;
  /** Nombre de positions en même temps : quand le marché monte, puis quand il est faible. */
  slots: number;
  weakSlots: number;
  /** Maximum de positions par secteur. */
  perSector: number;
  /** Vente automatique après ce nombre de jours de bourse. */
  maxDays: number;
  /** Jours de bourse d'attente avant de racheter une action qu'on vient de vendre. */
  restDays: number;
  /** Part du compte placée dans chaque action (en %). */
  positionPct: number;
  /** Agitation maximale d'une action achetée (en % par jour). 0 = pas de limite. */
  maxSwing: number;
}

export interface BotConfig {
  name: string;
  initialCapital: number;
  /** Actions suivies (anciens placements). Vide pour le bot de trading : il suit tout l'univers. */
  symbols: string[];
  strategy: StrategyId;
  params: Record<string, number>;
  /** Part du compte investie dans chaque position (en %). */
  positionSizePct: number;
  /** Vente automatique si la position perd X % (0 = désactivé). */
  stopLossPct: number;
  takeProfitPct: number;
  /** Frais par ordre, en % (uniquement pour le courtier « simple »). */
  feePct: number;
  allowFractional: boolean;
  currency: string;
  broker: BrokerId;
  /** Si le compte perd plus que ce pourcentage, le bot vend tout et se met en pause. 0 = pas de limite. */
  maxLossPct: number;
}

export interface Bot extends BotConfig {
  id: number;
  status: BotStatus;
  cash: number;
  startPrices: Record<string, number>;
  startFx: Record<string, number>;
  createdAt: number;
  lastTickAt: number | null;
  lastError: string | null;
}

export interface Position {
  symbol: string;
  name: string;
  sector: string | null;
  qty: number;
  currency: string;
  /** Prix d'achat (hors frais), dans la devise de l'action. */
  entryPrice: number;
  entryFx: number;
  lastFx: number;
  /** Montant total payé, frais inclus, dans la devise du compte. */
  costBasis: number;
  openedAt: number;
  lastPrice: number | null;
  lastPriceAt: number | null;
  /** Valeur actuelle dans la devise du compte. */
  marketValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  /** Variation du jour de l'action (en %). */
  dayChangePct: number | null;
  stopLossPrice: number | null;
  /** Jours de bourse depuis l'achat, et maximum prévu (null : pas de limite de durée). */
  daysHeld: number;
  maxDays: number | null;
  /** Derniers cours de clôture, pour la mini-courbe. */
  spark: number[];
  marketOpen: boolean | null;
}

export interface Trade {
  id: number;
  botId: number;
  time: number;
  symbol: string;
  name: string;
  side: Side;
  qty: number;
  price: number;
  currency: string;
  /** 1 unité de la devise de l'action = fxRate unités de la devise du compte. */
  fxRate: number;
  fees: number;
  costs: CostLine[] | null;
  /** Montant net dans la devise du compte : débité pour un achat, crédité pour une vente. */
  amount: number;
  /** Résultat réalisé, tous frais compris (uniquement pour les ventes). */
  pnl: number | null;
  pnlPct: number | null;
  reason: string;
  trigger: TradeTrigger;
  cashAfter: number;
}

export interface EquityPoint {
  time: number;
  equity: number;
  cash: number;
  benchmark: number | null;
}

export interface LogEntry {
  id: number;
  time: number;
  level: LogLevel;
  symbol: string | null;
  message: string;
}

// ---------------------------------------------------------------------------
// Le tri du soir et les achats prévus
// ---------------------------------------------------------------------------

/** Ce que le bot a mesuré pour une action, sur des cours de clôture uniquement. */
export interface ScanRow {
  symbol: string;
  price: number;
  /** Hausse sur 126 jours de bourse, soit environ 6 mois (en %). */
  strength: number;
  /** Cours moyen des 50 et des 10 derniers jours. */
  trend: number;
  short: number;
  /** L'agitation : de combien le cours bouge un jour normal (écart-type des 50 derniers jours, en %). */
  swing: number;
  /** Place dans le classement des actions achetables (null : le cours est sous une de ses moyennes). */
  rank: number | null;
}

/** L'état du marché : le S&P 500 par rapport à sa moyenne des 100 derniers jours. */
export interface MarketState {
  price: number;
  average: number;
  ok: boolean;
}

export interface Scan {
  /** Jour de bourse analysé (« 2027-01-18 »). */
  day: string;
  time: number;
  market: MarketState;
  rows: ScanRow[];
  /** Actions sans cours utilisable ce soir-là. */
  missing: string[];
}

export type PickStatus = 'pending' | 'bought' | 'blocked' | 'missed';

/** Un achat prévu pour la prochaine séance. */
export interface Pick {
  symbol: string;
  name: string;
  sector: string;
  rank: number;
  strength: number;
  status: PickStatus;
  /** Pourquoi cette action, et ce que disent les news. */
  reason: string;
}

export interface Plan {
  /** Jour de bourse où les achats doivent se faire. */
  day: string;
  /** Soir du tri qui a servi à choisir. */
  scanDay: string;
  marketOk: boolean;
  /** Nombre de positions permises ce jour-là, et places encore libres. */
  slots: number;
  free: number;
  picks: Pick[];
}

// ---------------------------------------------------------------------------
// L'analyse des news
// ---------------------------------------------------------------------------

export type NewsRating = 'negative' | 'neutral' | 'positive';

export interface NewsItem {
  /** Valeur concernée, ou null pour l'actualité générale. */
  symbol: string | null;
  title: string;
  summary: string;
  link: string;
  time: number;
}

/** Un compte concerné par une note : il possède l'action, ou il pourrait l'acheter le lendemain. */
export interface NoteAccount {
  id: number;
  held: boolean;
}

export interface NewsNote {
  symbol: string;
  name: string;
  rating: NewsRating;
  reason: string;
  /** Nombre de news propres à cette valeur que le modèle a lues. */
  newsCount: number;
  /** Les comptes pour qui elle a été lue. */
  readFor?: NoteAccount[];
}

/** L'analyse des news d'un soir : ce que le modèle a lu, et les notes qu'il a données pour le lendemain. */
export interface NewsAnalysis {
  day: string;
  time: number;
  status: 'running' | 'done' | 'error';
  model: string;
  attempts: number;
  news: NewsItem[];
  warnings: string[];
  notes: NewsNote[];
  tokensIn: number;
  tokensOut: number;
  /** Prix de l'appel en CHF, hors TVA (null si le tarif du modèle n'est pas connu). */
  costChf: number | null;
  error: string | null;
}

/** Une note dans le compte rendu : ce qu'elle change pour le compte affiché (null si elle ne le concerne pas), et pour les autres. */
export type ReportNote = Omit<NewsNote, 'readFor'> & { mine: 'held' | 'wanted' | 'blocked' | null; heldBy: string[]; blockedFor: string[] };

/** Le compte rendu d'un soir : `news` ne garde que les articles à montrer (deux par action), `articles` compte tous ceux qui ont été lus. */
export type NewsReport = Omit<NewsAnalysis, 'notes'> & { notes: ReportNote[]; articles: number };

export interface NewsOverview {
  enabled: boolean;
  model: string;
  source: string;
  analyses: NewsReport[];
}

// ---------------------------------------------------------------------------
// Réponses de l'API
// ---------------------------------------------------------------------------

export interface BotSummary {
  equity: number;
  cash: number;
  positionsValue: number;
  pnl: number;
  pnlPct: number;
  /** Depuis la clôture de la veille. */
  dayPnl: number | null;
  dayPnlPct: number | null;
  benchmarkPnlPct: number | null;
  feesPaid: number;
  tradesCount: number;
  closedTrades: number;
  winRate: number | null;
  avgWinPct: number | null;
  avgLossPct: number | null;
  /** Plus grosse baisse entre un sommet et le creux qui suit (en %). */
  maxDrawdownPct: number;
  /** Écart-type des variations quotidiennes, ramené à l'année (en %). Null avant 5 jours de bourse. */
  volatilityPct: number | null;
}

export interface BotListItem {
  bot: Bot;
  summary: BotSummary;
}

export interface BotDetail {
  bot: Bot;
  summary: BotSummary;
  positions: Position[];
  /** Achats du jour (décidés le matin), puis achats prévus pour la prochaine séance dès que le tri du soir est fait. */
  plan: Plan | null;
  /** Le plan affiché est-il encore provisoire ? (les news du soir peuvent encore bloquer un achat) */
  planDraft: boolean;
  /** En dessous de cette valeur, le bot vend tout (null si pas de limite). */
  lossFloor: number | null;
  /** Limite atteinte : depuis quand, et la valeur du compte à ce moment-là. */
  protection: { since: number; equity: number; base: number } | null;
}

export interface Quote {
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  price: number;
  priceTime: number;
  previousClose: number | null;
  marketOpen: boolean;
  /** Horaires de la séance en cours ou de la prochaine. */
  session: { start: number; end: number } | null;
}

/** Une ligne de la page « Marché ». */
export interface MarketRow {
  symbol: string;
  price: number | null;
  currency: string | null;
  dayChangePct: number | null;
  marketOpen: boolean;
  spark: number[];
  strength: number | null;
  swing: number | null;
  rank: number | null;
  rating: NewsRating | null;
}

export interface MarketOverview {
  time: number;
  scanDay: string | null;
  market: MarketState | null;
  rows: MarketRow[];
}

export type ChartRange = '1d' | '5d' | '1mo' | '6mo' | '1y';

export interface StockDetail {
  quote: Quote;
  range: ChartRange;
  bars: Bar[];
  /** Moyenne des 50 derniers jours, bougie par bougie (null pour les périodes de moins d'un mois). */
  trend: (number | null)[] | null;
  scan: (ScanRow & { day: string }) | null;
  note: (NewsNote & { day: string }) | null;
}

export interface AppConfig {
  authRequired: boolean;
}
