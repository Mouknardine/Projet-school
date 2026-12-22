import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sizeOrder, stopLossPrice } from '../server/trading/portfolio.ts';
import { maxDrawdownPct, yearlyVolatilityPct } from '../server/trading/stats.ts';

const fee = (rate: number, unit: number) => (qty: number) => qty * unit * rate;

describe('taille des ordres', () => {
  it('achète des actions entières sans dépasser le budget, frais compris', () => {
    const o = sizeOrder({ budget: 2000, unitCost: 150, fractional: false, costOf: fee(0.001, 150) })!;
    assert.equal(o.qty, 13); // 2000 / (150 × 1.001) = 13,32
    assert.ok(o.total <= 2000);
  });

  it('autorise les fractions d’actions', () => {
    assert.equal(sizeOrder({ budget: 500, unitCost: 400, fractional: true, costOf: () => 0 })!.qty, 1.25);
  });

  it('refuse un achat trop petit', () => {
    assert.equal(sizeOrder({ budget: 100, unitCost: 250, fractional: false, costOf: () => 0 }), null);
    assert.equal(sizeOrder({ budget: 0, unitCost: 250, fractional: true, costOf: () => 0 }), null);
  });

  it('niveau du stop', () => {
    assert.equal(stopLossPrice(200, 8), 184);
    assert.equal(stopLossPrice(200, 0), null);
  });
});

describe('statistiques', () => {
  it('plus grosse baisse depuis un sommet', () => {
    assert.equal(maxDrawdownPct([100, 120, 90, 130, 117]), 25);
    assert.equal(maxDrawdownPct([100, 101, 102]), 0);
  });

  it('volatilité : une valeur par jour de bourse, au moins cinq variations', () => {
    const monday = Date.UTC(2027, 0, 18, 12);
    const curve = [100, 101, 100, 101, 100, 7, 7, 101].map((equity, i) => ({ time: monday + i * 86_400_000, equity })); // 7 : le week-end, ignoré
    assert.ok(Math.abs(yearlyVolatilityPct(curve)! - 17.3) < 0.2, `${yearlyVolatilityPct(curve)}`);
    assert.equal(yearlyVolatilityPct(curve.slice(0, 5)), null);
  });
});
