import { useQuery } from '@tanstack/react-query';
import { Dumbbell, ExternalLink, Info, MessageSquareText, Play } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { exerciseImages } from '../../../shared/bank.ts';
import { parseYouTube } from '../../../shared/youtube.ts';
import { cx } from '../lib/format.ts';
import { loadBank } from '../shared/Media.tsx';
import { Player } from '../shared/Video.tsx';
import { Modal } from '../ui.tsx';
import { useHome } from './data.ts';

/**
 * La fiche d'un exercice : elle glisse depuis le bas dès qu'on touche la miniature d'un exercice, partout dans
 * l'app client. Photos, vidéo du coach, muscle travaillé et matériel (banque d'images), consignes du coach
 * (une par ligne : placement, exécution) et la consigne propre à la séance.
 */
type Target = { name: string; exerciseId: string | null; note?: string };

const SheetContext = createContext<(target: Target) => void>(() => undefined);

export const useExerciseSheet = () => useContext(SheetContext);

export function ExerciseSheetProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  return (
    <SheetContext.Provider value={setTarget}>
      {children}
      <Modal open={target !== null} onClose={() => setTarget(null)} title={target?.name ?? ''}>
        {target && <SheetBody target={target} />}
      </Modal>
    </SheetContext.Provider>
  );
}

function SheetBody({ target }: { target: Target }) {
  const home = useHome().data;
  const ex = target.exerciseId ? home?.exercises[target.exerciseId] : undefined;
  const images = exerciseImages(ex);
  const bank = useQuery({ queryKey: ['bank-index'], queryFn: loadBank, staleTime: Infinity, enabled: !!ex?.bankId });
  const entry = ex?.bankId ? bank.data?.find((b) => b.id === ex.bankId) : undefined;
  const yt = ex?.videoUrl ? parseYouTube(ex.videoUrl) : null;
  const [playing, setPlaying] = useState(false);
  const cues = (ex?.cues ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);

  return (
    <div className="flex flex-col gap-4">
      {playing && yt ? (
        <Player id={yt.id} start={yt.start} vertical={yt.vertical} url={ex!.videoUrl} name={target.name} />
      ) : images.length ? (
        <div className="relative flex aspect-[4/3] w-full overflow-hidden rounded-2xl bg-white ring-1 ring-line">
          {images.map((src) => (
            <img key={src} src={src} alt="" className={cx('h-full object-contain', images.length > 1 ? 'w-1/2' : 'w-full')} onError={(e) => (e.currentTarget.style.display = 'none')} />
          ))}
          {ex?.videoUrl && <VideoButton url={ex.videoUrl} youtube={!!yt} onPlay={() => setPlaying(true)} floating />}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-soft p-6 text-mute">
          <Dumbbell className="size-8" aria-hidden="true" />
          {ex?.videoUrl && <VideoButton url={ex.videoUrl} youtube={!!yt} onPlay={() => setPlaying(true)} />}
        </div>
      )}

      {entry && (
        <div className="flex flex-wrap gap-1.5">
          <span className="rounded-full bg-brand-soft px-3 py-1 text-[13px] font-bold text-brand-dark first-letter:uppercase">{entry.m}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-soft px-3 py-1 text-[13px] font-semibold first-letter:uppercase">
            <Dumbbell className="size-3.5" aria-hidden="true" />
            {entry.e}
          </span>
        </div>
      )}

      {target.note && (
        <p className="flex items-start gap-2 rounded-xl bg-rest-soft px-3.5 py-2.5 text-[15px] text-rest-dark">
          <MessageSquareText className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {target.note}
        </p>
      )}

      {cues.length > 0 ? (
        <section aria-label="Consignes" className="flex flex-col gap-2.5">
          <span className="text-xs font-bold uppercase tracking-wide text-mute">Les consignes de {home?.coachFirstName ?? 'ton coach'}</span>
          {cues.map((cue, i) => (
            <p key={i} className="flex gap-3 text-[15px]">
              <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-white">
                {i + 1}
              </span>
              <span className="pt-0.5">{cue}</span>
            </p>
          ))}
        </section>
      ) : (
        !target.note && (
          <p className="flex items-start gap-2 text-sm text-mute">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {home?.coachFirstName ?? 'Ton coach'} n'a pas encore écrit de consignes pour cet exercice. Demande-lui si tu as un doute.
          </p>
        )
      )}
    </div>
  );
}

function VideoButton({ url, youtube, onPlay, floating }: { url: string; youtube: boolean; onPlay: () => void; floating?: boolean }) {
  const cls = cx('inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-ink/90 px-3.5 text-[14px] font-bold text-white', floating && 'absolute bottom-3 left-3');
  return youtube ? (
    <button type="button" onClick={onPlay} className={cls}>
      <Play className="size-4 fill-current" aria-hidden="true" />
      Voir la vidéo
    </button>
  ) : (
    <a href={url} target="_blank" rel="noreferrer" className={cls}>
      <ExternalLink className="size-4" aria-hidden="true" />
      Voir la vidéo
    </a>
  );
}

/** La miniature d'un exercice : un appui ouvre sa fiche. */
export function ExerciseThumbButton({ name, exerciseId, note, className, children }: { name: string; exerciseId: string | null; note?: string; className?: string; children?: ReactNode }) {
  const open = useExerciseSheet();
  const home = useHome().data;
  const images = exerciseImages(exerciseId ? home?.exercises[exerciseId] : undefined);
  return (
    <button type="button" onClick={() => open({ name, exerciseId, note })} aria-label={`Fiche de l'exercice : ${name}`} className={cx('relative shrink-0 overflow-hidden rounded-[14px] bg-white ring-1 ring-line', className ?? 'size-14')}>
      {images.length ? <img src={images[0]} alt="" className="size-full object-cover" /> : <Dumbbell className="m-auto size-5 text-mute/60" aria-hidden="true" />}
      {children}
    </button>
  );
}
