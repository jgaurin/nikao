import { useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Pencil, Play } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { MyHome, MyWorkout, PreviousPerf } from '../../../shared/api.ts';
import { formatDayMonth } from '../../../shared/dates.ts';
import { emptySet, plannedSets, type LogData, type SetEntry } from '../../../shared/log.ts';
import { formatKg, parsePct, prettyDuration, roundLoad } from '../../../shared/parse.ts';
import { BLOCK_KINDS, BLOCK_LABELS, isFilledItem, type BlockKind, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { cx } from '../lib/format.ts';
import { removeLocal, syncNow, useLocalLog, writeLocal, type LocalLog } from '../lib/logStore.ts';
import { api, errorMessage } from '../lib/api.ts';
import { ExerciseTitle } from '../shared/Video.tsx';
import { Button, Card, EmptyState, ErrorNote, Spinner, useFeedback } from '../ui.tsx';
import { earlierToDo, findWorkout, sessionName, sessionState, useHome } from './data.ts';
import { ScreenHeader } from './Home.tsx';
import { LogPanel } from './Pages.tsx';

export const BLOCK_STYLE: Record<BlockKind, { dot: string; text: string; soft: string }> = {
  warmup: { dot: 'bg-warmup', text: 'text-warmup-dark', soft: 'bg-warmup-soft' },
  main: { dot: 'bg-brand', text: 'text-brand-dark', soft: 'bg-brand-soft' },
  cooldown: { dot: 'bg-cooldown', text: 'text-cooldown-dark', soft: 'bg-cooldown-soft' },
};

/** Ce que le client avait fait la dernière fois sur cet exercice, série par série (« 30 kg × 12 »). */
export function previousSets(perf: PreviousPerf | undefined): { on: string; sets: string[] } | null {
  const sets = perf?.sets.filter((s) => !s.isDrop) ?? [];
  if (!perf || !sets.length) return null;
  return { on: perf.on, sets: sets.map((s) => (s.loadKg !== null ? `${formatKg(s.loadKg)} × ${s.reps}` : `${s.reps} rép.`)) };
}

export function loadFromPct(line: WorkoutLine, home: MyHome): number | null {
  const pct = parsePct(line.pctRm);
  const oneRm = line.exerciseId ? home.oneRms[line.exerciseId] : undefined;
  return pct && oneRm ? roundLoad((oneRm * pct) / 100) : null;
}

export function Chips({ item, line, home }: { item: WorkoutItem; line: WorkoutLine; home: MyHome }) {
  const chip = 'rounded-lg border border-line-2 bg-white px-2.5 py-1 text-[13px] font-semibold';
  const computed = !line.load ? loadFromPct(line, home) : null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {item.sets && <span className={chip}>{/^\d+$/.test(item.sets.trim()) ? `${item.sets} série${item.sets.trim() === '1' ? '' : 's'}` : `Séries : ${item.sets}`}</span>}
      {line.reps && <span className={chip}>{/^[\d\sàa–-]+$/.test(line.reps) ? `${line.reps} répétitions` : line.reps}</span>}
      {line.time && <span className={chip}>{prettyDuration(line.time)}</span>}
      {line.distance && <span className={chip}>{line.distance}</span>}
      {line.intensity && <span className={chip}>Intensité : {line.intensity}</span>}
      {line.rpe && <span className={chip}>RPE {line.rpe}</span>}
      {line.load && <span className={chip}>{line.load}</span>}
      {line.pctRm && (
        <span className={chip}>
          {line.pctRm.replace(/\s*%$/, '')} % du 1RM{computed !== null ? ` ≈ ${formatKg(computed)}` : ''}
        </span>
      )}
      {line.tempo && <span className={chip}>Tempo {line.tempo}</span>}
      {item.rest && <span className="rounded-lg bg-rest px-2.5 py-1 text-[13px] font-semibold">Récup {prettyDuration(item.rest)}</span>}
    </div>
  );
}

/** Consignes, dernière performance (série par série) et vidéo d'un exercice. `previous: false` : déjà montrée série par série. */
export function LineExtras({ line, home, previous: showPrevious = true }: { line: WorkoutLine; home: MyHome; previous?: boolean }) {
  const info = line.exerciseId ? home.exercises[line.exerciseId] : undefined;
  const previous = showPrevious ? previousSets(line.exerciseId ? home.previous[line.exerciseId] : undefined) : null;
  if (!info && !previous) return null;
  return (
    <div className="flex flex-col gap-1.5">
      {info?.cues && <p className="text-sm text-ink-2">{info.cues}</p>}
      {previous && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-mute">La dernière fois · {formatDayMonth(previous.on)}</span>
          <div className="flex flex-wrap gap-1.5">
            {previous.sets.map((text, i) => (
              <span key={i} className="rounded-lg bg-soft px-2.5 py-1 text-[13px] font-semibold tabular-nums">
                <span className="text-mute">S{i + 1}</span> {text}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Corriger une séance faite : une ligne par série, charge et répétitions modifiables directement. */
function CorrectSets({ workout, local, onDone }: { workout: MyWorkout; local: LocalLog; onDone: () => void }) {
  const { toast } = useFeedback();
  const qc = useQueryClient();
  const [data, setData] = useState<LogData>(() => structuredClone(local.data));
  const items = BLOCK_KINDS.flatMap((kind) => workout.content[kind].filter(isFilledItem));

  const setsOf = (item: WorkoutItem, line: WorkoutLine): SetEntry[] => {
    const saved = data.items[item.id]?.lines[line.id]?.sets ?? [];
    const count = Math.max(plannedSets(item), saved.length);
    return Array.from({ length: count }, (_, i) => saved[i] ?? emptySet());
  };
  const change = (item: WorkoutItem, line: WorkoutLine, i: number, patch: Partial<SetEntry>) =>
    setData((old) => {
      const next = structuredClone(old);
      const itemLog = (next.items[item.id] ??= { skipped: false, lines: {} });
      itemLog.skipped = false;
      const sets = (itemLog.lines[line.id] ??= { sets: [] }).sets;
      while (sets.length <= i) sets.push(emptySet());
      Object.assign(sets[i], patch);
      return next;
    });
  const number = (text: string, decimals: boolean): number | null => {
    const value = Number(text.replace(',', '.'));
    return text.trim() === '' || !Number.isFinite(value) ? null : decimals ? value : Math.round(value);
  };

  const save = () => {
    writeLocal({ ...local, data });
    void syncNow().then(() => qc.invalidateQueries({ queryKey: ['me'] }));
    toast('Corrections enregistrées.');
    onDone();
  };

  return (
    <>
      <p className="rounded-xl bg-soft p-3.5 text-[15px] text-ink-2">Corrige les charges et les répétitions. Coche ou décoche une série pour dire si tu l'as faite.</p>
      {items.map((item) =>
        item.lines
          .filter((l) => l.name.trim())
          .map((line) => (
            <Card key={line.id} className="flex flex-col gap-2 p-3.5">
              <h3 className="text-[17px] font-bold">{line.name}</h3>
              {setsOf(item, line).map((set, i) => (
                <div key={i} className="grid grid-cols-[auto_1fr_1fr] items-center gap-2">
                  <label className="flex min-h-11 items-center gap-2 pr-1 text-[15px] font-semibold">
                    <input type="checkbox" checked={set.done} onChange={(e) => change(item, line, i, { done: e.target.checked })} className="size-5 accent-[var(--color-ink)]" />
                    Série {i + 1}
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input inputMode="decimal" aria-label={`Charge de la série ${i + 1}, ${line.name}`} value={set.load ?? ''} onChange={(e) => change(item, line, i, { load: number(e.target.value, true), done: true })} className="min-h-11 w-full min-w-0 rounded-lg border border-line-2 bg-white px-2 text-center text-[16px]" />
                    <span className="text-sm text-mute">kg</span>
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input inputMode="numeric" aria-label={`Répétitions de la série ${i + 1}, ${line.name}`} value={set.reps ?? ''} onChange={(e) => change(item, line, i, { reps: number(e.target.value, false), done: true })} className="min-h-11 w-full min-w-0 rounded-lg border border-line-2 bg-white px-2 text-center text-[16px]" />
                    <span className="text-sm text-mute">rép.</span>
                  </label>
                </div>
              ))}
            </Card>
          )),
      )}
      <div className="fixed inset-x-0 bottom-[76px] z-20 mx-auto grid max-w-xl grid-cols-[auto_1fr] gap-2 border-t border-line bg-paper/95 px-4 py-2 backdrop-blur">
        <Button size="lg" onClick={onDone}>
          Annuler
        </Button>
        <Button size="lg" variant="primary" onClick={save}>
          Enregistrer
        </Button>
      </div>
    </>
  );
}

/** Une séance faite : ce qui a été fait, les messages avec le coach, et « Corriger ». */
function DoneSession({ workout, local }: { workout: MyWorkout; local: LocalLog | null }) {
  const [correcting, setCorrecting] = useState(false);
  const logId = workout.log?.id;
  if (correcting && local) return <CorrectSets workout={workout} local={local} onDone={() => setCorrecting(false)} />;
  return (
    <>
      {logId ? <LogPanel logId={logId} hideTitle /> : <p className="rounded-xl bg-ok-soft p-3.5 text-[15px] font-semibold text-ok">Séance faite : elle sera envoyée à ton coach dès que tu auras du réseau.</p>}
      {local && (
        <div className="fixed inset-x-0 bottom-[76px] z-20 mx-auto max-w-xl border-t border-line bg-paper/95 px-4 py-2 backdrop-blur">
          <Button size="lg" className="w-full" onClick={() => setCorrecting(true)}>
            <Pencil className="size-4" aria-hidden="true" />
            Corriger mes séries
          </Button>
        </div>
      )}
    </>
  );
}

/** Aperçu d'une séance avant de la commencer (ou ce qui a été fait, si elle est déjà faite). */
export function WorkoutPreview() {
  const { workoutId = '' } = useParams();
  const home = useHome();
  const local = useLocalLog(workoutId);
  const found = findWorkout(home.data, workoutId);
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();

  if (home.isPending) return <Spinner />;
  if (!home.data || !found) {
    return (
      <>
        <ScreenHeader title="Séance" back="/" />
        <main className="px-4">{home.isError ? <ErrorNote error={home.error} retry={() => home.refetch()} /> : <EmptyState title="Séance introuvable">Elle a peut-être été retirée de ton programme. Reviens à l'accueil pour voir tes séances.</EmptyState>}</main>
      </>
    );
  }
  const { week, workout } = found;
  const state = sessionState(workout, local);
  // Les séances se suivent dans l'ordre prévu par le coach.
  const before = state === 'todo' ? earlierToDo(week, workout.id) : null;
  const abandon = async () => {
    const ok = await confirm({ title: 'Abandonner cette séance ?', body: 'Tout ce que tu as noté pour cette séance sera effacé. Tu pourras la recommencer plus tard.', confirmLabel: 'Abandonner', danger: true });
    if (!ok) return;
    try {
      await api(`/me/workouts/${workout.id}/log`, { method: 'DELETE' });
      removeLocal(workout.id);
      void home.refetch();
      navigate('/', { replace: true });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  if (state === 'done') {
    return (
      <>
        <ScreenHeader title={sessionName(workout)} subtitle={`Semaine ${week.position} · ${formatDayMonth(week.from)} au ${formatDayMonth(week.to)}`} back="/" />
        <main className="flex flex-col gap-4 px-4 pb-28">
          <DoneSession workout={workout} local={local} />
        </main>
      </>
    );
  }

  return (
    <>
      <ScreenHeader title={sessionName(workout)} subtitle={`Semaine ${week.position} · ${formatDayMonth(week.from)} au ${formatDayMonth(week.to)}`} back="/" />
      <main className="flex flex-col gap-4 px-4 pb-28">
        {before && (
          <p className="rounded-xl bg-rest-soft p-3.5 text-sm text-rest-dark">
            Les séances se font dans l'ordre : commence par la{' '}
            <Link to={`/seance/${before.id}`} className="font-bold underline underline-offset-2">
              séance {before.position}
            </Link>
            .
          </p>
        )}

        {state === 'empty' ? (
          <EmptyState title="Séance en préparation">{home.data.coachFirstName} n'a pas encore rempli cette séance. Elle apparaîtra ici dès qu'elle est prête.</EmptyState>
        ) : (
          BLOCK_KINDS.map((kind) => {
            const items = workout.content[kind].filter(isFilledItem);
            if (!items.length) return null;
            return (
              <section key={kind} aria-label={BLOCK_LABELS[kind]} className="flex flex-col gap-2">
                <h2 className={cx('flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wide', BLOCK_STYLE[kind].text)}>
                  <span className={cx('size-2.5 rounded-full', BLOCK_STYLE[kind].dot)} aria-hidden="true" />
                  {BLOCK_LABELS[kind]}
                </h2>
                {items.map((item) => {
                  const lines = item.lines.filter((l) => l.name.trim());
                  return (
                    <Card key={item.id} className={cx('flex flex-col gap-3 p-3.5', lines.length > 1 && 'border-warmup/40')}>
                      {lines.length > 1 && <span className="self-start rounded-md bg-warmup px-2 py-0.5 text-xs font-extrabold text-white">Biset : enchaîne les {lines.length} exercices</span>}
                      {lines.map((line) => (
                        <div key={line.id} className="flex flex-col gap-2">
                          <ExerciseTitle name={line.name} videoUrl={line.exerciseId ? home.data.exercises[line.exerciseId]?.videoUrl : undefined}>
                            <h3 className="pt-1.5 text-[17px] font-bold leading-tight">{line.name}</h3>
                          </ExerciseTitle>
                          <Chips item={item} line={line} home={home.data} />
                          <LineExtras line={line} home={home.data} />
                        </div>
                      ))}
                      {item.drop && (
                        <p className="rounded-xl bg-drop-soft px-3 py-2 text-sm">
                          <span>
                            Série dégressive après chaque série{item.drop.load ? ` : ${item.drop.load}` : ''}
                            {item.drop.reps ? `, ${item.drop.reps} répétitions` : ''}
                            {item.drop.rpe ? `, RPE ${item.drop.rpe}` : ''}.
                          </span>
                        </p>
                      )}
                      {item.note && (
                        <p className="flex items-start gap-2 text-sm text-ink-2">
                          <MessageSquareText className="mt-0.5 size-4 shrink-0 text-mute" aria-hidden="true" />
                          {item.note}
                        </p>
                      )}
                    </Card>
                  );
                })}
              </section>
            );
          })
        )}
        {state === 'in_progress' && (
          <button type="button" onClick={() => void abandon()} className="self-center py-2 text-sm font-semibold text-danger">
            Abandonner cette séance
          </button>
        )}
      </main>

      {state !== 'empty' && (
        <div className="fixed inset-x-0 bottom-[76px] z-20 mx-auto max-w-xl border-t border-line bg-paper/95 px-4 py-2 backdrop-blur">
          <Link to="go" className={cx('flex min-h-[54px] items-center justify-center gap-2 rounded-2xl text-base font-extrabold shadow-lg', before ? 'border border-line-2 bg-white text-ink' : 'bg-brand text-ink')}>
            <Play className="size-4 fill-current" aria-hidden="true" />
            {state === 'in_progress' ? 'Reprendre la séance' : before ? 'Commencer quand même' : 'Commencer la séance'}
          </Link>
        </div>
      )}
    </>
  );
}
