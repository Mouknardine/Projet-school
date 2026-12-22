// L'analyse des news du soir : la note donnée à chaque valeur du bot, sa raison, et les articles que le modèle a lus.

import { ChevronDown, Download, Newspaper } from 'lucide-react';
import type { NewsAnalysis, NewsItem, NewsNote, NewsRating } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtDateTime } from '../lib/format.ts';
import { usePolling } from '../lib/usePolling.ts';
import { Badge, Card, EmptyState, InfoBox, Spinner } from './ui.tsx';

const RATING: Record<NewsRating, { label: string; tone: 'down' | 'neutral' | 'up' }> = {
  negative: { label: 'Négative · achat bloqué', tone: 'down' },
  neutral: { label: 'Neutre', tone: 'neutral' },
  positive: { label: 'Positive', tone: 'up' },
};

const linkClass = 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-medium text-ink-2 hover:bg-raised hover:text-ink';

export function NewsCard({ botId, symbols, nameOf }: { botId: number; symbols: string[]; nameOf: (s: string) => string }) {
  const { data, error } = usePolling(() => api.news(2), [], 5 * 60_000);
  const done = data?.analyses.find((a) => a.status === 'done');
  const latest = data?.analyses[0];

  return (
    <Card
      id="news"
      title="Ce que l'IA pense des news"
      subtitle="Chaque soir après 22 h 30, un modèle de langage lit les news du jour et note chaque valeur. Une note négative bloque l'achat le lendemain. Il ne peut rien acheter ni vendre lui-même."
      actions={
        done && (
          <>
            <a href={api.newsCsvUrl()} className={linkClass}>
              <Download className="size-3.5" aria-hidden /> Notes et news (Excel)
            </a>
            <a href={api.logsCsvUrl(botId)} className={linkClass}>
              <Download className="size-3.5" aria-hidden /> Journal du bot (Excel)
            </a>
          </>
        )
      }
    >
      {latest?.status === 'error' && (
        <div className="mb-4">
          <InfoBox>
            L'analyse du {frenchDay(latest.day)} n'a pas marché : aucun achat n'est bloqué, le bot suit ses règles habituelles. ({latest.error})
          </InfoBox>
        </div>
      )}
      {done ? (
        <Notes analysis={done} symbols={symbols} nameOf={nameOf} source={data!.source} />
      ) : data ? (
        <EmptyState icon={<Newspaper />} title={data.enabled ? 'Pas encore de notes' : "L'analyse des news n'est pas encore branchée"}>
          {data.enabled ? "La première analyse arrivera ce soir, après 22 h 30. D'ici là, le bot suit ses règles habituelles." : "Il manque la clé d'accès à l'IA sur le serveur. Le bot suit ses règles habituelles."}
        </EmptyState>
      ) : error ? (
        <p className="text-sm text-ink-3">Les notes ne sont pas disponibles pour le moment.</p>
      ) : (
        <Spinner />
      )}
    </Card>
  );
}

const frenchDay = (day: string) => day.split('-').reverse().join('.');

function Notes({ analysis, symbols, nameOf, source }: { analysis: NewsAnalysis; symbols: string[]; nameOf: (s: string) => string; source: string }) {
  const newsOf = (symbol: string | null) => analysis.news.filter((n) => n.symbol === symbol);
  return (
    <>
      <ul className="divide-y divide-line">
        {symbols.map((s) => (
          <NoteRow key={s} name={nameOf(s)} note={analysis.notes.find((n) => n.symbol === s)} news={newsOf(s)} />
        ))}
      </ul>
      <div className="mt-1 border-t border-line pt-3">
        <Articles label="Actualité générale lue pour toutes les valeurs" items={newsOf(null)} />
        <p className="mt-3 text-xs leading-relaxed text-ink-3">
          Analyse du {fmtDateTime(analysis.time)} · modèle {analysis.model}, hébergé en Suisse par Infomaniak · news : {source}. Le modèle peut se tromper ou mal
          comprendre une news.
        </p>
      </div>
    </>
  );
}

function NoteRow({ name, note, news }: { name: string; note?: NewsNote; news: NewsItem[] }) {
  const rating = note && RATING[note.rating];
  return (
    <li className="py-3.5 first:pt-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-semibold text-ink">{name}</span>
        {rating ? <Badge tone={rating.tone}>{rating.label}</Badge> : <Badge>Pas encore notée</Badge>}
      </div>
      {note && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-2">{note.reason}</p>}
      <Articles label={news.length === 1 ? '1 news lue' : `${news.length} news lues`} items={news} />
    </li>
  );
}

function Articles({ label, items }: { label: string; items: NewsItem[] }) {
  if (items.length === 0) return <p className="mt-1.5 text-xs text-ink-3">Aucune news propre à cette valeur ce jour-là.</p>;
  return (
    <details className="group mt-1.5">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-xs font-medium text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="mt-2 space-y-2">
        {items.map((n) => (
          <li key={`${n.time}${n.title}`} className="text-sm leading-snug">
            <a href={n.link} target="_blank" rel="noreferrer" lang="en" className="text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink">
              {n.title}
            </a>
            <span className="num ml-2 whitespace-nowrap text-xs text-ink-3">{fmtDateTime(n.time)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
