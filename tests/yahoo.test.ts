import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { finalCloses, fxRate, MarketDataError, parseChart, parseSparks } from '../server/market/yahoo.ts';

// Structure d'une réponse de l'API « chart » de Yahoo Finance (v8).
function chartResponse(opts: { now: number; timestamps: number[]; closes: (number | null)[]; regularMarketTime: number }) {
  const { timestamps, closes } = opts;
  return {
    chart: {
      result: [
        {
          meta: {
            currency: 'USD',
            symbol: 'AAPL',
            exchangeName: 'NMS',
            fullExchangeName: 'NasdaqGS',
            longName: 'Apple Inc.',
            regularMarketPrice: 231.5,
            regularMarketTime: opts.regularMarketTime,
            chartPreviousClose: 225,
            gmtoffset: -14400,
            currentTradingPeriod: {
              regular: { start: Math.floor(opts.now / 1000) - 3600, end: Math.floor(opts.now / 1000) + 3600 },
            },
          },
          timestamp: timestamps,
          indicators: {
            quote: [
              {
                open: closes.map((c) => (c === null ? null : c - 0.5)),
                high: closes.map((c) => (c === null ? null : c + 1)),
                low: closes.map((c) => (c === null ? null : c - 1)),
                close: closes,
                volume: closes.map(() => 1000),
              },
            ],
          },
        },
      ],
      error: null,
    },
  };
}

describe('données Yahoo Finance', () => {
  const now = Date.UTC(2025, 5, 10, 15, 0); // mardi 11 h à New York
  const t0 = now / 1000 - 3 * 300;

  it('transforme la réponse en bougies et ignore les points vides', () => {
    const json = chartResponse({ now, timestamps: [t0, t0 + 300, t0 + 600, t0 + 900], closes: [230, null, 231, 231.5], regularMarketTime: now / 1000 - 10 });
    const { quote, bars } = parseChart(json, now);
    assert.equal(bars.length, 3);
    assert.equal(bars[0].time, t0 * 1000);
    assert.equal(quote.price, 231.5);
    assert.equal(quote.name, 'Apple Inc.');
    assert.equal(quote.marketOpen, true);
  });

  it('considère le marché fermé si le cours n’est plus mis à jour', () => {
    const json = chartResponse({ now, timestamps: [t0], closes: [230], regularMarketTime: now / 1000 - 2 * 3600 });
    assert.equal(parseChart(json, now).quote.marketOpen, false);
  });

  it('signale un symbole inconnu', () => {
    const json = { chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } };
    assert.throws(() => parseChart(json), MarketDataError);
  });

  it('lit les divisions d’actions', () => {
    const json = chartResponse({ now, timestamps: [t0], closes: [230], regularMarketTime: now / 1000 }) as any;
    json.chart.result[0].events = { splits: { a: { date: 1_718_026_200, numerator: 10, denominator: 1 } } };
    assert.deepEqual(parseChart(json, now).splits, [{ time: 1_718_026_200_000, ratio: 10 }]);
  });

  /** Réponse groupée : une clôture par jour, la dernière étant celle du jour en cours. */
  const spark = (symbol: string, closes: (number | null)[], price: number) => ({
    symbol,
    response: [
      {
        meta: {
          symbol,
          currency: symbol.endsWith('=X') ? 'CHF' : 'USD',
          longName: symbol,
          regularMarketPrice: price,
          regularMarketTime: now / 1000 - 10,
          gmtoffset: -14400,
          chartPreviousClose: 1,
          currentTradingPeriod: { regular: { start: now / 1000 - 5400, end: now / 1000 + 18_000 } },
        },
        timestamp: closes.map((_, i) => (i === closes.length - 1 ? now / 1000 - 10 : now / 1000 - 5400 - (closes.length - 1 - i) * 86_400)),
        indicators: { quote: [{ close: closes }] },
      },
    ],
  });

  it('lit plusieurs actions d’un coup, avec la clôture de la veille', () => {
    const [aapl, bad] = parseSparks({ spark: { result: [spark('AAPL', [100, null, 104, 106], 106), { symbol: 'XXX', response: [] }] } }, now);
    assert.equal(bad, undefined);
    assert.equal(aapl.price, 106);
    assert.equal(aapl.previousClose, 104);
    assert.equal(aapl.marketOpen, true);
    assert.deepEqual(aapl.closes.map((c) => c.close), [100, 104, 106]);
  });

  it('écarte le cours du jour tant que la séance n’est pas finie', () => {
    const [q] = parseSparks({ spark: { result: [spark('AAPL', [100, 104, 106], 106)] } }, now);
    assert.deepEqual(finalCloses(q, now), [100, 104]);
    assert.deepEqual(finalCloses(q, now + 6 * 3_600_000), [100, 104, 106]);
  });

  it('donne le taux de change, ou rien s’il manque', () => {
    const quotes = new Map(parseSparks({ spark: { result: [spark('USDCHF=X', [0.8, 0.81], 0.81)] } }, now).map((q) => [q.symbol, q]));
    assert.equal(fxRate(quotes, 'USD', 'CHF'), 0.81);
    assert.equal(fxRate(quotes, 'CHF', 'CHF'), 1);
    assert.equal(fxRate(quotes, 'EUR', 'CHF'), null);
  });
});
