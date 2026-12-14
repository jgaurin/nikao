import type { PublicSite } from '../../../shared/site.ts';

/** Ce que le serveur a joint à la page (server/src/services/site.ts) : rien à attendre pour l'afficher. */
type Joined = { site: PublicSite | null; slug: string; home: string };
export const joined = ((): Joined | null => {
  const raw = document.getElementById('vitrine')?.textContent;
  try {
    return raw ? (JSON.parse(raw) as Joined) : null;
  } catch {
    return null;
  }
})();

/** Le coach a sa propre adresse (prenom-nom.niikao.fr) : la page ne contient que sa vitrine, sans l'app autour. */
export const ownAddress = joined !== null && joined.home !== window.location.origin;
