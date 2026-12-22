// Un ordre du bot : résumé sur une ligne, puis la raison et le détail des frais.

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { Trade, TradeTrigger } from '../../../shared/types.ts';
import { change, dateTime, dayMonth, nbsp, num, price } from '../lib/format.ts';
import { cx, Percent, StockLogo } from './ui.tsx';

const SOLD: Record<TradeTrigger, string> = {
  signal: 'Vendu',
  time: 'Vendu au jour 10',
  stop_loss: 'Vendu au stop',
  take_profit: "Vendu à l'objectif",
  protection: 'Vendu, limite de perte',
  manual: 'Vendu à la main',
};

export function OrderRow({ trade: t, currency, onOpenStock }: { trade: Trade; currency: string; onOpenStock: (symbol: string) => void }) {
  const [open, setOpen] = useState(false);
  const buy = t.side === 'BUY';
  return (
    <li className="border-t border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-3 flex w-[calc(100%+1.5rem)] items-center gap-3 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-surface">
        <StockLogo symbol={t.symbol} name={t.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium">{t.name}</span>
          <span className="block truncate text-note text-ink-3">
            {buy ? 'Acheté' : SOLD[t.trigger]}, {dayMonth(t.time)}
          </span>
        </span>
        <span className="num shrink-0 text-right">
          <span className="block text-body font-medium">{buy ? num(-t.amount) : change(t.amount)}</span>
          {buy ? <span className="block text-note text-ink-3">à {price(t.price)} {t.currency}</span> : <Percent value={t.pnlPct} className="text-note" />}
        </span>
        <ChevronDown aria-hidden className={cx('size-4 shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-3 pb-5 text-body leading-relaxed text-ink-2 sm:pl-[52px]">
          <p>
            {nbsp(t.reason)} <span className="whitespace-nowrap text-ink-3">{dateTime(t.time)}</span>
          </p>
          <dl className="num grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-sm">
            <dt className="text-ink-3">
              {num(t.qty, t.qty % 1 ? 4 : 0)} × {price(t.price)} {t.currency}
              {t.currency !== currency && ` à ${num(t.fxRate, 4)}`}
            </dt>
            <dd className="text-right">{num(t.qty * t.price * t.fxRate)}</dd>
            {(t.costs ?? []).map((c) => (
              <div key={c.label} className="contents">
                <dt className="text-ink-3">{c.label}</dt>
                <dd className="text-right">{num(c.amount)}</dd>
              </div>
            ))}
            {t.pnl !== null && (
              <>
                <dt className="text-ink-3">Résultat, frais compris</dt>
                <dd className="text-right font-medium text-ink">
                  {change(t.pnl)} {currency}
                </dd>
              </>
            )}
          </dl>
          <button type="button" onClick={() => onOpenStock(t.symbol)} className="-my-2 py-2 text-sm font-medium text-ink underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink">
            Voir l'action
          </button>
        </div>
      )}
    </li>
  );
}
