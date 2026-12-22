// Les petites pièces communes à toutes les pages.

import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { stockOf } from '../../../shared/universe.ts';
import { pct, tone } from '../lib/format.ts';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

// ---------------------------------------------------------------------------
// Structure
// ---------------------------------------------------------------------------

export function Section({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-1 flex min-h-8 items-center justify-between gap-4">
        <h2 className="text-title font-semibold tracking-tight">{title}</h2>
        {aside && <div className="text-sm text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function PageTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <h1 className="text-heading font-semibold leading-tight tracking-[-0.02em]">{children}</h1>
      {aside}
    </div>
  );
}

/** Une phrase à la place d'une liste vide. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="border-t border-line py-6 text-body leading-relaxed text-ink-3">{children}</p>;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-down/10 px-4 py-3 text-sm text-down">
      {children}
    </p>
  );
}

export function Skeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={className} aria-busy="true" aria-label="Chargement">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-t border-line py-3.5">
          <div className="skeleton size-10 rounded-[11px]" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3.5 w-32 rounded" />
            <div className="skeleton h-3 w-20 rounded" />
          </div>
          <div className="skeleton h-4 w-16 rounded" />
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const BUTTONS = {
  primary: 'bg-ink text-page hover:bg-white',
  quiet: 'bg-raised text-ink hover:bg-line-strong',
  danger: 'bg-down/12 text-down hover:bg-down/20',
};

export function Button({ kind = 'quiet', className, busy, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof BUTTONS; busy?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      className={cx(
        'inline-flex h-12 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-body font-medium transition-[background-color,transform,opacity] duration-150 active:scale-[0.98] disabled:opacity-50',
        BUTTONS[kind],
        className,
      )}
    />
  );
}

/** Un petit groupe de choix : périodes d'un graphique, filtres, onglets d'une page. */
export function Choices<T extends string>({ value, options, onChange, label, className }: { value: T; options: { id: T; label: string }[]; onChange: (id: T) => void; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cx('scroll-x -mx-1 flex gap-1 px-1', className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          onClick={() => onChange(o.id)}
          className={cx(
            'h-9 shrink-0 rounded-full px-3.5 text-sm font-medium transition-colors duration-150 pointer-coarse:h-10',
            o.id === value ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Lance une action du serveur et garde son état : en cours, puis l'erreur éventuelle. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

// ---------------------------------------------------------------------------
// Fenêtre
// ---------------------------------------------------------------------------

export function Sheet({ title: heading, onClose, children, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // Le titre reçoit le focus : il est annoncé, et aucun bouton n'est entouré à l'ouverture.
    (dialog.querySelector<HTMLElement>('[data-focus]') ?? title.current!).focus();
    // La page derrière ne défile plus, et ne bouge pas quand sa barre de défilement disparaît.
    const { style } = document.body;
    const { overflow, paddingRight } = style;
    style.paddingRight = `${window.innerWidth - document.documentElement.clientWidth}px`;
    style.overflow = 'hidden';
    return () => {
      Object.assign(style, { overflow, paddingRight });
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="sheet fixed inset-x-0 bottom-0 top-auto m-0 h-auto max-h-[92dvh]! w-full flex-col rounded-t-3xl bg-surface p-0 open:flex sm:inset-y-0 sm:left-auto sm:right-0 sm:h-dvh sm:max-h-none! sm:w-[480px] sm:rounded-none sm:border-l sm:border-line"
    >
      <header className="flex shrink-0 items-center justify-between gap-4 px-5 pt-5 pb-3 sm:pt-[max(1.25rem,env(safe-area-inset-top))]">
        <h2 ref={title} tabIndex={-1} id={id} className="min-w-0 text-lg font-semibold tracking-tight">
          {heading}
        </h2>
        <button type="button" onClick={onClose} aria-label="Fermer" className="-mr-1 grid size-11 shrink-0 place-items-center rounded-full bg-raised text-ink-2 transition-colors hover:text-ink">
          <X className="size-5" aria-hidden />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
      {footer && <footer className="shrink-0 border-t border-line px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</footer>}
    </dialog>
  );
}

// ---------------------------------------------------------------------------
// Actions de bourse
// ---------------------------------------------------------------------------

/** Le logo de l'entreprise, ou ses initiales s'il n'existe pas. */
export function StockLogo({ symbol, name, size = 40 }: { symbol: string; name?: string; size?: number }) {
  const [missing, setMissing] = useState(false);
  const label = name ?? stockOf(symbol)?.name ?? symbol;
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-[28%] bg-raised text-ink-2 after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-white/10 after:ring-inset"
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {missing ? (
        <span aria-hidden className="font-semibold">
          {label.slice(0, 2)}
        </span>
      ) : (
        <img src={`/logos/${symbol}.webp`} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setMissing(true)} />
      )}
    </span>
  );
}

export function Percent({ value, digits = 1, className }: { value: number | null | undefined; digits?: number; className?: string }) {
  if (value === null || value === undefined) return <span className={cx('text-ink-3', className)}>–</span>;
  return <span className={cx('num', tone(value, digits), className)}>{pct(value, digits)}</span>;
}

/** Une donnée avec son nom, dans une grille séparée par des traits fins. */
export function Facts({ items, className }: { items: { label: string; value: ReactNode; hint?: string }[]; className?: string }) {
  return (
    <dl className={cx('grid grid-cols-2 gap-x-6', className)}>
      {items.map((i) => (
        <div key={i.label} className="border-t border-line py-3">
          <dt className="text-note text-ink-3">{i.label}</dt>
          <dd className="num mt-0.5 text-title font-medium tracking-tight">{i.value}</dd>
          {i.hint && <dd className="mt-0.5 text-note leading-snug text-ink-3">{i.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
