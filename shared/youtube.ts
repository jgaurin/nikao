/** Liens YouTube : de quoi lire la vidéo dans l'app plutôt que d'ouvrir YouTube. */

export type YouTubeRef = { id: string; start: number; vertical: boolean };

/** Reconnaît les formes courantes : watch?v=, youtu.be/, shorts/, embed/, live/, avec un temps de départ éventuel. */
export function parseYouTube(raw: string): YouTubeRef | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');
  let id = '';
  let vertical = false;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const [, kind, value] = url.pathname.split('/');
    if (url.pathname === '/watch') id = url.searchParams.get('v') ?? '';
    else if (kind === 'shorts') {
      id = value ?? '';
      vertical = true;
    } else if (kind === 'embed' || kind === 'live' || kind === 'v') id = value ?? '';
  }
  if (!/^[\w-]{11}$/.test(id)) return null;
  return { id, start: parseStart(url.searchParams.get('t') ?? url.searchParams.get('start') ?? ''), vertical };
}

/** « 90 », « 90s », « 1m30s », « 1h2m » → secondes. */
function parseStart(value: string): number {
  if (/^\d+$/.test(value)) return Number(value);
  const m = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}
