import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { usePendingCount } from '../db/hooks';
import { syncNow } from '../sync/sync';
import { useOnline, useSyncState } from '../sync/useSync';
import { BillIcon, CalcIcon, cx, GearIcon, GridIcon, HomeIcon, ListIcon, MoreIcon, SyncIcon, TagIcon, TrendIcon } from './ui';

const NAV = [
  { to: '/', label: 'Painel', short: 'Painel', Icon: HomeIcon, end: true, mobile: true },
  { to: '/lancamentos', label: 'Lançamentos', short: 'Lançamentos', Icon: ListIcon, mobile: true },
  { to: '/contas', label: 'Contas a pagar', short: 'Contas', Icon: BillIcon, mobile: true },
  { to: '/investimentos', label: 'Investimentos', short: 'Investir', Icon: TrendIcon, mobile: true },
  { to: '/simulador', label: 'Simulador', short: 'Simular', Icon: CalcIcon, mobile: true },
  { to: '/grade', label: 'Grade anual', short: 'Grade', Icon: GridIcon },
  { to: '/categorias', label: 'Categorias', short: 'Categorias', Icon: TagIcon },
  { to: '/configuracoes', label: 'Ajustes', short: 'Ajustes', Icon: GearIcon },
];

export const MORE_LINKS = NAV.filter((n) => !n.mobile);
const MOBILE_NAV = [
  ...NAV.filter((n) => n.mobile),
  { to: '/mais', label: 'Mais', short: 'Mais', Icon: MoreIcon, end: false, mobile: true },
];

function SyncBadge() {
  const { userId, enabled } = useAuth();
  const online = useOnline();
  const { status, lastSyncAt, error } = useSyncState();
  const pending = usePendingCount() ?? 0;

  let label: string;
  let tone: string;
  if (!online) {
    label = pending ? `Offline · ${pending} pendente(s)` : 'Offline';
    tone = 'bg-amber-100 text-amber-800';
  } else if (!enabled) {
    label = 'Modo local';
    tone = 'bg-slate-100 text-slate-600';
  } else if (status === 'syncing') {
    label = 'Sincronizando…';
    tone = 'bg-sky-100 text-sky-800';
  } else if (status === 'error') {
    label = 'Erro ao sincronizar';
    tone = 'bg-rose-100 text-rose-800';
  } else if (pending) {
    label = `${pending} pendente(s)`;
    tone = 'bg-amber-100 text-amber-800';
  } else {
    label = 'Sincronizado';
    tone = 'bg-emerald-100 text-emerald-800';
  }

  const title = [
    error && `Erro: ${error}`,
    lastSyncAt && `Última sincronização: ${new Date(lastSyncAt).toLocaleString('pt-BR')}`,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <button
      type="button"
      title={title || label}
      disabled={!userId || !online}
      onClick={() => userId && syncNow(userId)}
      className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium', tone)}
    >
      <span className={cx(status === 'syncing' && 'animate-spin')}>
        <SyncIcon />
      </span>
      {label}
    </button>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white md:flex md:flex-col">
        <div className="flex items-center gap-2 px-5 py-5">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-8 w-8" />
          <span className="font-bold text-slate-900">Controle Financeiro</span>
        </div>
        <nav className="flex flex-col gap-1 px-3">
          {NAV.map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
                  isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-100',
                )
              }
            >
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur md:px-8">
          <div className="flex items-center gap-2 md:hidden">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-7 w-7" />
            <span className="font-bold text-slate-900">Finanças</span>
          </div>
          <div className="ml-auto">
            <SyncBadge />
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-36 md:px-8 md:pb-10">
          <Outlet />
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-slate-200 bg-white pb-[calc(env(safe-area-inset-bottom)+2rem)] md:hidden">
        {MOBILE_NAV.map(({ to, short, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cx(
                'flex min-w-0 flex-col items-center gap-0.5 py-2 text-[10px] font-medium',
                isActive || (to === '/mais' && MORE_LINKS.some((l) => l.to === pathname))
                  ? 'text-emerald-700'
                  : 'text-slate-500',
              )
            }
          >
            <Icon />
            <span className="truncate">{short}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
