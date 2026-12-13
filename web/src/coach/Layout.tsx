import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Globe, GraduationCap, Layers, Library, Palette, Settings, Users } from 'lucide-react';
import { BrandLogo } from '../shared/Brand.tsx';
import { NavLink, Outlet, useMatch } from 'react-router';
import type { CoachOverview } from '../../../shared/api.ts';
import { api } from '../lib/api.ts';
import { useAuth } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';

export const overviewQuery = { queryKey: ['coach', 'overview'], queryFn: () => api<CoachOverview>('/coach/overview'), refetchInterval: 60_000 } as const;

const NAV = [
  { to: '/coach', end: true, label: 'Clients', icon: Users },
  { to: '/coach/modeles', label: 'Modèles', icon: Layers },
  { to: '/coach/exercices', label: 'Exercices', icon: Library },
  { to: '/coach/formulaires', label: 'Formulaires', icon: ClipboardList },
  { to: '/coach/apprendre', label: 'Apprendre', icon: GraduationCap },
];
/** Réglés une fois : dans le menu sur ordinateur, en haut de l'écran sur téléphone. */
const SETTINGS = [
  { to: '/coach/page', end: false, label: 'Ma page', icon: Globe },
  { to: '/coach/marque', end: false, label: 'Ma marque', icon: Palette },
  { to: '/coach/reglages', end: false, label: 'Réglages', icon: Settings },
];

export function CoachLayout() {
  const { state } = useAuth();
  const overview = useQuery(overviewQuery);
  const todo = overview.data?.inbox.length ?? 0;
  // Sur ordinateur, le menu tient en icônes et se déplie au survol en poussant la page (son choix, 17/11).
  // Dans un programme, toute la largeur va aux séances.
  const program = useMatch('/coach/programmes/:programId') !== null;

  return (
    <div className="min-h-dvh lg:pl-16 lg:transition-[padding] lg:duration-300 lg:ease-[cubic-bezier(.2,.8,.2,1)] lg:has-[#menu-coach:hover]:pl-60">
      <aside
        id="menu-coach"
        className={cx(
          'group/nav bg-ink text-white lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-16 lg:flex-col lg:gap-5 lg:overflow-hidden lg:px-2.5 lg:py-6',
          'lg:transition-[width] lg:duration-300 lg:ease-[cubic-bezier(.2,.8,.2,1)] lg:hover:w-60',
          program && 'max-lg:hidden',
        )}
      >
        {/* Replié : l'icône ; déplié : le logo en entier. */}
        <div className="relative hidden h-11 lg:block">
          <img src="/icons/favicon.svg" alt="" className="absolute left-0.5 top-0.5 size-10 rounded-xl transition duration-200 group-hover/nav:scale-75 group-hover/nav:opacity-0" />
          <BrandLogo name={state.appName} onDark className="absolute left-2 top-1/2 h-[34px] -translate-y-1/2 translate-x-2 opacity-0 transition duration-300 group-hover/nav:translate-x-0 group-hover/nav:opacity-100 group-hover/nav:delay-100" />
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:hidden">
          <BrandLogo name={state.appName} onDark />
          <nav aria-label="Réglages" className="flex gap-1">
            {SETTINGS.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} aria-label={label} title={label} className={({ isActive }) => cx('flex size-11 items-center justify-center rounded-xl', isActive ? 'bg-brand text-on-brand' : 'text-white/80')}>
                <Icon className="size-[22px]" aria-hidden="true" />
              </NavLink>
            ))}
          </nav>
        </div>
        {/* Ordinateur : menu à gauche. */}
        <nav aria-label="Menu du coach" className="hidden flex-col gap-1 lg:flex">
          {[...NAV, ...SETTINGS].map(({ to, end, label, icon: Icon }, i) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('relative flex min-h-11 items-center gap-3 rounded-[10px] px-[13px] text-sm font-medium transition-colors', isActive ? 'bg-brand font-bold text-on-brand' : 'text-white/80 hover:bg-white/10 hover:text-white')}
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-[18px] shrink-0" aria-hidden="true" />
                  <span style={{ transitionDelay: `${60 + i * 30}ms` }} className="-translate-x-2 whitespace-nowrap opacity-0 transition duration-200 group-hover/nav:translate-x-0 group-hover/nav:opacity-100">
                    {label}
                  </span>
                  {to === '/coach' && todo > 0 && (
                    <span className={cx('absolute left-[26px] top-0.5 rounded-full px-1.5 text-xs font-bold ring-2 ring-ink transition-all duration-300 group-hover/nav:left-[calc(100%-34px)] group-hover/nav:top-3', isActive ? 'bg-ink text-white' : 'bg-brand text-on-brand')} aria-label={`${todo} à traiter`}>
                      {todo}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>

      {/* Téléphone : les rubriques en bas de l'écran, toujours visibles. */}
      <nav aria-label="Menu du coach" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white lg:hidden">
        <div className="mx-auto grid max-w-xl grid-cols-5 px-1 pt-1.5 pb-safe">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('relative flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl text-[11px]', isActive ? 'font-extrabold text-ink' : 'font-semibold text-mute')}>
              {({ isActive }) => (
                <>
                  <span className={cx('flex h-7 w-12 items-center justify-center rounded-full', isActive && 'bg-brand text-on-brand')}>
                    <Icon className="size-[21px]" aria-hidden="true" />
                  </span>
                  {label}
              {to === '/coach' && todo > 0 && (
                <span className="absolute right-[14%] top-0 rounded-full bg-ink px-1.5 text-[11px] font-bold text-white ring-2 ring-white" aria-label={`${todo} à traiter`}>
                  {todo}
                </span>
              )}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <main className={cx('mx-auto flex w-full flex-col gap-6 px-4 pt-5 pb-28 sm:px-8 sm:pt-8 lg:pb-8', !program && 'max-w-6xl')}>
        <Outlet />
      </main>
    </div>
  );
}
