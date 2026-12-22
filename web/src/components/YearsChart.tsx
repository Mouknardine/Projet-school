// Résultat de chaque année testée : le bot à côté du S&P 500.

import { useState } from 'react';
import { num, pct } from '../lib/format.ts';
import { useWidth } from './charts.tsx';
import { Percent } from './ui.tsx';

export interface YearResult {
  year: number;
  botPct: number;
  indexPct: number;
  drawdownPct: number;
  fees: number;
  orders: number;
  winRatePct: number;
}

const HEIGHT = 240;
const PAD = { top: 22, bottom: 26, left: 44 };
const TIP = 208;

/** Barre arrondie du côté de la valeur, droite sur la ligne du zéro. */
function bar(x: number, width: number, zero: number, end: number): string {
  const r = Math.min(4, width / 2, Math.abs(end - zero));
  const s = end < zero ? 1 : -1;
  return `M${x} ${zero}V${end + s * r}Q${x} ${end} ${x + r} ${end}H${x + width - r}Q${x + width} ${end} ${x + width} ${end + s * r}V${zero}Z`;
}

export function YearsChart({ years }: { years: YearResult[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const max = Math.ceil(Math.max(...years.flatMap((y) => [y.botPct, y.indexPct])) / 50) * 50;
  const min = Math.floor(Math.min(0, ...years.flatMap((y) => [y.botPct, y.indexPct])) / 25) * 25;
  const y = (v: number) => PAD.top + ((max - v) / (max - min)) * (HEIGHT - PAD.top - PAD.bottom);
  const slot = (width - PAD.left) / years.length;
  const w = Math.min(18, (slot - 8) / 2);
  const ticks = [];
  for (let v = 0; v <= max; v += 50) ticks.push(v);
  if (min < 0) ticks.push(min);
  const shown = active === null ? null : years[active];
  // La bulle se met à côté de l'année visée, pas dessus.
  const after = PAD.left + ((active ?? 0) + 1) * slot + 4;
  const tip = after + TIP <= width ? after : Math.max(0, PAD.left + (active ?? 0) * slot - TIP - 4);
  return (
    <figure>
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-note text-ink-3">
        <span className="flex gap-5">
          <span className="flex items-center gap-2">
            <span className="size-2.5 rounded-[3px] bg-ink" aria-hidden /> Bot, frais compris
          </span>
          <span className="flex items-center gap-2">
            <span className="size-2.5 rounded-[3px] bg-index" aria-hidden /> S&P 500
          </span>
        </span>
      </figcaption>
      <div ref={box} className="relative h-[240px]" onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label="Résultat du bot et du S&P 500, année par année" className="absolute inset-0">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--color-line-strong)' : 'var(--color-line)'} />
                <text x={0} y={y(t) + 4} className="num fill-ink-3 text-xs">
                  {pct(t, 0)}
                </text>
              </g>
            ))}
            {years.map((d, i) => {
              const x = PAD.left + i * slot + (slot - 2 * w - 2) / 2;
              return (
                <g key={d.year} opacity={active === null || active === i ? 1 : 0.4} className="transition-opacity duration-150">
                  <path d={bar(x, w, y(0), y(d.botPct))} className="fill-ink" />
                  <path d={bar(x + w + 2, w, y(0), y(d.indexPct))} className="fill-index" />
                  <text x={PAD.left + (i + 0.5) * slot} y={HEIGHT - 6} textAnchor="middle" className="num fill-ink-3 text-xs">
                    {slot < 44 ? `’${String(d.year).slice(2)}` : d.year}
                  </text>
                  <rect x={PAD.left + i * slot} y={0} width={slot} height={HEIGHT} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
                </g>
              );
            })}
          </svg>
        )}
        {shown && (
          <div
            className="pointer-events-none absolute top-0 z-10 w-52 rounded-xl bg-raised p-3 text-note shadow-xl shadow-black/40"
            style={{ left: tip }}
          >
            <p className="mb-1.5 font-semibold">{shown.year}</p>
            <dl className="num grid grid-cols-[1fr_auto] gap-y-1 text-ink-2">
              <dt>Bot</dt>
              <dd className="text-right font-medium text-ink">{pct(shown.botPct)}</dd>
              <dt>S&P 500</dt>
              <dd className="text-right font-medium text-ink">{pct(shown.indexPct)}</dd>
              <dt>Plus grosse baisse</dt>
              <dd className="text-right">{pct(-shown.drawdownPct)}</dd>
              <dt>Ordres</dt>
              <dd className="text-right">{shown.orders}</dd>
              <dt>Frais</dt>
              <dd className="text-right">{num(shown.fees, 0)} CHF</dd>
            </dl>
          </div>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="-ml-1 inline-flex min-h-11 cursor-pointer items-center px-1 font-medium text-ink-2 transition-colors hover:text-ink">Voir les chiffres</summary>
        <div className="scroll-x">
          <table className="num w-full min-w-[480px] text-right">
            <thead className="text-note text-ink-3">
              <tr className="[&>th]:py-2 [&>th]:font-normal">
                <th className="text-left">Année</th>
                <th>Bot</th>
                <th>S&P 500</th>
                <th>Plus grosse baisse</th>
                <th>Gagnantes</th>
                <th>Ordres</th>
                <th>Frais</th>
              </tr>
            </thead>
            <tbody>
              {years.map((d) => (
                <tr key={d.year} className="border-t border-line [&>td]:py-2">
                  <td className="text-left text-ink-2">{d.year}</td>
                  <td>
                    <Percent value={d.botPct} />
                  </td>
                  <td>
                    <Percent value={d.indexPct} />
                  </td>
                  <td>{pct(-d.drawdownPct)}</td>
                  <td>{num(d.winRatePct, 0)} %</td>
                  <td>{d.orders}</td>
                  <td>{num(d.fees, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
