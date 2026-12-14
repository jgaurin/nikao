import { Dumbbell, ImagePlus, Images, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { bankImages, exerciseImages, searchBank, type BankEntry } from '../../../shared/bank.ts';
import { Button, Input, Modal, Spinner } from '../ui.tsx';
import type { ExerciseDto } from '../../../shared/api.ts';
import { parseYouTube } from '../../../shared/youtube.ts';
import { ApiFailure } from '../lib/api.ts';
import { cx } from '../lib/format.ts';

/**
 * Photos d'exercices : réduites sur le téléphone (1200 px, JPEG) avant l'envoi, pour rester légères
 * en base comme sur le réseau du client en salle.
 */

const MAX_SIDE = 1200;

export async function shrink(file: File, maxSide = MAX_SIDE): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new ApiFailure(400, 'image', 'Cette image ne peut pas être lue. Essaie une photo JPEG ou PNG.');
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image illisible.'))), 'image/jpeg', 0.82));
}

/** Choix d'image : `null` = rien de changé, `'remove'` = plus d'image, une photo envoyée, ou une image de la banque. */
export type PhotoChoice = Blob | 'remove' | { bank: string } | null;

async function send(path: string, init: RequestInit): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { ...init, credentials: 'same-origin' });
  } catch {
    throw new ApiFailure(0, 'offline', 'Pas de connexion. Vérifie ton réseau puis réessaie.');
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiFailure(res.status, 'image', data?.message ?? 'L’image n’a pas pu être enregistrée.');
  }
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Enregistre le choix d'image d'un exercice (photo envoyée, image de la banque, ou plus rien). */
export async function savePhoto(exerciseId: string, photo: PhotoChoice): Promise<void> {
  if (photo === null) return;
  const base = `/coach/exercises/${exerciseId}`;
  if (photo instanceof Blob) return send(`${base}/image`, { method: 'PUT', body: photo, headers: { 'Content-Type': 'image/jpeg' } });
  // Une image de la banque (ou plus rien) remplace la photo envoyée.
  await send(`${base}/image`, { method: 'DELETE' });
  await send(base, json('PATCH', { bankId: photo === 'remove' ? '' : photo.bank }));
}

let bankIndex: Promise<BankEntry[]> | null = null;
export const loadBank = (): Promise<BankEntry[]> => (bankIndex ??= fetch('/banque/index.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('Banque indisponible.')))).catch((err) => ((bankIndex = null), Promise.reject(err))));

/** La banque d'images (free-exercise-db) : recherche en français ou en anglais, une image d'un geste. */
export function BankModal({ open, query: initial, onClose, onPick }: { open: boolean; query: string; onClose: () => void; onPick: (id: string) => void }) {
  const [index, setIndex] = useState<BankEntry[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!open) return;
    setQuery(initial);
    loadBank().then(setIndex, (err: Error) => setError(err.message));
  }, [open, initial]);
  const results = useMemo(() => (index ? searchBank(index, query, 48) : []), [index, query]);
  return (
    <Modal open={open} onClose={onClose} title="Banque d'images" wide footer={<Button onClick={onClose}>Annuler</Button>}>
      <label className="relative flex items-center">
        <span className="sr-only">Chercher un exercice</span>
        <Search className="pointer-events-none absolute left-3 size-4 text-mute" aria-hidden="true" />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Ex. développé couché, curl marteau, squat" className="pl-9" />
      </label>
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : !index ? (
        <Spinner />
      ) : results.length === 0 ? (
        <p className="text-base text-mute">Aucune image pour « {query} ». Essaie un autre mot (en français ou en anglais).</p>
      ) : (
        <ul className="-mx-1 grid max-h-[55vh] grid-cols-2 gap-2 overflow-y-auto px-1 sm:grid-cols-3">
          {results.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(e.id);
                  onClose();
                }}
                className="flex w-full flex-col gap-1 rounded-xl border border-line p-1.5 text-left hover:border-ink"
              >
                <img src={bankImages(e.id, 1)[0]} alt="" loading="lazy" className="aspect-[4/3] w-full rounded-lg bg-soft object-cover" />
                <span data-extrait className="line-clamp-3 break-words px-0.5 text-sm font-semibold leading-tight">{e.f || e.n}</span>
                <span className="truncate px-0.5 text-xs text-mute">{[e.m, e.e].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-mute">Images libres de droits (free-exercise-db, domaine public).</p>
    </Modal>
  );
}

export function PhotoPicker({ current, value, onChange, name }: { current: { imageUrl: string; bankId: string } | undefined; value: PhotoChoice; onChange: (choice: PhotoChoice) => void; name: string }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const preview = useMemo(() => (value instanceof Blob ? URL.createObjectURL(value) : null), [value]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const had = exerciseImages(current).length > 0;
  const shown = value === 'remove' ? [] : preview ? [preview] : value && 'bank' in value ? bankImages(value.bank) : exerciseImages(current);

  return (
    <div className="flex flex-col gap-2">
      <span className="text-base font-semibold">Image (facultatif)</span>
      <div className="flex items-center gap-3">
        <ExerciseImages images={shown} className="size-24 shrink-0" />
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={() => setBankOpen(true)}>
            <Images className="size-4" aria-hidden="true" />
            Banque d'images
          </Button>
          <label className={cx('inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-line-2 bg-white px-3 text-sm font-semibold hover:bg-soft focus-within:ring-2 focus-within:ring-ink', busy && 'opacity-50')}>
            <ImagePlus className="size-4" aria-hidden="true" />
            Ma photo
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setError('');
                setBusy(true);
                try {
                  onChange(await shrink(file));
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Image illisible.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
          {shown.length > 0 && (
            <button type="button" onClick={() => onChange(had ? 'remove' : null)} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink-2 hover:bg-soft hover:text-danger">
              <Trash2 className="size-4" aria-hidden="true" />
              Retirer
            </button>
          )}
        </div>
      </div>
      <span className="text-sm text-mute">Une image de la banque (départ et arrivée du mouvement) ou ta propre photo. Le client la voit dans sa séance.</span>
      {error && <span className="text-sm font-medium text-danger">{error}</span>}
      <BankModal open={bankOpen} query={name} onClose={() => setBankOpen(false)} onPick={(bank) => onChange({ bank })} />
    </div>
  );
}

/** Une photo d'exercice ; si elle ne se charge pas (pas de réseau, image retirée), l'icône prend sa place. */
export function Photo({ src, fallback }: { src: string | undefined; fallback?: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!src || broken === src) return <>{fallback ?? <Dumbbell className="m-auto size-5 text-mute/60" aria-hidden="true" />}</>;
  // Après le reste : ce sont des vignettes, le texte et les boutons passent avant.
  return <img loading="lazy" fetchPriority="low" src={src} alt="" onError={() => setBroken(src)} className="size-full object-cover" />;
}

/** Garde sur le téléphone les photos du programme, pendant qu'il y a du réseau : à la salle, elles seront là. */
export async function keepPhotos(exercises: Record<string, { imageUrl: string; bankId: string }>): Promise<void> {
  if (!navigator.onLine || !navigator.serviceWorker) return;
  await navigator.serviceWorker.ready;
  for (const src of new Set(Object.values(exercises).flatMap(exerciseImages))) {
    // Une à une, en douceur ; déjà gardée = réponse immédiate du téléphone.
    await fetch(src, { priority: 'low' } as RequestInit).catch(() => undefined);
  }
}

/** Les images d'un exercice : deux images (départ, arrivée) s'enchaînent pour montrer le mouvement. */
export function ExerciseImages({ images, className, alt = '', whole }: { images: string[]; className?: string; alt?: string; whole?: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
    if (images.length < 2) return;
    const timer = setInterval(() => setStep((n) => (n + 1) % images.length), 1100);
    return () => clearInterval(timer);
  }, [images.join('|')]);
  if (!images.length) {
    return (
      <span className={cx('flex items-center justify-center rounded-xl bg-soft', className)}>
        <Dumbbell className="size-7 text-mute" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={cx('relative block overflow-hidden rounded-xl bg-soft', className)}>
      {images.map((src, i) => (
        <img key={src} src={src} alt={i === 0 ? alt : ''} loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} className={cx('absolute inset-0 size-full transition-opacity duration-300', whole ? 'object-contain' : 'object-cover', i === step ? 'opacity-100' : 'opacity-0')} />
      ))}
    </span>
  );
}

/** Vignette d'un exercice : sa photo, sinon l'image de sa vidéo YouTube, sinon une icône. */
export function ExerciseThumb({ exercise, className }: { exercise: Pick<ExerciseDto, 'imageUrl' | 'videoUrl' | 'bankId'>; className?: string }) {
  const yt = exercise.videoUrl ? parseYouTube(exercise.videoUrl) : null;
  const src = exerciseImages(exercise)[0] ?? (yt ? `https://i.ytimg.com/vi/${yt.id}/mqdefault.jpg` : '');
  return (
    <span className={cx('flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-soft', className)}>
      <Photo src={src} />
    </span>
  );
}
