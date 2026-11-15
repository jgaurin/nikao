import { Dumbbell, ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ExerciseDto } from '../../../shared/api.ts';
import { parseYouTube } from '../../../shared/youtube.ts';
import { ApiFailure } from '../lib/api.ts';
import { cx } from '../lib/format.ts';

/**
 * Photos d'exercices : réduites sur le téléphone (1200 px, JPEG) avant l'envoi, pour rester légères
 * en base comme sur le réseau du client en salle.
 */

const MAX_SIDE = 1200;

async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new ApiFailure(400, 'image', 'Cette image ne peut pas être lue. Essaie une photo JPEG ou PNG.');
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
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

/** Choix de photo : `null` = rien de changé, `'remove'` = retirer la photo actuelle. */
export type PhotoChoice = Blob | 'remove' | null;

/** Enregistre (ou retire) la photo d'un exercice. */
export async function savePhoto(exerciseId: string, photo: PhotoChoice): Promise<void> {
  if (photo === null) return;
  let res: Response;
  try {
    res = await fetch(`/api/coach/exercises/${exerciseId}/image`, photo === 'remove' ? { method: 'DELETE', credentials: 'same-origin' } : { method: 'PUT', body: photo, headers: { 'Content-Type': 'image/jpeg' }, credentials: 'same-origin' });
  } catch {
    throw new ApiFailure(0, 'offline', 'Pas de connexion. Vérifie ton réseau puis réessaie.');
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new ApiFailure(res.status, 'image', data?.message ?? 'La photo n’a pas pu être enregistrée.');
  }
}

export function PhotoPicker({ current, value, onChange }: { current: string; value: PhotoChoice; onChange: (choice: PhotoChoice) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (value instanceof Blob ? URL.createObjectURL(value) : null), [value]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const shown = value === 'remove' ? '' : (preview ?? current);

  return (
    <div className="flex flex-col gap-2">
      <span className="text-[15px] font-semibold">Photo (facultatif)</span>
      <div className="flex items-center gap-3">
        <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-soft">
          {shown ? <img src={shown} alt="" className="size-full object-cover" /> : <Dumbbell className="size-7 text-mute" aria-hidden="true" />}
        </span>
        <div className="flex flex-wrap gap-2">
          <label className={cx('inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line-2 bg-white px-3.5 text-sm font-semibold hover:bg-soft focus-within:ring-2 focus-within:ring-ink', busy && 'opacity-50')}>
            <ImagePlus className="size-4" aria-hidden="true" />
            {shown ? 'Changer' : 'Ajouter une photo'}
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
          {shown && (
            <button type="button" onClick={() => onChange(current ? 'remove' : null)} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-ink-2 hover:bg-soft hover:text-danger">
              <Trash2 className="size-4" aria-hidden="true" />
              Retirer
            </button>
          )}
        </div>
      </div>
      <span className="text-[13px] text-mute">Une photo de la position, d'une machine ou d'un réglage. Le client la voit dans sa séance.</span>
      {error && <span className="text-sm font-medium text-danger">{error}</span>}
    </div>
  );
}

/** Vignette d'un exercice : sa photo, sinon l'image de sa vidéo YouTube, sinon une icône. */
export function ExerciseThumb({ exercise, className }: { exercise: Pick<ExerciseDto, 'imageUrl' | 'videoUrl'>; className?: string }) {
  const yt = exercise.videoUrl ? parseYouTube(exercise.videoUrl) : null;
  const src = exercise.imageUrl || (yt ? `https://i.ytimg.com/vi/${yt.id}/mqdefault.jpg` : '');
  return (
    <span className={cx('flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-soft', className)}>
      {src ? <img src={src} alt="" loading="lazy" className="size-full object-cover" /> : <Dumbbell className="size-5 text-mute/70" aria-hidden="true" />}
    </span>
  );
}
