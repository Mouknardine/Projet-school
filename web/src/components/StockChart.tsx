// Le graphique d'une action, en chandeliers (TradingView Lightweight Charts).

import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, LineSeries, LineStyle, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef } from 'react';
import type { StockDetail, Trade } from '../../../shared/types.ts';
import { num } from '../lib/format.ts';

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();

/** Les graphiques affichent l'heure UTC : on décale les heures pour montrer l'heure suisse. */
const zurich = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Zurich', timeZoneName: 'longOffset' });
function local(t: number): UTCTimestamp {
  const [, sign, h] = zurich.format(t).match(/GMT([+-])(\d+)/) ?? [];
  return (t / 1000 + (sign === '-' ? -1 : 1) * Number(h ?? 0) * 3600) as UTCTimestamp;
}

interface Props {
  detail: StockDetail;
  /** Prix d'achat et stop, si l'action est en portefeuille. */
  entryPrice: number | null;
  stopPrice: number | null;
  trades: Trade[];
}

export function StockChart({ detail, entryPrice, stopPrice, trades }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const { bars, trend, range } = detail;
    const intraday = range === '1d' || range === '5d';
    const top = Math.max(...bars.map((b) => b.high), 0);
    const digits = top < 5 ? 3 : top < 1000 ? 2 : 0;
    const font = getComputedStyle(document.body).fontFamily;
    const chart: IChartApi = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: css('ink-3'), fontFamily: font, fontSize: 12, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: css('line') } },
      rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.08, bottom: 0.06 } },
      timeScale: { borderVisible: false, timeVisible: intraday, secondsVisible: false },
      localization: { locale: 'fr-CH', priceFormatter: (p: number) => num(p, digits) },
      handleScale: false,
      handleScroll: false,
    });
    const candles = chart.addSeries(CandlestickSeries, { upColor: css('up'), downColor: css('down'), wickUpColor: css('up'), wickDownColor: css('down'), borderVisible: false, lastValueVisible: false, priceLineVisible: false });
    candles.setData(bars.map((b) => ({ time: local(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
    if (trend) {
      const average = chart.addSeries(LineSeries, { color: css('ink-2'), lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
      average.setData(bars.flatMap((b, i) => (trend[i] === null ? [] : [{ time: local(b.time), value: trend[i]! }])));
    }
    const level = (price: number, title: string, color: string) => candles.createPriceLine({ price, title, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, axisLabelTextColor: css('page') });
    if (entryPrice) level(entryPrice, 'Achat', css('ink-2'));
    if (stopPrice) level(stopPrice, 'Stop', css('down'));
    // Les ordres du bot, posés sur la bougie où ils ont eu lieu.
    const markers = trades
      .filter((t) => bars.length > 0 && t.time >= bars[0].time)
      .map((t) => {
        const bar = bars.findLast((b) => b.time <= t.time) ?? bars[0];
        const buy = t.side === 'BUY';
        return { time: local(bar.time), position: buy ? ('belowBar' as const) : ('aboveBar' as const), shape: buy ? ('arrowUp' as const) : ('arrowDown' as const), color: css('ink') };
      })
      .sort((a, b) => a.time - b.time);
    if (markers.length) createSeriesMarkers(candles, markers);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [detail, entryPrice, stopPrice, trades]);
  return <div ref={box} className="h-[260px]" role="img" aria-label={`Cours de ${detail.quote.name}`} />;
}
