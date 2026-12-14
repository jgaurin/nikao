import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ChevronRight, KeyRound, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import type { AccessLink, ClientDetail, ExerciseDto, LogListItem, OneRmDto } from '../../../shared/api.ts';
import { addDays, dateOfInstant, formatDayMonth, formatRelativeDay, todayIso, weekPositionAt } from '../../../shared/dates.ts';
import { GOALS } from '../../../shared/forms.ts';
import { RPE_VERDICT_LABELS, rpeVerdict } from '../../../shared/log.ts';
import { estimate1Rm, formatKg } from '../../../shared/parse.ts';
import { api } from '../lib/api.ts';
import { cx, formatDate, formatInstant, fullName, initials, plural } from '../lib/format.ts';
import { Avatar, Badge, Button, Card, EmptyState, ErrorNote, Field, Input, Label, LinkButton, Modal, Progress, RareActions, SectionTitle, Select, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { AccessLinkPanel } from './Dashboard.tsx';
import { NewProgramModal } from './ProgramDialogs.tsx';

export const clientQuery = (id: string) => ({ queryKey: ['coach', 'client', id], queryFn: () => api<ClientDetail>(`/coach/clients/${id}`) }) as const;
export const clientLogsQuery = (id: string) => ({ queryKey: ['coach', 'client', id, 'logs'], queryFn: () => api<LogListItem[]>(`/coach/clients/${id}/logs`) }) as const;

/** Une séance juste ouverte, sans aucune série notée, n'apprend rien au coach : on ne la liste pas. */
export const worthShowing = (log: LogListItem): boolean => log.status === 'done' || log.setsDone > 0;
export const exercisesQuery = { queryKey: ['coach', 'exercises'], queryFn: () => api<ExerciseDto[]>('/coach/exercises'), staleTime: 60_000 } as const;

export const useClient = () => useOutletContext<ClientDetail>();

const STATUS = { invited: ['Invitation en attente', 'neutral'], active: ['Client actif', 'ok'], archived: ['Archivé', 'warn'] } as const;

function EditClientModal({ client, open, onClose, children }: { client: ClientDetail; open: boolean; onClose: () => void; children: ReactNode }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ firstName: client.firstName, lastName: client.lastName, email: client.email ?? '', goal: client.goal });
  useEffect(() => {
    if (open) setForm({ firstName: client.firstName, lastName: client.lastName, email: client.email ?? '', goal: client.goal });
  }, [open, client]);
  const save = useMutation({
    mutationFn: () => api(`/coach/clients/${client.id}`, { method: 'PATCH', body: form }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      onClose();
    },
  });
  const goals = form.goal && !GOALS.includes(form.goal as (typeof GOALS)[number]) ? [form.goal, ...GOALS] : [...GOALS];
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Modifier la fiche"
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={save.isPending} disabled={!form.firstName.trim()} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Prénom">
          <Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </Field>
        <Field label="Nom">
          <Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </Field>
      </div>
      <Field label="Adresse e-mail" hint={client.status === 'invited' ? 'Facultatif : ton client pourra la saisir lui-même.' : "C'est l'adresse avec laquelle il se connecte."}>
        <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </Field>
      <Field label="Objectif">
        <Select value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })}>
          <option value="">À définir</option>
          {goals.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </Select>
      </Field>
      {save.isError && <ErrorNote error={save.error} />}
      <RareActions>{children}</RareActions>
    </Modal>
  );
}

export function ClientPage() {
  const { clientId = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { toast, confirm } = useFeedback();
  const query = useQuery(clientQuery(clientId));
  const [editing, setEditing] = useState(false);
  const [link, setLink] = useState<AccessLink | null>(null);

  const accessLink = useMutation({
    mutationFn: () => api<AccessLink>(`/coach/clients/${clientId}/access-link`, { method: 'POST', body: {} }),
    onSuccess: setLink,
    onError: (err) => toast(err.message, 'error'),
  });
  const archive = useMutation({
    mutationFn: (archived: boolean) => api(`/coach/clients/${clientId}`, { method: 'PATCH', body: { archived } }),
    onSuccess: (_res, archived) => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      toast(archived ? 'Client archivé : il ne peut plus se connecter.' : 'Client réactivé.');
    },
    onError: (err) => toast(err.message, 'error'),
  });
  const remove = useMutation({
    mutationFn: () => api(`/coach/clients/${clientId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['coach'] });
      toast('Client supprimé.');
      navigate('/coach', { replace: true });
    },
    onError: (err) => toast(err.message, 'error'),
  });

  if (query.isPending) return <Spinner />;
  if (query.isLoadingError || !query.data) return <ErrorNote error={query.error} retry={() => query.refetch()} />;
  const client = query.data;
  const [statusLabel, statusTone] = STATUS[client.status];
  const base = `/coach/clients/${client.id}`;
  const tabs = [
    // Les séances font partie du suivi : la liste entière et chaque séance s'ouvrent depuis là.
    { to: base, label: 'Suivi', active: pathname === base || pathname.startsWith(`${base}/seances`) },
    { to: `${base}/progres`, label: 'Progrès' },
    { to: `${base}/formulaires`, label: 'Formulaires' },
  ];

  // La fiche se ferme d'abord : la question posée ensuite est seule à l'écran.
  const onArchive = async () => {
    setEditing(false);
    if (client.status === 'archived') return archive.mutate(false);
    const ok = await confirm({ title: `Archiver ${client.firstName} ?`, body: 'Il ne pourra plus se connecter et disparaîtra de ta liste. Toutes ses données sont conservées, et tu peux le réactiver à tout moment.', confirmLabel: 'Archiver' });
    if (ok) archive.mutate(true);
  };
  const onDelete = async () => {
    setEditing(false);
    const ok = await confirm({
      title: `Supprimer ${fullName(client)} ?`,
      body: 'Son compte, ses programmes, ses séances, ses messages et ses formulaires seront effacés définitivement. Cette action est irréversible. Pour simplement mettre un client de côté, préfère « Archiver ».',
      confirmLabel: 'Supprimer définitivement',
      danger: true,
    });
    if (ok) remove.mutate();
  };

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="flex flex-wrap items-center gap-2 text-sm text-mute">
        <Link to="/coach" className="-my-3 inline-flex min-h-11 items-center pr-1 font-medium text-brand-dark hover:underline">
          Clients
        </Link>
        <span aria-hidden="true">/</span>
        <span>{fullName(client)}</span>
      </nav>

      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar text={initials(client)} size="lg" />
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="display text-3xl sm:text-3xl">{fullName(client)}</h1>
            <div className="flex flex-wrap gap-1.5">
              <Badge>{client.goal || 'Objectif à définir'}</Badge>
              <Badge tone={statusTone}>{statusLabel}</Badge>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {client.status === 'invited' && (
            <Button busy={accessLink.isPending} onClick={() => accessLink.mutate()}>
              <KeyRound className="size-4" aria-hidden="true" />
              Lien d'invitation
            </Button>
          )}
          {client.status === 'archived' && (
            <Button busy={archive.isPending} onClick={() => void onArchive()}>
              <Undo2 className="size-4" aria-hidden="true" />
              Réactiver
            </Button>
          )}
          <Button onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden="true" />
            Modifier
          </Button>
        </div>
      </header>

      <nav aria-label="Rubriques du client" className="flex gap-1 overflow-x-auto border-b border-line-2 [scrollbar-width:none]">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={'active' in t} className={({ isActive }) => cx('min-h-11 shrink-0 border-b-[3px] px-3 pt-3 text-base font-bold transition sm:px-4', (t.active ?? isActive) ? 'border-brand text-ink' : 'border-transparent text-mute hover:text-ink')}>
            {t.label}
          </NavLink>
        ))}
      </nav>

      <Outlet context={client} />

      <EditClientModal client={client} open={editing} onClose={() => setEditing(false)}>
        {client.status === 'active' && (
          <Button
            busy={accessLink.isPending}
            onClick={() => {
              setEditing(false);
              accessLink.mutate();
            }}
          >
            <KeyRound className="size-4" aria-hidden="true" />
            Mot de passe oublié
          </Button>
        )}
        {client.status !== 'archived' && (
          <Button onClick={() => void onArchive()}>
            <Archive className="size-4" aria-hidden="true" />
            Archiver
          </Button>
        )}
        <Button onClick={() => void onDelete()} className="hover:text-danger">
          <Trash2 className="size-4" aria-hidden="true" />
          Supprimer
        </Button>
      </EditClientModal>
      <Modal open={link !== null} onClose={() => setLink(null)} title={link?.kind === 'invite' ? "Lien d'invitation" : 'Nouveau mot de passe'} footer={<Button onClick={() => setLink(null)}>Fermer</Button>}>
        {link && <AccessLinkPanel link={link} name={client.firstName} />}
        <p className="text-sm text-mute">Un nouveau lien annule le précédent.</p>
      </Modal>
    </>
  );
}

/* ───────── Onglet « Suivi » ───────── */

function ProgramCard({ client }: { client: ClientDetail }) {
  const [creating, setCreating] = useState(false);
  const program = client.program;
  const today = todayIso();
  const position = program?.startDate ? weekPositionAt(program.startDate, today, program.weeksCount) : 1;
  const notStarted = program?.startDate ? today < program.startDate : false;
  const ended = program?.startDate ? today > addDays(program.startDate, program.weeksCount * 7 - 1) : false;

  return (
    <>
      {program ? (
        <Card className="flex flex-col gap-3.5 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <SectionTitle>{program.title}</SectionTitle>
            {program.startDate && (
              <span className="text-sm text-mute">
                du {formatDate(program.startDate)} au {formatDate(addDays(program.startDate, program.weeksCount * 7 - 1))}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">{notStarted ? `Commence le ${formatDayMonth(program.startDate!)}` : ended ? 'Programme terminé' : `Semaine ${position} sur ${program.weeksCount}`}</span>
            <Progress value={notStarted ? 0 : ended ? program.weeksCount : position} max={program.weeksCount} />
          </div>
          <div className="flex flex-wrap gap-2">
            <LinkButton variant="primary" to={`/coach/programmes/${program.id}`}>
              Ouvrir le programme
            </LinkButton>
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              Nouveau programme
            </Button>
          </div>
        </Card>
      ) : (
        <EmptyState
          title="Pas encore de programme"
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              Créer son programme
            </Button>
          }
        >
          Pars d'un programme vide ou d'un de tes modèles. {client.firstName} ne voit une semaine que lorsque tu la lui envoies.
        </EmptyState>
      )}
      {client.pastPrograms.length > 0 && (
        <Card className="flex flex-col px-4 py-3 sm:px-5">
          <Label>Anciens programmes</Label>
          <ul className="divide-y divide-line">
            {client.pastPrograms.map((p) => (
              <li key={p.id}>
                <Link to={`/coach/programmes/${p.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2.5 hover:text-brand-dark">
                  <span className="font-semibold">{p.title}</span>
                  <span className="flex items-center gap-2 text-sm text-mute">
                    {plural(p.weeksCount, 'semaine', 'semaines')}{p.startDate ? ` · dès le ${formatDate(p.startDate)}` : ''}
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <NewProgramModal open={creating} onClose={() => setCreating(false)} clientId={client.id} clientName={client.firstName} past={[...(program ? [program] : []), ...client.pastPrograms]} hasActive={program !== null} />
    </>
  );
}

export function LogRow({ log, to }: { log: LogListItem; to: string }) {
  const verdict = rpeVerdict(log.rpeDelta);
  const day = dateOfInstant(log.finishedAt ?? log.startedAt);
  return (
    <Link to={to} className="flex items-center gap-3 px-4 py-3 transition hover:bg-soft sm:px-5">
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words font-semibold">
          {log.title}
          <span className="font-normal text-mute"> · sem. {log.weekPosition}</span>
        </span>
        <span data-extrait className="line-clamp-2 text-sm text-mute">
          {log.status === 'done' ? `${formatRelativeDay(day)} · ${plural(log.setsDone, 'série', 'séries')} sur ${log.setsPlanned}` : `commencée ${formatRelativeDay(day)}, pas terminée`}
          {log.clientNote ? ` · « ${log.clientNote} »` : ''}
        </span>
      </span>
      <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
        {log.unread > 0 && <Badge tone="info">{log.unread} message{log.unread > 1 ? 's' : ''}</Badge>}
        {log.status === 'done' && !log.coachSeen && <Badge tone="info">À voir</Badge>}
        {verdict && verdict !== 'as_planned' && <Badge tone={verdict === 'harder' ? 'warn' : 'neutral'}>{RPE_VERDICT_LABELS[verdict]}</Badge>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-mute" aria-hidden="true" />
    </Link>
  );
}

/** Les 1RM du client (tests du coach) : servent à calculer la charge quand une séance indique un %1RM. */
export function OneRmCard({ client }: { client: ClientDetail }) {
  const qc = useQueryClient();
  const key = ['coach', 'client', client.id, 'one-rms'];
  const list = useQuery({ queryKey: key, queryFn: () => api<OneRmDto[]>(`/coach/clients/${client.id}/one-rms`) });
  const exercises = useQuery(exercisesQuery);
  const [adding, setAdding] = useState(false);
  const [exerciseId, setExerciseId] = useState('');
  const [load, setLoad] = useState('');
  const [reps, setReps] = useState('5');
  const loadKg = Number(load.replace(',', '.'));
  const estimate = estimate1Rm(loadKg, Number(reps));

  const add = useMutation({
    mutationFn: () => api<OneRmDto[]>(`/coach/clients/${client.id}/one-rms`, { body: { exerciseId, loadKg, reps: Number(reps) } }),
    onSuccess: (data) => {
      qc.setQueryData(key, data);
      setAdding(false);
      setLoad('');
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<OneRmDto[]>(`/coach/clients/${client.id}/one-rms/${id}`, { method: 'DELETE' }),
    onSuccess: (data) => qc.setQueryData(key, data),
  });

  // On ne montre que le test le plus récent de chaque exercice.
  const latest = (list.data ?? []).filter((r, i, all) => all.findIndex((x) => x.exerciseId === r.exerciseId) === i);

  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <SectionTitle>Tests de 1RM</SectionTitle>
        </div>
        <Button size="sm" onClick={() => setAdding(true)} className="shrink-0 whitespace-nowrap">
          <Plus className="size-4" aria-hidden="true" />
          Ajouter un test
        </Button>
      </div>
      {list.isLoadingError ? (
        <ErrorNote error={list.error} retry={() => list.refetch()} />
      ) : latest.length > 0 ? (
        <ul className="divide-y divide-line">
          {latest.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 break-words font-semibold">{r.exerciseName}</span>
              <span className="shrink-0 text-mute">
                <span className="max-sm:hidden">{r.testLoadKg !== null ? `${formatKg(r.testLoadKg)} × ${r.testReps} · ` : ''}</span>
                {formatDayMonth(r.measuredOn)}
              </span>
              <strong className="shrink-0 tabular-nums">{formatKg(r.valueKg)}</strong>
              <button type="button" aria-label={`Supprimer le test de ${r.exerciseName}`} onClick={() => remove.mutate(r.id)} className="flex size-11 items-center justify-center rounded-lg text-mute hover:bg-soft hover:text-danger lg:size-9">
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-mute">Sans test, l'app estime ses max.</p>
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Ajouter un test"
        footer={
          <>
            <Button onClick={() => setAdding(false)}>Annuler</Button>
            <Button variant="primary" busy={add.isPending} disabled={!exerciseId || estimate === null} onClick={() => add.mutate()}>
              Enregistrer
            </Button>
          </>
        }
      >
        <Field label="Exercice">
          <Select value={exerciseId} onChange={(e) => setExerciseId(e.target.value)}>
            <option value="">Choisir…</option>
            {(exercises.data ?? [])
              .filter((e) => !e.archived)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Charge (kg)">
            <Input inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value)} placeholder="100" />
          </Field>
          <Field label="Répétitions (1 à 12)">
            <Input type="number" inputMode="numeric" min={1} max={12} value={reps} onChange={(e) => setReps(e.target.value)} />
          </Field>
        </div>
        <div className="flex items-baseline justify-between gap-3 rounded-xl bg-soft p-3.5">
          <span className="text-sm text-mute">Poids ÷ (1,0278 − 0,0278 × répétitions)</span>
          <span className="display text-2xl">{estimate !== null ? formatKg(estimate) : '—'}</span>
        </div>
        {add.isError && <ErrorNote error={add.error} />}
      </Modal>
    </Card>
  );
}

function PrivateNotes({ client }: { client: ClientDetail }) {
  const qc = useQueryClient();
  const [value, setValue] = useState(client.privateNotes);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(value);

  const save = async (text: string) => {
    setState('saving');
    try {
      await api(`/coach/clients/${client.id}`, { method: 'PATCH', body: { privateNotes: text } });
      qc.setQueryData<ClientDetail>(['coach', 'client', client.id], (old) => (old ? { ...old, privateNotes: text } : old));
      if (latest.current === text) setState('saved');
    } catch {
      setState('error');
    }
  };
  const onChange = (text: string) => {
    setValue(text);
    latest.current = text;
    setState('idle');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(text), 900);
  };
  // En quittant la page, on envoie tout de suite ce qui n'est pas encore enregistré.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        if (latest.current !== client.privateNotes) void api(`/coach/clients/${client.id}`, { method: 'PATCH', body: { privateNotes: latest.current } }).catch(() => undefined);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <Card className="flex flex-col gap-2.5 p-4 sm:p-5">
      <label className="flex flex-col gap-2.5">
        <span className="flex items-center justify-between gap-3">
          <SectionTitle>Tes notes</SectionTitle>
          <span className={cx('text-sm', state === 'error' ? 'font-semibold text-danger' : 'text-mute')} aria-live="polite">
            {state === 'saving' ? 'Enregistrement…' : state === 'saved' ? 'Enregistré' : state === 'error' ? 'Non enregistré : vérifie ta connexion' : 'Visibles par toi seul'}
          </span>
        </span>
        <Textarea rows={5} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Blessures, matériel, points d'attention, idées pour la suite…" maxLength={5000} />
      </label>
    </Card>
  );
}

export function ClientOverview() {
  const client = useClient();
  const logs = useQuery(clientLogsQuery(client.id));
  const recent = (logs.data ?? []).filter(worthShowing).slice(0, 5);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-5">
        <ProgramCard client={client} />
        <section className="flex flex-col gap-3" aria-label="Dernières séances">
          <div className="flex items-center justify-between gap-3">
            <SectionTitle>Dernières séances</SectionTitle>
            {(logs.data?.length ?? 0) > 5 && (
              <Link to="seances" className="-my-2 inline-flex min-h-11 items-center px-1 text-base font-bold text-brand-dark hover:underline">
                Tout voir
              </Link>
            )}
          </div>
          {logs.isPending ? (
            <Spinner />
          ) : logs.isLoadingError ? (
            <ErrorNote error={logs.error} retry={() => logs.refetch()} />
          ) : recent.length ? (
            <Card className="divide-y divide-line overflow-hidden">
              {recent.map((log) => (
                <LogRow key={log.id} log={log} to={`seances/${log.id}`} />
              ))}
            </Card>
          ) : (
            <p className="rounded-2xl border border-line bg-white p-5 text-mute">
              {client.firstName} n'a pas encore fait de séance. {client.lastSeenAt ? `Dernière visite dans l'app : ${formatInstant(client.lastSeenAt)}.` : client.status === 'invited' ? "Son compte n'est pas encore créé." : ''}
            </p>
          )}
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <PrivateNotes client={client} />
      </div>
    </div>
  );
}
