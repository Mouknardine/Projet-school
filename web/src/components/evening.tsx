// Le compte rendu de l'IA, vu depuis un compte : soir par soir, ses actions, leurs notes, et ce que ça change pour ses achats.

import { ArrowUpRight, ChevronDown, ChevronRight, Newspaper } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { NewsReport, ReportNote } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { dayName, list, nbsp, num, time } from '../lib/format.ts';
import { useQuery } from '../lib/query.ts';
import { RatingLabel } from './StockSheet.tsx';
import { cx, StockLogo } from './ui.tsx';

export const useReports = (account: number) => useQuery(`news:${account}`, () => api.news(account), 120_000);

/** Le soir d'une analyse, et le jour où ses notes comptent : le lendemain. */
function when(day: string): { evening: string; next: string } {
  const name = dayName(day);
  if (name === "aujourd'hui") return { evening: 'ce soir', next: 'demain' };
  if (name === 'hier') return { evening: 'hier soir', next: "aujourd'hui" };
  return { evening: name, next: 'le lendemain' };
}

const ORDER = { negative: 0, positive: 1, neutral: 2 };
const byRating = (a: ReportNote, b: ReportNote) => ORDER[a.rating] - ORDER[b.rating];
const names = (notes: ReportNote[]) => list(notes.map((n) => n.name));

/** Ce que l'analyse change pour ce compte, en une phrase. */
function effect(r: NewsReport): string {
  if (r.status === 'running') return 'Analyse en cours.';
  if (r.status === 'error') return "L'analyse a échoué, aucun achat n'est bloqué.";
  const mine = r.notes.filter((n) => n.mine);
  if (mine.length === 0) return 'Aucune action à lire pour ce compte.';
  const bad = mine.filter((n) => n.rating === 'negative');
  const refused = bad.filter((n) => n.mine !== 'held');
  if (refused.length) return `Achat interdit ${when(r.day).next} : ${names(refused)}.`;
  if (bad.length) return `Mauvaise nouvelle pour ${names(bad)}.`;
  const good = mine.filter((n) => n.rating === 'positive');
  if (good.length) return `Bonne nouvelle pour ${names(good)}.`;
  return mine.length > 3 ? `Rien d'important pour les ${mine.length} actions du compte.` : `Rien d'important pour ${names(mine)}.`;
}

/** Le dernier compte rendu en une ligne, sur l'accueil. */
export function ReportRow({ id }: { id: number }) {
  const last = useReports(id).data?.analyses[0];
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

function Note({ note: n, onOpenStock, children }: { note: ReportNote; onOpenStock: (symbol: string) => void; children?: ReactNode }) {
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
        {children}
      </div>
    </li>
  );
}

/** Une action du compte : la note, ce qu'elle change, et les articles qui l'expliquent. */
function OwnNote({ note: n, report, onOpenStock }: { note: ReportNote; report: NewsReport; onOpenStock: (symbol: string) => void }) {
  const { next } = when(report.day);
  const result = n.mine === 'held' ? "Le bot la garde : l'IA ne fait jamais vendre." : n.mine === 'blocked' ? "Le bot voulait l'acheter : achat bloqué." : `Le bot n'a pas le droit de l'acheter ${next}.`;
  return (
    <Note note={n} onOpenStock={onOpenStock}>
      {n.rating === 'negative' && <p className="mt-2 text-body leading-relaxed">{nbsp(result)}</p>}
      {n.rating !== 'neutral' &&
        report.news
          .filter((x) => x.symbol === n.symbol)
          .map((x) => (
            <a key={x.link} href={x.link} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-1.5 text-note leading-snug text-ink-3 transition-colors hover:text-ink">
              <ArrowUpRight className="mt-px size-3.5 shrink-0" aria-hidden />
              {x.title}
            </a>
          ))}
    </Note>
  );
}

/** Des notes qui comptent moins, sur une seule ligne qui s'ouvre. */
function Group({ count, title, hint, children }: { count: number; title: string; hint: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface">
        <span className="num grid size-10 shrink-0 place-items-center rounded-[11px] bg-raised text-body font-medium text-ink-2" aria-hidden>
          {count}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium">{title}</span>
          <span className="block text-note text-ink-3">{hint}</span>
        </span>
        <ChevronDown aria-hidden className={cx('size-4 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && <ul>{children}</ul>}
    </li>
  );
}

/** Qui est concerné par une note des autres comptes. */
function whose(n: ReportNote): string {
  const held = n.heldBy.length ? `En portefeuille chez ${list(n.heldBy)}.` : '';
  const blocked = n.blockedFor.length ? `Achat bloqué pour ${list(n.blockedFor)}.` : '';
  return [held, blocked].filter(Boolean).join(' ') || 'Achat possible pour un autre compte.';
}

/** Un soir : le jour et ce que l'analyse a changé pour ce compte, puis les notes quand on l'ouvre. */
export function Evening({ report: r, startOpen, onOpenStock }: { report: NewsReport; startOpen: boolean; onOpenStock: (symbol: string) => void }) {
  const [open, setOpen] = useState(startOpen);
  const mine = r.notes.filter((n) => n.mine).sort(byRating);
  const others = r.notes.filter((n) => !n.mine).sort(byRating);
  const neutral = mine.filter((n) => n.rating === 'neutral');
  // Un compte qui a peu d'actions les voit toutes ; au-delà de trois notes neutres, elles tiennent sur une ligne.
  const grouped = neutral.length > 3;
  const shown = grouped ? mine.filter((n) => n.rating !== 'neutral') : mine;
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
            {shown.map((n) => (
              <OwnNote key={n.symbol} note={n} report={r} onOpenStock={onOpenStock} />
            ))}
            {grouped && (
              <Group count={neutral.length} title={`${neutral.length} notes neutres`} hint={`Rien d'important pour ${names(neutral)}`}>
                {neutral.map((n) => (
                  <Note key={n.symbol} note={n} onOpenStock={onOpenStock} />
                ))}
              </Group>
            )}
            {others.length > 0 && (
              <Group
                count={others.length}
                title={`${others.length} action${others.length > 1 ? 's' : ''} de vos autres comptes`}
                hint="Aucun effet sur ce compte"
              >
                {others.map((n) => (
                  <Note key={n.symbol} note={n} onOpenStock={onOpenStock}>
                    <p className="mt-2 text-note leading-relaxed text-ink-3">{whose(n)}</p>
                  </Note>
                ))}
              </Group>
            )}
          </ul>
          <p className="border-t border-line pt-3 pb-8 text-note leading-relaxed text-ink-3">
            {nbsp(
              `Un seul appel à ${time(r.time)} pour tous vos comptes : ${r.articles} article${r.articles > 1 ? 's' : ''} lu${r.articles > 1 ? 's' : ''}, ${r.notes.length} action${r.notes.length > 1 ? 's' : ''} notée${r.notes.length > 1 ? 's' : ''}${cents === null ? '' : `, ${num(cents, 1)} centime${cents >= 2 ? 's' : ''}`}.`,
            )}
          </p>
        </>
      )}
    </li>
  );
}
