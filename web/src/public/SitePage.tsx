import { useQuery } from '@tanstack/react-query';
import { SearchX } from 'lucide-react';
import { useEffect } from 'react';
import { useParams } from 'react-router';
import type { PublicSite } from '../../../shared/site.ts';
import { api, ApiFailure } from '../lib/api.ts';
import { joined } from '../lib/vitrine.ts';
import { Site } from '../shared/Site.tsx';
import { buttonClass, ErrorNote, Spinner } from '../ui.tsx';

const titleOf = (site: PublicSite) => `${site.brand.name || `${site.firstName} ${site.lastName}`.trim()} · ${site.content.hero.kicker || 'Coach sportif'}`;

export function Vitrine({ site, home }: { site: PublicSite | null; home: string }) {
  useEffect(() => {
    if (!site) return;
    const before = document.title;
    document.title = titleOf(site);
    return () => void (document.title = before);
  }, [site]);
  if (!site)
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-brand text-on-brand">
          <SearchX className="size-7" aria-hidden="true" />
        </span>
        <h1 className="display text-3xl">Cette page n'est pas en ligne</h1>
        <a href={home} className={buttonClass('outline', 'lg')}>
          Aller sur Niikao
        </a>
      </main>
    );
  return <Site site={site} home={home} />;
}

/** La même page, sur l'adresse de l'app : /c/prenom-nom. */
export function SiteRoute() {
  const { slug = '' } = useParams();
  const ready = joined?.slug === slug ? joined.site : undefined;
  const query = useQuery({ queryKey: ['site', slug], queryFn: () => api<PublicSite>(`/site/${encodeURIComponent(slug)}`), enabled: ready === undefined });
  const home = window.location.origin;
  if (ready !== undefined) return <Vitrine site={ready} home={home} />;
  if (query.isPending) return <Spinner />;
  if (query.isLoadingError && !(query.error instanceof ApiFailure && query.error.status === 404)) return <ErrorNote error={query.error} retry={() => query.refetch()} />;
  return <Vitrine site={query.data ?? null} home={home} />;
}
