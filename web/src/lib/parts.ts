import { lazy, type ComponentType } from 'react';

/**
 * L'app en trois morceaux : l'espace du client (toujours là, il doit marcher sans réseau), celui du coach et le site
 * public, chargés seulement par ceux qui s'en servent.
 */
const coach = () => import('../coach/index.ts');
const site = () => import('../public/index.ts');

const page = <M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M) => lazy(async () => ({ default: (await load())[name] as ComponentType }));
export const coachPage = (name: keyof Awaited<ReturnType<typeof coach>>) => page(coach, name);
export const sitePage = (name: Exclude<keyof Awaited<ReturnType<typeof site>>, 'Vitrine'>) => page(site, name);
export const Vitrine = lazy(async () => ({ default: (await site()).Vitrine }));

// Le morceau dont cette adresse a besoin part tout de suite, sans attendre que l'app soit affichée.
const here = window.location.pathname;
if (here.startsWith('/coach')) void coach().catch(() => undefined);
else if (here === '/' || here.startsWith('/c/')) void site().catch(() => undefined);

// L'app a été mise à jour pendant que cette page était ouverte : l'ancien morceau n'existe plus, on recharge (une fois).
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('morceau-recharge') ?? 0);
  if (Date.now() - last < 30_000 || !navigator.onLine) return;
  event.preventDefault();
  sessionStorage.setItem('morceau-recharge', String(Date.now()));
  window.location.reload();
});
