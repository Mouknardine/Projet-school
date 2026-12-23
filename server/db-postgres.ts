// Implémentation Postgres de l'accès aux données (hébergement en ligne, ex. Supabase).
// Fonctionne avec Node.js et avec Deno (Edge Functions de Supabase).

import postgres from 'postgres';
import type { BotConfig, EquityPoint, LogLevel } from '../shared/types.ts';
import {
  botFromRow,
  equityFromRow,
  logFromRow,
  newsFromRow,
  parseState,
  positionFromRow,
  scanFromRow,
  tradeFromRow,
  type BotState,
  type NewTrade,
  type PositionRow,
  type Repo,
} from './repo.ts';

/** Schéma de la base (les horodatages sont en millisecondes). */
export const POSTGRES_SCHEMA = `
create table if not exists bots (
  id                bigint generated always as identity primary key,
  name              text             not null,
  status            text             not null default 'running',
  strategy          text             not null,
  params            jsonb            not null,
  symbols           jsonb            not null,
  "interval"        text             not null,
  currency          text             not null,
  initial_capital   double precision not null,
  cash              double precision not null,
  position_size_pct double precision not null,
  stop_loss_pct     double precision not null,
  take_profit_pct   double precision not null,
  fee_pct           double precision not null,
  allow_fractional  boolean          not null,
  broker            text             not null default 'simple',
  start_prices      jsonb            not null,
  start_fx          jsonb            not null default '{}'::jsonb,
  max_loss_pct      double precision not null default 0,
  profile           jsonb,
  state             jsonb            not null default '{}'::jsonb,
  started_at        bigint           not null,
  last_tick_at      bigint,
  last_error        text,
  lock_until        bigint
);

create table if not exists positions (
  bot_id        bigint           not null references bots(id) on delete cascade,
  symbol        text             not null,
  qty           double precision not null,
  currency      text             not null default '',
  entry_price   double precision not null,
  entry_fx      double precision not null default 1,
  cost_basis    double precision not null,
  opened_at     bigint           not null,
  last_price    double precision,
  last_price_at bigint,
  last_fx       double precision not null default 1,
  primary key (bot_id, symbol)
);

create table if not exists trades (
  id         bigint generated always as identity primary key,
  bot_id     bigint           not null references bots(id) on delete cascade,
  time       bigint           not null,
  symbol     text             not null,
  side       text             not null,
  qty        double precision not null,
  price      double precision not null,
  currency   text             not null default '',
  fx_rate    double precision not null default 1,
  fees       double precision not null,
  costs      jsonb,
  amount     double precision not null,
  pnl        double precision,
  pnl_pct    double precision,
  reason     text             not null,
  "trigger"  text             not null,
  cash_after double precision not null
);
create index if not exists trades_bot_time on trades(bot_id, time);

create table if not exists equity (
  bot_id    bigint           not null references bots(id) on delete cascade,
  time      bigint           not null,
  equity    double precision not null,
  cash      double precision not null,
  benchmark double precision
);
create index if not exists equity_bot_time on equity(bot_id, time);

create table if not exists logs (
  id      bigint generated always as identity primary key,
  bot_id  bigint not null references bots(id) on delete cascade,
  time    bigint not null,
  level   text   not null,
  symbol  text,
  message text   not null
);
create index if not exists logs_bot_id on logs(bot_id, id);

-- L'analyse des news : une ligne par soir, avec tout ce qui a été envoyé au modèle et ce qu'il a répondu.
create table if not exists news_analyses (
  day        text primary key,
  time       bigint           not null,
  status     text             not null,
  model      text             not null,
  attempts   integer          not null default 1,
  news       jsonb            not null default '[]'::jsonb,
  warnings   jsonb            not null default '[]'::jsonb,
  notes      jsonb            not null default '[]'::jsonb,
  question   text,
  answer     text,
  tokens_in  integer          not null default 0,
  tokens_out integer          not null default 0,
  cost_chf   double precision,
  error      text
);

-- Le tri du soir : une ligne par jour de bourse, avec les mesures de toutes les actions.
create table if not exists scans (
  day     text primary key,
  time    bigint not null,
  status  text   not null,
  market  jsonb,
  rows    jsonb  not null default '[]'::jsonb,
  missing jsonb  not null default '[]'::jsonb
);

-- Colonnes ajoutées après la première version (devises, change et détail des frais).
alter table bots add column if not exists broker text not null default 'simple';
alter table bots add column if not exists start_fx jsonb not null default '{}'::jsonb;
alter table bots add column if not exists max_loss_pct double precision not null default 0;
alter table bots add column if not exists profile jsonb;
alter table positions add column if not exists currency text not null default '';
alter table positions add column if not exists entry_fx double precision not null default 1;
alter table positions add column if not exists last_fx double precision not null default 1;
alter table trades add column if not exists currency text not null default '';
alter table trades add column if not exists fx_rate double precision not null default 1;
alter table trades add column if not exists costs jsonb;

-- Les tables ne sont accessibles qu'au serveur (aucun accès direct depuis le navigateur).
alter table bots enable row level security;
alter table positions enable row level security;
alter table trades enable row level security;
alter table equity enable row level security;
alter table logs enable row level security;
alter table news_analyses enable row level security;
alter table scans enable row level security;
`;

type Sql = postgres.Sql | postgres.TransactionSql;

export async function ensurePostgresSchema(sql: postgres.Sql): Promise<void> {
  await sql.unsafe(POSTGRES_SCHEMA);
}

export function createPostgresRepo(sql: Sql): Repo {
  const json = (v: unknown) => JSON.stringify(v);

  const repo: Repo = {
    async listBots() {
      return (await sql`select * from bots order by id desc`).map(botFromRow);
    },
    async getBot(id) {
      const [row] = await sql`select * from bots where id = ${id}`;
      return row ? botFromRow(row) : undefined;
    },
    async insertBot(cfg: BotConfig, startPrices, startFx, now) {
      const [row] = await sql`
        insert into bots (name, strategy, params, symbols, "interval", currency, initial_capital, cash,
          position_size_pct, stop_loss_pct, take_profit_pct, fee_pct, allow_fractional, broker, max_loss_pct, start_prices, start_fx, started_at)
        values (${cfg.name}, ${cfg.strategy}, ${json(cfg.params)}::jsonb, ${json(cfg.symbols)}::jsonb, '1d', ${cfg.currency},
          ${cfg.initialCapital}, ${cfg.initialCapital}, ${cfg.positionSizePct}, ${cfg.stopLossPct}, ${cfg.takeProfitPct},
          ${cfg.feePct}, ${cfg.allowFractional}, ${cfg.broker}, ${cfg.maxLossPct},
          ${json(startPrices)}::jsonb, ${json(startFx)}::jsonb, ${now})
        returning id`;
      return Number(row.id);
    },
    async getBotState(id) {
      const [row] = await sql`select state from bots where id = ${id}`;
      return parseState(row?.state ?? {});
    },
    async saveBotState(id, state: BotState) {
      await sql`update bots set state = ${json(state)}::jsonb where id = ${id}`;
    },
    async setBotStatus(id, status) {
      await sql`update bots set status = ${status} where id = ${id}`;
    },
    async setBotName(id, name) {
      await sql`update bots set name = ${name} where id = ${id}`;
    },
    async setBotProfile(id, params, maxLossPct) {
      await sql`update bots set params = ${json(params)}::jsonb, max_loss_pct = ${maxLossPct} where id = ${id}`;
    },
    async setCash(id, cash) {
      await sql`update bots set cash = ${cash} where id = ${id}`;
    },
    async setBotTick(id, time, error) {
      await sql`update bots set last_tick_at = ${time}, last_error = ${error} where id = ${id}`;
    },
    async deleteBot(id) {
      await sql`delete from bots where id = ${id}`;
    },
    async tryLockBot(id, now, ttlMs) {
      const rows = await sql`update bots set lock_until = ${now + ttlMs}
        where id = ${id} and (lock_until is null or lock_until < ${now}) returning id`;
      return rows.length > 0;
    },
    async unlockBot(id) {
      await sql`update bots set lock_until = null where id = ${id}`;
    },

    async getPositions(botId) {
      return (await sql`select * from positions where bot_id = ${botId} order by opened_at`).map(positionFromRow);
    },
    async getPosition(botId, symbol) {
      const [row] = await sql`select * from positions where bot_id = ${botId} and symbol = ${symbol}`;
      return row ? positionFromRow(row) : undefined;
    },
    async insertPosition(botId, p: PositionRow) {
      await sql`insert into positions (bot_id, symbol, qty, currency, entry_price, entry_fx, cost_basis, opened_at, last_price, last_price_at, last_fx)
        values (${botId}, ${p.symbol}, ${p.qty}, ${p.currency}, ${p.entryPrice}, ${p.entryFx}, ${p.costBasis}, ${p.openedAt}, ${p.lastPrice},
          ${p.lastPriceAt}, ${p.lastFx})`;
    },
    async deletePosition(botId, symbol) {
      await sql`delete from positions where bot_id = ${botId} and symbol = ${symbol}`;
    },
    async updatePositionPrice(botId, symbol, price, fx, time) {
      await sql`update positions set last_price = ${price}, last_fx = ${fx}, last_price_at = ${time} where bot_id = ${botId} and symbol = ${symbol}`;
    },
    async splitPosition(botId, symbol, ratio) {
      await sql`update positions set qty = qty * ${ratio}, entry_price = entry_price / ${ratio} where bot_id = ${botId} and symbol = ${symbol}`;
    },

    async insertTrade(botId, t: NewTrade) {
      const [row] = await sql`
        insert into trades (bot_id, time, symbol, side, qty, price, currency, fx_rate, fees, costs, amount, pnl, pnl_pct, reason, "trigger", cash_after)
        values (${botId}, ${t.time}, ${t.symbol}, ${t.side}, ${t.qty}, ${t.price}, ${t.currency}, ${t.fxRate}, ${t.fees}, ${json(t.costs)}::jsonb,
          ${t.amount}, ${t.pnl}, ${t.pnlPct}, ${t.reason}, ${t.trigger}, ${t.cashAfter})
        returning id`;
      return Number(row.id);
    },
    async listTrades(botId, symbol) {
      const rows = symbol
        ? await sql`select * from trades where bot_id = ${botId} and symbol = ${symbol} order by time desc, id desc`
        : await sql`select * from trades where bot_id = ${botId} order by time desc, id desc`;
      return rows.map(tradeFromRow);
    },
    async tradeTotals(botId) {
      const [r] = await sql`
        select count(*)::int as count,
               coalesce(sum(fees), 0)::float8 as fees,
               (count(*) filter (where side = 'SELL'))::int as closed,
               (count(*) filter (where side = 'SELL' and pnl > 0))::int as wins,
               avg(pnl_pct) filter (where pnl > 0) as avg_win,
               avg(pnl_pct) filter (where pnl <= 0) as avg_loss
        from trades where bot_id = ${botId}`;
      return {
        count: Number(r.count),
        fees: Number(r.fees),
        closed: Number(r.closed),
        wins: Number(r.wins),
        avgWinPct: r.avg_win === null ? null : Number(r.avg_win),
        avgLossPct: r.avg_loss === null ? null : Number(r.avg_loss),
      };
    },

    async insertEquity(botId, p: EquityPoint) {
      await sql`insert into equity (bot_id, time, equity, cash, benchmark) values (${botId}, ${p.time}, ${p.equity}, ${p.cash}, ${p.benchmark})`;
    },
    async listEquity(botId, from, to, points) {
      const step = Math.max(1, Math.ceil((to - from + 1) / points));
      const rows = await sql`
        select distinct on (slice) time, equity, cash, benchmark
        from (select (time - ${from}::bigint) / ${step}::bigint as slice, time, equity, cash, benchmark from equity
              where bot_id = ${botId} and time >= ${from} and time <= ${to}) sampled
        order by slice, time desc`;
      return rows.map(equityFromRow);
    },
    async lastEquity(botId, before = Number.MAX_SAFE_INTEGER) {
      const [row] = await sql`select time, equity, cash, benchmark from equity where bot_id = ${botId} and time < ${before} order by time desc limit 1`;
      return row ? equityFromRow(row) : undefined;
    },
    async maxDrawdown(botId, start) {
      const [row] = await sql`
        select max(1 - equity / greatest(peak, ${start}::float8)) * 100 as drawdown
        from (select equity, max(equity) over (order by time) as peak from equity where bot_id = ${botId}) curve`;
      return Math.max(0, Number(row?.drawdown ?? 0));
    },

    async insertLog(botId, level: LogLevel, symbol, message, time = Date.now()) {
      await sql`insert into logs (bot_id, time, level, symbol, message) values (${botId}, ${time}, ${level}, ${symbol}, ${message})`;
    },
    async listLogs(botId, limit, levels) {
      const rows =
        levels && levels.length
          ? await sql`select id, time, level, symbol, message from logs
              where bot_id = ${botId} and level = any(${levels}::text[]) order by id desc limit ${limit}`
          : await sql`select id, time, level, symbol, message from logs where bot_id = ${botId} order by id desc limit ${limit}`;
      return rows.map(logFromRow);
    },
    async listBlockedPurchases(since) {
      // Le bot n'écrit une ligne « signal » avec une action que pour un achat bloqué (voir planTheDay).
      const rows = await sql`select l.time, l.symbol, b.name as account from logs l join bots b on b.id = l.bot_id
        where l.level = 'signal' and l.symbol is not null and l.time >= ${since} order by l.id`;
      return rows.map((r) => ({ time: Number(r.time), symbol: r.symbol, account: r.account }));
    },

    async claimNewsDay(day, model, now, { maxAttempts, staleMs }) {
      const rows = await sql`
        insert into news_analyses as a (day, time, status, model) values (${day}, ${now}, 'running', ${model})
        on conflict (day) do update set time = excluded.time, status = 'running', model = excluded.model, attempts = a.attempts + 1
          where a.attempts < ${maxAttempts} and (a.status = 'error' or (a.status = 'running' and a.time < ${now - staleMs}))
        returning day`;
      return rows.length > 0;
    },
    async finishNewsDay(day, r) {
      if (r.status === 'error') await sql`update news_analyses set status = 'error', error = ${r.error} where day = ${day}`;
      else
        await sql`update news_analyses set status = 'done', error = null, news = ${json(r.news)}::text::jsonb, warnings = ${json(r.warnings)}::text::jsonb,
          notes = ${json(r.notes)}::text::jsonb, question = ${r.question}, answer = ${r.answer}, tokens_in = ${r.tokensIn}, tokens_out = ${r.tokensOut},
          cost_chf = ${r.costChf} where day = ${day}`;
    },
    async listNewsAnalyses(limit) {
      const rows = await sql`select day, time, status, model, attempts, news, warnings, notes, tokens_in, tokens_out, cost_chf, error
        from news_analyses order by day desc limit ${limit}`;
      return rows.map(newsFromRow);
    },

    async claimScan(day, now, staleMs) {
      const rows = await sql`
        insert into scans as s (day, time, status) values (${day}, ${now}, 'running')
        on conflict (day) do update set time = excluded.time, status = 'running'
          where s.status = 'error' or (s.status = 'running' and s.time < ${now - staleMs})
        returning day`;
      return rows.length > 0;
    },
    async finishScan(day, scan) {
      if (!scan) await sql`update scans set status = 'error' where day = ${day}`;
      else
        await sql`update scans set status = 'done', time = ${scan.time}, market = ${json(scan.market)}::text::jsonb, rows = ${json(scan.rows)}::text::jsonb,
          missing = ${json(scan.missing)}::text::jsonb where day = ${day}`;
    },
    async hasScan(day) {
      return (await sql`select 1 from scans where day = ${day} and status = 'done'`).length > 0;
    },
    async latestScan() {
      const [row] = await sql`select day, time, market, rows, missing from scans where status = 'done' order by day desc limit 1`;
      return row ? scanFromRow(row) : undefined;
    },

    async transaction(fn) {
      // Déjà dans une transaction : on la réutilise.
      if (!('begin' in sql)) return fn(repo);
      return (await (sql as postgres.Sql).begin((tx) => fn(createPostgresRepo(tx)))) as Awaited<ReturnType<typeof fn>>;
    },
  };
  return repo;
}
