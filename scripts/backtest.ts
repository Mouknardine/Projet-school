// Le test sur le passé, montré dans l'application (page « Méthode »).
//
//   npm run backtest             refait le test avec les cours déjà téléchargés
//   npm run backtest -- --fresh  retélécharge d'abord 10 ans de cours chez Yahoo Finance
//
// Résultat : web/src/data/backtest.json

import fs from 'node:fs';
import path from 'node:path';
import { LEVELS, PROFILES, type Profile } from '../shared/profile.ts';
import type { BrokerId } from '../shared/types.ts';
import { UNIVERSE } from '../shared/universe.ts';
import { BROKER_LIST } from '../server/trading/costs.ts';
import { buildWorld, replay, type History, type World } from '../server/trading/replay.ts';
import { MARKET_INDEX, RULE, STOP_LOSS_PCT } from '../server/trading/rule.ts';
import { swissTime } from '../server/time.ts';

const CACHE = 'data/history';
const OUTPUT = 'web/src/data/backtest.json';
const FIRST_YEAR = 2018;
const CAPITAL = 10_000;
/** La règle ne commence pas toujours le même jour : on essaie 10 départs, et on garde le résultat du milieu. */
const STARTS = 10;
/** 12 semaines : la durée du test du travail (du 18 janvier au 9 avril 2027). */
const WINDOW_DAYS = 60;

/** Fusions qui ont changé ce que vaut une action : on ignore les cours d'avant, qui ne sont pas comparables. */
const START_AFTER: Record<string, string> = { 'STLAP.PA': '2021-01-18' };

type RawBar = [time: number, open: number, high: number, low: number, close: number, volume: number];

async function load(symbol: string, fresh: boolean): Promise<History | null> {
  const file = path.join(CACHE, `${encodeURIComponent(symbol)}.json`);
  if (fresh || !fs.existsSync(file)) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=1d&events=split`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(30_000) });
    const r = ((await res.json()) as any).chart?.result?.[0];
    if (!r?.timestamp) return null;
    const q = r.indicators.quote[0];
    const bars: RawBar[] = r.timestamp
      .map((t: number, i: number) => [t, q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i]])
      .filter((b: (number | null)[]) => b.slice(1, 5).every((v) => typeof v === 'number' && v > 0));
    fs.writeFileSync(file, JSON.stringify({ cur: r.meta.currency, bars }));
  }
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { cur: string; bars: RawBar[] };
  // Toutes les bourses suivies ouvrent entre 7 h et 15 h 30 (UTC) : la date UTC, décalée de 2 heures pour les devises, suffit.
  const day = (t: number) => new Date(t * 1000 + 2 * 3_600_000).toISOString().slice(0, 10);
  const bars = saved.bars.filter((b) => day(b[0]) >= (START_AFTER[symbol] ?? ''));
  const series = (k: number) => bars.map((b) => b[k]);
  return { symbol, currency: saved.cur, days: bars.map((b) => day(b[0])), open: series(1), high: series(2), low: series(3), close: series(4) };
}

const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const r1 = (n: number) => Number(n.toFixed(1));
/** Moyenne par année, intérêts composés compris. */
const perYear = (returns: number[]) => (returns.reduce((p, r) => p * (1 + r / 100), 1) ** (1 / returns.length) - 1) * 100;

function years(world: World) {
  const all = [...new Set(world.days.map((d) => Number(d.slice(0, 4))))].filter((y) => y >= FIRST_YEAR);
  return all.map((year) => ({ year, start: world.days.findIndex((d) => d >= `${year}-01-01`), end: world.days.findLastIndex((d) => d < `${year + 1}-01-01`) }));
}

/** Les réglages d'un profil, pour rejouer la règle comme le bot la suit. */
const settingsOf = (p: Profile) => ({ profile: p.settings, maxLossPct: p.maxLossPct, stopLossPct: STOP_LOSS_PCT });

function yearlyResults(world: World, broker: BrokerId, profile: Profile, without?: ReadonlySet<string>) {
  return years(world).map(({ year, start, end }) => {
    const runs = Array.from({ length: STARTS }, (_, i) => replay(world, { start: start + i, end, capital: CAPITAL, broker, without, ...settingsOf(profile) }));
    const mid = (pick: (r: (typeof runs)[number]) => number) => median(runs.map(pick));
    return {
      year,
      botPct: mid((r) => r.returnPct),
      drawdownPct: mid((r) => r.drawdownPct),
      fees: mid((r) => r.fees),
      orders: mid((r) => r.trades.length * 2),
      winRatePct: mid((r) => (r.trades.filter((t) => t.pnl > 0).length / r.trades.length) * 100),
      indexPct: (world.index[end] / world.index[Math.max(0, start - 1)] - 1) * 100,
    };
  });
}

const fresh = process.argv.includes('--fresh');
fs.mkdirSync(CACHE, { recursive: true });
const symbols = UNIVERSE.map((s) => s.symbol);
const histories: History[] = [];
for (let i = 0; i < symbols.length; i += 12) {
  for (const h of await Promise.all(symbols.slice(i, i + 12).map((s) => load(s, fresh)))) if (h) histories.push(h);
}
const [market, usd, eur] = await Promise.all([MARKET_INDEX, 'USDCHF=X', 'EURCHF=X'].map((s) => load(s, fresh)));
if (!market || !usd || !eur) throw new Error('Indice ou taux de change introuvable');
const world = buildWorld(histories, market, { USD: usd, EUR: eur }, RULE, `${FIRST_YEAR - 1}-12-15`);

// Les actions qui ont le plus monté sur toute la période : le bot ne pouvait pas savoir qu'elles seraient dans notre liste.
const growth = histories
  .map((h) => {
    const i = h.days.findIndex((d) => d >= `${FIRST_YEAR}-01-01`);
    return { symbol: h.symbol, x: i < 0 ? 0 : h.close[h.close.length - 1] / h.close[i] };
  })
  .sort((a, b) => b.x - a.x);
const best = new Set(growth.slice(0, 20).map((g) => g.symbol));
const first = world.days.findIndex((d) => d >= `${FIRST_YEAR}-01-01`);

/** Toutes les périodes de douze semaines, une par semaine de départ. */
function twelveWeeks(profile: Profile) {
  const returns: number[] = [];
  let stopped = 0;
  for (let start = first; start + WINDOW_DAYS <= world.days.length; start += 5) {
    const r = replay(world, { start, end: start + WINDOW_DAYS - 1, capital: CAPITAL, broker: 'ibkr', ...settingsOf(profile) });
    returns.push(r.returnPct);
    if (r.stoppedOn) stopped++;
  }
  const sorted = returns.sort((a, b) => a - b);
  const at = (q: number) => r1(sorted[Math.floor(q * (sorted.length - 1))]);
  const share = (n: number) => Math.round((n / sorted.length) * 100);
  return { count: sorted.length, gainShare: share(sorted.filter((r) => r > 0).length), stoppedShare: share(stopped), worst: at(0), low: at(0.1), median: at(0.5), high: at(0.9), best: at(1) };
}

const profiles = LEVELS.map((level) => {
  const profile = PROFILES[level];
  const byYear = yearlyResults(world, 'ibkr', profile);
  return {
    level,
    years: byYear.map((y) => ({ year: y.year, botPct: r1(y.botPct), indexPct: r1(y.indexPct), drawdownPct: r1(y.drawdownPct), fees: Math.round(y.fees), orders: Math.round(y.orders), winRatePct: Math.round(y.winRatePct) })),
    perYearPct: r1(perYear(byYear.map((y) => y.botPct))),
    /** La même règle sans les 20 actions qui ont le plus monté depuis le début du test. */
    withoutBestPerYearPct: r1(perYear(yearlyResults(world, 'ibkr', profile, best).map((y) => y.botPct))),
    windows: twelveWeeks(profile),
    brokers: BROKER_LIST.map((b) => {
      const rows = b.id === 'ibkr' ? byYear : yearlyResults(world, b.id, profile);
      return { id: b.id, name: b.name, source: b.source, perYearPct: r1(perYear(rows.map((y) => y.botPct))), feesPerYear: Math.round(median(rows.map((y) => y.fees))) };
    }),
  };
});

const result = {
  madeOn: swissTime(Date.now()).day,
  from: world.days[first],
  to: world.days[world.days.length - 1],
  stocks: histories.length,
  capital: CAPITAL,
  indexPerYearPct: r1(perYear(years(world).map(({ start, end }) => (world.index[end] / world.index[Math.max(0, start - 1)] - 1) * 100))),
  profiles,
};
fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, `${JSON.stringify(result, null, 2)}\n`);
for (const p of profiles) {
  const { windows: w } = p;
  console.log(
    `${PROFILES[p.level].name.padEnd(13)} ${p.perYearPct} %/an (${p.withoutBestPerYearPct} sans les 20 meilleures), pire baisse ${Math.max(...p.years.map((y) => y.drawdownPct))} %, ${median(p.years.map((y) => y.orders))} ordres/an ; ` +
      `12 semaines : ${w.low} à ${w.high} %, pire ${w.worst} %, gain ${w.gainShare} %, limite touchée ${w.stoppedShare} % ; ${p.brokers.map((b) => `${b.id} ${b.perYearPct}`).join(', ')}`,
  );
}
console.log(`S&P 500 : ${result.indexPerYearPct} %/an`);
