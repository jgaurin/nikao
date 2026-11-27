import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ImagePlus, Lock, Play, Share2, Trash2, Users } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ChallengeDto, MediaDto } from '../../../shared/api.ts';
import { addDays, daysBetween, formatDayMonth, todayIso } from '../../../shared/dates.ts';
import { ApiFailure, api, errorMessage } from '../lib/api.ts';
import { cx, formatDate } from '../lib/format.ts';
import { LessonIcon } from '../shared/LessonIcon.tsx';
import { shrink } from '../shared/Media.tsx';
import { Button, Checkbox, EmptyState, ErrorNote, Field, Input, Modal, Spinner, useFeedback } from '../ui.tsx';
import { useHome } from './data.ts';

/* ───────── Défis du mois ───────── */

export function Challenges() {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const coach = useHome().data?.coachFirstName ?? 'Ton coach';
  const list = useQuery({ queryKey: ['me', 'challenges'], queryFn: () => api<ChallengeDto[]>('/me/challenges') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['me', 'challenges'] });
  const join = useMutation({ mutationFn: (v: { id: string; joined: boolean }) => api(`/me/challenges/${v.id}/join`, { method: 'PUT', body: { joined: v.joined } }), onSuccess: refresh, onError: (e) => toast(errorMessage(e), 'error') });
  const tick = useMutation({ mutationFn: (v: { id: string; on: string; done: boolean }) => api(`/me/challenges/${v.id}/days/${v.on}`, { method: 'PUT', body: { done: v.done } }), onSuccess: refresh, onError: (e) => toast(errorMessage(e), 'error') });
  const today = todayIso();

  if (list.isPending) return <Spinner />;
  if (list.isError) return <ErrorNote error={list.error} retry={() => list.refetch()} />;
  if (!list.data.length) return <EmptyState title="Pas de défi en ce moment">{coach} lance de temps en temps des défis (un mois sans sucre, 10 000 pas…). Ils apparaîtront ici.</EmptyState>;

  return (
    <section aria-label="Défis" className="flex flex-col gap-3">
      {list.data.map((c) => {
        const total = daysBetween(c.startsOn, c.endsOn) + 1;
        const started = today >= c.startsOn;
        const dayIndex = Math.min(total, Math.max(0, daysBetween(c.startsOn, today) + 1));
        const doneToday = c.days.includes(today);
        const over = today > c.endsOn;
        if (!c.joined) {
          return (
            <div key={c.id} className="flex flex-col gap-3 rounded-[20px] border border-line bg-white p-4">
              <div className="flex items-center gap-3">
                <LessonIcon icon={c.icon} color="warmup" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <strong className="text-[16px]">{c.title}</strong>
                  <span className="text-[13px] text-mute">
                    Du {formatDayMonth(c.startsOn)} au {formatDayMonth(c.endsOn)} · {c.members} participant{c.members > 1 ? 's' : ''}
                  </span>
                </span>
              </div>
              {c.description && <p className="text-[14px] text-ink-2">{c.description}</p>}
              {!over && (
                <Button variant="dark" busy={join.isPending} onClick={() => join.mutate({ id: c.id, joined: true })}>
                  Je relève le défi
                </Button>
              )}
            </div>
          );
        }
        return (
          <div key={c.id} className="flex flex-col gap-3 rounded-[20px] bg-ink p-4 text-white">
            <div className="flex items-center gap-3">
              <LessonIcon icon={c.icon} color="brand" />
              <span className="flex min-w-0 flex-1 flex-col">
                <strong className="text-[16px]">{c.title}</strong>
                <span className="flex items-center gap-1 text-[13px] text-white/70">
                  <Users className="size-3.5" aria-hidden="true" />
                  Proposé par {coach} · {c.members} participant{c.members > 1 ? 's' : ''}
                </span>
              </span>
            </div>
            {c.description && <p className="text-[14px] text-white/85">{c.description}</p>}
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(total, 31)}, minmax(0, 1fr))` }} aria-hidden="true">
              {Array.from({ length: Math.min(total, 31) }, (_, i) => {
                const day = addDays(c.startsOn, i);
                return <span key={day} className={cx('h-2.5 rounded', c.days.includes(day) ? 'bg-brand' : day <= today ? 'bg-white/35' : 'bg-white/15')} />;
              })}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] text-white/80">
                {started ? `Jour ${dayIndex} sur ${total}` : `Commence le ${formatDayMonth(c.startsOn)}`} · {c.days.length} jour{c.days.length > 1 ? 's' : ''} tenu{c.days.length > 1 ? 's' : ''}
              </span>
              {started && !over && (
                <button type="button" aria-pressed={doneToday} onClick={() => tick.mutate({ id: c.id, on: today, done: !doneToday })} className={cx('inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-[14px] font-bold', doneToday ? 'bg-ok text-white' : 'bg-white text-ink')}>
                  {doneToday && <Check className="size-4" strokeWidth={3} aria-hidden="true" />}
                  {doneToday ? "Tenu aujourd'hui" : 'Tenu aujourd’hui ?'}
                </button>
              )}
            </div>
            {started && !over && !c.days.includes(addDays(today, -1)) && addDays(today, -1) >= c.startsOn && (
              <button type="button" onClick={() => tick.mutate({ id: c.id, on: addDays(today, -1), done: true })} className="self-start text-[13px] font-semibold text-white/80 underline underline-offset-2">
                J'ai oublié de cocher hier
              </button>
            )}
            <button type="button" onClick={() => join.mutate({ id: c.id, joined: false })} className="self-end text-[12px] font-semibold text-white/55">
              Quitter le défi
            </button>
          </div>
        );
      })}
    </section>
  );
}

/* ───────── Photos et vidéos datées ───────── */

const MAX_VIDEO_MB = 60;

export function MediaLibrary() {
  const qc = useQueryClient();
  const { toast, confirm } = useFeedback();
  const coach = useHome().data?.coachFirstName ?? 'ton coach';
  const list = useQuery({ queryKey: ['me', 'media'], queryFn: () => api<MediaDto[]>('/me/media') });
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [opened, setOpened] = useState<MediaDto | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['me', 'media'] });
  const patch = useMutation({ mutationFn: (v: { id: string; shared: boolean }) => api<MediaDto>(`/me/media/${v.id}`, { method: 'PATCH', body: { shared: v.shared } }), onSuccess: (m) => (setOpened(m), refresh()), onError: (e) => toast(errorMessage(e), 'error') });
  const remove = async (m: MediaDto) => {
    if (!(await confirm({ title: 'Supprimer ce fichier ?', body: 'Il sera effacé définitivement.', confirmLabel: 'Supprimer', danger: true }))) return;
    try {
      await api(`/me/media/${m.id}`, { method: 'DELETE' });
      setOpened(null);
      void refresh();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <section aria-label="Photos et vidéos" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wide text-mute">Photos et vidéos</span>
        <button type="button" onClick={() => input.current?.click()} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-ink px-3 text-[14px] font-bold text-white">
          <ImagePlus className="size-4" aria-hidden="true" />
          Ajouter
        </button>
        <input ref={input} type="file" accept="image/*,video/mp4,video/quicktime,video/webm" className="hidden" onChange={(e) => (setFile(e.target.files?.[0] ?? null), (e.target.value = ''))} />
      </div>
      {list.isPending ? (
        <Spinner />
      ) : list.isError ? (
        <ErrorNote error={list.error} retry={() => list.refetch()} />
      ) : list.data.length === 0 ? (
        <EmptyState title="Ta bibliothèque est vide">Ajoute une photo pour voir ton avant / après, ou une vidéo de ta technique pour {coach}.</EmptyState>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {list.data.map((m) => (
            <button key={m.id} type="button" onClick={() => setOpened(m)} className="flex flex-col gap-1 text-left">
              <span className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-ink-2">
                {m.kind === 'photo' ? <img src={m.url} alt={m.caption || `Photo du ${formatDate(m.takenOn)}`} loading="lazy" className="size-full object-cover" /> : <Play className="absolute inset-0 m-auto size-8 fill-white text-white" aria-hidden="true" />}
                {m.shared && <span className="absolute left-1.5 top-1.5 rounded bg-brand px-1.5 text-[10px] font-bold text-on-brand">pour {coach}</span>}
              </span>
              <span className="truncate text-[12px] font-semibold">
                {formatDayMonth(m.takenOn)}
                {m.caption ? ` · ${m.caption}` : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      <p className="flex items-center gap-1.5 text-[12px] text-mute">
        <Lock className="size-3.5" aria-hidden="true" />
        Visibles par toi seul, et par {coach} si tu les partages.
      </p>

      {file && <UploadModal file={file} coach={coach} onClose={() => setFile(null)} onDone={() => (setFile(null), void refresh())} />}

      <Modal open={opened !== null} onClose={() => setOpened(null)} title={opened ? `${opened.kind === 'photo' ? 'Photo' : 'Vidéo'} du ${formatDayMonth(opened.takenOn)}` : ''}>
        {opened && (
          <>
            {opened.kind === 'photo' ? <img src={opened.url} alt={opened.caption} className="max-h-[55dvh] w-full rounded-xl object-contain" /> : <video src={opened.url} controls playsInline className="max-h-[55dvh] w-full rounded-xl bg-ink" />}
            {opened.caption && <p className="font-semibold">{opened.caption}</p>}
            <div className="flex flex-wrap gap-2">
              <Button busy={patch.isPending} onClick={() => patch.mutate({ id: opened.id, shared: !opened.shared })}>
                <Share2 className="size-4" aria-hidden="true" />
                {opened.shared ? `Ne plus partager avec ${coach}` : `Partager avec ${coach}`}
              </Button>
              <Button variant="danger" onClick={() => void remove(opened)}>
                <Trash2 className="size-4" aria-hidden="true" />
                Supprimer
              </Button>
            </div>
          </>
        )}
      </Modal>
    </section>
  );
}

function UploadModal({ file, coach, onClose, onDone }: { file: File; coach: string; onClose: () => void; onDone: () => void }) {
  const { toast } = useFeedback();
  const video = file.type.startsWith('video/');
  const [on, setOn] = useState(todayIso());
  const [caption, setCaption] = useState(video ? '' : 'Avant / après');
  const [shared, setShared] = useState(video);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const tooBig = video && file.size > MAX_VIDEO_MB * 1024 * 1024;
  const preview = useState(() => URL.createObjectURL(file))[0];

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = video ? file : await shrink(file, 1600);
      const type = video ? file.type || 'video/mp4' : 'image/jpeg';
      const params = new URLSearchParams({ on, caption: caption.trim(), shared: shared ? '1' : '0' });
      const res = await fetch(`/api/me/media?${params}`, { method: 'POST', body, headers: { 'Content-Type': type }, credentials: 'same-origin' }).catch(() => {
        throw new ApiFailure(0, 'offline', 'Pas de connexion. Vérifie ton réseau puis réessaie.');
      });
      if (!res.ok) throw new ApiFailure(res.status, 'media', ((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? "Le fichier n'a pas pu être envoyé.");
      toast(shared ? `Envoyé, ${coach} peut le voir.` : 'Ajouté à ta bibliothèque.');
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={video ? 'Ajouter une vidéo' : 'Ajouter une photo'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={busy} disabled={tooBig} onClick={() => void send()}>
            Ajouter
          </Button>
        </>
      }
    >
      {video ? <video src={preview} controls playsInline className="max-h-[35dvh] w-full rounded-xl bg-ink" /> : <img src={preview} alt="" className="max-h-[35dvh] w-full rounded-xl object-contain" />}
      {tooBig && <p className="rounded-xl bg-danger-soft p-3 text-sm text-danger">Cette vidéo fait plus de {MAX_VIDEO_MB} Mo. Coupe-la (une seule série suffit) puis réessaie.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <Input type="date" value={on} max={todayIso()} onChange={(e) => setOn(e.target.value)} />
        </Field>
        <Field label="Légende">
          <Input value={caption} maxLength={120} onChange={(e) => setCaption(e.target.value)} placeholder={video ? 'Squat 100 kg' : 'Avant / après'} />
        </Field>
      </div>
      <Checkbox checked={shared} onChange={(e) => setShared(e.target.checked)} label={`Partager avec ${coach}`} hint="Sinon, toi seul la vois." />
      {error !== null && <ErrorNote error={error} />}
    </Modal>
  );
}
