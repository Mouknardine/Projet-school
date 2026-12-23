// Implémentation SQLite (fichier local) de l'accès aux données.

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

const SCHEMA = `
CREATE TABLE IF NOT EXISTS bots (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT    NOT NULL,
  status            TEXT    NOT NULL DEFAULT 'running',
  strategy          TEXT    NOT NULL,
  params            TEXT    NOT NULL,
  symbols           TEXT    NOT NULL,
  interval          TEXT    NOT NULL,
  currency          TEXT    NOT NULL,
  initial_capital   REAL    NOT NULL,
  cash              REAL    NOT NULL,
  position_size_pct REAL    NOT NULL,
  stop_loss_pct     REAL    NOT NULL,
  take_profit_pct   REAL    NOT NULL,
  fee_pct           REAL    NOT NULL,
  allow_fractional  INTEGER NOT NULL,
  broker            TEXT    NOT NULL DEFAULT 'simple',
  start_prices      TEXT    NOT NULL,
  start_fx          TEXT    NOT NULL DEFAULT '{}',
  max_loss_pct      REAL    NOT NULL DEFAULT 0,
  profile           TEXT,
  state             TEXT    NOT NULL DEFAULT '{}',
  started_at        INTEGER NOT NULL,
  last_tick_at      INTEGER,
  last_error        TEXT,
  lock_until        INTEGER
);

CREATE TABLE IF NOT EXISTS positions (
  bot_id        INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  symbol        TEXT    NOT NULL,
  qty           REAL    NOT NULL,
  currency      TEXT    NOT NULL DEFAULT '',
  entry_price   REAL    NOT NULL,
  entry_fx      REAL    NOT NULL DEFAULT 1,
  cost_basis    REAL    NOT NULL,
  opened_at     INTEGER NOT NULL,
  last_price    REAL,
  last_price_at INTEGER,
  last_fx       REAL    NOT NULL DEFAULT 1,
  PRIMARY KEY (bot_id, symbol)
);

CREATE TABLE IF NOT EXISTS trades (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id     INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  time       INTEGER NOT NULL,
  symbol     TEXT    NOT NULL,
  side       TEXT    NOT NULL,
  qty        REAL    NOT NULL,
  price      REAL    NOT NULL,
  currency   TEXT    NOT NULL DEFAULT '',
  fx_rate    REAL    NOT NULL DEFAULT 1,
  fees       REAL    NOT NULL,
  costs      TEXT,
  amount     REAL    NOT NULL,
  pnl        REAL,
  pnl_pct    REAL,
  reason     TEXT    NOT NULL,
  trigger    TEXT    NOT NULL,
  cash_after REAL    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trades_bot ON trades(bot_id, time);

CREATE TABLE IF NOT EXISTS equity (
  bot_id    INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  time      INTEGER NOT NULL,
  equity    REAL    NOT NULL,
  cash      REAL    NOT NULL,
  benchmark REAL
);
CREATE INDEX IF NOT EXISTS idx_equity_bot ON equity(bot_id, time);

CREATE TABLE IF NOT EXISTS logs (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id  INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  time    INTEGER NOT NULL,
  level   TEXT    NOT NULL,
  symbol  TEXT,
  message TEXT    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_bot ON logs(bot_id, id);

CREATE TABLE IF NOT EXISTS news_analyses (
  day        TEXT    PRIMARY KEY,
  time       INTEGER NOT NULL,
  status     TEXT    NOT NULL,
  model      TEXT    NOT NULL,
  attempts   INTEGER NOT NULL DEFAULT 1,
  news       TEXT    NOT NULL DEFAULT '[]',
  warnings   TEXT    NOT NULL DEFAULT '[]',
  notes      TEXT    NOT NULL DEFAULT '[]',
  question   TEXT,
  answer     TEXT,
  tokens_in  INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_chf   REAL,
  error      TEXT
);

CREATE TABLE IF NOT EXISTS scans (
  day     TEXT    PRIMARY KEY,
  time    INTEGER NOT NULL,
  status  TEXT    NOT NULL,
  market  TEXT,
  rows    TEXT    NOT NULL DEFAULT '[]',
  missing TEXT    NOT NULL DEFAULT '[]'
);
`;

type Row = Record<string, any>;

export function createSqliteRepo(dbPath: string): Repo {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  // Base créée par une ancienne version : ajoute les colonnes manquantes.
  const addColumns = (table: string, defs: Record<string, string>) => {
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((c) => c.name);
    for (const [name, def] of Object.entries(defs)) if (!columns.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
  };
  addColumns('bots', {
    lock_until: 'INTEGER',
    broker: "TEXT NOT NULL DEFAULT 'simple'",
    start_fx: "TEXT NOT NULL DEFAULT '{}'",
    max_loss_pct: 'REAL NOT NULL DEFAULT 0',
    profile: 'TEXT',
  });
  addColumns('positions', { currency: "TEXT NOT NULL DEFAULT ''", entry_fx: 'REAL NOT NULL DEFAULT 1', last_fx: 'REAL NOT NULL DEFAULT 1' });
  addColumns('trades', { currency: "TEXT NOT NULL DEFAULT ''", fx_rate: 'REAL NOT NULL DEFAULT 1', costs: 'TEXT' });

  const run = (sql: string, ...params: any[]) => db.prepare(sql).run(...params);
  const get = (sql: string, ...params: any[]) => db.prepare(sql).get(...params) as Row | undefined;
  const all = (sql: string, ...params: any[]) => db.prepare(sql).all(...params) as Row[];
  let depth = 0;

  const repo: Repo = {
    async listBots() {
      return all('SELECT * FROM bots ORDER BY id DESC').map(botFromRow);
    },
    async getBot(id) {
      const row = get('SELECT * FROM bots WHERE id = ?', id);
      return row ? botFromRow(row) : undefined;
    },
    async insertBot(cfg: BotConfig, startPrices, startFx, now) {
      const res = run(
        `INSERT INTO bots (name, strategy, params, symbols, interval, currency, initial_capital, cash,
           position_size_pct, stop_loss_pct, take_profit_pct, fee_pct, allow_fractional, broker, max_loss_pct, start_prices, start_fx, started_at)
         VALUES (?, ?, ?, ?, '1d', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        cfg.name,
        cfg.strategy,
        JSON.stringify(cfg.params),
        JSON.stringify(cfg.symbols),
        cfg.currency,
        cfg.initialCapital,
        cfg.initialCapital,
        cfg.positionSizePct,
        cfg.stopLossPct,
        cfg.takeProfitPct,
        cfg.feePct,
        cfg.allowFractional ? 1 : 0,
        cfg.broker,
        cfg.maxLossPct,
        JSON.stringify(startPrices),
        JSON.stringify(startFx),
        now,
      );
      return Number(res.lastInsertRowid);
    },
    async getBotState(id) {
      return parseState(get('SELECT state FROM bots WHERE id = ?', id)?.state ?? '{}');
    },
    async saveBotState(id, state: BotState) {
      run('UPDATE bots SET state = ? WHERE id = ?', JSON.stringify(state), id);
    },
    async setBotStatus(id, status) {
      run('UPDATE bots SET status = ? WHERE id = ?', status, id);
    },
    async setBotName(id, name) {
      run('UPDATE bots SET name = ? WHERE id = ?', name, id);
    },
    async setBotProfile(id, params, maxLossPct) {
      run('UPDATE bots SET params = ?, max_loss_pct = ? WHERE id = ?', JSON.stringify(params), maxLossPct, id);
    },
    async setCash(id, cash) {
      run('UPDATE bots SET cash = ? WHERE id = ?', cash, id);
    },
    async setBotTick(id, time, error) {
      run('UPDATE bots SET last_tick_at = ?, last_error = ? WHERE id = ?', time, error, id);
    },
    async deleteBot(id) {
      run('DELETE FROM bots WHERE id = ?', id);
    },
    async tryLockBot(id, now, ttlMs) {
      const res = run('UPDATE bots SET lock_until = ? WHERE id = ? AND (lock_until IS NULL OR lock_until < ?)', now + ttlMs, id, now);
      return Number(res.changes) > 0;
    },
    async unlockBot(id) {
      run('UPDATE bots SET lock_until = NULL WHERE id = ?', id);
    },

    async getPositions(botId) {
      return all('SELECT * FROM positions WHERE bot_id = ? ORDER BY opened_at', botId).map(positionFromRow);
    },
    async getPosition(botId, symbol) {
      const row = get('SELECT * FROM positions WHERE bot_id = ? AND symbol = ?', botId, symbol);
      return row ? positionFromRow(row) : undefined;
    },
    async insertPosition(botId, p: PositionRow) {
      run(
        `INSERT INTO positions (bot_id, symbol, qty, currency, entry_price, entry_fx, cost_basis, opened_at, last_price, last_price_at, last_fx)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        botId,
        p.symbol,
        p.qty,
        p.currency,
        p.entryPrice,
        p.entryFx,
        p.costBasis,
        p.openedAt,
        p.lastPrice,
        p.lastPriceAt,
        p.lastFx,
      );
    },
    async deletePosition(botId, symbol) {
      run('DELETE FROM positions WHERE bot_id = ? AND symbol = ?', botId, symbol);
    },
    async updatePositionPrice(botId, symbol, price, fx, time) {
      run('UPDATE positions SET last_price = ?, last_fx = ?, last_price_at = ? WHERE bot_id = ? AND symbol = ?', price, fx, time, botId, symbol);
    },
    async splitPosition(botId, symbol, ratio) {
      run('UPDATE positions SET qty = qty * ?, entry_price = entry_price / ? WHERE bot_id = ? AND symbol = ?', ratio, ratio, botId, symbol);
    },

    async insertTrade(botId, t: NewTrade) {
      const res = run(
        `INSERT INTO trades (bot_id, time, symbol, side, qty, price, currency, fx_rate, fees, costs, amount, pnl, pnl_pct, reason, trigger, cash_after)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        botId,
        t.time,
        t.symbol,
        t.side,
        t.qty,
        t.price,
        t.currency,
        t.fxRate,
        t.fees,
        JSON.stringify(t.costs),
        t.amount,
        t.pnl,
        t.pnlPct,
        t.reason,
        t.trigger,
        t.cashAfter,
      );
      return Number(res.lastInsertRowid);
    },
    async listTrades(botId, symbol) {
      const rows = symbol
        ? all('SELECT * FROM trades WHERE bot_id = ? AND symbol = ? ORDER BY time DESC, id DESC', botId, symbol)
        : all('SELECT * FROM trades WHERE bot_id = ? ORDER BY time DESC, id DESC', botId);
      return rows.map(tradeFromRow);
    },
    async tradeTotals(botId) {
      const r = get(
        `SELECT COUNT(*) AS count, COALESCE(SUM(fees), 0) AS fees, SUM(CASE WHEN side = 'SELL' THEN 1 ELSE 0 END) AS closed,
                SUM(CASE WHEN side = 'SELL' AND pnl > 0 THEN 1 ELSE 0 END) AS wins,
                AVG(CASE WHEN pnl > 0 THEN pnl_pct END) AS avg_win,
                AVG(CASE WHEN pnl <= 0 THEN pnl_pct END) AS avg_loss
         FROM trades WHERE bot_id = ?`,
        botId,
      ) as Row;
      return { count: Number(r.count), fees: Number(r.fees), closed: Number(r.closed ?? 0), wins: Number(r.wins ?? 0), avgWinPct: r.avg_win, avgLossPct: r.avg_loss };
    },

    async insertEquity(botId, p: EquityPoint) {
      run('INSERT INTO equity (bot_id, time, equity, cash, benchmark) VALUES (?, ?, ?, ?, ?)', botId, p.time, p.equity, p.cash, p.benchmark);
    },
    async listEquity(botId, from, to, points) {
      const step = Math.max(1, Math.ceil((to - from + 1) / points));
      // Avec MAX(), SQLite renvoie les autres colonnes de la ligne qui porte ce maximum.
      return all(
        'SELECT MAX(time) AS time, equity, cash, benchmark FROM equity WHERE bot_id = ? AND time >= ? AND time <= ? GROUP BY (time - CAST(? AS INTEGER)) / CAST(? AS INTEGER) ORDER BY 1',
        botId,
        from,
        to,
        from,
        step,
      ).map(equityFromRow);
    },
    async lastEquity(botId, before = Number.MAX_SAFE_INTEGER) {
      const row = get('SELECT time, equity, cash, benchmark FROM equity WHERE bot_id = ? AND time < ? ORDER BY time DESC LIMIT 1', botId, before);
      return row ? equityFromRow(row) : undefined;
    },
    async maxDrawdown(botId, start) {
      const row = get(
        `SELECT MAX(1 - equity / MAX(peak, ?)) * 100 AS drawdown
         FROM (SELECT equity, MAX(equity) OVER (ORDER BY time) AS peak FROM equity WHERE bot_id = ?)`,
        start,
        botId,
      );
      return Math.max(0, Number(row?.drawdown ?? 0));
    },

    async insertLog(botId, level: LogLevel, symbol, message, time = Date.now()) {
      run('INSERT INTO logs (bot_id, time, level, symbol, message) VALUES (?, ?, ?, ?, ?)', botId, time, level, symbol, message);
    },
    async listLogs(botId, limit, levels) {
      const rows =
        levels && levels.length
          ? all(
              `SELECT id, time, level, symbol, message FROM logs WHERE bot_id = ? AND level IN (${levels.map(() => '?').join(',')}) ORDER BY id DESC LIMIT ?`,
              botId,
              ...levels,
              limit,
            )
          : all('SELECT id, time, level, symbol, message FROM logs WHERE bot_id = ? ORDER BY id DESC LIMIT ?', botId, limit);
      return rows.map(logFromRow);
    },
    async listBlockedPurchases(since) {
      // Le bot n'écrit une ligne « signal » avec une action que pour un achat bloqué (voir planTheDay).
      return all(
        `SELECT l.time, l.symbol, b.name AS account FROM logs l JOIN bots b ON b.id = l.bot_id
         WHERE l.level = 'signal' AND l.symbol IS NOT NULL AND l.time >= ? ORDER BY l.id`,
        since,
      ).map((r) => ({ time: Number(r.time), symbol: String(r.symbol), account: String(r.account) }));
    },

    async claimNewsDay(day, model, now, { maxAttempts, staleMs }) {
      const res = run(
        `INSERT INTO news_analyses (day, time, status, model) VALUES (?, ?, 'running', ?)
         ON CONFLICT (day) DO UPDATE SET time = excluded.time, status = 'running', model = excluded.model, attempts = attempts + 1
           WHERE attempts < ? AND (status = 'error' OR (status = 'running' AND time < ?))`,
        day,
        now,
        model,
        maxAttempts,
        now - staleMs,
      );
      return Number(res.changes) > 0;
    },
    async finishNewsDay(day, r) {
      if (r.status === 'error') run(`UPDATE news_analyses SET status = 'error', error = ? WHERE day = ?`, r.error, day);
      else
        run(
          `UPDATE news_analyses SET status = 'done', error = NULL, news = ?, warnings = ?, notes = ?, question = ?, answer = ?, tokens_in = ?,
             tokens_out = ?, cost_chf = ? WHERE day = ?`,
          JSON.stringify(r.news),
          JSON.stringify(r.warnings),
          JSON.stringify(r.notes),
          r.question,
          r.answer,
          r.tokensIn,
          r.tokensOut,
          r.costChf,
          day,
        );
    },
    async listNewsAnalyses(limit) {
      return all(
        `SELECT day, time, status, model, attempts, news, warnings, notes, tokens_in, tokens_out, cost_chf, error
         FROM news_analyses ORDER BY day DESC LIMIT ?`,
        limit,
      ).map(newsFromRow);
    },

    async claimScan(day, now, staleMs) {
      const res = run(
        `INSERT INTO scans (day, time, status) VALUES (?, ?, 'running')
         ON CONFLICT (day) DO UPDATE SET time = excluded.time, status = 'running'
           WHERE status = 'error' OR (status = 'running' AND time < ?)`,
        day,
        now,
        now - staleMs,
      );
      return Number(res.changes) > 0;
    },
    async finishScan(day, scan) {
      if (!scan) run(`UPDATE scans SET status = 'error' WHERE day = ?`, day);
      else
        run(
          `UPDATE scans SET status = 'done', time = ?, market = ?, rows = ?, missing = ? WHERE day = ?`,
          scan.time,
          JSON.stringify(scan.market),
          JSON.stringify(scan.rows),
          JSON.stringify(scan.missing),
          day,
        );
    },
    async hasScan(day) {
      return !!get(`SELECT 1 FROM scans WHERE day = ? AND status = 'done'`, day);
    },
    async latestScan() {
      const row = get(`SELECT day, time, market, rows, missing FROM scans WHERE status = 'done' ORDER BY day DESC LIMIT 1`);
      return row ? scanFromRow(row) : undefined;
    },

    async transaction(fn) {
      // Les requêtes SQLite sont synchrones : une transaction imbriquée rejoint simplement la transaction en cours.
      if (depth > 0) return fn(repo);
      depth++;
      db.exec('BEGIN');
      try {
        const result = await fn(repo);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      } finally {
        depth--;
      }
    },
  };
  return repo;
}
