// Le compte rendu de l'IA : soir par soir, ce qu'elle a lu, ses notes, et ce que ça change pour les achats du lendemain.

import { ArrowUpRight, ChevronDown, ChevronRight, Newspaper } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { NewsReport, ReportNote } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { dayName, list, nbsp, num, time } from '../lib/format.ts';
import { useQuery } from '../lib/query.ts';
import { RatingLabel } from './StockSheet.tsx';
import { cx, StockLogo } from './ui.tsx';

export const useReports = () => useQuery('news', api.news, 120_000);

/** Le soir d'une analyse, et le jour où ses notes comptent : le lendemain. */
function when(day: string): { evening: string; next: string } {
  const name = dayName(day);
  if (name === "aujourd'hui") return { evening: 'ce soir', next: 'demain' };
  if (name === 'hier') return { evening: 'hier soir', next: "aujourd'hui" };
  return { evening: name, next: 'le lendemain' };
}

/** Ce que l'analyse change, en une phrase. */
function effect(r: NewsReport): string {
  if (r.status === 'running') return 'Analyse en cours.';
  if (r.status === 'error') return "L'analyse a échoué, aucun achat n'est bloqué.";
  const negative = r.notes.filter((n) => n.rating === 'negative').map((n) => n.name);
  return negative.length ? `Achat interdit ${when(r.day).next} : ${list(negative)}.` : 'Aucune mauvaise nouvelle, aucun achat bloqué.';
}

/** Le dernier compte rendu en une ligne, sur l'accueil. */
export function ReportRow() {
  const last = useReports().data?.analyses[0];
  if (!last) return null;
  return (
    <Link to="/journal?voir=ia" className="-mx-3 flex items-center gap-4 rounded-xl px-3 py-3 transition-colors hover:bg-surface">
      <span className="grid h-8 w-10 shrink-0 place-items-center">
        <Newspaper className="size-6 text-ink-2" strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium">L'IA, {when(last.day).evening}</span>
        <span className="block text-note text-ink-3">{nbsp(effect(last))}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}

function Note({ note: n, report, onOpenStock }: { note: ReportNote; report: NewsReport; onOpenStock: (symbol: string) => void }) {
  return (
    <li className="flex gap-3 border-t border-line py-4">
      <button type="button" onClick={() => onOpenStock(n.symbol)} aria-label={`Voir ${n.name}`} className="h-fit rounded-[11px]">
        <StockLogo symbol={n.symbol} name={n.name} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <span className="truncate text-body font-medium">{n.name}</span>
          <RatingLabel rating={n.rating} />
        </div>
        <p className="mt-1 text-body leading-relaxed text-ink-2">{nbsp(n.reason)}</p>
        {n.rating === 'negative' && (n.blockedFor.length > 0 || n.heldBy.length > 0) && (
          <p className="mt-2 text-body leading-relaxed">
            {n.blockedFor.length > 0 && `Achat bloqué pour ${list(n.blockedFor)}. `}
            {n.heldBy.length > 0 && nbsp(`${list(n.heldBy)} ${n.heldBy.length > 1 ? "l'avaient" : "l'avait"} déjà : l'IA ne la fait pas vendre.`)}
          </p>
        )}
        {report.news
          .filter((x) => x.symbol === n.symbol)
          .map((x) => (
            <a key={x.link} href={x.link} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-1.5 text-note leading-snug text-ink-3 transition-colors hover:text-ink">
              <ArrowUpRight className="mt-px size-3.5 shrink-0" aria-hidden />
              {x.title}
            </a>
          ))}
      </div>
    </li>
  );
}

/** Les notes neutres tiennent sur une ligne : il n'y a rien à en dire. Les raisons s'ouvrent si on les veut. */
function Neutral({ notes }: { notes: ReportNote[] }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface">
        <span className="num grid size-10 shrink-0 place-items-center rounded-[11px] bg-raised text-body font-medium text-ink-2" aria-hidden>
          {notes.length}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium">{notes.length > 1 ? `${notes.length} notes neutres` : 'Une note neutre'}</span>
          <span className="block text-note text-ink-3">Rien d'important pour {list(notes.map((n) => n.name))}</span>
        </span>
        <ChevronDown aria-hidden className={cx('size-4 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <dl className="space-y-4 pt-1 pb-5 pl-[52px]">
          {notes.map((n) => (
            <div key={n.symbol}>
              <dt className="text-body font-medium">{n.name}</dt>
              <dd className="mt-0.5 text-body leading-relaxed text-ink-2">{nbsp(n.reason)}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  );
}

const ORDER = { negative: 0, positive: 1, neutral: 2 };

/** Un soir : le jour et ce que l'analyse a changé, puis les notes quand on l'ouvre. */
export function Evening({ report: r, startOpen, onOpenStock }: { report: NewsReport; startOpen: boolean; onOpenStock: (symbol: string) => void }) {
  const [open, setOpen] = useState(startOpen);
  const notable = r.notes.filter((n) => n.rating !== 'neutral').sort((x, y) => ORDER[x.rating] - ORDER[y.rating]);
  const neutral = r.notes.filter((n) => n.rating === 'neutral');
  const cents = r.costChf === null ? null : r.costChf * 100;
  return (
    <li className="border-t border-line">
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-4 text-left transition-colors hover:bg-surface">
          <span className="min-w-0 flex-1">
            <span className="block text-title font-semibold tracking-tight first-letter:uppercase">{when(r.day).evening}</span>
            <span className="mt-0.5 block text-body font-normal text-ink-2">{nbsp(effect(r))}</span>
          </span>
          <ChevronDown aria-hidden className={cx('size-4 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
        </button>
      </h2>
      {open && r.status === 'error' && <p className="pb-5 text-body leading-relaxed text-ink-2">{nbsp(`Problème : ${r.error}`)}</p>}
      {open && r.status === 'done' && (
        <>
          <ul>
            {notable.map((n) => (
              <Note key={n.symbol} note={n} report={r} onOpenStock={onOpenStock} />
            ))}
            {neutral.length > 0 && <Neutral notes={neutral} />}
          </ul>
          <p className="border-t border-line pt-3 pb-8 text-note leading-relaxed text-ink-3">
            {nbsp(
              `${r.articles} article${r.articles > 1 ? 's' : ''} lu${r.articles > 1 ? 's' : ''} à ${time(r.time)} pour noter ${r.notes.length} action${r.notes.length > 1 ? 's' : ''}.${cents === null ? '' : ` L'appel a coûté ${num(cents, 1)} centime${cents >= 2 ? 's' : ''}.`}`,
            )}
          </p>
        </>
      )}
    </li>
  );
}
