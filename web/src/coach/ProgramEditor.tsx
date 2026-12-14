import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, CopyPlus, FolderInput, Layers, LoaderCircle, Plus, Send, Trash2, Undo2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ProgramDto, ProgramSummary, WeekDto, WorkoutDto } from '../../../shared/api.ts';
import { formatDayMonth, todayIso, weekDates, weekPositionAt } from '../../../shared/dates.ts';
import { PROGRESS_STEPS, canProgress, progressLabel, type Progress } from '../../../shared/progress.ts';
import { FORMAT_LABELS, blockTitle, cloneBlock, countItems, emptyContent, filledBlocks, insertBlock, isFilledItem, type WorkoutBlock, type WorkoutContent } from '../../../shared/workout.ts';
import { api, errorMessage } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { Badge, Button, Checkbox, ErrorNote, Field, GrowField, Input, Modal, Pills, Select, Spinner, useFeedback } from '../ui.tsx';
import { exercisesQuery } from './ClientPage.tsx';
import { GiveModal } from './GiveModal.tsx';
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
  // Enregistré : rien à dire. Pendant l'enregistrement, un simple indicateur.
  if (state === 'saved') return null;
  return (
    <span role="status" title="Enregistrement…" className="inline-flex min-h-9 items-center text-mute">
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      <span className="sr-only">Enregistrement…</span>
    </span>
  );
}

/* ───────── Importer une séance (d'un programme, d'un modèle ou de la même semaine) ───────── */

type ImportChoice = { title: string; content: WorkoutContent; whole: boolean; picked: Set<string> };

function ImportModal({ open, onClose, current, target, onImport }: { open: boolean; onClose: () => void; current: ProgramDto; target: WorkoutDto & { empty: boolean }; onImport: (choice: ImportChoice) => void }) {
  const targets = useQuery({ queryKey: ['coach', 'program-targets'], queryFn: () => api<ProgramSummary[]>('/coach/program-targets'), enabled: open });
  const [programId, setProgramId] = useState('');
  const [weekId, setWeekId] = useState('');
  const [workoutId, setWorkoutId] = useState('');
  const [whole, setWhole] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const chosen = programId || current.id;
  const other = useQuery({ queryKey: programKey(chosen), queryFn: () => api<ProgramDto>(`/coach/programs/${chosen}`), enabled: open && chosen !== current.id });
  const program = chosen === current.id ? current : other.data;
  const weeks = (program?.weeks ?? []).filter((w) => w.workouts.some((x) => x.itemCount > 0 && x.id !== target.id));
  const week = weeks.find((w) => w.id === weekId) ?? weeks.find((w) => w.workouts.some((x) => x.id === target.id)) ?? weeks[0];
  const sessions = (week?.workouts ?? []).filter((x) => x.itemCount > 0 && x.id !== target.id);
  const source = sessions.find((x) => x.id === workoutId) ?? sessions[0];
  const blocks = source ? filledBlocks(source.content) : [];
  const locked = target.logStatus !== null;

  useEffect(() => {
    if (open) {
      setProgramId('');
      setWeekId('');
      setWorkoutId('');
      setWhole(true);
      setPicked(new Set());
    }
  }, [open]);
  useEffect(() => setPicked(new Set()), [source?.id]);

  const toggle = (ids: string[], on: boolean) =>
    setPicked((old) => {
      const next = new Set(old);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  const count = picked.size;
  const label = (w: WorkoutDto) => `Séance ${w.position}${w.title ? ` · ${w.title}` : ''}`;
  const choice = (on: boolean, title: string, detail: string, click: () => void) => (
    <button type="button" aria-pressed={on} onClick={click} className={cx('flex flex-col items-center gap-0.5 rounded-xl border bg-white px-3 py-3 text-center', on ? 'border-2 border-ink' : 'border-line-2 hover:bg-soft')}>
      <strong className="text-[15px]">{title}</strong>
      <span className="text-xs text-mute">{detail}</span>
    </button>
  );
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
            disabled={!source || locked || (!whole && !count)}
            onClick={() => {
              onImport({ title: source!.title, content: source!.content, whole, picked });
              onClose();
            }}
          >
            {whole ? 'Importer la séance' : `Ajouter ${count} exercice${count > 1 ? 's' : ''}`}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {choice(whole, 'Toute la séance', 'remplace la séance', () => setWhole(true))}
        {choice(!whole, 'Un morceau', "s'ajoute à la séance", () => setWhole(false))}
      </div>
      <Field label="Depuis">
        <Select
          value={chosen}
          onChange={(e) => {
            setProgramId(e.target.value);
            setWeekId('');
            setWorkoutId('');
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
            <Select value={source?.id ?? ''} onChange={(e) => setWorkoutId(e.target.value)}>
              {sessions.map((w) => (
                <option key={w.id} value={w.id}>
                  {label(w)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {!whole && source && (
        <div className="flex max-h-[40vh] flex-col gap-1 overflow-y-auto rounded-xl border border-line bg-white p-3">
          {blocks.map((b) => {
            const ids = b.items.filter(isFilledItem).map((i) => i.id);
            const all = ids.every((id) => picked.has(id));
            return (
              <div key={b.id} className="flex flex-col gap-0.5">
                <label className="flex min-h-9 items-center gap-2.5 font-bold">
                  <input type="checkbox" checked={all} onChange={(e) => toggle(ids, e.target.checked)} className="size-[18px] accent-brand" />
                  {blockTitle(b)}
                  {b.format !== 'classic' && <span className="text-[13px] font-medium text-mute">{FORMAT_LABELS[b.format]}</span>}
                </label>
                {b.items.filter(isFilledItem).map((item) => (
                  <label key={item.id} className="ml-7 flex min-h-9 items-center gap-2.5 text-[15px]">
                    <input type="checkbox" checked={picked.has(item.id)} onChange={(e) => toggle([item.id], e.target.checked)} className="size-[18px] accent-brand" />
                    {item.lines.map((l) => l.name).filter(Boolean).join(' + ')}
                  </label>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {locked ? (
        <p className="rounded-xl bg-danger-soft p-3.5 text-[15px] text-danger">Le client a déjà commencé cette séance : on ne la modifie plus.</p>
      ) : (
        whole && !target.empty && source && <p className="rounded-xl bg-warn-soft p-3.5 text-[15px] text-warn-dark">Les exercices actuels de la séance {target.position} seront remplacés.</p>
      )}
    </Modal>
  );
}

/** Ajoute à une séance les exercices cochés d'une autre : un bloc entier est copié tel quel, sinon les exercices
 *  rejoignent le premier bloc du même type (créé au besoin, avec le même format). Nouveaux identifiants partout. */
function importPart(target: WorkoutContent, source: WorkoutContent, picked: Set<string>): WorkoutContent {
  const next = structuredClone(target);
  for (const block of source.blocks) {
    const items = block.items.filter((i) => picked.has(i.id));
    if (!items.length) continue;
    const copy = cloneBlock({ ...block, items });
    if (items.length === block.items.filter(isFilledItem).length) {
      insertBlock(next, copy);
      continue;
    }
    const host = next.blocks.find((b) => b.kind === block.kind && b.format === block.format);
    if (host) host.items.push(...copy.items);
    else insertBlock(next, copy);
  }
  return next;
}

/* ───────── Copier en progressant : un peu plus de charge, ou une répétition, à chaque semaine ───────── */

type CopyChoice = { weekIds: string[]; addNew: boolean; progress: Progress | null };

/** Les pas possibles pour ces séances : rien si elles n'ont ni charge ni répétitions chiffrées. */
function ProgressPicker({ contents, unit, value, onChange }: { contents: WorkoutContent[]; unit: ProgramDto['clientUnit']; value: Progress | null; onChange: (p: Progress | null) => void }) {
  const can = contents.map(canProgress);
  const steps: Progress[] = [
    ...(can.some((c) => c.load) ? PROGRESS_STEPS[unit].map((amount): Progress => ({ by: 'load', amount, unit })) : []),
    ...(can.some((c) => c.reps) ? [{ by: 'reps', amount: 1, unit } satisfies Progress] : []),
  ];
  if (!steps.length) return null;
  const options = [{ value: '', label: 'Identique' }, ...steps.map((p) => ({ value: JSON.stringify(p), label: progressLabel(p) }))];
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold">Progression chaque semaine</span>
      <Pills label="Progression chaque semaine" options={options} value={value ? JSON.stringify(value) : ''} onChange={(v) => onChange(v ? (JSON.parse(v) as Progress) : null)} className="flex-wrap" />
    </div>
  );
}

/** Ce que chaque semaine choisie aura en plus : 1 pas pour la première après celle d'origine, 2 pour la suivante… */
function stepsFor(program: ProgramDto, from: number, chosen: string[], progress: Progress | null): (weekId: string | null) => string {
  const later = program.weeks.filter((w) => w.position > from && chosen.includes(w.id)).map((w) => w.id);
  return (weekId) => {
    const rank = weekId === null ? later.length : later.indexOf(weekId);
    return progress && rank >= 0 ? progressLabel(progress, rank + 1) : '';
  };
}

/* ───────── Copier une semaine vers d'autres ───────── */

function CopyWeekModal({ open, onClose, program, week, contents, filled, busy, onCopy }: { open: boolean; onClose: () => void; program: ProgramDto; week: WeekDto; contents: WorkoutContent[]; filled: (w: WorkoutDto) => boolean; busy: boolean; onCopy: (choice: CopyChoice) => void }) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [addNew, setAddNew] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  useEffect(() => {
    if (!open) return;
    // Par défaut : la semaine suivante, ou une nouvelle s'il n'y en a pas.
    const next = program.weeks.find((w) => w.position === week.position + 1 && !w.workouts.some((x) => x.logStatus));
    setChosen(new Set(next ? [next.id] : []));
    setAddNew(!next);
    setProgress(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const others = program.weeks.filter((w) => w.id !== week.id);
  const replaced = others.filter((w) => chosen.has(w.id) && w.workouts.some(filled)).map((w) => w.position);
  const count = chosen.size + (addNew ? 1 : 0);
  const later = others.filter((w) => w.position > week.position && !w.workouts.some((x) => x.logStatus)).map((w) => w.id);
  const all = later.length > 1 && later.every((id) => chosen.has(id));
  const step = stepsFor(program, week.position, [...chosen], progress);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Copier la semaine ${week.position}`}
      footer={
        <>
          <Button onClick={onClose}>Annuler</Button>
          <Button variant="primary" busy={busy} disabled={!count} onClick={() => onCopy({ weekIds: [...chosen], addNew, progress })}>
            {count > 1 ? `Copier dans ${count} semaines` : 'Copier'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
        {others.map((w) => {
          const locked = w.workouts.some((x) => x.logStatus);
          const on = chosen.has(w.id);
          return (
            <button
              key={w.id}
              type="button"
              disabled={locked}
              aria-pressed={on}
              title={locked ? 'Déjà commencée par le client' : w.workouts.some(filled) ? 'Ses séances seront remplacées' : 'Vide'}
              onClick={() =>
                setChosen((old) => {
                  const next = new Set(old);
                  if (next.has(w.id)) next.delete(w.id);
                  else next.add(w.id);
                  return next;
                })
              }
              className={cx('flex h-12 flex-col items-center justify-center rounded-xl text-[15px] font-bold transition disabled:cursor-not-allowed disabled:opacity-35', on ? 'bg-ink text-white' : w.workouts.some(filled) ? 'bg-soft hover:bg-line' : 'border border-dashed border-line-2 hover:border-ink')}
            >
              S{w.position}
              {on && step(w.id) && <span className="text-[12px] font-semibold leading-tight">{step(w.id)}</span>}
            </button>
          );
        })}
        <button type="button" aria-pressed={addNew} onClick={() => setAddNew(!addNew)} className={cx('flex h-12 flex-col items-center justify-center rounded-xl text-[13px] font-bold', addNew ? 'bg-ink text-white' : 'border border-dashed border-line-2 text-mute hover:border-ink hover:text-ink')}>
          {addNew && step(null) ? null : <Plus className="size-4" aria-hidden="true" />}
          <span className="leading-tight">Nouvelle</span>
          {addNew && step(null) && <span className="text-[12px] font-semibold leading-tight">{step(null)}</span>}
        </button>
      </div>
      {later.length > 1 && <Checkbox checked={all} onChange={(e) => setChosen(new Set(e.target.checked ? later : []))} label="Toutes les semaines suivantes" />}
      <ProgressPicker contents={contents} unit={program.clientUnit} value={progress} onChange={setProgress} />
      {replaced.length > 0 && <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-dark">Les séances de la semaine {replaced.join(', ')} seront remplacées.</p>}
    </Modal>
  );
}

/* ───────── Copier une séance vers d'autres semaines ───────── */

function CopySessionModal({ open, onClose, program, week, workout, content, busy, onCopy }: { open: boolean; onClose: () => void; program: ProgramDto; week: WeekDto; workout: WorkoutDto; content: WorkoutContent; busy: boolean; onCopy: (choice: CopyChoice) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [addNew, setAddNew] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  useEffect(() => {
    if (!open) return;
    // Par défaut : toutes les semaines suivantes encore à venir, le cas le plus courant.
    setChosen(program.weeks.filter((w) => w.position === week.position + 1).map((w) => w.id));
    setAddNew(false);
    setProgress(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const later = program.weeks.filter((w) => w.position > week.position).map((w) => w.id);
  const all = later.length > 1 && later.every((id) => chosen.includes(id));
  const count = chosen.length + (addNew ? 1 : 0);
  const step = stepsFor(program, week.position, chosen, progress);
  const cell = (on: boolean) => cx('flex h-12 flex-col items-center justify-center rounded-xl text-[15px] font-bold transition', on ? 'bg-ink text-white' : 'bg-white ring-1 ring-line-2 hover:ring-ink');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Copier « ${workout.title || `Séance ${workout.position}`} »`}
      footer={
        <Button variant="primary" className="w-full" busy={busy} disabled={!count} onClick={() => onCopy({ weekIds: chosen, addNew, progress })}>
          <CopyPlus className="size-4" aria-hidden="true" />
          {count > 1 ? `Copier dans ${count} semaines` : 'Copier'}
        </Button>
      }
    >
      <div role="group" aria-label="Semaines" className="grid grid-cols-4 gap-2">
        {program.weeks.map((w) => {
          const on = chosen.includes(w.id);
          return (
            <button key={w.id} type="button" aria-pressed={on} aria-label={`Semaine ${w.position}${w.id === week.id ? ' (la même)' : ''}`} onClick={() => setChosen(on ? chosen.filter((id) => id !== w.id) : [...chosen, w.id])} className={cell(on)}>
              S{w.position}
              {on && step(w.id) && <span className="text-[12px] font-semibold leading-tight">{step(w.id)}</span>}
            </button>
          );
        })}
        <button type="button" aria-pressed={addNew} onClick={() => setAddNew(!addNew)} aria-label="Une nouvelle semaine" className={cell(addNew)}>
          <Plus className="size-4" aria-hidden="true" />
          {addNew && step(null) && <span className="text-[12px] font-semibold leading-tight">{step(null)}</span>}
        </button>
      </div>
      {later.length > 1 && <Checkbox checked={all} onChange={(e) => setChosen(e.target.checked ? later : [])} label="Toutes les semaines suivantes" />}
      <ProgressPicker contents={[content]} unit={program.clientUnit} value={progress} onChange={setProgress} />
      <p className="text-sm text-mute">Rien n'est remplacé : la copie s'ajoute.</p>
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
  const [copying, setCopying] = useState(false);
  const [copyingSession, setCopyingSession] = useState(false);
  const [giving, setGiving] = useState(false);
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
      title: isTemplate ? 'Supprimer ce modèle ?' : 'Supprimer ce programme ?',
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

  const addWorkout = () => action.mutate(async () => void (await api(`/coach/weeks/${week.id}/workouts`, { body: {} }), setSlot(week.workouts.length + 1)));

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
      toast('Modèle enregistré : tu le retrouves dans « Modèles ».');
    });
  };

  const unpublishedReady = program.weeks.filter((w) => !w.publishedAt && w.workouts.some(filled)).length;
  const weekState = (w: WeekDto): 'done' | 'sent' | 'ready' | 'empty' => {
    const ready = w.workouts.filter(filled);
    if (!ready.length) return 'empty';
    if (ready.every((x) => x.logStatus === 'done')) return 'done';
    return w.publishedAt ? 'sent' : 'ready';
  };
  const STATE_LABEL = { done: 'faite', sent: 'envoyée', ready: 'à envoyer', empty: 'vide' } as const;

  /** Copie les séances de cette semaine dans les semaines choisies (et/ou une nouvelle à la fin), avec une progression au choix. */
  const copyWeek = (choice: CopyChoice) =>
    action.mutate(async () => {
      const { positions } = await api<{ positions: number[] }>(`/coach/weeks/${week.id}/copy`, { body: choice });
      setCopying(false);
      toast(positions.length > 1 ? `Semaine ${week.position} copiée dans ${positions.length} semaines.` : `Semaine ${week.position} copiée dans la semaine ${positions[0]}.`);
    });

  /** Copie la séance ouverte dans les semaines choisies : une place vide, sinon à la fin. Rien n'est remplacé. */
  const copySession = (choice: CopyChoice) =>
    action.mutate(async () => {
      const res = await api<{ weekId: string; position: number }[]>(`/coach/workouts/${workout.id}/copy`, { body: choice });
      setCopyingSession(false);
      const here = res.find((r) => r.weekId === week.id);
      if (here) setSlot(here.position);
      toast(res.length > 1 ? `Séance copiée dans ${res.length} semaines.` : 'Séance copiée.');
    });

  /** On donne toujours la dernière version : les brouillons sont enregistrés avant. */
  const openGive = async () => {
    if (await flush()) setGiving(true);
    else toast("Certaines modifications n'ont pas pu être enregistrées. Vérifie ta connexion puis réessaie.", 'error');
  };

  const icon = 'flex size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-2 hover:bg-soft disabled:opacity-30 lg:size-9';
  const sessionName = (w: WorkoutDto) => (drafts[w.id]?.title ?? w.title) || `Séance ${w.position}`;
  const back = program.clientId ? `/coach/clients/${program.clientId}` : '/coach/modeles';

  return (
    <div className="-mx-4 -mt-6 flex flex-col sm:-mx-8 sm:-mt-8 lg:-mb-8 lg:grid lg:min-h-dvh lg:grid-cols-[288px_minmax(0,1fr)]">
      {/* ── Le programme : semaines, séances de la semaine, envoi ── */}
      <aside aria-label="Programme" className="flex flex-col border-b border-line bg-white lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="flex items-start gap-2.5 border-b border-line p-4">
          <Link to={back} aria-label="Retour" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-bold text-white">
            {program.clientName ? program.clientName.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase() : <Layers className="size-4" aria-hidden="true" />}
          </Link>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate px-0 text-[13px] text-mute">{program.clientName ?? 'Modèle'}</span>
            <div className="-ml-1.5">
              <GrowField label="Nom du programme" value={title ?? program.title} onValue={setTitle} onDone={saveTitle} maxLength={120} className="display text-[22px]" />
            </div>
          </div>
        </div>
        {/* Dupliquer tout le programme : pour d'autres clients, ou comme modèle. */}
        <div className="flex gap-2 border-b border-line px-4 py-3">
          <Button variant={isTemplate ? 'primary' : 'outline'} onClick={() => void openGive()} className="min-w-0 flex-1 whitespace-nowrap px-2">
            <UserPlus className="size-4" aria-hidden="true" />
            {isTemplate ? 'Donner à un client' : 'Donner'}
          </Button>
          {!isTemplate && (
            <>
              <Button onClick={() => setTemplateName(program.title)} title="Enregistrer comme modèle" className="min-w-0 flex-1 whitespace-nowrap px-2">
                <Layers className="size-4" aria-hidden="true" />
                Modèle
              </Button>
              <Button onClick={removeProgram} aria-label="Supprimer ce programme" title="Supprimer ce programme" className="w-11 shrink-0 px-0 hover:text-danger">
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </>
          )}
        </div>

        <div className="flex flex-col gap-2.5 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-bold uppercase tracking-wide text-mute">Semaines</span>
            {program.startDate && program.weeks.length > 0 && <span className="text-[12px] text-mute">{formatDayMonth(program.startDate)} → {formatDayMonth(weekDates(program.startDate, program.weeks.length).to)}</span>}
          </div>
          <nav aria-label="Choisir la semaine" className="grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
            {program.weeks.map((w) => {
              const on = w.id === week.id;
              const st = weekState(w);
              return (
                <button
                  key={w.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={`Semaine ${w.position}, ${STATE_LABEL[st]}`}
                  title={`Semaine ${w.position} · ${STATE_LABEL[st]}`}
                  onClick={() => setWeekId(w.id)}
                  className={cx(
                    'relative flex h-11 items-center justify-center rounded-[10px] text-[14px] lg:h-10 font-bold transition',
                    on ? 'bg-brand text-on-brand' : st === 'done' ? 'bg-ok-soft text-ok' : st === 'empty' ? 'border border-dashed border-line-2 text-mute' : 'bg-soft hover:bg-line',
                  )}
                >
                  {w.position}
                </button>
              );
            })}
            <button type="button" aria-label="Ajouter une semaine" title="Ajouter une semaine" disabled={action.isPending} onClick={() => action.mutate(async () => setWeekId((await api<{ id: string }>(`/coach/programs/${program.id}/weeks`, { body: {} })).id))} className="flex h-11 items-center justify-center rounded-[10px] border border-dashed lg:h-10 border-line-2 text-mute hover:border-ink hover:text-ink disabled:opacity-50">
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </nav>
        </div>

        <div className="flex flex-col gap-3 border-t border-line p-4">
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="display whitespace-nowrap text-[24px]">Semaine {week.position}</h2>
              {dates && <span className="text-[12px] text-mute">{formatDayMonth(dates.from)} → {formatDayMonth(dates.to)}</span>}
            </div>
            <div className="ml-auto flex">
              <button type="button" onClick={() => setCopying(true)} aria-label="Copier cette semaine" title="Copier cette semaine vers…" disabled={weekEmpty || action.isPending} className={icon}>
                <CopyPlus className="size-[18px]" aria-hidden="true" />
              </button>
              {program.weeks.length > 1 && (
                <button type="button" onClick={removeWeek} aria-label={`Supprimer la semaine ${week.position}`} title="Supprimer la semaine" className={cx(icon, 'hover:text-danger')}>
                  <Trash2 className="size-[18px]" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          {/* Téléphone : des numéros, comme chez le client ; la séance ouverte est juste en dessous. */}
          <div role="group" aria-label="Choisir la séance" className="grid grid-cols-5 gap-1.5 lg:hidden">
            {week.workouts.map((w) => (
              <button key={w.id} type="button" aria-pressed={w.id === workout.id} aria-label={`Séance ${w.position}${w.logStatus === 'done' ? ', faite' : filled(w) ? '' : ', vide'}`} onClick={() => setSlot(w.position)} className={cx('relative flex h-11 items-center justify-center rounded-[10px] text-[15px] font-bold', w.id === workout.id ? 'bg-brand text-on-brand' : w.logStatus === 'done' ? 'bg-ok-soft text-ok' : filled(w) ? 'bg-soft' : 'border border-dashed border-line-2 text-mute')}>
                {w.position}
                {w.logStatus === 'done' && <Check className="absolute right-1 top-1 size-3.5" strokeWidth={3} aria-hidden="true" />}
              </button>
            ))}
            {week.workouts.length < 14 && (
              <button type="button" onClick={addWorkout} aria-label="Ajouter une séance" className="flex h-11 items-center justify-center rounded-[10px] border border-dashed border-line-2 text-mute">
                <Plus className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <div role="tablist" aria-label="Séances" className="flex flex-col gap-1.5">
            {week.workouts.map((w) => {
              const on = w.id === workout.id;
              const count = drafts[w.id] ? countItems(drafts[w.id].content) : w.itemCount;
              const circle = (
                <span aria-hidden="true" className={cx('flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-bold', w.logStatus === 'done' ? 'bg-ok-soft text-ok' : on ? 'bg-brand text-on-brand' : 'bg-soft text-ink-2')}>
                  {w.logStatus === 'done' ? <Check className="size-4" strokeWidth={3} /> : w.position}
                </span>
              );
              const status = w.logStatus === 'done' ? 'faite' : w.logStatus === 'in_progress' ? 'en cours' : count ? `${count} exercice${count > 1 ? 's' : ''}` : 'vide';
              // La séance ouverte : son nom se modifie ici même.
              if (on) {
                return (
                  <div key={w.id} role="tab" aria-selected className="flex min-w-0 items-center gap-2.5 rounded-xl bg-soft px-2.5 py-1.5 ring-1 ring-line-2">
                    {circle}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="-mx-1.5">
                        <GrowField label="Nom de la séance" value={draft?.title ?? workout.title} onValue={(title) => edit(workout, { title })} placeholder={`Séance ${w.position}`} maxLength={80} className="text-[15px] font-semibold placeholder:text-ink focus:placeholder:text-mute lg:text-[14px]" />
                      </span>
                      <span className="truncate text-[12px] text-mute max-lg:hidden">{status}</span>
                    </span>
                    {filled(workout) && (
                      <button type="button" onClick={() => setCopyingSession(true)} aria-label={`Copier la séance ${w.position}`} title="Copier la séance vers…" className="flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-white lg:size-9">
                        <CopyPlus className="size-4" aria-hidden="true" />
                      </button>
                    )}
                    {week.workouts.length > 1 && workout.logStatus === null && (
                      <button type="button" onClick={removeWorkout} aria-label={`Supprimer la séance ${w.position}`} title="Supprimer la séance" className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-white lg:size-9 hover:text-danger">
                        <Trash2 className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              }
              return (
                <button key={w.id} type="button" role="tab" aria-selected={false} onClick={() => setSlot(w.position)} className="flex min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-paper max-lg:hidden">
                  {circle}
                  <span className="flex min-w-0 flex-col">
                    <span className="break-words text-[14px] font-semibold leading-snug">{sessionName(w)}</span>
                    <span className="truncate text-[12px] text-mute">{status}</span>
                  </span>
                </button>
              );
            })}
            {week.workouts.length < 14 && (
              <button type="button" onClick={addWorkout} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-semibold text-mute hover:bg-paper hover:text-ink max-lg:hidden">
                <span className="flex size-7 items-center justify-center rounded-full border border-dashed border-line-2">
                  <Plus className="size-4" aria-hidden="true" />
                </span>
                Ajouter une séance
              </button>
            )}
          </div>
          {!isTemplate &&
            (week.publishedAt ? (
              <div className="flex items-center gap-2 rounded-xl bg-ok-soft px-3 py-2">
                <Send className="size-4 text-ok" aria-hidden="true" />
                <span className="flex-1 text-[13px] font-bold text-ok">Envoyée à {clientFirstName}</span>
                <button type="button" onClick={() => publish(false)} title={`Retirer : ${clientFirstName} ne la verra plus`} aria-label="Retirer la semaine" className="flex size-11 items-center justify-center rounded-lg text-ok hover:bg-white/60 lg:size-9">
                  <Undo2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              !weekEmpty && (
                <Button variant="primary" onClick={() => publish(true)} busy={action.isPending}>
                  <Send className="size-4" aria-hidden="true" />
                  Envoyer à {clientFirstName}
                </Button>
              )
            ))}
          {!isTemplate && unpublishedReady >= 2 && (
            <button type="button" onClick={publishAll} className="self-start text-[13px] font-semibold text-brand-dark hover:underline">
              Envoyer les {unpublishedReady} semaines prêtes
            </button>
          )}
        </div>
      </aside>

      {/* ── La séance ── */}
      <section aria-label={sessionName(workout)} className="flex min-w-0 flex-col">


        <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4 px-4 pt-5 pb-28 sm:px-8 lg:pb-12">
          {/* Pas de bande en haut : juste le bouton Importer (et l'enregistrement en cours, s'il y en a un). */}
          <div className="flex items-center justify-end gap-2 empty:hidden">
            <SaveBadge state={state} onRetry={() => void retry()} />
            {workout.logStatus === null && (
              <Button size="sm" onClick={() => setImporting(true)} title="Importer une séance entière ou un morceau">
                <FolderInput className="size-4" aria-hidden="true" />
                Importer
              </Button>
            )}
          </div>
          {workout.logStatus && (
            <p className="rounded-xl bg-warn-soft px-3.5 py-2.5 text-[14px] font-semibold text-warn-dark">
              {workout.logStatus === 'done' ? `Déjà faite par ${clientFirstName} : tes changements ne touchent pas ce qui est noté.` : `${clientFirstName} est en train de la faire.`}
            </p>
          )}
          {draft?.error && <ErrorNote error={new Error(draft.error)} retry={() => void retry()} />}
          <WorkoutGrid key={workout.id} content={content} onChange={(next) => edit(workout, { content: next })} library={library.data ?? []} unit={program.clientUnit} previous={workout.logStatus === 'done' ? undefined : program.previous} />
        </div>
      </section>

      <ImportModal
        open={importing}
        onClose={() => setImporting(false)}
        current={program}
        target={{ ...workout, empty: !filled(workout) }}
        onImport={(choice) => {
          if (!choice.whole) {
            edit(workout, { content: importPart(content, choice.content, choice.picked) });
            toast(`${choice.picked.size} exercice${choice.picked.size > 1 ? 's' : ''} ajouté${choice.picked.size > 1 ? 's' : ''} à la séance ${workout.position}.`);
            return;
          }
          edit(workout, { title: (draft?.title ?? workout.title) || choice.title, content: { blocks: choice.content.blocks.map(cloneBlock) } });
          toast(`Séance importée dans la séance ${workout.position}.`);
        }}
      />
      <CopySessionModal open={copyingSession} onClose={() => setCopyingSession(false)} program={program} week={week} workout={workout} content={content} busy={action.isPending} onCopy={copySession} />
      <GiveModal source={giving ? { id: program.id, title: program.title, clientId: program.clientId } : null} onClose={() => setGiving(false)} />
      <CopyWeekModal open={copying} onClose={() => setCopying(false)} program={program} week={week} contents={week.workouts.map((w) => drafts[w.id]?.content ?? w.content)} filled={filled} busy={action.isPending} onCopy={copyWeek} />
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
    </div>
  );
}
