// L'accueil : combien vaut le compte, ce que le bot détient, et ce qu'il va acheter.

import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { profileOf } from '../../../shared/profile.ts';
import type { BotDetail, EquityPoint, Pick, Position } from '../../../shared/types.ts';
import { AccountChart, Spark } from '../components/charts.tsx';
import { ReportRow } from '../components/evening.tsx';
import { OrderRow } from '../components/orders.tsx';
import { ProfileRow } from '../components/profile.tsx';
import { Button, Choices, cx, Empty, ErrorNote, Facts, Percent, Section, Skeleton, StockLogo, useAction } from '../components/ui.tsx';
import { useAccount } from '../lib/account.tsx';
import { api, type EquityRange } from '../lib/api.ts';
import { ago, change, dateTime, dayName, nbsp, num, pct, swissDay, tone } from '../lib/format.ts';
import { useQuery, useNow } from '../lib/query.ts';

const RANGES: { id: EquityRange; label: string }[] = [
  { id: '1d', label: 'Jour' },
  { id: '1w', label: '7 jours' },
  { id: '1m', label: '30 jours' },
  { id: 'all', label: 'Tout' },
];
const SINCE: Record<EquityRange, string> = { '1d': "aujourd'hui", '1w': 'sur 7 jours', '1m': 'sur 30 jours', all: 'depuis le début' };

function Value({ detail }: { detail: BotDetail }) {
  const { bot, summary } = detail;
  const [range, setRange] = useState<EquityRange>('1d');
  const [hover, setHover] = useState<EquityPoint | null>(null);
  const onHover = useCallback((p: EquityPoint | null) => setHover(p), []);
  const { data } = useQuery(`equity:${bot.id}:${range}`, () => api.equity(bot.id, range), 60_000);
  // La courbe se termine toujours par la valeur affichée en grand.
  const points = data ?? [];
  const base = points[0]?.equity ?? bot.initialCapital;
  const shown = hover?.equity ?? summary.equity;
  const delta = shown - base;
  const trading = bot.strategy === 'momentum';
  return (
    <section aria-label="Valeur du compte">
      <p className="text-hero font-semibold leading-none tracking-[-0.04em] sm:text-hero-lg">
        {num(Math.floor(shown), 0)}
        <span className="text-ink-3">.{num(shown, 2).slice(-2)}</span>
        <span className="ml-2 text-lg font-medium tracking-normal text-ink-3">{bot.currency}</span>
      </p>
      <p className="num mt-3 text-body" aria-live="off">
        <span className={cx('font-medium', tone(delta))}>
          {change(delta)} ({pct((delta / base) * 100, 2)})
        </span>{' '}
        <span className="text-ink-3">{hover ? dateTime(hover.time) : SINCE[range]}</span>
      </p>
      <div className="mt-5">
        <AccountChart points={points} currency={bot.currency} intraday={range === '1d'} benchmarkName={range === '1d' ? null : trading ? 'S&P 500' : 'Sans rien faire'} onHover={onHover} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Choices value={range} options={RANGES} onChange={setRange} label="Période" />
        {range !== '1d' && (
          <p className="flex items-center gap-2 text-note text-ink-3">
            <span className="h-0.5 w-4 rounded bg-ink-3" aria-hidden />
            {trading ? 'Même argent placé sur le S&P 500' : 'Mêmes actions, sans le bot'}
          </p>
        )}
      </div>
    </section>
  );
}

/** Les jours passés dans une position : un trait par jour de bourse, dix au maximum. */
function Days({ held, max }: { held: number; max: number }) {
  return (
    <span className="flex items-center gap-2 text-note text-ink-3">
      <span className="flex gap-[3px]" aria-hidden>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className={cx('h-2.5 w-[3px] rounded-full', i <= held ? 'bg-ink-2' : 'bg-line-strong')} />
        ))}
      </span>
      Jour {Math.min(held + 1, max)} sur {max}
    </span>
  );
}

function PositionRow({ position: p, onOpen }: { position: Position; onOpen: () => void }) {
  const toStop = p.stopLossPrice && p.lastPrice ? (1 - p.stopLossPrice / p.lastPrice) * 100 : null;
  return (
    <li className="border-t border-line">
      <button type="button" onClick={onOpen} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface">
        <StockLogo symbol={p.symbol} name={p.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium">{p.name}</span>
          {p.maxDays ? <Days held={p.daysHeld} max={p.maxDays} /> : <span className="text-note text-ink-3">Depuis {p.daysHeld} jour{p.daysHeld > 1 ? 's' : ''} de bourse</span>}
        </span>
        <span className="hidden sm:block">
          <Spark values={p.spark} width={88} height={32} />
        </span>
        {toStop !== null && (
          <span className="hidden w-24 text-right text-note text-ink-3 md:block">
            <span className="num block text-body text-ink-2">{pct(-toStop)}</span>avant le stop
          </span>
        )}
        <span className="num w-24 shrink-0 text-right">
          <span className="block text-body font-medium">{num(p.marketValue)}</span>
          <Percent value={p.unrealizedPnlPct} className="text-note" />
        </span>
      </button>
    </li>
  );
}

const PICK_STATUS: Record<Pick['status'], string> = { pending: "à l'ouverture", bought: 'acheté', blocked: 'bloqué par les news', missed: 'pas acheté' };

function PlanSection({ detail, onOpen }: { detail: BotDetail; onOpen: (symbol: string) => void }) {
  const { plan, planDraft, bot } = detail;
  if (!plan || bot.strategy !== 'momentum') return null;
  const picks = plan.picks.filter((p) => p.status !== 'bought');
  const free = planDraft ? plan.free : Math.max(0, plan.slots - detail.positions.length);
  const day = dayName(plan.day);
  const today = plan.day === swissDay(Date.now());
  return (
    <Section title={`Achats prévus ${day}`} aside={free > 0 && `${free} place${free > 1 ? 's' : ''} libre${free > 1 ? 's' : ''}`}>
      {picks.length === 0 ? (
        <Empty>
          {plan.free === 0 && !plan.picks.length
            ? 'Toutes les places sont prises. Le bot attend de vendre avant de racheter.'
            : plan.picks.length > 0
              ? "Tout est acheté. Le prochain tri des actions se fait ce soir à 22\u00a0h\u00a010."
              : 'Aucune action ne remplit les conditions pour le moment.'}
        </Empty>
      ) : (
        <ul>
          {picks.map((p) => (
            <li key={p.symbol} className="border-t border-line">
              <button type="button" onClick={() => onOpen(p.symbol)} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface">
                <StockLogo symbol={p.symbol} name={p.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body font-medium">{p.name}</span>
                  <span className="block truncate text-note text-ink-3">
                    {p.sector}, n° {p.rank} du classement
                  </span>
                </span>
                <span className="num shrink-0 text-right">
                  <span className="block text-body font-medium">{pct(p.strength, 0)}</span>
                  <span className={cx('block text-note', p.status === 'blocked' ? 'text-warn' : 'text-ink-3')}>{PICK_STATUS[p.status]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {(!plan.marketOk || (planDraft && picks.length > 0)) && (
        <p className="border-t border-line pt-3 text-note leading-relaxed text-ink-3">
          {!plan.marketOk && nbsp(`Le S&P 500 est sous sa moyenne de 100 jours : le bot se limite à ${plan.slots} position${plan.slots > 1 ? 's' : ''} et garde le reste en liquidités. `)}
          {planDraft && !today && picks.length > 0 && "Les news de ce soir peuvent encore bloquer un achat."}
        </p>
      )}
    </Section>
  );
}

/** L'état du bot, seulement quand il y a quelque chose à savoir ou à faire. */
function Notice({ detail }: { detail: BotDetail }) {
  const { update } = useAccount();
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const { bot, protection } = detail;
  if (bot.strategy === 'momentum' && !profileOf(bot))
    return (
      <div className="mb-8 rounded-2xl bg-surface p-5 sm:flex sm:items-center sm:justify-between sm:gap-8">
        <div>
          <p className="text-title font-semibold tracking-tight">{nbsp("Il manque votre profil")}</p>
          <p className="mt-1 text-body leading-relaxed text-ink-2">{nbsp("Le bot n'achète plus rien tant que le formulaire n'est pas rempli. C'est lui qui fixe le risque.")}</p>
        </div>
        <Button kind="primary" className="mt-4 w-full sm:mt-0 sm:w-auto" onClick={() => navigate(`/formulaire?compte=${bot.id}`)}>
          Remplir le formulaire
        </Button>
      </div>
    );
  if (bot.status === 'running' && !protection) return null;
  const text = protection
    ? `Limite de perte atteinte le ${dateTime(protection.since)} : le compte a perdu plus de ${num(bot.maxLossPct, 0)} %, le bot a tout vendu.`
    : 'Le bot est en pause : il suit les cours, mais ne passe aucun ordre.';
  return (
    <div className="mb-8 rounded-2xl bg-surface p-4 sm:flex sm:items-center sm:justify-between sm:gap-6">
      <p className="text-body leading-relaxed text-ink-2">{nbsp(text)}</p>
      <Button kind="primary" className="mt-3 w-full sm:mt-0 sm:w-auto sm:shrink-0" busy={busy} onClick={() => run(async () => update(await api.updateBot(bot.id, { status: 'running' })))}>
        Relancer le bot
      </Button>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

export function PortfolioPage({ onOpenStock, onShowOrders }: { onOpenStock: (symbol: string) => void; onShowOrders: () => void }) {
  const { detail, error } = useAccount();
  const now = useNow();
  const id = detail?.bot.id ?? null;
  const trades = useQuery(id === null ? null : `trades:${id}`, () => api.trades(id!), 60_000);
  if (!detail) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={6} className="pt-40" />;
  const { bot, summary, positions } = detail;
  const trading = bot.strategy === 'momentum';
  const profile = profileOf(bot);
  const sorted = [...positions].sort((a, b) => b.unrealizedPnlPct - a.unrealizedPnlPct);
  return (
    <>
      <Notice detail={detail} />
      <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-10">
          <Value key={bot.id} detail={detail} />
          <Section title="Positions" aside={positions.length > 0 && `${positions.length} action${positions.length > 1 ? 's' : ''}`}>
            {sorted.length === 0 ? (
              <Empty>{trading ? (profile ? "Rien en portefeuille. Le bot achète dès qu'une bourse ouvre, s'il a des achats prévus." : 'Rien en portefeuille. Le bot attend votre profil.') : 'Tout est vendu.'}</Empty>
            ) : (
              <ul>
                {sorted.map((p) => (
                  <PositionRow key={p.symbol} position={p} onOpen={() => onOpenStock(p.symbol)} />
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="space-y-10">
          {trading && (
            <div>
              {profile && <ProfileRow profile={profile} />}
              <ReportRow id={bot.id} />
            </div>
          )}
          <Facts
            items={[
              { label: 'Depuis le début', value: <Percent value={summary.pnlPct} digits={2} />, hint: `${change(summary.pnl)} ${bot.currency}` },
              { label: trading ? 'S&P\u00a0500' : 'Sans le bot', value: <Percent value={summary.benchmarkPnlPct} digits={2} />, hint: 'sur la même durée' },
              { label: 'Liquidités', value: num(summary.cash), hint: `${num((summary.cash / summary.equity) * 100, 0)}\u00a0% du compte` },
              { label: 'Frais payés', value: num(summary.feesPaid), hint: `en ${summary.tradesCount} ordre${summary.tradesCount > 1 ? 's' : ''}` },
            ]}
          />
          <PlanSection detail={detail} onOpen={onOpenStock} />
          <Section
            title="Derniers ordres"
            aside={
              (trades.data?.length ?? 0) > 4 && (
                <button type="button" onClick={onShowOrders} className="-my-2 py-2 font-medium text-ink-2 transition-colors hover:text-ink">
                  Tout voir
                </button>
              )
            }
          >
            {!trades.data ? (
              <Skeleton rows={3} />
            ) : trades.data.length === 0 ? (
              <Empty>Aucun ordre pour le moment.</Empty>
            ) : (
              <ul>
                {trades.data.slice(0, 4).map((t) => (
                  <OrderRow key={t.id} trade={t} currency={bot.currency} onOpenStock={onOpenStock} />
                ))}
              </ul>
            )}
          </Section>
          <p className="text-note leading-relaxed text-ink-3">
            Argent fictif, cours réels (Yahoo Finance, parfois 15 minutes de retard). {bot.lastError ? `Dernier problème : ${bot.lastError}.` : `Vérifié ${ago(bot.lastTickAt, now)}.`}
          </p>
        </div>
      </div>
    </>
  );
}
