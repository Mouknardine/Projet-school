// La fiche d'une action : son graphique, ce que le bot en pense, et la position s'il y en a une.

import { ArrowDown, ArrowUp, Check, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isCalmEnough, ruleOf } from '../../../server/trading/rule.ts';
import { profileOf } from '../../../shared/profile.ts';
import type { ChartRange, NewsRating, Position } from '../../../shared/types.ts';
import { MARKET_LABELS, stockOf } from '../../../shared/universe.ts';
import { useAccount } from '../lib/account.tsx';
import { api } from '../lib/api.ts';
import { change, dateTime, dayName, nbsp, num, pct, price } from '../lib/format.ts';
import { useQuery } from '../lib/query.ts';
import { StockChart } from './StockChart.tsx';
import { Button, Choices, cx, ErrorNote, Facts, Percent, Sheet, StockLogo, useAction } from './ui.tsx';

const RANGES: { id: ChartRange; label: string }[] = [
  { id: '1d', label: 'Jour' },
  { id: '5d', label: '5 jours' },
  { id: '1mo', label: '1 mois' },
  { id: '6mo', label: '6 mois' },
  { id: '1y', label: '1 an' },
];

const RATINGS: Record<NewsRating, { label: string; dot: string }> = {
  positive: { label: 'Positive', dot: 'bg-up' },
  neutral: { label: 'Neutre', dot: 'bg-ink-3' },
  negative: { label: 'Négative', dot: 'bg-down' },
};

export function RatingLabel({ rating }: { rating: NewsRating }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium">
      <span className={cx('size-2 rounded-full', RATINGS[rating].dot)} aria-hidden />
      {RATINGS[rating].label}
    </span>
  );
}

function Condition({ ok, label, value }: { ok: boolean; label: string; value: string }) {
  const Icon = ok ? Check : X;
  return (
    <li className="flex items-center gap-3 border-t border-line py-3 text-body">
      <span className={cx('grid size-6 shrink-0 place-items-center rounded-full', ok ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>
        <Icon className="size-3.5" strokeWidth={3} aria-label={ok ? 'Oui' : 'Non'} />
      </span>
      <span className="flex-1">{label}</span>
      <span className="num text-ink-3">{value}</span>
    </li>
  );
}

function PositionFacts({ position, currency }: { position: Position; currency: string }) {
  return (
    <Facts
      className="mt-6"
      items={[
        { label: 'Votre position', value: `${num(position.marketValue)} ${currency}`, hint: `${num(position.qty, position.qty % 1 ? 4 : 0)} actions` },
        {
          label: 'Résultat, frais compris',
          value: <Percent value={position.unrealizedPnlPct} />,
          hint: `${change(position.unrealizedPnl)} ${currency}`,
        },
        { label: "Prix d'achat", value: `${price(position.entryPrice)} ${position.currency}`, hint: dateTime(position.openedAt) },
        position.stopLossPrice
          ? { label: 'Stop', value: `${price(position.stopLossPrice)} ${position.currency}`, hint: 'Vente automatique' }
          : { label: 'Stop', value: 'Aucun', hint: 'Ancien placement' },
      ]}
    />
  );
}

export function StockSheet({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const [range, setRange] = useState<ChartRange>('6mo');
  const [confirm, setConfirm] = useState(false);
  const { detail: account, update } = useAccount();
  const { data, error } = useQuery(`stock:${symbol}:${range}`, () => api.stock(symbol, range), 60_000);
  const accountId = account?.bot.id ?? null;
  const allTrades = useQuery(accountId === null ? null : `trades:${accountId}`, () => api.trades(accountId!));
  const trades = useMemo(() => (allTrades.data ?? []).filter((t) => t.symbol === symbol), [allTrades.data, symbol]);
  const { busy, error: failure, run } = useAction();

  const position = account?.positions.find((p) => p.symbol === symbol) ?? null;
  const stock = stockOf(symbol);
  const name = stock?.name ?? data?.quote.name ?? symbol;
  const quote = data?.quote;
  const day = quote?.previousClose ? (quote.price / quote.previousClose - 1) * 100 : null;
  const scan = data?.scan;
  const maxSwing = account && profileOf(account.bot) ? ruleOf(account.bot).maxSwing : 0;
  const tooWild = !!scan?.swing && !isCalmEnough({ maxSwing }, scan.swing);
  const lastBuy = trades.find((t) => t.side === 'BUY');

  const sell = () =>
    run(async () => {
      if (!accountId) return;
      update(await api.closePosition(accountId, symbol));
      setConfirm(false);
      allTrades.reload();
    });

  return (
    <Sheet
      onClose={onClose}
      title={
        <span className="flex items-center gap-3">
          <StockLogo symbol={symbol} name={name} />
          <span className="min-w-0">
            <span className="block truncate leading-tight">{name}</span>
            <span className="block truncate text-note font-normal text-ink-3">{stock ? `${stock.sector} · ${MARKET_LABELS[stock.market]}` : symbol}</span>
          </span>
        </span>
      }
      footer={
        position &&
        (confirm ? (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setConfirm(false)}>
              Garder
            </Button>
            <Button kind="danger" className="flex-1" onClick={sell} busy={busy}>
              {busy ? 'Vente en cours' : 'Confirmer la vente'}
            </Button>
          </div>
        ) : (
          <Button className="w-full" onClick={() => setConfirm(true)}>
            Vendre maintenant
          </Button>
        ))
      }
    >
      <div className="flex items-baseline gap-3 pt-2">
        <span className="text-price font-semibold leading-none tracking-[-0.03em]">
          {quote ? price(quote.price) : '–'} <span className="text-base font-medium tracking-normal text-ink-3">{quote?.currency}</span>
        </span>
        <Percent value={day} digits={2} className="text-body font-medium" />
      </div>
      <p className="mt-1.5 text-note text-ink-3">{quote ? `${quote.marketOpen ? 'Bourse ouverte' : 'Bourse fermée'}, cours du ${dateTime(quote.priceTime)}` : 'Chargement du cours'}</p>

      <div className="mt-4 min-h-[260px]">{data && <StockChart detail={data} entryPrice={position?.entryPrice ?? null} stopPrice={position?.stopLossPrice ?? null} trades={trades} />}</div>
      <Choices className="mt-2" value={range} options={RANGES} onChange={setRange} label="Période du graphique" />
      {(data?.trend || trades.length > 0) && (
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-note text-ink-3">
          {data?.trend && (
            <span className="flex items-center gap-2">
              <span className="h-0.5 w-4 rounded bg-ink-2" aria-hidden /> Moyenne de 50 jours
            </span>
          )}
          {trades.some((t) => t.side === 'BUY') && (
            <span className="flex items-center gap-1.5">
              <ArrowUp className="size-3.5 text-ink" strokeWidth={3} aria-hidden /> Achat du bot
            </span>
          )}
          {trades.some((t) => t.side === 'SELL') && (
            <span className="flex items-center gap-1.5">
              <ArrowDown className="size-3.5 text-ink" strokeWidth={3} aria-hidden /> Vente du bot
            </span>
          )}
        </p>
      )}
      {(error || failure) && (
        <div className="mt-4">
          <ErrorNote>{failure ?? error}</ErrorNote>
        </div>
      )}

      {position && <PositionFacts position={position} currency={account!.bot.currency} />}
      {position && lastBuy && (
        <div className="border-t border-line py-3">
          <h3 className="text-note text-ink-3">Pourquoi le bot l'a achetée</h3>
          <p className="mt-1 text-body leading-relaxed text-ink-2">{nbsp(lastBuy.reason)}</p>
        </div>
      )}

      {scan && (
        <section className="mt-6">
          <h3 className="mb-2 flex items-baseline justify-between text-title font-semibold tracking-tight">
            {scan.rank && !tooWild ? `N° ${scan.rank} du classement` : "Pas d'achat possible"}
            <span className="text-note font-normal text-ink-3">clôture {dayName(scan.day) === 'hier' ? "d'hier" : `du ${scan.day.slice(8)}.${scan.day.slice(5, 7)}`}</span>
          </h3>
          <ul>
            <Condition ok={scan.strength > 0} label="Monte depuis 6 mois" value={pct(scan.strength)} />
            <Condition ok={scan.price > scan.trend} label="Dépasse sa moyenne de 50 jours" value={price(scan.trend)} />
            <Condition ok={scan.price > scan.short} label="Dépasse sa moyenne de 10 jours" value={price(scan.short)} />
            {maxSwing > 0 && !!scan.swing && <Condition ok={!tooWild} label="Assez calme pour votre profil" value={`${num(scan.swing, 1)}\u00a0% par jour`} />}
          </ul>
        </section>
      )}

      {data?.note && (
        <section className="mt-6">
          <h3 className="mb-2 flex items-center justify-between text-title font-semibold tracking-tight">
            Les news selon l'IA
            <RatingLabel rating={data.note.rating} />
          </h3>
          <p className="border-t border-line pt-3 text-body leading-relaxed text-ink-2">{nbsp(data.note.reason)}</p>
          <p className="mt-2 text-note text-ink-3">
            {data.note.newsCount} article{data.note.newsCount > 1 ? 's' : ''} lu{data.note.newsCount > 1 ? 's' : ''}, soir du {data.note.day.slice(8)}.{data.note.day.slice(5, 7)}
          </p>
        </section>
      )}
    </Sheet>
  );
}
