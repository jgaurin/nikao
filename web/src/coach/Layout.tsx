import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Layers, Library, Settings, Users } from 'lucide-react';
import { BrandLogo } from '../shared/Brand.tsx';
import { NavLink, Outlet, useMatch } from 'react-router';
import type { CoachOverview } from '../../../shared/api.ts';
import { api } from '../lib/api.ts';
import { useAuth, useUser } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';

export const overviewQuery = { queryKey: ['coach', 'overview'], queryFn: () => api<CoachOverview>('/coach/overview'), refetchInterval: 60_000 } as const;

const NAV = [
  { to: '/coach', end: true, label: 'Clients', icon: Users },
  { to: '/coach/modeles', label: 'Modèles', icon: Layers },
  { to: '/coach/formulaires', label: 'Formulaires', icon: ClipboardList },
  { to: '/coach/exercices', label: 'Exercices', icon: Library },
  { to: '/coach/reglages', label: 'Réglages', icon: Settings },
];

export function CoachLayout() {
  const { state } = useAuth();
  const user = useUser();
  const overview = useQuery(overviewQuery);
  const todo = overview.data?.inbox.length ?? 0;
  // Dans un programme, le menu se réduit à ses icônes : toute la largeur va à la construction des séances.
  const compact = useMatch('/coach/programmes/:programId') !== null;

  return (
    <div className={cx('min-h-dvh', compact ? 'lg:pl-16' : 'lg:pl-60')}>
      <aside className={cx('bg-ink text-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:flex-col lg:py-6', compact ? 'max-lg:hidden lg:w-16 lg:items-center lg:gap-5 lg:px-2' : 'lg:w-60 lg:gap-7 lg:px-4')}>
        {compact ? (
          <img src="/icons/favicon.svg" alt={state.appName} className="size-10 rounded-xl" />
        ) : (
          <div className="flex items-center justify-between gap-3 px-4 py-3 lg:flex-col lg:items-start lg:gap-2 lg:px-2 lg:py-0">
            <BrandLogo name={state.appName} onDark />
            <span className="truncate text-[13px] text-white/70">Espace coach · {user.firstName}</span>
          </div>
        )}
        {/* Ordinateur : menu à gauche. */}
        <nav aria-label="Menu du coach" className="hidden flex-col gap-1 lg:flex">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              title={compact ? label : undefined}
              className={({ isActive }) => cx('relative flex min-h-11 items-center gap-2.5 rounded-[10px] text-sm font-medium transition', compact ? 'w-11 justify-center' : 'px-3', isActive ? 'bg-ink-2 font-semibold text-white' : 'text-white/80 hover:bg-white/10')}
            >
              {({ isActive }) => (
                <>
                  <Icon className={cx('size-[18px]', isActive && 'text-brand')} aria-hidden="true" />
                  <span className={cx(compact && 'sr-only')}>{label}</span>
                  {to === '/coach' && todo > 0 && (
                    <span className={cx('rounded-full bg-brand text-xs font-bold text-on-brand', compact ? 'absolute -right-1 -top-1 px-1.5' : 'ml-auto px-2 py-0.5')} aria-label={`${todo} à traiter`}>
                      {todo}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>

      {/* Téléphone : les cinq rubriques en bas de l'écran, toujours visibles. */}
      <nav aria-label="Menu du coach" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white lg:hidden">
        <div className="mx-auto grid max-w-xl grid-cols-5 px-1 pt-1.5 pb-safe">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl text-[11px]', isActive ? 'font-bold text-brand-dark' : 'font-semibold text-mute')}>
              <Icon className="size-[22px]" aria-hidden="true" />
              {label}
              {to === '/coach' && todo > 0 && (
                <span className="absolute right-[18%] top-0.5 rounded-full bg-brand px-1.5 text-[11px] font-bold text-on-brand" aria-label={`${todo} à traiter`}>
                  {todo}
                </span>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <main className={cx('mx-auto flex w-full flex-col gap-6 px-4 pt-6 pb-28 sm:px-8 sm:pt-8 lg:pb-8', !compact && 'max-w-6xl')}>
        <Outlet />
      </main>
    </div>
  );
}
