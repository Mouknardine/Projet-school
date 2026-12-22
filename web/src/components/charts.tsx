// Les graphiques dessinés en SVG : la mini-courbe d'une action et la courbe du compte.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { EquityPoint } from '../../../shared/types.ts';
import { dateTime, num, time } from '../lib/format.ts';

/** Mini-courbe des derniers cours. La couleur dit si l'action a monté ou baissé sur la période. */
export function Spark({ values, width = 64, height = 28 }: { values: number[]; width?: number; height?: number }) {
  const path = useMemo(() => {
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const span = Math.max(...values) - min || 1;
    return values.map((v, i) => `${i ? 'L' : 'M'}${((i / (values.length - 1)) * (width - 2) + 1).toFixed(1)} ${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`).join('');
  }, [values, width, height]);
  if (!path) return <span style={{ width, height }} className="block shrink-0" />;
  const up = values[values.length - 1] >= values[0];
  return (
    <svg width={width} height={height} aria-hidden className="shrink-0">
      <path d={path} fill="none" stroke={up ? 'var(--color-up)' : 'var(--color-down)'} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** La largeur réelle d'un élément, suivie quand la fenêtre change. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const HEIGHT = 220;
const PAD = { top: 14, bottom: 26, right: 6 };

/**
 * La courbe du compte. On la parcourt au doigt, à la souris ou avec les flèches du clavier :
 * `onHover` donne le point visé, et le grand chiffre de la page le suit.
 */
export function AccountChart({ points, currency, intraday, benchmarkName, onHover }: { points: EquityPoint[]; currency: string; intraday: boolean; benchmarkName: string | null; onHover: (p: EquityPoint | null) => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const gradient = useId();

  const shape = useMemo(() => {
    if (!width || points.length < 2) return null;
    const base = points[0].equity;
    const compare = benchmarkName && points[0].benchmark ? points.map((p) => (p.benchmark === null ? null : (p.benchmark / points[0].benchmark!) * base)) : null;
    const all = [...points.map((p) => p.equity), ...(compare?.filter((v): v is number => v !== null) ?? [])];
    // Au moins 0,5 % d'écart : sans ça, quelques centimes ressembleraient à un krach.
    const middle = (Math.min(...all) + Math.max(...all)) / 2;
    const half = Math.max((Math.max(...all) - Math.min(...all)) / 2, base * 0.0025) * 1.08;
    const t0 = points[0].time;
    const span = points[points.length - 1].time - t0 || 1;
    const x = (t: number) => ((t - t0) / span) * (width - PAD.right);
    const y = (v: number) => PAD.top + (1 - (v - (middle - half)) / (2 * half)) * (HEIGHT - PAD.top - PAD.bottom);
    const line = (values: (number | null)[]) => values.map((v, i) => (v === null ? '' : `${i ? 'L' : 'M'}${x(points[i].time).toFixed(1)} ${y(v).toFixed(1)}`)).join('');
    const main = line(points.map((p) => p.equity));
    return { x, y, base, main, area: `${main}L${width - PAD.right} ${HEIGHT - PAD.bottom}L0 ${HEIGHT - PAD.bottom}Z`, compare: compare && line(compare), last: compare?.[compare.length - 1] ?? null };
  }, [points, width, benchmarkName]);

  const point = (i: number | null) => {
    setActive(i);
    onHover(i === null ? null : points[i]);
  };
  const nearest = (clientX: number) => {
    const left = box.current!.getBoundingClientRect().left;
    const t = points[0].time + ((clientX - left) / (width - PAD.right)) * (points[points.length - 1].time - points[0].time);
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.time - t) < Math.abs(points[best].time - t)) best = i;
    });
    return best;
  };
  useEffect(() => () => onHover(null), [onHover]);

  const last = points.length - 1;
  const up = points.length > 1 && points[last].equity >= points[0].equity;
  const color = up ? 'var(--color-up)' : 'var(--color-down)';
  const label = intraday ? time : dateTime;
  const at = active === null ? null : points[active];

  return (
    <div
      ref={box}
      className="relative h-[220px] cursor-crosshair touch-pan-y select-none"
      role="img"
      tabIndex={0}
      aria-label={points.length > 1 ? `Valeur du compte : de ${num(points[0].equity)} à ${num(points[last].equity)} ${currency}` : 'Valeur du compte'}
      onPointerMove={(e) => shape && point(nearest(e.clientX))}
      onPointerDown={(e) => shape && point(nearest(e.clientX))}
      onPointerLeave={() => point(null)}
      onBlur={() => point(null)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!shape || !step) return;
        e.preventDefault();
        point(Math.min(last, Math.max(0, (active ?? last) + step)));
      }}
    >
      {shape && (
        <svg width={width} height={HEIGHT} aria-hidden className="absolute inset-0 overflow-visible">
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.14" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <line x1={0} x2={width} y1={shape.y(shape.base)} y2={shape.y(shape.base)} stroke="var(--color-line-strong)" strokeDasharray="6 4" />
          {shape.compare && <path d={shape.compare} fill="none" stroke="var(--color-ink-3)" strokeWidth={1.5} strokeLinejoin="round" />}
          <path d={shape.area} fill={`url(#${gradient})`} />
          <path d={shape.main} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
          {at ? (
            <>
              <line x1={shape.x(at.time)} x2={shape.x(at.time)} y1={0} y2={HEIGHT - PAD.bottom} stroke="var(--color-ink-3)" />
              <circle cx={shape.x(at.time)} cy={shape.y(at.equity)} r={5} fill={color} stroke="var(--color-page)" strokeWidth={2} />
            </>
          ) : (
            <circle cx={width - PAD.right} cy={shape.y(points[last].equity)} r={4.5} fill={color} stroke="var(--color-page)" strokeWidth={2} />
          )}
        </svg>
      )}
      {shape && (
        <div className="num pointer-events-none absolute inset-x-0 bottom-0 flex justify-between text-xs text-ink-3">
          <span>{label(points[0].time)}</span>
          <span>{label(points[last].time)}</span>
        </div>
      )}
    </div>
  );
}
