import { BookOpen, ChartCandlestick, ChevronsUpDown, List, UserRound, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router';
import { AccountsSheet, PasswordGate } from './components/accounts.tsx';
import { StockSheet } from './components/StockSheet.tsx';
import { cx } from './components/ui.tsx';
import { AccountProvider, useAccount } from './lib/account.tsx';
import { FormPage } from './pages/FormPage.tsx';
import { JournalPage } from './pages/JournalPage.tsx';
import { MarketPage } from './pages/MarketPage.tsx';
import { MethodPage } from './pages/MethodPage.tsx';
import { PortfolioPage } from './pages/PortfolioPage.tsx';
import { ProfilePage, StartForm } from './pages/ProfilePage.tsx';

const TABS = [
  { to: '/', label: 'Portefeuille', icon: Wallet },
  { to: '/profil', label: 'Profil', icon: UserRound },
  { to: '/marche', label: 'Marché', icon: ChartCandlestick },
  { to: '/journal', label: 'Journal', icon: List },
  { to: '/methode', label: 'Méthode', icon: BookOpen },
];

/** L'état du bot en un point : vert s'il travaille, jaune s'il est en pause. */
function AccountButton({ onClick }: { onClick: () => void }) {
  const { detail } = useAccount();
  if (!detail) return null;
  const { bot } = detail;
  return (
    <button type="button" onClick={onClick} className="-mr-2 flex h-11 min-w-0 items-center gap-2 rounded-full px-3 text-body font-medium transition-colors hover:bg-surface">
      <span className={cx('size-2 shrink-0 rounded-full', bot.status === 'running' ? 'bg-up' : 'bg-warn')}>
        <span className="sr-only">{bot.status === 'running' ? 'Bot en marche' : 'Bot en pause'}</span>
      </span>
      <span className="truncate">{bot.name}</span>
      <ChevronsUpDown className="size-4 shrink-0 text-ink-3" aria-hidden />
    </button>
  );
}

function Shell() {
  const { accounts } = useAccount();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [accountsOpen, setAccountsOpen] = useState(false);
  const symbol = params.get('action');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // La fiche d'une action a sa propre adresse : le bouton « retour » du téléphone la ferme.
  const openStock = useCallback((s: string) => setParams({ action: s }, { state: { opened: true }, preventScrollReset: true }), [setParams]);
  const { state } = useLocation();
  const closeStock = () => (state?.opened ? navigate(-1) : setParams({}, { replace: true }));

  const empty = accounts?.length === 0;
  return (
    <div className="mx-auto min-h-dvh max-w-[1120px] px-5 sm:px-8">
      <header className="sticky top-0 z-30 -mx-5 bg-page px-5 pt-[env(safe-area-inset-top)] sm:-mx-8 sm:px-8">
        <div className="flex h-16 items-center gap-8">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 rounded-lg text-title font-semibold tracking-tight">
            <img src="/icon.svg" alt="" width={28} height={28} className="rounded-[8px]" />
            TradeBot
          </Link>
          <nav aria-label="Menu principal" className="hidden gap-1 md:flex">
            {TABS.map((t) => (
              <NavLink key={t.to} to={t.to} end className={({ isActive }) => cx('flex h-10 items-center rounded-full px-3.5 text-body font-medium transition-colors', isActive ? 'text-ink' : 'text-ink-3 hover:text-ink')}>
                {t.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto min-w-0">
            <AccountButton onClick={() => setAccountsOpen(true)} />
          </div>
        </div>
      </header>

      <main className="pt-6 pb-[calc(7rem+env(safe-area-inset-bottom))] md:pt-10 md:pb-20">
        <Routes>
          <Route path="/" element={empty ? <StartForm /> : <PortfolioPage onOpenStock={openStock} onShowOrders={() => navigate('/journal')} />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/marche" element={<MarketPage onOpenStock={openStock} />} />
          <Route path="/journal" element={<JournalPage onOpenStock={openStock} />} />
          <Route path="/methode" element={<MethodPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <nav aria-label="Menu principal" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-page pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {TABS.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} end className={({ isActive }) => cx('flex h-[60px] flex-col items-center justify-center gap-1 text-tiny font-medium transition-colors', isActive ? 'text-ink' : 'text-ink-3')}>
                <Icon className="size-[22px]" strokeWidth={1.8} aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {symbol && <StockSheet key={symbol} symbol={symbol} onClose={closeStock} />}
      {accountsOpen && <AccountsSheet onClose={() => setAccountsOpen(false)} />}
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AccountProvider>
        <Routes>
          <Route path="/formulaire" element={<FormPage />} />
          <Route path="*" element={<Shell />} />
        </Routes>
        <PasswordGate />
      </AccountProvider>
    </BrowserRouter>
  );
}
