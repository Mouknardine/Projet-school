// Le journal : les chiffres du compte, tous les ordres, toutes les décisions et les notes des news.

import { ArrowUpRight, Download } from 'lucide-react';
import { useState } from 'react';
import type { LogEntry, NewsAnalysis } from '../../../shared/types.ts';
import { OrderRow } from '../components/orders.tsx';
import { RatingLabel } from '../components/StockSheet.tsx';
import { Choices, Empty, ErrorNote, Facts, PageTitle, Percent, Skeleton, StockLogo } from '../components/ui.tsx';
import { useAccount } from '../lib/account.tsx';
import { api } from '../lib/api.ts';
import { dateTime, dayName, nbsp, num, pct } from '../lib/format.ts';
import { useQuery } from '../lib/query.ts';

type Tab = 'orders' | 'decisions' | 'news';

function Orders({ id, currency, onOpenStock }: { id: number; currency: string; onOpenStock: (s: string) => void }) {
  const { data, error } = useQuery(`trades:${id}`, () => api.trades(id), 60_000);
  const [shown, setShown] = useState(40);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={6} />;
  if (data.length === 0) return <Empty>Aucun ordre pour le moment.</Empty>;
  return (
    <>
      <ul>
        {data.slice(0, shown).map((t) => (
          <OrderRow key={t.id} trade={t} currency={currency} onOpenStock={onOpenStock} />
        ))}
      </ul>
      {data.length > shown && (
        <button type="button" onClick={() => setShown(shown + 100)} className="w-full border-t border-line py-4 text-body font-medium text-ink-2 transition-colors hover:text-ink">
          Afficher les {data.length - shown} ordres plus anciens
        </button>
      )}
    </>
  );
}

const DOT: Record<LogEntry['level'], string> = { info: 'bg-line-strong', signal: 'bg-ink-2', trade: 'bg-ink-2', warn: 'bg-warn', error: 'bg-down' };

function Decisions({ id }: { id: number }) {
  const { data, error } = useQuery(`logs:${id}`, () => api.logs(id), 60_000);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={6} />;
  if (data.length === 0) return <Empty>Rien à signaler pour le moment.</Empty>;
  return (
    <ul>
      {data.map((l) => (
        <li key={l.id} className="flex gap-4 border-t border-line py-4">
          <span className={`mt-2 size-2 shrink-0 rounded-full ${DOT[l.level]}`} aria-hidden />
          <div className="min-w-0">
            <p className="text-body leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{nbsp(l.message)}</p>
            <p className="mt-1 text-note text-ink-3">{dateTime(l.time)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

const ORDER = { negative: 0, positive: 1, neutral: 2 };

function Evening({ analysis: a, onOpenStock }: { analysis: NewsAnalysis; onOpenStock: (s: string) => void }) {
  const notes = [...a.notes].sort((x, y) => ORDER[x.rating] - ORDER[y.rating]);
  const name = dayName(a.day);
  return (
    <section className="mb-10">
      <h3 className="mb-1 flex items-baseline justify-between gap-4">
        <span className="text-title font-semibold tracking-tight first-letter:uppercase">{name === 'hier' || name === "aujourd'hui" ? `Soir d${name === 'hier' ? "'hier" : "'aujourd'hui"}` : name}</span>
        <span className="text-note text-ink-3">{a.status === 'done' ? `${a.notes.length} actions notées` : a.status === 'running' ? 'Analyse en cours' : "L'analyse a échoué"}</span>
      </h3>
      {a.status === 'error' && <p className="border-t border-line py-4 text-body text-ink-2">{a.error}. Le lendemain, aucun achat n'est bloqué par les news.</p>}
      <ul>
        {notes.map((n) => (
          <li key={n.symbol} className="flex gap-3 border-t border-line py-4">
            <button type="button" onClick={() => onOpenStock(n.symbol)} aria-label={`Voir ${n.name}`} className="h-fit rounded-[11px]">
              <StockLogo symbol={n.symbol} name={n.name} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate text-body font-medium">{n.name}</span>
                <RatingLabel rating={n.rating} />
              </div>
              <p className="mt-1 text-body leading-relaxed text-ink-2">{nbsp(n.reason)}</p>
              {n.rating !== 'neutral' &&
                a.news
                  .filter((x) => x.symbol === n.symbol)
                  .map((x) => (
                    <a key={x.link} href={x.link} target="_blank" rel="noreferrer" className="mt-2 flex items-start gap-1.5 text-note leading-snug text-ink-3 transition-colors hover:text-ink">
                      <ArrowUpRight className="mt-px size-3.5 shrink-0" aria-hidden />
                      {x.title}
                    </a>
                  ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function News({ onOpenStock }: { onOpenStock: (s: string) => void }) {
  const { data, error } = useQuery('news', api.news, 120_000);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={6} />;
  return (
    <>
      <p className="mb-6 max-w-prose text-body leading-relaxed text-ink-3">
        {nbsp("Chaque soir à 22 h 30, une IA hébergée en Suisse (Infomaniak) lit les news des actions en portefeuille et sur la liste d'achats. Une note négative bloque l'achat du lendemain. Elle ne fait jamais acheter ni vendre.")}
      </p>
      {data.analyses.length === 0 ? <Empty>La première analyse se fait ce soir à 22 h 30.</Empty> : data.analyses.map((a) => <Evening key={a.day} analysis={a} onOpenStock={onOpenStock} />)}
      <p className="text-note text-ink-3">
        Source : {data.source}. Modèle : {data.model}.
      </p>
    </>
  );
}

export function JournalPage({ onOpenStock }: { onOpenStock: (symbol: string) => void }) {
  const { detail, error } = useAccount();
  const [tab, setTab] = useState<Tab>('orders');
  if (!detail) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={8} />;
  const { bot, summary: s } = detail;
  const files = [
    { label: 'Ordres', href: api.csv.trades(bot.id) },
    { label: 'Valeur par jour', href: api.csv.equity(bot.id) },
    { label: 'Décisions', href: api.csv.logs(bot.id) },
    { label: 'News', href: api.csv.news },
  ];
  return (
    <>
      <PageTitle>Journal</PageTitle>
      <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 lg:order-1">
          <Choices
            className="mb-4"
            label="Que montrer"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'orders', label: 'Ordres' },
              { id: 'decisions', label: 'Décisions' },
              { id: 'news', label: 'News' },
            ]}
          />
          {tab === 'orders' && <Orders id={bot.id} currency={bot.currency} onOpenStock={onOpenStock} />}
          {tab === 'decisions' && <Decisions id={bot.id} />}
          {tab === 'news' && <News onOpenStock={onOpenStock} />}
        </div>
        <aside className="row-start-1 lg:order-2 lg:row-auto lg:space-y-8">
          <Facts
            items={[
              { label: 'Ventes gagnantes', value: s.winRate === null ? '–' : `${num(s.winRate, 0)}\u00a0%`, hint: `sur ${s.closedTrades} vente${s.closedTrades > 1 ? 's' : ''}` },
              { label: 'Plus grosse baisse', value: s.maxDrawdownPct ? pct(-s.maxDrawdownPct) : '–', hint: 'depuis un sommet' },
              { label: 'Gain moyen', value: <Percent value={s.avgWinPct} />, hint: 'par vente gagnante' },
              { label: 'Perte moyenne', value: <Percent value={s.avgLossPct} />, hint: 'par vente perdante' },
              { label: 'Volatilité', value: s.volatilityPct === null ? '–' : `${num(s.volatilityPct, 1)}\u00a0%`, hint: s.volatilityPct === null ? 'après 5 jours de bourse' : 'par année' },
              { label: 'Frais payés', value: num(s.feesPaid), hint: `en ${s.tradesCount} ordre${s.tradesCount > 1 ? 's' : ''}` },
            ]}
          />
          <div className="hidden lg:block">
            <Files files={files} />
          </div>
        </aside>
      </div>
      <div className="mt-10 lg:hidden">
        <Files files={files} />
      </div>
    </>
  );
}

function Files({ files }: { files: { label: string; href: string }[] }) {
  return (
    <section>
      <h2 className="mb-1 text-title font-semibold tracking-tight">Fichiers pour Excel</h2>
      <ul>
        {files.map((f) => (
          <li key={f.label} className="border-t border-line">
            <a href={f.href} download className="flex items-center justify-between py-3 text-body text-ink-2 transition-colors hover:text-ink">
              {f.label}
              <Download className="size-4 text-ink-3" aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
