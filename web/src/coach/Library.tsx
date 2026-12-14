import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ChevronRight, Copy, Layers, LogOut, Play, Plus, Search, Trash2, Undo2, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { ExerciseDto, ProgramSummary } from '../../../shared/api.ts';
import { api, errorMessage } from '../lib/api.ts';
import { useAuth, useUser } from '../lib/auth.tsx';
import { formatInstant } from '../lib/format.ts';
import { ExerciseThumb, PhotoPicker, savePhoto, type PhotoChoice } from '../shared/Media.tsx';
import { Button, buttonClass, Card, EmptyState, ErrorNote, Field, Input, Modal, PageTitle, Pills, RareActions, SectionTitle, Select, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { exercisesQuery } from './ClientPage.tsx';
import { GiveModal } from './GiveModal.tsx';
import { NewProgramModal, templatesQuery } from './ProgramDialogs.tsx';

/* ───────── Modèles de programmes ───────── */

export function Templates() {
  const qc = useQueryClient();
  const { toast, confirm } = useFeedback();
  const templates = useQuery(templatesQuery);
  const [creating, setCreating] = useState(false);
  const [giving, setGiving] = useState<ProgramSummary | null>(null);
  const run = useMutation({
    mutationFn: (job: () => Promise<string>) => job(),
    onSuccess: (message) => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      toast(message);
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });
  const duplicate = (t: ProgramSummary) => run.mutate(async () => (await api(`/coach/programs/${t.id}/template`, { body: { title: `${t.title} (copie)` } }), `« ${t.title} (copie) » créé.`));
  const remove = async (t: ProgramSummary) => {
    const ok = await confirm({ title: `Supprimer « ${t.title} » ?`, body: 'Les programmes déjà créés à partir de ce modèle ne changent pas.', confirmLabel: 'Supprimer', danger: true });
    if (ok) run.mutate(async () => (await api(`/coach/programs/${t.id}`, { method: 'DELETE' }), 'Modèle supprimé.'));
  };
  return (
    <>
      <PageTitle
        title="Modèles"
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-4" aria-hidden="true" />
            <span>
              Nouveau<span className="max-sm:sr-only"> modèle</span>
            </span>
          </Button>
        }
      />
      {templates.isPending ? (
        <Spinner />
      ) : templates.isLoadingError ? (
        <ErrorNote error={templates.error} retry={() => templates.refetch()} />
      ) : templates.data.length === 0 ? (
        <EmptyState icon={<Layers className="size-5" aria-hidden="true" />} title="Aucun modèle">
          Écris un programme une fois, donne-le à tous tes clients. Tu peux aussi partir du programme d'un client : ouvre-le, puis « Modèle ».
        </EmptyState>
      ) : (
        <Card className="divide-y divide-line overflow-hidden">
          {templates.data.map((t) => (
            <div key={t.id} className="flex items-center gap-2 pr-3 transition hover:bg-soft sm:pr-4">
              <Link to={`/coach/programmes/${t.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5 py-3.5 pl-4 sm:pl-5">
                <span className="break-words leading-snug text-lg font-semibold">{t.title}</span>
                <span className="text-sm text-mute">
                  {t.weeksCount} semaine{t.weeksCount > 1 ? 's' : ''} · {t.workoutsCount} séance{t.workoutsCount > 1 ? 's' : ''} préparée{t.workoutsCount > 1 ? 's' : ''} · modifié {formatInstant(t.updatedAt)}
                </span>
              </Link>
              <Button onClick={() => setGiving(t)} disabled={t.workoutsCount === 0} title="Donner à un client" aria-label={`Donner ${t.title} à un client`} className="shrink-0 max-sm:w-11 max-sm:px-0">
                <UserPlus className="size-4" aria-hidden="true" />
                <span className="max-sm:sr-only">Donner</span>
              </Button>
              <Button onClick={() => duplicate(t)} busy={run.isPending} aria-label={`Dupliquer ${t.title}`} title="Dupliquer" className="w-11 shrink-0 px-0">
                <Copy className="size-4" aria-hidden="true" />
              </Button>
              <Button onClick={() => void remove(t)} className="w-11 shrink-0 px-0 hover:text-danger" aria-label={`Supprimer ${t.title}`} title="Supprimer">
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </Card>
      )}
      <NewProgramModal open={creating} onClose={() => setCreating(false)} clientId={null} />
      <GiveModal source={giving} onClose={() => setGiving(null)} />
    </>
  );
}

/* ───────── Bibliothèque d'exercices ───────── */

const CATEGORIES = ['Pectoraux', 'Dos', 'Épaules', 'Biceps', 'Triceps', 'Jambes', 'Fessiers', 'Abdos', 'Cardio', 'Mobilité', 'Autre'];

function ExerciseModal({ exercise, open, onClose, onArchive }: { exercise: ExerciseDto | null; open: boolean; onClose: () => void; onArchive: (e: ExerciseDto) => void }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const blank = { name: '', category: '', videoUrl: '', cues: '' };
  const [form, setForm] = useState(blank);
  const [photo, setPhoto] = useState<PhotoChoice>(null);
  useEffect(() => {
    if (open) {
      setForm(exercise ? { name: exercise.name, category: exercise.category, videoUrl: exercise.videoUrl, cues: exercise.cues } : blank);
      setPhoto(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, exercise]);

  const save = useMutation({
    mutationFn: async () => {
      const saved = await (exercise ? api<ExerciseDto>(`/coach/exercises/${exercise.id}`, { method: 'PATCH', body: form }) : api<ExerciseDto>('/coach/exercises', { body: form }));
      await savePhoto(saved.id, photo);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      if (exercise && exercise.name !== form.name) void qc.invalidateQueries({ queryKey: ['coach', 'program'] });
      toast(exercise ? 'Exercice modifié.' : 'Exercice ajouté.');
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={exercise ? "Modifier l'exercice" : 'Nouvel exercice'}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={save.isPending} disabled={!form.name.trim()} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Nom" hint={exercise ? 'Le nouveau nom remplace l’ancien partout : séances déjà écrites et statistiques.' : undefined}>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} />
        </Field>
        <Field label="Groupe">
          <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            <option value="">Non classé</option>
            {(form.category && !CATEGORIES.includes(form.category) ? [form.category, ...CATEGORIES] : CATEGORIES).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Lien vidéo (facultatif)" hint="YouTube, GOWOD, Drive… Le client l'ouvre d'un geste pendant sa séance.">
          <Input type="url" inputMode="url" value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} placeholder="https://…" />
        </Field>
        <PhotoPicker current={exercise ?? undefined} value={photo} onChange={setPhoto} name={form.name} />
        <Field label="Consignes d'exécution (facultatif)" hint="Affichées au client sous le nom de l'exercice.">
          <Textarea rows={3} value={form.cues} onChange={(e) => setForm({ ...form, cues: e.target.value })} maxLength={600} />
        </Field>
        {save.isError && <ErrorNote error={save.error} />}
        {exercise && (
          <RareActions>
            {exercise.videoUrl && (
              <a href={exercise.videoUrl} target="_blank" rel="noreferrer" className={buttonClass()}>
                <Play className="size-4" aria-hidden="true" />
                Voir la vidéo
              </a>
            )}
            <Button
              onClick={() => {
                onArchive(exercise);
                onClose();
              }}
            >
              {exercise.archived ? <Undo2 className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
              {exercise.archived ? 'Remettre dans la bibliothèque' : 'Archiver'}
            </Button>
          </RareActions>
        )}
      </form>
    </Modal>
  );
}

export function Exercises() {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const list = useQuery(exercisesQuery);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [editing, setEditing] = useState<ExerciseDto | null>(null);
  const [open, setOpen] = useState(false);

  const archive = useMutation({
    mutationFn: (e: ExerciseDto) => api(`/coach/exercises/${e.id}`, { method: 'PATCH', body: { archived: !e.archived } }),
    onSuccess: (_r, e) => {
      void qc.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      toast(e.archived ? 'Exercice remis dans la bibliothèque.' : 'Exercice archivé : il ne sera plus proposé.', 'ok', { label: 'Annuler', onClick: () => archive.mutate({ ...e, archived: !e.archived }) });
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });

  const all = list.data ?? [];
  const categories = useMemo(() => {
    const used = new Set(all.filter((e) => !e.archived).map((e) => e.category || 'Non classé'));
    return [...CATEGORIES.filter((c) => used.has(c)), ...[...used].filter((c) => !CATEGORIES.includes(c)).sort()];
  }, [all]);
  const archivedCount = all.filter((e) => e.archived).length;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((e) => {
      if (category === 'archived') return e.archived && (!q || e.name.toLowerCase().includes(q));
      if (e.archived) return false;
      if (category !== 'all' && (e.category || 'Non classé') !== category) return false;
      return !q || e.name.toLowerCase().includes(q);
    });
  }, [all, search, category]);

  const openModal = (exercise: ExerciseDto | null) => {
    setEditing(exercise);
    setOpen(true);
  };

  return (
    <>
      <PageTitle
        title="Exercices"
        actions={
          <Button variant="primary" onClick={() => openModal(null)}>
            <Plus className="size-4" aria-hidden="true" />
            <span>
              <span className="sm:hidden" aria-hidden="true">
                Nouveau
              </span>
              <span className="max-sm:sr-only">Nouvel exercice</span>
            </span>
          </Button>
        }
      />
      {list.isPending ? (
        <Spinner />
      ) : list.isLoadingError ? (
        <ErrorNote error={list.error} retry={() => list.refetch()} />
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <label className="relative flex items-center sm:max-w-xs">
              <span className="sr-only">Rechercher un exercice</span>
              <Search className="pointer-events-none absolute left-3 size-4 text-mute" aria-hidden="true" />
              <Input type="search" placeholder="Rechercher un exercice" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </label>
            <Pills
              label="Filtrer par groupe"
              scroll
              value={category}
              onChange={setCategory}
              options={[{ value: 'all', label: `Tous · ${all.length - archivedCount}` }, ...categories.map((c) => ({ value: c, label: c })), ...(archivedCount ? [{ value: 'archived', label: `Archivés · ${archivedCount}` }] : [])]}
            />
          </div>
          <Card className="divide-y divide-line overflow-hidden">
            {rows.map((e) => (
              <div key={e.id} className="flex items-center gap-2 pr-3 transition hover:bg-soft sm:pr-4">
                <ExerciseThumb exercise={e} className="ml-4 sm:ml-5" />
                <button type="button" onClick={() => openModal(e)} aria-label={`Modifier ${e.name}`} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-1 text-left">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="break-words font-semibold leading-tight">{e.name}</span>
                    {(e.cues || e.category) && <span data-extrait className="truncate text-sm text-mute">{e.cues || <span className="sm:hidden">{e.category}</span>}</span>}
                  </span>
                  <span className="text-sm text-mute max-sm:hidden">{e.category || 'Non classé'}</span>
                  <ChevronRight className="size-4 shrink-0 text-mute" aria-hidden="true" />
                </button>
              </div>
            ))}
            {rows.length === 0 && <p className="px-4 py-8 text-center text-mute">Aucun exercice ne correspond.</p>}
          </Card>
        </>
      )}
      <ExerciseModal exercise={editing} open={open} onClose={() => setOpen(false)} onArchive={(e) => archive.mutate(e)} />
    </>
  );
}

/* ───────── Réglages du coach ───────── */

export function CoachSettings() {
  const user = useUser();
  const { refresh, logout } = useAuth();
  const { toast } = useFeedback();
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['coach', 'settings'], queryFn: () => api<{ inactiveAfterDays: number }>('/coach/settings') });

  const [profile, setProfile] = useState({ firstName: user.firstName, lastName: user.lastName, email: user.email ?? '' });
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const [days, setDays] = useState<number | null>(null);

  const saveProfile = useMutation({
    mutationFn: () => api('/auth/profile', { method: 'PATCH', body: profile }),
    onSuccess: async () => {
      await refresh();
      toast('Profil enregistré.');
    },
  });
  const savePassword = useMutation({
    mutationFn: () => api('/auth/password', { body: passwords }),
    onSuccess: () => {
      setPasswords({ current: '', next: '' });
      toast('Mot de passe changé. Tes autres appareils sont déconnectés.');
    },
  });
  const saveDays = useMutation({
    mutationFn: (value: number) => api('/coach/settings', { method: 'PUT', body: { inactiveAfterDays: value } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      toast('Réglage enregistré.');
    },
    onError: (err) => toast(errorMessage(err), 'error'),
  });
  const inactive = days ?? settings.data?.inactiveAfterDays ?? 5;

  return (
    <>
      <PageTitle title="Réglages" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          <SectionTitle>Ton profil</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prénom">
              <Input value={profile.firstName} onChange={(e) => setProfile({ ...profile, firstName: e.target.value })} />
            </Field>
            <Field label="Nom">
              <Input value={profile.lastName} onChange={(e) => setProfile({ ...profile, lastName: e.target.value })} />
            </Field>
          </div>
          <Field label="Adresse e-mail" hint="C'est ton identifiant de connexion.">
            <Input type="email" value={profile.email} onChange={(e) => setProfile({ ...profile, email: e.target.value })} />
          </Field>
          {saveProfile.isError && <ErrorNote error={saveProfile.error} />}
          <Button variant="primary" className="self-start" busy={saveProfile.isPending} disabled={!profile.firstName.trim() || !profile.email.trim()} onClick={() => saveProfile.mutate()}>
            Enregistrer
          </Button>
        </Card>

        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          <SectionTitle>Mot de passe</SectionTitle>
          <Field label="Mot de passe actuel">
            <Input type="password" autoComplete="current-password" value={passwords.current} onChange={(e) => setPasswords({ ...passwords, current: e.target.value })} />
          </Field>
          <Field label="Nouveau mot de passe" hint="8 caractères minimum.">
            <Input type="password" autoComplete="new-password" value={passwords.next} onChange={(e) => setPasswords({ ...passwords, next: e.target.value })} />
          </Field>
          {savePassword.isError && <ErrorNote error={savePassword.error} />}
          <Button className="self-start" busy={savePassword.isPending} disabled={!passwords.current || passwords.next.length < 8} onClick={() => savePassword.mutate()}>
            Changer le mot de passe
          </Button>
        </Card>

        <Card className="flex flex-col gap-4 p-4 sm:p-5">
          <SectionTitle>Alertes</SectionTitle>
          <Field label="Signaler un client comme inactif après…" hint="Compté depuis sa dernière séance, tant qu'il lui reste des séances à faire dans la semaine.">
            <Select
              value={String(inactive)}
              onChange={(e) => {
                const value = Number(e.target.value);
                setDays(value);
                saveDays.mutate(value);
              }}
              className="max-w-52"
            >
              {[3, 4, 5, 6, 7, 10, 14].map((d) => (
                <option key={d} value={d}>
                  {d} jours sans séance
                </option>
              ))}
            </Select>
          </Field>
        </Card>

        <Card className="flex flex-col items-start gap-3 p-4 sm:p-5">
          <SectionTitle>Session</SectionTitle>
          <p className="text-sm text-mute">Connecté en tant que {user.email}.</p>
          <Button onClick={() => void logout()}>
            <LogOut className="size-4" aria-hidden="true" />
            Se déconnecter
          </Button>
        </Card>
      </div>
    </>
  );
}
