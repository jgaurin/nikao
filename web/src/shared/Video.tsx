import { ExternalLink, Image, Play, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { parseYouTube } from '../../../shared/youtube.ts';
import { cx } from '../lib/format.ts';
import { ExerciseImages } from './Media.tsx';

/**
 * Le nom d'un exercice, avec sa vidéo à droite. Un lien YouTube se lit directement sous le titre
 * (le client ne quitte pas sa séance) ; tout autre lien (GOWOD, Drive…) s'ouvre à part.
 */
export function ExerciseTitle({ name, videoUrl, images = [], children }: { name: string; videoUrl?: string; images?: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState(false);
  const yt = videoUrl ? parseYouTube(videoUrl) : null;
  const button = 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold transition';

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-start justify-between gap-3">
        {children}
        <span className="flex shrink-0 gap-1.5">
        {images.length > 0 && (
          <button type="button" onClick={() => setPhoto(!photo)} aria-expanded={photo} aria-label={photo ? `Fermer la photo : ${name}` : `Voir la photo : ${name}`} className={cx(button, photo ? 'border border-line-2 bg-white text-ink' : 'bg-ink text-white')}>
            {photo ? <X className="size-3.5" aria-hidden="true" /> : <Image className="size-3.5 text-brand-light" aria-hidden="true" />}
            {photo ? 'Fermer' : 'Photo'}
          </button>
        )}
        {videoUrl &&
          (yt ? (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? `Fermer la vidéo : ${name}` : `Voir la vidéo : ${name}`} className={cx(button, open ? 'border border-line-2 bg-white text-ink' : 'bg-ink text-white')}>
              {open ? <X className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5 fill-brand-light text-brand-light" aria-hidden="true" />}
              {open ? 'Fermer' : 'Vidéo'}
            </button>
          ) : (
            <a href={videoUrl} target="_blank" rel="noreferrer" aria-label={`Voir la vidéo : ${name}`} className={cx(button, 'bg-ink text-white')}>
              <Play className="size-3.5 fill-brand-light text-brand-light" aria-hidden="true" />
              Vidéo
            </a>
          ))}
        </span>
      </div>
      {photo && images.length > 0 && <ExerciseImages images={images} alt={`Photo : ${name}`} whole className="aspect-[4/3] w-full max-w-md bg-white ring-1 ring-line" />}
      {open && yt && <Player id={yt.id} start={yt.start} vertical={yt.vertical} url={videoUrl!} name={name} />}
    </div>
  );
}

export function Player({ id, start, vertical, url, name }: { id: string; start: number; vertical: boolean; url: string; name: string }) {
  const params = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', modestbranding: '1' });
  if (start) params.set('start', String(start));
  return (
    <div className="flex flex-col gap-1.5">
      <div className={cx('overflow-hidden rounded-xl bg-ink', vertical ? 'mx-auto aspect-[9/16] w-full max-w-[280px]' : 'aspect-video w-full')}>
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?${params}`}
          title={`Vidéo : ${name}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          // YouTube refuse de lire une vidéo intégrée sans savoir sur quel site elle est affichée.
          referrerPolicy="strict-origin-when-cross-origin"
          className="size-full border-0"
        />
      </div>
      {!navigator.onLine && <p className="text-[13px] text-mute">La vidéo a besoin du réseau pour se charger.</p>}
      <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 self-end text-[13px] font-semibold text-mute">
        <ExternalLink className="size-3.5" aria-hidden="true" />
        Ouvrir dans YouTube
      </a>
    </div>
  );
}
