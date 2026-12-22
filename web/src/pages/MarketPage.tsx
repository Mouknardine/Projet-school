// Le marché : toutes les actions que le bot peut acheter, dans l'ordre où il les classe.

import { ChevronDown, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { MarketOverview, MarketRow, MarketState } from '../../../shared/types.ts';
import { isCalmEnough, RULE, ruleOf } from '../../../server/trading/rule.ts';
import { profileOf } from '../../../shared/profile.ts';
import { MARKET_LABELS, stockOf, UNIVERSE } from '../../../shared/universe.ts';
import { Spark } from '../components/charts.tsx';
import { Choices, cx, Empty, ErrorNote, PageTitle, Percent, Skeleton, StockLogo } from '../components/ui.tsx';
import { useAccount } from '../lib/account.tsx';
import { api } from '../lib/api.ts';
import { dayName, nbsp, num, pct, price } from '../lib/format.ts';
import { useQuery } from '../lib/query.ts';

type Filter = 'rising' | 'all' | 'US' | 'CH' | 'EU';

const SECTORS = [...new Set(UNIVERSE.map((s) => s.sector))].sort((a, b) => a.localeCompare(b, 'fr'));
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const NAMES = new Map(UNIVERSE.map((s) => [s.symbol, plain(`${s.name} ${s.symbol}`)]));

/** Le feu du marché : le S&P 500 par rapport à sa moyenne de 100 jours. */
function Light({ market, scanDay }: { market: MarketState; scanDay: string }) {
  const gap = (market.price / market.average - 1) * 100;
  // La moyenne est au milieu ; l'échelle va de −10 % à +10 %.
  const at = Math.min(100, Math.max(0, 50 + gap * 5));
  return (
    <section className="mb-8 sm:flex sm:items-center sm:gap-10" aria-label="État du marché">
      <div className="sm:max-w-md sm:flex-1">
        <p className="flex items-center gap-2.5 text-title font-semibold tracking-tight">
          <span className={cx('size-2.5 rounded-full', market.ok ? 'bg-up' : 'bg-warn')} aria-hidden />
          {market.ok ? 'Le marché monte' : 'Le marché est faible'}
          <span className="ml-auto text-note font-normal tracking-normal text-ink-3 sm:ml-0">à la clôture {dayName(scanDay) === 'hier' ? "d'hier" : `du ${scanDay.slice(8)}.${scanDay.slice(5, 7)}`}</span>
        </p>
        <p className="mt-1 text-body leading-relaxed text-ink-3">
          {nbsp(
            market.ok
              ? `Le S&P 500 est au-dessus de sa moyenne de ${RULE.marketDays} jours : le bot peut remplir toutes ses places.`
              : `Le S&P 500 est sous sa moyenne de ${RULE.marketDays} jours : le bot n'utilise qu'environ la moitié de ses places et garde le reste en liquidités.`,
          )}
        </p>
      </div>
      <div className="mt-5 sm:mt-0 sm:flex-1">
        <div className="relative h-1.5 rounded-full bg-raised">
          <span className="absolute inset-y-[-5px] left-1/2 w-0.5 -translate-x-1/2 rounded bg-ink-3" />
          <span className={cx('absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-4 ring-page', market.ok ? 'bg-up' : 'bg-warn')} style={{ left: `${at}%` }} />
        </div>
        <p className="num mt-3 flex justify-between text-note text-ink-3">
          <span>
            S&P 500 à {num(market.price, 0)}, soit <span className="text-ink">{pct(gap)}</span>
          </span>
          <span>
            Moyenne {num(market.average, 0)}
          </span>
        </p>
      </div>
    </section>
  );
}

function StockRow({ row, maxSwing, onOpen }: { row: MarketRow; maxSwing: number; onOpen: () => void }) {
  const stock = stockOf(row.symbol)!;
  // Une action en hausse que le bot laisse de côté : la raison remplace le secteur.
  const skipped = row.rank === null ? null : row.rating === 'negative' ? 'Achat bloqué par les news' : row.swing !== null && !isCalmEnough({ maxSwing }, row.swing) ? 'Trop agitée' : null;
  return (
    <li className="border-t border-line [contain-intrinsic-size:auto_69px] [content-visibility:auto]">
      <button type="button" onClick={onOpen} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface">
        <span className="num w-5 shrink-0 text-note text-ink-3 md:w-7">{row.rank ?? ''}</span>
        <StockLogo symbol={row.symbol} name={stock.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium">{stock.name}</span>
          <span className="block truncate text-note text-ink-3">
            {skipped ? <span className="text-warn">{skipped}</span> : stock.sector}
          </span>
        </span>
        <span className="hidden w-32 truncate text-note text-ink-3 lg:block">{MARKET_LABELS[stock.market]}</span>
        <Spark values={row.spark} width={56} height={28} />
        <span className="num hidden w-24 text-right md:block">
          <Percent value={row.strength} digits={0} className="text-body" />
        </span>
        <span className="num w-[84px] shrink-0 text-right">
          <span className="block text-body font-medium">{row.price === null ? '–' : price(row.price)}</span>
          <Percent value={row.dayChangePct} digits={2} className="text-note" />
        </span>
      </button>
    </li>
  );
}

const PAGE = 60;

function List({ data, maxSwing, onOpen }: { data: MarketOverview; maxSwing: number; onOpen: (symbol: string) => void }) {
  const [filter, setFilter] = useState<Filter>('rising');
  const [sector, setSector] = useState('');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const search = useDeferredValue(plain(query.trim()));
  const rising = data.rows.filter((r) => r.rank !== null).length;

  const rows = useMemo(() => {
    const list = data.rows.filter((r) => {
      const stock = stockOf(r.symbol);
      if (!stock) return false;
      if (search) return NAMES.get(r.symbol)!.includes(search);
      if (sector && stock.sector !== sector) return false;
      return filter === 'all' || (filter === 'rising' ? r.rank !== null : stock.market === filter);
    });
    return list.sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6) || (b.strength ?? -1e6) - (a.strength ?? -1e6));
  }, [data.rows, filter, sector, search]);

  // La suite de la liste s'affiche en arrivant en bas.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => setShown(PAGE), [filter, sector, search]);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => e.isIntersecting && setShown((n) => n + PAGE), { rootMargin: '600px' });
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 md:grid-cols-[18rem_minmax(0,1fr)_auto] md:gap-3">
        <label className="relative block">
          <span className="sr-only">Chercher une action</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
          <input
            id="recherche"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher"
            autoComplete="off"
            className="h-12 w-full rounded-full bg-surface pl-11 pr-4 text-base placeholder:text-ink-3"
          />
        </label>
        <label className="relative md:order-last">
          <span className="sr-only">Secteur</span>
          <select
            id="secteur"
            value={sector}
            onChange={(e) => setSector(e.target.value)}
            className={cx('h-12 w-36 appearance-none truncate rounded-full bg-surface pl-4 pr-9 text-base md:w-44', sector ? 'text-ink' : 'text-ink-3')}
          >
            <option value="">Secteurs</option>
            {SECTORS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
        </label>
        <Choices
          className="col-span-2 min-w-0 md:col-span-1"
          label="Filtrer les actions"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'rising', label: `En hausse (${rising})` },
            { id: 'all', label: `Toutes (${data.rows.length})` },
            { id: 'US', label: 'États-Unis' },
            { id: 'CH', label: 'Suisse' },
            { id: 'EU', label: 'Europe' },
          ]}
        />
      </div>
      <div className="hidden items-center gap-3 pb-2 text-note text-ink-3 md:flex" aria-hidden>
        <span className="w-7">N°</span>
        <span className="flex-1">Action</span>
        <span className="hidden w-32 lg:block">Bourse</span>
        <span className="w-14">1 mois</span>
        <span className="w-24 text-right">6 mois</span>
        <span className="w-[84px] text-right">Cours, jour</span>
      </div>
      {rows.length === 0 ? (
        <Empty>{search ? `Aucune action ne correspond à « ${query.trim()} ». Le bot suit ${UNIVERSE.length} grandes actions des États-Unis, de Suisse et de la zone euro.` : 'Aucune action ne remplit les conditions.'}</Empty>
      ) : (
        <ul>
          {rows.slice(0, shown).map((r) => (
            <StockRow key={r.symbol} row={r} maxSwing={maxSwing} onOpen={() => onOpen(r.symbol)} />
          ))}
        </ul>
      )}
      <div ref={end} />
    </>
  );
}

export function MarketPage({ onOpenStock }: { onOpenStock: (symbol: string) => void }) {
  const { data, error } = useQuery('market', api.market, 60_000);
  const { detail } = useAccount();
  const maxSwing = detail && profileOf(detail.bot) ? ruleOf(detail.bot).maxSwing : 0;
  return (
    <>
      <PageTitle>Marché</PageTitle>
      {error && !data && <ErrorNote>{error}</ErrorNote>}
      {data?.market && data.scanDay && <Light market={data.market} scanDay={data.scanDay} />}
      {data ? <List data={data} maxSwing={maxSwing} onOpen={onOpenStock} /> : !error && <Skeleton rows={9} />}
    </>
  );
}
