import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isWeekday, nextWeekday, previousWeekday, swissTime, weekdaysBetween } from '../server/time.ts';
import { choose, isRising, marketState, measure, rankRows, RULE } from '../server/trading/rule.ts';
import { lastClosedDay, runScan } from '../server/trading/scan.ts';
import { stockOf, UNIVERSE } from '../shared/universe.ts';
import { fakeMarket, line } from './helpers.ts';

describe('calendrier', () => {
  it('compte les jours de bourse, week-end exclu', () => {
    assert.equal(weekdaysBetween('2027-01-18', '2027-01-18'), 0);
    assert.equal(weekdaysBetween('2027-01-18', '2027-01-19'), 1);
    assert.equal(weekdaysBetween('2027-01-15', '2027-01-18'), 1); // du vendredi au lundi
    assert.equal(weekdaysBetween('2027-01-18', '2027-02-01'), 10); // deux semaines
    assert.equal(weekdaysBetween('2027-01-20', '2027-01-18'), 0);
    assert.equal(previousWeekday('2027-01-18'), '2027-01-15');
    assert.equal(nextWeekday('2027-01-15'), '2027-01-18');
    assert.equal(isWeekday('2027-01-17'), false);
  });

  it("suit l'heure suisse, en hiver comme en été", () => {
    assert.deepEqual(swissTime(Date.parse('2027-01-18T21:10:00Z')), { day: '2027-01-18', weekday: 'Mon', minutes: 22 * 60 + 10 });
    assert.deepEqual(swissTime(Date.parse('2027-04-01T22:30:00Z')), { day: '2027-04-02', weekday: 'Fri', minutes: 30 });
  });

  it('un jour de bourse est terminé à 22 h 10', () => {
    assert.equal(lastClosedDay(Date.parse('2027-01-18T21:09:00Z')), '2027-01-15');
    assert.equal(lastClosedDay(Date.parse('2027-01-18T21:10:00Z')), '2027-01-18');
    assert.equal(lastClosedDay(Date.parse('2027-01-23T21:30:00Z')), '2027-01-22'); // samedi soir
  });
});

describe('la règle « Force du moment »', () => {
  it('mesure la hausse sur 126 jours et les deux moyennes', () => {
    const closes = [...Array(126).fill(100), 120];
    const m = measure(closes, RULE)!;
    assert.ok(Math.abs(m.strength - 20) < 1e-9);
    assert.ok(Math.abs(m.trend - (49 * 100 + 120) / 50) < 1e-9);
    assert.ok(Math.abs(m.short - (9 * 100 + 120) / 10) < 1e-9);
    assert.equal(measure(closes.slice(1), RULE), null); // historique trop court
    // L'agitation : une action qui fait +2 % puis −2 % chaque jour bouge d'environ 2 % un jour normal.
    const zigzag = Array.from({ length: 127 }, (_, i) => (i % 2 ? 102 : 100));
    assert.ok(Math.abs(measure(zigzag, RULE)!.swing - 2) < 0.05);
  });

  it("n'achète pas une action qui vient de se retourner", () => {
    const m = (price: number, trend: number, short: number, strength = 30) => ({ price, trend, short, strength });
    assert.equal(isRising(m(110, 100, 105)), true);
    assert.equal(isRising(m(104, 100, 105)), false); // sous la moyenne de 10 jours
    assert.equal(isRising(m(99, 100, 95)), false); // sous la moyenne de 50 jours
    assert.equal(isRising(m(110, 100, 105, -5)), false); // en baisse sur 6 mois
  });

  it('classe les actions en hausse, de la plus forte à la plus faible', () => {
    const base = { price: 110, trend: 100, short: 105, swing: 2 };
    const rows = rankRows([
      { symbol: 'A', ...base, strength: 10 },
      { symbol: 'B', ...base, strength: 90, price: 90 },
      { symbol: 'C', ...base, strength: 40 },
    ]);
    assert.deepEqual(rows.map((r) => [r.symbol, r.rank]), [['C', 1], ['A', 2], ['B', null]]);
  });

  it('le marché est au vert quand le S&P 500 dépasse sa moyenne de 100 jours', () => {
    assert.equal(marketState(line(100, 0.1, 100), RULE)!.ok, true);
    assert.equal(marketState(line(100, -0.1, 100), RULE)!.ok, false);
    assert.equal(marketState(line(100, 0.1, 99), RULE), null);
  });

  // NVDA, AMD, MU : puces. AAPL, MSFT : tech. JPM : finance.
  const rows = ['NVDA', 'AMD', 'MU', 'AAPL', 'MSFT', 'JPM'].map((symbol, i) => ({ symbol, rank: i + 1, swing: 6 - i }));
  const pick = (over: Partial<Parameters<typeof choose>[0]>) =>
    choose({ rows, params: RULE, held: [], excluded: new Set(), free: 8, ...over }).map((p) => (p.blocked ? `!${p.symbol}` : p.symbol));

  it('prend les plus fortes, deux par secteur au maximum', () => {
    assert.deepEqual(pick({}), ['NVDA', 'AMD', 'AAPL', 'MSFT', 'JPM']);
    assert.deepEqual(pick({ free: 3 }), ['NVDA', 'AMD', 'AAPL']);
    assert.deepEqual(pick({ held: ['AVGO', 'QCOM'] }), ['AAPL', 'MSFT', 'JPM']);
    assert.deepEqual(pick({ free: 0 }), []);
  });

  it('ne rachète pas une action déjà détenue ou vendue il y a peu', () => {
    assert.deepEqual(pick({ excluded: new Set(['NVDA']), free: 2 }), ['AMD', 'MU']);
  });

  it('une note négative bloque un achat, et la place va à la suivante', () => {
    assert.deepEqual(pick({ isBlocked: (s) => s === 'NVDA', free: 2 }), ['!NVDA', 'AMD', 'MU']);
  });

  it('un profil prudent saute les actions trop agitées', () => {
    // Agitation : NVDA 6 % par jour, AMD 5, MU 4, AAPL 3, MSFT 2, JPM 1.
    assert.deepEqual(pick({ params: { ...RULE, maxSwing: 4 } }), ['MU', 'AAPL', 'MSFT', 'JPM']);
    assert.deepEqual(pick({ params: { ...RULE, maxSwing: 2.5 }, free: 1 }), ['MSFT']);
  });

  it("s'arrête à la première action qui n'est plus en hausse", () => {
    assert.deepEqual(pick({ rows: [{ symbol: 'NVDA', rank: 1, swing: 2 }, { symbol: 'AAPL', rank: null, swing: 2 }] }), ['NVDA']);
  });
});

describe("l'univers et le tri du soir", () => {
  it('contient au moins 400 actions, sans doublon, avec un nom et un secteur', () => {
    assert.ok(UNIVERSE.length >= 400);
    assert.equal(new Set(UNIVERSE.map((s) => s.symbol)).size, UNIVERSE.length);
    for (const s of UNIVERSE) assert.ok(s.symbol && s.name && s.sector, JSON.stringify(s));
    assert.equal(stockOf('NESN.SW')?.name, 'Nestlé');
  });

  const NOW = Date.parse('2027-01-18T21:15:00Z');

  it('classe tout l’univers et note les actions sans cours', async () => {
    const scan = await runScan('2027-01-18', NOW, fakeMarket(NOW, { rising: { NVDA: 1, AAPL: 0.5 }, absent: ['MU'] }).fetchQuotes);
    assert.deepEqual(scan.rows.slice(0, 2).map((r) => [r.symbol, r.rank]), [['NVDA', 1], ['AAPL', 2]]);
    assert.equal(scan.rows[2].rank, null);
    assert.deepEqual(scan.missing, ['MU']);
    assert.equal(scan.market.ok, true);
  });

  it('refuse de classer si trop de cours manquent', async () => {
    const absent = UNIVERSE.slice(0, 150).map((s) => s.symbol);
    await assert.rejects(runScan('2027-01-18', NOW, fakeMarket(NOW, { absent }).fetchQuotes), /Trop de cours manquants/);
  });
});
