import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildWorld, replay, type History } from '../server/trading/replay.ts';
import { RULE } from '../server/trading/rule.ts';
import { PROFILES } from '../shared/profile.ts';
import { isWeekday, nextWeekday } from '../server/time.ts';

const N = 200;
const days: string[] = [];
for (let d = '2026-01-01'; days.length < N; d = nextWeekday(d)) if (isWeekday(d)) days.push(d);

/** Une action qui monte de 0,5 % par jour, avec des changements possibles de la clôture. */
function history(symbol: string, daily: number, over: (i: number, close: number) => number = (_, c) => c): History {
  const close = days.map((_, i) => over(i, 100 * (1 + daily) ** i));
  const open = close.map((c, i) => close[i - 1] ?? c);
  return { symbol, currency: symbol.endsWith('.SW') ? 'CHF' : 'USD', days, open, high: close.map((c, i) => Math.max(c, open[i])), low: close.map((c, i) => Math.min(c, open[i])), close };
}
const flat = (symbol: string, currency: string, value: number): History => ({ symbol, currency, days, open: days.map(() => value), high: days.map(() => value), low: days.map(() => value), close: days.map(() => value) });
const fx = { USD: flat('USDCHF=X', 'CHF', 0.8), EUR: flat('EURCHF=X', 'CHF', 0.95) };
const run = (stocks: History[], index = 0.002, start = 150) =>
  replay(buildWorld(stocks, { ...history('^GSPC', index), currency: 'USD' }, fx, RULE, days[0]), { start, end: N - 1, capital: 10_000, broker: 'ibkr', stopLossPct: 8 });

describe('le test sur le passé', () => {
  it('garde une position 10 jours, puis attend avant de la racheter', () => {
    const r = run([history('NVDA', 0.005)]);
    assert.equal(r.trades[0].opened, days[150]);
    assert.equal(r.trades[0].closed, days[160]);
    assert.equal(r.trades[0].trigger, 'time');
    assert.equal(r.trades[1].opened, days[166]);
    assert.ok(Math.abs(r.trades[0].pnlPct - (1.005 ** 10 - 1) * 100) < 0.4); // le gain, moins les frais
  });

  it("n'utilise jamais un cours du futur : la hausse du jour même ne compte pas", () => {
    // L'action est plate jusqu'au jour 160, puis s'envole : le bot ne peut acheter que le lendemain, au cours d'ouverture.
    const r = run([history('NVDA', 0, (i) => (i < 160 ? 100 : 100 + (i - 159) * 2))]);
    assert.equal(r.trades[0].opened, days[161]);
  });

  it('vend au stop, ou à l’ouverture si le cours a sauté par-dessus', () => {
    const r = run([history('NVDA', 0.005, (i, c) => (i >= 155 ? c * 0.8 : c))]);
    assert.equal(r.trades[0].closed, days[155]);
    assert.equal(r.trades[0].trigger, 'stop_loss');
    assert.ok(r.trades[0].pnlPct > -8.5 && r.trades[0].pnlPct < -7.5);
  });

  it('suit les réglages du profil, et vend tout à la limite de perte', () => {
    const world = (stocks: History[]) => buildWorld(stocks, { ...history('^GSPC', 0.002), currency: 'USD' }, fx, RULE, days[0]);
    const rising = ['NVDA', 'AMD', 'AAPL', 'MSFT', 'JPM'].map((s, i) => history(s, 0.005 - i * 0.0001));
    const options = { start: 150, end: N - 1, capital: 10_000, broker: 'ibkr', stopLossPct: 8 } as const;
    const careful = replay(world(rising), { ...options, profile: PROFILES[1].settings });
    assert.equal(careful.trades.filter((t) => t.opened === days[150]).length, 2);
    // Toutes les actions perdent 20 % le même jour : le compte passe sous sa limite et le bot s'arrête.
    const crash = replay(world(rising.map((h) => ({ ...h, ...history(h.symbol, 0.005, (i, c) => (i >= 155 ? c * 0.8 : c)) }))), { ...options, maxLossPct: 5 });
    assert.equal(crash.stoppedOn, days[155]);
    assert.ok(crash.trades.every((t) => t.opened <= days[155]));
  });

  it('prend deux fois moins de positions quand le marché baisse', () => {
    const rising = ['NVDA', 'AMD', 'AAPL', 'MSFT', 'JPM', 'GS', 'LLY', 'JNJ', 'XOM', 'CVX'].map((s, i) => history(s, 0.005 - i * 0.0001));
    const firstDay = (index: number) => run(rising, index).trades.filter((t) => t.opened === days[150]).length;
    assert.equal(firstDay(0.002), 8);
    assert.equal(firstDay(-0.002), 4);
  });
});
