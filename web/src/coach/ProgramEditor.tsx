import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, CircleAlert, Download, Layers, LoaderCircle, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ProgramDto, ProgramSummary, WeekDto, WorkoutDto } from '../../../shared/api.ts';
import { formatDayMonth, todayIso, weekDates, weekPositionAt } from '../../../shared/dates.ts';
import { FORMAT_LABELS, blockTitle, cloneBlock, countItems, emptyContent, filledBlocks, insertBlock, isFilledItem, type WorkoutBlock, type WorkoutContent } from '../../../shared/workout.ts';
import { api, errorMessage } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { Badge, Button, ErrorNote, Field, Input, Modal, Select, Spinner, useFeedback } from '../ui.tsx';
import { exercisesQuery } from './ClientPage.tsx';
import { WorkoutGrid } from './WorkoutGrid.tsx';

const programKey = (id: string) => ['coach', 'program', id];

/* ───────── Brouillons : chaque frappe est gardée localement puis enregistrée toute seule ───────── */

type Draft = { title: string; content: WorkoutContent; version: number; savedVersion: number; error: string };
type SaveState = 'saved' | 'saving' | 'error';

function useDrafts(program: ProgramDto | undefined) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [state, setState] = useState<SaveState>('saved');
  const ref = useRef(drafts);
  ref.current = drafts;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const inFlight = useRef(new Map<string, Promise<void>>());
  const qc = useQueryClient();

  const refreshState = useCallback(() => {
    const all = Object.values(ref.current);
    setState(all.some((d) => d.error) ? 'error' : all.some((d) => d.version !== d.savedVersion) || inFlight.current.size ? 'saving' : 'saved');
  }, []);

  const save = useCallback(
    async (workoutId: string): Promise<void> => {
      const running = inFlight.current.get(workoutId);
      if (running) await running;
      const draft = ref.current[workoutId];
      if (!draft || draft.version === draft.savedVersion) return;
      const sent = draft.version;
      const run = (async () => {
        try {
          const res = await api<{ content: WorkoutContent }>(`/coach/workouts/${workoutId}`, { method: 'PUT', body: { title: draft.title, content: draft.content } });
          setDrafts((all) => {
            const current = all[workoutId];
            if (!current) return all;
            // Si rien n'a bougé pendant l'envoi, on adopte la version du serveur (exercices rattachés à la bibliothèque).
            const next = current.version === sent ? { ...current, content: res.content, savedVersion: sent, error: '' } : { ...current, savedVersion: sent, error: '' };
            ref.current = { ...all, [workoutId]: next };
            return ref.current;
          });
          void qc.invalidateQueries({ queryKey: exercisesQuery.queryKey });
        } catch (err) {
          setDrafts((all) => {
            const current = all[workoutId];
            if (!current) return all;
            ref.current = { ...all, [workoutId]: { ...current, error: errorMessage(err) } };
            return ref.current;
          });
        }
      })();
      inFlight.current.set(workoutId, run);
      refreshState();
      await run;
      inFlight.current.delete(workoutId);
      refreshState();
      const after = ref.current[workoutId];
      if (after && !after.error && after.version !== after.savedVersion) await save(workoutId);
    },
    [qc, refreshState],
  );

  const edit = useCallback(
    (workout: WorkoutDto, patch: Partial<Pick<Draft, 'title' | 'content'>>) => {
      setDrafts((all) => {
        const base = all[workout.id] ?? { title: workout.title, content: workout.content, version: 0, savedVersion: 0, error: '' };
        ref.current = { ...all, [workout.id]: { ...base, ...patch, version: base.version + 1, error: '' } };
        return ref.current;
      });
      setState('saving');
      clearTimeout(timers.current.get(workout.id));
      timers.current.set(
        workout.id,
        setTimeout(() => void save(workout.id), 800),
      );
    },
    [save],
  );

  /** Enregistre tout de suite ce qui attend (avant une copie, un envoi, ou en quittant la page). */
  const flush = useCallback(async () => {
    for (const timer of timers.current.values()) clearTimeout(timer);
    timers.current.clear();
    await Promise.all(Object.keys(ref.current).map((id) => save(id)));
    return !Object.values(ref.current).some((d) => d.error || d.version !== d.savedVersion);
  }, [save]);

  /** Après une action du serveur qui réécrit des séances (copie de semaine…), on repart de sa version. */
  const reset = useCallback(() => {
    ref.current = {};
    setDrafts({});
    setState('saved');
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (Object.values(ref.current).some((d) => d.version !== d.savedVersion)) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      void flush().then(() => program && qc.invalidateQueries({ queryKey: programKey(program.id) }));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program?.id]);

  return { drafts, edit, flush, reset, state, retry: flush };
}

function SaveBadge({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
  if (state === 'error') {
    return (
      <button type="button" onClick={onRetry} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-danger-soft px-3 text-[13px] font-semibold text-danger">
        <CircleAlert className="size-4" aria-hidden="true" />
        Non enregistré · Réessayer
      </button>
    );
  }
  return (
    <span role="status" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-medium text-mute">
      {state === 'saving' ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Check className="size-4 text-ok" aria-hidden="true" />}
      <span className="max-sm:sr-only">{state === 'saving' ? 'Enregistrement…' : 'Enregistré'}</span>
    </span>
  );
}

/* ───────── Importer une séance (d'un programme, d'un modèle ou de la même semaine) ───────── */

type ImportSource = { id: string; title: string; content: WorkoutContent; blockId: string | null };

function ImportModal({ open, onClose, current, target, onImport }: { open: boolean; onClose: () => void; current: ProgramDto; target: WorkoutDto & { empty: boolean }; onImport: (source: ImportSource) => void }) {
  const targets = useQuery({ queryKey: ['coach', 'program-targets'], queryFn: () => api<ProgramSummary[]>('/coach/program-targets'), enabled: open });
  const [programId, setProgramId] = useState('');
  const [weekId, setWeekId] = useState('');
  const [workoutId, setWorkoutId] = useState('');
  const [blockId, setBlockId] = useState('');
  const chosen = programId || current.id;
  const other = useQuery({ queryKey: programKey(chosen), queryFn: () => api<ProgramDto>(`/coach/programs/${chosen}`), enabled: open && chosen !== current.id });
  const program = chosen === current.id ? current : other.data;
  const weeks = (program?.weeks ?? []).filter((w) => w.workouts.some((x) => x.itemCount > 0 && x.id !== target.id));
  const week = weeks.find((w) => w.id === weekId) ?? weeks.find((w) => w.workouts.some((x) => x.id === target.id)) ?? weeks[0];
  const sessions = (week?.workouts ?? []).filter((x) => x.itemCount > 0 && x.id !== target.id);
  const source = sessions.find((x) => x.id === workoutId) ?? sessions[0];
  const blocks = source ? filledBlocks(source.content) : [];
  const block = blocks.find((b) => b.id === blockId) ?? null;
  const locked = target.logStatus !== null;
  const exercises = (b: WorkoutBlock) => b.items.filter(isFilledItem).length;

  useEffect(() => {
    if (open) {
      setProgramId('');
      setWeekId('');
      setWorkoutId('');
      setBlockId('');
    }
  }, [open]);

  const label = (w: WorkoutDto) => `Séance ${w.position}${w.title ? ` · ${w.title}` : ''}`;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Importer dans la séance ${target.position}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button
            variant="primary"
            disabled={!source || locked}
            onClick={() => {
              onImport({ id: source!.id, title: source!.title, content: source!.content, blockId: block?.id ?? null });
              onClose();
            }}
          >
            Importer
          </Button>
        </>
      }
    >
      <Field label="Depuis">
        <Select
          value={chosen}
          onChange={(e) => {
            setProgramId(e.target.value);
            setWeekId('');
            setWorkoutId('');
            setBlockId('');
          }}
        >
          <option value={current.id}>Ce programme</option>
          {(targets.data ?? [])
            .filter((p) => p.id !== current.id)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.clientName ? `${p.clientName} · ${p.title}` : `Modèle · ${p.title}`}
              </option>
            ))}
        </Select>
      </Field>
      {chosen !== current.id && other.isPending ? (
        <Spinner />
      ) : weeks.length === 0 ? (
        <p className="rounded-xl bg-soft p-3.5 text-[15px] text-ink-2">Aucune séance remplie à importer ici.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Semaine">
            <Select
              value={week?.id ?? ''}
              onChange={(e) => {
                setWeekId(e.target.value);
                setWorkoutId('');
                setBlockId('');
              }}
            >
              {weeks.map((w) => (
                <option key={w.id} value={w.id}>
                  Semaine {w.position}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Séance">
            <Select
              value={source?.id ?? ''}
              onChange={(e) => {
                setWorkoutId(e.target.value);
                setBlockId('');
              }}
            >
              {sessions.map((w) => (
                <option key={w.id} value={w.id}>
                  {label(w)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {source && blocks.length > 0 && (
        <Field label="Quoi">
          <Select value={block?.id ?? ''} onChange={(e) => setBlockId(e.target.value)}>
            <option value="">Toute la séance</option>
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                Le bloc « {blockTitle(b)} »{b.format !== 'classic' ? ` · ${FORMAT_LABELS[b.format]}` : ''} · {exercises(b)} exercice{exercises(b) > 1 ? 's' : ''}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {locked ? (
        <p className="rounded-xl bg-danger-soft p-3.5 text-[15px] text-danger">Le client a déjà commencé cette séance : on ne la modifie plus.</p>
      ) : block ? (
        <p className="rounded-xl bg-soft p-3.5 text-[15px] text-ink-2">Le bloc est ajouté à la séance {target.position}, sans toucher à ce qu'elle contient déjà.</p>
      ) : (
        !target.empty && source && <p className="rounded-xl bg-rest-soft p-3.5 text-[15px] text-rest-dark">Les exercices actuels de la séance {target.position} seront remplacés.</p>
      )}
    </Modal>
  );
}

/* ───────── L'éditeur ───────── */

export function ProgramEditor() {
  const { programId = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();
  const query = useQuery({ queryKey: programKey(programId), queryFn: () => api<ProgramDto>(`/coach/programs/${programId}`) });
  const library = useQuery(exercisesQuery);
  const program = query.data;
  const { drafts, edit, flush, reset, state, retry } = useDrafts(program);

  const [weekId, setWeekId] = useState('');
  const [slot, setSlot] = useState(1);
  const [importing, setImporting] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState<string | null>(null);

  const isTemplate = program?.status === 'template';
  const today = todayIso();
  const currentPosition = program?.startDate ? weekPositionAt(program.startDate, today, program.weeks.length) : 1;
  const week: WeekDto | undefined = program?.weeks.find((w) => w.id === weekId) ?? program?.weeks.find((w) => w.position === currentPosition) ?? program?.weeks[0];
  const workout = week?.workouts.find((w) => w.position === slot) ?? week?.workouts[0];
  const draft = workout ? drafts[workout.id] : undefined;
  const content = draft?.content ?? workout?.content ?? emptyContent();
  const filled = (w: WorkoutDto) => (drafts[w.id] ? countItems(drafts[w.id].content) : w.itemCount) > 0;
  const weekEmpty = week ? !week.workouts.some(filled) : false;
  const clientFirstName = program?.clientName?.split(' ')[0] ?? 'le client';

  const refresh = () => qc.invalidateQueries({ queryKey: programKey(programId) });
  /** Enchaîne : enregistrer les brouillons → appeler le serveur → recharger le programme. */
  const action = useMutation({
    mutationFn: async (run: () => Promise<unknown>) => {
      if (!(await flush())) throw new Error("Certaines modifications n'ont pas pu être enregistrées. Vérifie ta connexion puis réessaie.");
      return run();
    },
    onSuccess: async () => {
      reset();
      await refresh();
      void qc.invalidateQueries({ queryKey: ['coach', 'overview'] });
    },
    onError: (err) => toast(err.message, 'error'),
  });

  if (query.isPending) return <Spinner />;
  if (query.isError || !program || !week || !workout) return <ErrorNote error={query.error ?? new Error('Programme introuvable.')} retry={() => query.refetch()} />;

  const dates = program.startDate ? weekDates(program.startDate, week.position) : null;

  const publish = (published: boolean) =>
    action.mutate(async () => {
      await api(`/coach/weeks/${week.id}`, { method: 'PATCH', body: { published } });
      toast(published ? `Semaine ${week.position} envoyée à ${clientFirstName}.` : `Semaine ${week.position} retirée : ${clientFirstName} ne la voit plus.`);
    });

  const publishAll = () =>
    action.mutate(async () => {
      await api(`/coach/programs/${program.id}`, { method: 'PATCH', body: { publishAll: true } });
      toast('Toutes les semaines préparées sont envoyées.');
    });

  const removeWorkout = async () => {
    const ok = await confirm({ title: `Supprimer la séance ${workout.position} ?`, body: 'Elle sera retirée de cette semaine, et les suivantes seront renumérotées.', confirmLabel: 'Supprimer', danger: true });
    if (ok) {
      setSlot(Math.max(1, workout.position - 1));
      action.mutate(() => api(`/coach/workouts/${workout.id}`, { method: 'DELETE' }));
    }
  };

  const removeWeek = async () => {
    const later = program.weeks.length - week.position;
    const ok = await confirm({
      title: `Supprimer la semaine ${week.position} ?`,
      body: `Ses séances seront supprimées.${later ? ` ${later > 1 ? `Les ${later} semaines suivantes remontent` : 'La semaine suivante remonte'} d'un cran.` : ''}`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (ok) {
      const next = program.weeks.find((w) => w.position === week.position - 1) ?? program.weeks.find((w) => w.position === week.position + 1);
      setWeekId(next?.id ?? '');
      action.mutate(() => api(`/coach/weeks/${week.id}`, { method: 'DELETE' }));
    }
  };

  const removeProgram = async () => {
    const ok = await confirm({
      title: isTemplate ? 'Supprimer ce modèle ?' : 'Supprimer ce programme ?',
      body: isTemplate ? 'Les programmes déjà créés à partir de ce modèle ne changent pas.' : `Si ${clientFirstName} a déjà fait des séances, le programme est simplement rangé dans son historique ; sinon il est supprimé.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    try {
      await flush();
      const res = await api<{ archived: boolean }>(`/coach/programs/${program.id}`, { method: 'DELETE' });
      void qc.invalidateQueries({ queryKey: ['coach'] });
      toast(res.archived ? 'Programme rangé dans son historique.' : isTemplate ? 'Modèle supprimé.' : 'Programme supprimé.');
      navigate(program.clientId ? `/coach/clients/${program.clientId}` : '/coach/modeles', { replace: true });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const saveTitle = () => {
    const next = (title ?? '').trim();
    setTitle(null);
    if (next && next !== program.title) action.mutate(() => api(`/coach/programs/${program.id}`, { method: 'PATCH', body: { title: next } }));
  };

  const saveAsTemplate = () => {
    const name = (templateName ?? '').trim();
    if (!name) return;
    action.mutate(async () => {
      await api(`/coach/programs/${program.id}/template`, { body: { title: name } });
      void qc.invalidateQueries({ queryKey: ['coach', 'programs'] });
      setTemplateName(null);
      toast('Modèle enregistré : tu le retrouves dans « Modèles ».');
    });
  };

  const darkIcon = 'flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none';
  const unpublishedReady = program.weeks.filter((w) => !w.publishedAt && w.workouts.some(filled)).length;

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="flex flex-wrap gap-2 text-sm text-mute">
        {program.clientId ? (
          <>
            <Link to="/coach" className="font-medium text-brand-dark hover:underline">
              Clients
            </Link>
            <span aria-hidden="true">/</span>
            <Link to={`/coach/clients/${program.clientId}`} className="font-medium text-brand-dark hover:underline">
              {program.clientName}
            </Link>
          </>
        ) : (
          <Link to="/coach/modeles" className="font-medium text-brand-dark hover:underline">
            Modèles
          </Link>
        )}
      </nav>

      {/* ── En-tête : le programme, son état, ses actions ── */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <label className="min-w-0">
            <span className="sr-only">Nom du programme</span>
            <input
              value={title ?? program.title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              maxLength={120}
              className="display -ml-1 w-full max-w-2xl rounded-lg border border-transparent bg-transparent px-1 text-[32px] hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none sm:text-[44px]"
            />
          </label>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[15px] text-ink-2">
            <Badge tone={isTemplate ? 'info' : program.status === 'archived' ? 'warn' : 'ok'}>{isTemplate ? 'Modèle' : program.status === 'archived' ? 'Ancien programme' : 'En cours'}</Badge>
            <span>
              {program.clientName ?? 'Modèle réutilisable'} · {program.weeks.length} semaine{program.weeks.length > 1 ? 's' : ''}
              {program.startDate ? ` · début le ${formatDayMonth(program.startDate)}` : ''}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2.5 pt-2">
          <SaveBadge state={state} onRetry={() => void retry()} />
          {!isTemplate && unpublishedReady >= 2 && (
            <Button onClick={publishAll} busy={action.isPending}>
              <Send className="size-4" aria-hidden="true" />
              Envoyer les {unpublishedReady} semaines prêtes
            </Button>
          )}
          {!isTemplate && (
            <Button onClick={() => setTemplateName(program.title)}>
              <Layers className="size-4" aria-hidden="true" />
              <span className="max-sm:sr-only">Enregistrer comme modèle</span>
            </Button>
          )}
          {!isTemplate && (
            <Button variant="danger" onClick={removeProgram} aria-label="Supprimer ce programme" title="Supprimer ce programme">
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </header>

      {/* ── La semaine : la choisir, l'envoyer, la supprimer, en ajouter une ── */}
      <section aria-label="Semaines" className="flex flex-col gap-4 rounded-2xl bg-ink p-4 text-white sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" aria-label="Semaine précédente" disabled={week.position === 1} onClick={() => setWeekId(program.weeks[week.position - 2].id)} className={darkIcon}>
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 flex-col gap-0.5 px-1">
              <h2 className="display text-[28px] leading-none sm:text-[32px]">
                Semaine {week.position}
                <span className="ml-1.5 text-[20px] text-white/45">/ {program.weeks.length}</span>
              </h2>
              <span className="text-sm text-white/70">
                {dates ? `du ${formatDayMonth(dates.from)} au ${formatDayMonth(dates.to)} · ` : ''}
                {isTemplate ? 'modèle' : week.publishedAt ? `envoyée à ${clientFirstName}` : weekEmpty ? 'vide' : `prête, ${clientFirstName} ne la voit pas encore`}
              </span>
            </div>
            <button type="button" aria-label="Semaine suivante" disabled={week.position === program.weeks.length} onClick={() => setWeekId(program.weeks[week.position].id)} className={darkIcon}>
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            {!isTemplate && week.publishedAt && (
              <Button onClick={() => publish(false)} busy={action.isPending}>
                <Undo2 className="size-4" aria-hidden="true" />
                Retirer
              </Button>
            )}
            {!isTemplate && !week.publishedAt && !weekEmpty && (
              <Button variant="primary" onClick={() => publish(true)} busy={action.isPending}>
                <Send className="size-4" aria-hidden="true" />
                Envoyer la semaine
              </Button>
            )}
            {program.weeks.length > 1 && (
              <button type="button" onClick={removeWeek} aria-label={`Supprimer la semaine ${week.position}`} title="Supprimer la semaine" className={cx(darkIcon, 'hover:text-[#ff8a8a]')}>
                <Trash2 className="size-[18px]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
        <nav aria-label="Choisir la semaine" className="-mx-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]">
          {program.weeks.map((w) => {
            const on = w.id === week.id;
            const ready = w.workouts.some(filled);
            const status = w.publishedAt ? 'envoyée' : ready ? 'prête' : 'vide';
            return (
              <button
                key={w.id}
                type="button"
                aria-pressed={on}
                aria-label={`Semaine ${w.position}, ${status}`}
                title={`Semaine ${w.position} · ${status}`}
                onClick={() => setWeekId(w.id)}
                className={cx('relative flex size-11 shrink-0 items-center justify-center rounded-xl text-[15px] font-bold transition', on ? 'bg-brand text-on-brand' : 'bg-white/10 text-white hover:bg-white/20')}
              >
                {w.position}
                {(w.publishedAt || ready) && <span aria-hidden="true" className={cx('absolute bottom-1.5 size-1.5 rounded-full', w.publishedAt ? 'bg-drop' : on ? 'bg-ink' : 'bg-brand')} />}
              </button>
            );
          })}
        </nav>
          <button type="button" aria-label="Ajouter une semaine" title="Ajouter une semaine" disabled={action.isPending} onClick={() => action.mutate(async () => setWeekId((await api<{ id: string }>(`/coach/programs/${program.id}/weeks`, { body: {} })).id))} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-white/35 text-white/80 hover:border-white hover:text-white disabled:opacity-50">
            <Plus className="size-5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* ── Les séances de cette semaine ── */}
      <section aria-label={`Séances de la semaine ${week.position}`} className="flex flex-col gap-5 rounded-2xl border border-line bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-2.5">
          <span className="text-[13px] font-bold uppercase tracking-wide text-mute">Séances de la semaine {week.position}</span>
          <div role="tablist" aria-label="Séances" className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 [scrollbar-width:none] sm:flex-wrap">
            {week.workouts.map((w) => {
              const on = w.id === workout.id;
              return (
                <button key={w.id} type="button" role="tab" aria-selected={on} onClick={() => setSlot(w.position)} className={cx('flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold transition', on ? 'bg-ink text-white' : 'bg-soft text-ink-2 hover:bg-line')}>
                  Séance {w.position}
                  {w.logStatus === 'done' && <Check className="size-4" strokeWidth={3} aria-label="faite par le client" />}
                </button>
              );
            })}
            {week.workouts.length < 14 && (
              <button type="button" aria-label="Ajouter une séance" title="Ajouter une séance" onClick={() => action.mutate(async () => void (await api(`/coach/weeks/${week.id}/workouts`, { body: {} }), setSlot(week.workouts.length + 1)))} className="flex size-11 shrink-0 items-center justify-center rounded-full border border-dashed border-line-2 text-ink-2 hover:border-ink hover:text-ink">
                <Plus className="size-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-line pt-5">
          <span className="display shrink-0 text-[26px]">Séance {workout.position}</span>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Nom de la séance (facultatif)</span>
            <input
              value={draft?.title ?? workout.title}
              onChange={(e) => edit(workout, { title: e.target.value })}
              placeholder="+ ajouter un nom"
              maxLength={80}
              className="w-full max-w-md rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-[17px] font-semibold placeholder:font-normal placeholder:text-mute hover:border-line-2 focus:border-ink focus:bg-white focus:outline-none"
            />
          </label>
          {workout.logStatus === null && (
            <Button size="sm" onClick={() => setImporting(true)} className="shrink-0">
              <Download className="size-4" aria-hidden="true" />
              <span className="max-sm:sr-only">Importer</span>
            </Button>
          )}
          {week.workouts.length > 1 && workout.logStatus === null && (
            <Button size="sm" variant="danger" onClick={removeWorkout} className="shrink-0" aria-label={`Supprimer la séance ${workout.position}`} title="Supprimer la séance">
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>

        {workout.logStatus && (
          <p className="rounded-xl bg-rest-soft p-3.5 text-[15px] text-rest-dark">
            {workout.logStatus === 'done' ? `${clientFirstName} a déjà fait cette séance. Tu peux la modifier, mais ce qu'il a fait reste noté avec la prescription de ce jour-là.` : `${clientFirstName} a commencé cette séance : évite de la bouleverser maintenant.`}
          </p>
        )}
        {draft?.error && <ErrorNote error={new Error(draft.error)} retry={() => void retry()} />}

        <WorkoutGrid key={workout.id} content={content} onChange={(next) => edit(workout, { content: next })} library={library.data ?? []} unit={program.clientUnit} />
      </section>

      <ImportModal
        open={importing}
        onClose={() => setImporting(false)}
        current={program}
        target={{ ...workout, empty: !filled(workout) }}
        onImport={(source) => {
          const from = drafts[source.id]?.content ?? source.content;
          const picked = source.blockId ? from.blocks.find((b) => b.id === source.blockId) : undefined;
          if (picked) {
            const next = structuredClone(content);
            insertBlock(next, cloneBlock(picked));
            edit(workout, { content: next });
            toast(`Bloc « ${blockTitle(picked)} » ajouté à la séance ${workout.position}.`);
            return;
          }
          const copy = structuredClone(from);
          copy.blocks = copy.blocks.map(cloneBlock);
          edit(workout, { title: (draft?.title ?? workout.title) || (drafts[source.id]?.title ?? source.title), content: copy });
          toast(`Séance importée dans la séance ${workout.position}.`);
        }}
      />
      <Modal
        open={templateName !== null}
        onClose={() => setTemplateName(null)}
        title="Enregistrer comme modèle"
        footer={
          <>
            <Button onClick={() => setTemplateName(null)}>Annuler</Button>
            <Button variant="primary" busy={action.isPending} disabled={!templateName?.trim()} onClick={saveAsTemplate}>
              Enregistrer
            </Button>
          </>
        }
      >
        <Field label="Nom du modèle" hint="Toutes les semaines et les séances sont copiées. Tu pourras le réutiliser pour n'importe quel client.">
          <Input value={templateName ?? ''} onChange={(e) => setTemplateName(e.target.value)} maxLength={120} autoFocus />
        </Field>
      </Modal>
    </>
  );
}
