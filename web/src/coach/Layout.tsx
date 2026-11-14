import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Dumbbell, Layers, Library, Settings, Users } from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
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

  return (
    <div className="min-h-dvh lg:pl-60">
      <aside className="bg-ink text-white lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:w-60 lg:flex-col lg:gap-7 lg:px-4 lg:py-6">
        <div className="flex items-center gap-2.5 px-4 py-3 lg:px-2 lg:py-0">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand text-ink">
            <Dumbbell className="size-5" aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="display truncate text-xl">{state.appName}</span>
            <span className="truncate text-[13px] text-white/70">Espace coach · {user.firstName}</span>
          </span>
        </div>
        {/* Ordinateur : menu à gauche. */}
        <nav aria-label="Menu du coach" className="hidden flex-col gap-1 lg:flex">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('flex min-h-11 items-center gap-2.5 rounded-[10px] px-3 text-sm font-medium transition', isActive ? 'bg-ink-2 font-semibold text-white' : 'text-white/80 hover:bg-white/10')}
            >
              {({ isActive }) => (
                <>
                  <Icon className={cx('size-[18px]', isActive && 'text-brand')} aria-hidden="true" />
                  {label}
                  {to === '/coach' && todo > 0 && (
                    <span className="ml-auto rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-ink" aria-label={`${todo} à traiter`}>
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
                <span className="absolute right-[18%] top-0.5 rounded-full bg-brand px-1.5 text-[11px] font-bold text-ink" aria-label={`${todo} à traiter`}>
                  {todo}
                </span>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-28 sm:px-8 sm:pt-8 lg:pb-8">
        <Outlet />
      </main>
    </div>
  );
}
