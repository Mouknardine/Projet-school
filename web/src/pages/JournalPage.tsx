// Le journal : les chiffres du compte, tous les ordres, toutes les décisions et le compte rendu de l'IA.

import { Download } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { LogEntry } from '../../../shared/types.ts';
import { Evening, useReports } from '../components/evening.tsx';
import { OrderRow } from '../components/orders.tsx';
import { Choices, Empty, ErrorNote, Facts, PageTitle, Percent, Skeleton } from '../components/ui.tsx';
import { useAccount } from '../lib/account.tsx';
import { api } from '../lib/api.ts';
import { dateTime, nbsp, num, pct } from '../lib/format.ts';
import { useQuery } from '../lib/query.ts';

const TABS = [
  { id: 'ordres', label: 'Ordres' },
  { id: 'decisions', label: 'Décisions' },
  { id: 'ia', label: 'IA' },
] as const;
type Tab = (typeof TABS)[number]['id'];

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

function Ai({ id, onOpenStock }: { id: number; onOpenStock: (s: string) => void }) {
  const { data, error } = useReports(id);
  if (!data) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={6} />;
  return (
    <>
      <p className="mb-6 max-w-prose text-body leading-relaxed text-ink-3">
        {nbsp("Chaque soir à 22 h 30, une IA lit les news des actions que ce compte possède ou pourrait acheter. Une mauvaise note bloque l'achat du lendemain. L'IA ne fait jamais acheter ni vendre.")}
      </p>
      {data.analyses.length === 0 ? (
        <Empty>La première analyse se fait ce soir à 22 h 30.</Empty>
      ) : (
        <ul>
          {data.analyses.map((r, i) => (
            <Evening key={r.day} report={r} startOpen={i === 0} onOpenStock={onOpenStock} />
          ))}
        </ul>
      )}
      <p className="border-t border-line pt-3 text-note leading-relaxed text-ink-3">
        News : {data.source}. Modèle : {data.model}, hébergé en Suisse par Infomaniak.
      </p>
    </>
  );
}

export function JournalPage({ onOpenStock }: { onOpenStock: (symbol: string) => void }) {
  const { detail, error } = useAccount();
  // L'onglet est dans l'adresse : l'accueil peut ouvrir directement le compte rendu de l'IA.
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.id === params.get('voir'))?.id ?? 'ordres';
  if (!detail) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={8} />;
  const { bot, summary: s } = detail;
  const files = [
    { label: 'Ordres', href: api.csv.trades(bot.id) },
    { label: 'Valeur par jour', href: api.csv.equity(bot.id) },
    { label: 'Décisions', href: api.csv.logs(bot.id) },
    { label: "Notes de l'IA", href: api.csv.news },
  ];
  const facts = [
    { label: 'Ventes gagnantes', value: s.winRate === null ? '–' : `${num(s.winRate, 0)}\u00a0%`, hint: `sur ${s.closedTrades} vente${s.closedTrades > 1 ? 's' : ''}` },
    { label: 'Plus grosse baisse', value: s.maxDrawdownPct ? pct(-s.maxDrawdownPct) : '–', hint: 'depuis un sommet' },
    { label: 'Gain moyen', value: <Percent value={s.avgWinPct} />, hint: 'par vente gagnante' },
    { label: 'Perte moyenne', value: <Percent value={s.avgLossPct} />, hint: 'par vente perdante' },
    { label: 'Volatilité', value: s.volatilityPct === null ? '–' : `${num(s.volatilityPct, 1)}\u00a0%`, hint: s.volatilityPct === null ? 'après 5 jours de bourse' : 'par année' },
    { label: 'Frais payés', value: num(s.feesPaid), hint: `en ${s.tradesCount} ordre${s.tradesCount > 1 ? 's' : ''}` },
  ];
  return (
    <>
      <PageTitle>Journal</PageTitle>
      <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          <Choices
            className="mb-4"
            label="Que montrer"
            value={tab}
            onChange={(id) => setParams({ voir: id }, { replace: true })}
            options={[...TABS]}
          />
          {tab === 'ordres' && <Facts items={facts} className="mb-8 lg:hidden" />}
          {tab === 'ordres' && <Orders id={bot.id} currency={bot.currency} onOpenStock={onOpenStock} />}
          {tab === 'decisions' && <Decisions id={bot.id} />}
          {tab === 'ia' && <Ai key={bot.id} id={bot.id} onOpenStock={onOpenStock} />}
        </div>
        <aside className="hidden space-y-8 lg:block">
          <Facts items={facts} />
          <Files files={files} />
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
