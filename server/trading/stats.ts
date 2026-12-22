// Mesures de performance et de risque.

/**
 * Plus grosse baisse (en %) entre un sommet et le creux qui suit.
 * Exemple : le compte monte à 12 000, redescend à 9 000 → 25 %.
 */
export function maxDrawdownPct(values: number[]): number {
  let peak = -Infinity;
  let max = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    if (peak > 0) max = Math.max(max, (peak - v) / peak);
  }
  return max * 100;
}

/** De combien la valeur bouge un jour normal : l'écart-type des variations, en %. Null avec moins de 5 variations. */
export function dailySwingPct(dailyValues: number[]): number | null {
  const returns = dailyValues.slice(1).map((v, i) => v / dailyValues[i] - 1);
  if (returns.length < 5) return null;
  const mean = returns.reduce((a, r) => a + r, 0) / returns.length;
  const variance = returns.reduce((a, r) => a + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * 100;
}

/** La même mesure, ramenée à l'année (252 jours de bourse). */
export function volatilityPct(dailyValues: number[]): number | null {
  const daily = dailySwingPct(dailyValues);
  return daily === null ? null : daily * Math.sqrt(252);
}

const DAY_MS = 86_400_000;

/** La même mesure à partir de la courbe du compte : une valeur par jour de bourse, la dernière de la journée. */
export function yearlyVolatilityPct(curve: { time: number; equity: number }[]): number | null {
  const byDay = new Map<number, number>();
  for (const p of curve) {
    const day = Math.floor(p.time / DAY_MS);
    const weekday = (day + 4) % 7; // le 1er janvier 1970 était un jeudi
    if (weekday !== 0 && weekday !== 6) byDay.set(day, p.equity);
  }
  return volatilityPct([...byDay.values()]);
}
