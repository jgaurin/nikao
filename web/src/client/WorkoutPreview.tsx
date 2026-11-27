import { useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Pencil, Play, Repeat } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { MyHome, MyWorkout, PreviousPerf } from '../../../shared/api.ts';
import { formatDayMonth } from '../../../shared/dates.ts';
import { emptySet, type LogData, type SetEntry } from '../../../shared/log.ts';
import { formatLoad, formatNumber, fromUnit, parseLoad, parseLoadKg, parsePct, prettyDuration, roundLoad, toUnit, type LoadUnit } from '../../../shared/parse.ts';
import { FORMAT_HINTS, FORMAT_LABELS, blockTitle, filledBlocks, formatText, isCircuit, isFilledItem, namedLines, plannedRounds, type BlockKind, type SetPlan, type WorkoutBlock, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { SetTagBadge } from '../shared/SetTag.tsx';
import { cx } from '../lib/format.ts';
import { removeLocal, syncNow, useLocalLog, writeLocal, type LocalLog } from '../lib/logStore.ts';
import { api, errorMessage } from '../lib/api.ts';
import { ExerciseThumbButton } from './ExerciseSheet.tsx';
import { ExerciseTitle } from '../shared/Video.tsx';
import { exerciseImages } from '../../../shared/bank.ts';
import { Button, Card, EmptyState, ErrorNote, Spinner, useFeedback } from '../ui.tsx';
import { earlierToDo, findWorkout, sessionName, sessionState, useHome } from './data.ts';
import { ScreenHeader } from './Home.tsx';
import { LogPanel } from './Pages.tsx';

export const BLOCK_STYLE: Record<BlockKind, { dot: string; text: string; soft: string }> = {
  warmup: {
    dot: 'bg-warmup',
    text: 'text-warmup-dark',
    soft: 'bg-warmup-soft',
  },
  main: { dot: 'bg-brand', text: 'text-brand-dark', soft: 'bg-brand-soft' },
  cooldown: {
    dot: 'bg-cooldown',
    text: 'text-cooldown-dark',
    soft: 'bg-cooldown-soft',
  },
};

/** Ce que le client avait fait la dernière fois sur cet exercice, série par série (« 30 kg × 12 »). */
export function previousSets(perf: PreviousPerf | undefined, unit: LoadUnit = 'kg'): { on: string; sets: string[] } | null {
  const sets = perf?.sets.filter((s) => !s.isDrop) ?? [];
  if (!perf || !sets.length) return null;
  return {
    on: perf.on,
    sets: sets.map((s) => (s.loadKg !== null ? `${formatLoad(s.loadKg, unit)} × ${s.reps}` : `${s.reps} rép.`)),
  };
}

/** Charge conseillée à partir d'un %1RM et du 1RM connu du client (en kg). */
export function loadFromPct(pctRm: string, exerciseId: string | null, home: MyHome): number | null {
  const pct = parsePct(pctRm);
  const oneRm = exerciseId ? home.oneRms[exerciseId] : undefined;
  return pct && oneRm ? roundLoad((oneRm * pct) / 100) : null;
}

/** La charge écrite par le coach, convertie si le client compte dans l'autre unité : « 90 kg (≈ 198,5 lb) ». */
export function loadText(text: string, unit: LoadUnit): string {
  const load = parseLoad(text);
  const kg = parseLoadKg(text);
  return load && kg !== null && load.unit !== unit ? `${text} (≈ ${formatLoad(kg, unit)})` : text;
}

const chip = 'rounded-lg border border-line-2 bg-white px-2.5 py-1 text-[13px] font-semibold';

/** Les cases d'une série (ou de toutes les séries quand elles sont identiques), en étiquettes lisibles. */
function PlanChips({ plan, exerciseId, home, rest = true }: { plan: SetPlan; exerciseId: string | null; home: MyHome; rest?: boolean }) {
  const computed = !plan.load ? loadFromPct(plan.pctRm, exerciseId, home) : null;
  return (
    <>
      {plan.reps && <span className={chip}>{/^[\d\sàa–-]+$/.test(plan.reps) ? `${plan.reps} répétitions` : plan.reps}</span>}
      {plan.time && <span className={chip}>{prettyDuration(plan.time)}</span>}
      {plan.distance && <span className={chip}>{plan.distance}</span>}
      {plan.intensity && <span className={chip}>Intensité : {plan.intensity}</span>}
      {plan.load && <span className={chip}>{loadText(plan.load, home.unit)}</span>}
      {plan.rpe && <span className={chip}>RPE {plan.rpe}</span>}
      {plan.rir && <span className={chip}>RIR {plan.rir}</span>}
      {plan.pctRm && (
        <span className={chip}>
          {plan.pctRm.replace(/\s*%$/, '')} %1RM
          {computed !== null ? ` ≈ ${formatLoad(computed, home.unit)}` : ''}
        </span>
      )}
      {plan.tempo && <span className={chip}>Tempo {plan.tempo}</span>}
      {rest && plan.rest && <span className="rounded-lg bg-rest px-2.5 py-1 text-[13px] font-semibold">Récup {prettyDuration(plan.rest)}</span>}
    </>
  );
}

const linePlan = (item: WorkoutItem, line: WorkoutLine): SetPlan => ({
  tag: null,
  reps: line.reps,
  time: line.time,
  distance: line.distance,
  load: line.load,
  intensity: line.intensity,
  rpe: line.rpe,
  rir: line.rir ?? '',
  pctRm: line.pctRm,
  tempo: line.tempo,
  rest: item.rest,
});

/** La prescription d'un exercice : ses étiquettes, ou la liste de ses séries quand elles sont détaillées. */
export function Chips({ item, line, home, block }: { item: WorkoutItem; line: WorkoutLine; home: MyHome; block: WorkoutBlock }) {
  const circuit = isCircuit(block);
  if (line.rows && !circuit) {
    const superset = item.lines.length > 1;
    return (
      <div className="flex flex-col gap-1.5">
        <ol className="flex flex-col gap-1">
          {line.rows.map((row, i) => (
            <li key={row.id} className="flex flex-wrap items-center gap-1.5 rounded-lg bg-soft/70 px-2 py-1.5">
              <span className="w-7 text-[13px] font-extrabold text-ink-2">S{i + 1}</span>
              {row.tag && <SetTagBadge tag={row.tag} />}
              <PlanChips plan={{ ...row, rest: superset ? '' : row.rest }} exerciseId={line.exerciseId} home={home} />
            </li>
          ))}
        </ol>
        {superset && item.rest && <span className="self-start rounded-lg bg-rest px-2.5 py-1 text-[13px] font-semibold">Récup {prettyDuration(item.rest)}</span>}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {!circuit && item.sets && <span className={chip}>{/^\d+$/.test(item.sets.trim()) ? `${item.sets} série${item.sets.trim() === '1' ? '' : 's'}` : `Séries : ${item.sets}`}</span>}
      <PlanChips plan={linePlan(item, line)} exerciseId={line.exerciseId} home={home} rest={!circuit} />
    </div>
  );
}

/** Le format d'un bloc circuit, en clair : « AMRAP : le plus de tours possible en 8 min ». */
export function FormatBanner({ block }: { block: WorkoutBlock }) {
  if (!isCircuit(block)) return null;
  const text = formatText(block);
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-ink px-3.5 py-2.5 text-white">
      <Repeat className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] font-bold">
          {FORMAT_LABELS[block.format]}
          {text ? ` : ${text}` : ''}
        </span>
        <span className="text-[13px] text-white/75">{FORMAT_HINTS[block.format]}</span>
      </span>
    </div>
  );
}

/** Consignes, dernière performance (série par série) et vidéo d'un exercice. `previous: false` : déjà montrée série par série. */
export function LineExtras({ line, home, previous: showPrevious = true }: { line: WorkoutLine; home: MyHome; previous?: boolean }) {
  const info = line.exerciseId ? home.exercises[line.exerciseId] : undefined;
  const previous = showPrevious ? previousSets(line.exerciseId ? home.previous[line.exerciseId] : undefined, home.unit) : null;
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
function CorrectSets({ workout, local, unit, onDone }: { workout: MyWorkout; local: LocalLog; unit: LoadUnit; onDone: () => void }) {
  const { toast } = useFeedback();
  const qc = useQueryClient();
  const [data, setData] = useState<LogData>(() => structuredClone(local.data));
  const items = filledBlocks(workout.content).flatMap((block) => block.items.filter(isFilledItem).map((item) => ({ block, item })));

  const setsOf = (block: WorkoutBlock, item: WorkoutItem, line: WorkoutLine): SetEntry[] => {
    const saved = data.items[item.id]?.lines[line.id]?.sets ?? [];
    const count = Math.max(plannedRounds(block, item), saved.length);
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
      {items.map(({ block, item }) =>
        namedLines(item).map((line) => (
          <Card key={line.id} className="flex flex-col gap-2 p-3.5">
            <h3 className="text-[17px] font-bold">{line.name}</h3>
            {setsOf(block, item, line).map((set, i) => (
              <div key={i} className="grid grid-cols-[auto_1fr_1fr] items-center gap-2">
                <label className="flex min-h-11 items-center gap-2 pr-1 text-[15px] font-semibold">
                  <input type="checkbox" checked={set.done} onChange={(e) => change(item, line, i, { done: e.target.checked })} className="size-5 accent-[var(--color-ink)]" />
                  {isCircuit(block) ? 'Tour' : 'Série'} {i + 1}
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    inputMode="decimal"
                    aria-label={`Charge de la série ${i + 1}, ${line.name}`}
                    value={set.load === null ? '' : formatNumber(toUnit(set.load, unit)).replace(',', '.')}
                    onChange={(e) =>
                      change(item, line, i, {
                        load: ((v) => (v === null ? null : fromUnit(v, unit)))(number(e.target.value, true)),
                        done: true,
                      })
                    }
                    className="min-h-11 w-full min-w-0 rounded-lg border border-line-2 bg-white px-2 text-center text-[16px]"
                  />
                  <span className="text-sm text-mute">{unit}</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    inputMode="numeric"
                    aria-label={`Répétitions de la série ${i + 1}, ${line.name}`}
                    value={set.reps ?? ''}
                    onChange={(e) =>
                      change(item, line, i, {
                        reps: number(e.target.value, false),
                        done: true,
                      })
                    }
                    className="min-h-11 w-full min-w-0 rounded-lg border border-line-2 bg-white px-2 text-center text-[16px]"
                  />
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
function DoneSession({ workout, local, unit }: { workout: MyWorkout; local: LocalLog | null; unit: LoadUnit }) {
  const [correcting, setCorrecting] = useState(false);
  const logId = workout.log?.id;
  if (correcting && local) return <CorrectSets workout={workout} local={local} unit={unit} onDone={() => setCorrecting(false)} />;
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
/** Le contenu d'une séance, bloc par bloc : chaque exercice avec sa miniature (qui ouvre sa fiche) et ce qui est prévu. */
export function SessionBody({ workout, home }: { workout: MyWorkout; home: MyHome }) {
  return (
    <>
      {filledBlocks(workout.content).map((block) => {
        const items = block.items.filter(isFilledItem);
        return (
          <section key={block.id} aria-label={blockTitle(block)} className="flex flex-col gap-2">
            <h2 className={cx('flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wide', BLOCK_STYLE[block.kind].text)}>
              <span className={cx('size-2.5 rounded-full', BLOCK_STYLE[block.kind].dot)} aria-hidden="true" />
              {blockTitle(block)}
            </h2>
            <FormatBanner block={block} />
            {items.map((item) => {
              const lines = namedLines(item);
              return (
                <Card key={item.id} className={cx('flex flex-col gap-3 p-3.5', lines.length > 1 && 'border-warmup/40')}>
                  {lines.length > 1 && <span className="self-start rounded-md bg-warmup px-2 py-0.5 text-xs font-extrabold text-white">Biset : enchaîne les {lines.length} exercices</span>}
                  {lines.map((line) => (
                    <div key={line.id} className="flex flex-col gap-2">
                      <div className="flex items-center gap-3">
                        <ExerciseThumbButton name={line.name} exerciseId={line.exerciseId} note={item.note} className="size-12" />
                        <h3 className="min-w-0 flex-1 text-[17px] font-bold leading-tight">{line.name}</h3>
                      </div>
                      <Chips item={item} line={line} home={home} block={block} />
                      <LineExtras line={line} home={home} />
                    </div>
                  ))}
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
      })}
    </>
  );
}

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
        <ScreenHeader title="Séance" back="/accueil" />
        <main className="px-4">
          {home.isError ? <ErrorNote error={home.error} retry={() => home.refetch()} /> : <EmptyState title="Séance introuvable">Elle a peut-être été retirée de ton programme. Reviens à l'accueil pour voir tes séances.</EmptyState>}
        </main>
      </>
    );
  }
  const { week, workout } = found;
  const state = sessionState(workout, local);
  // Les séances se suivent dans l'ordre prévu par le coach.
  const before = state === 'todo' ? earlierToDo(week, workout.id) : null;
  const abandon = async () => {
    const ok = await confirm({
      title: 'Abandonner cette séance ?',
      body: 'Tout ce que tu as noté pour cette séance sera effacé. Tu pourras la recommencer plus tard.',
      confirmLabel: 'Abandonner',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/me/workouts/${workout.id}/log`, { method: 'DELETE' });
      removeLocal(workout.id);
      void home.refetch();
      navigate('/accueil', { replace: true });
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  if (state === 'done') {
    return (
      <>
        <ScreenHeader title={sessionName(workout)} subtitle={`Semaine ${week.position} · ${formatDayMonth(week.from)} au ${formatDayMonth(week.to)}`} back="/accueil" />
        <main className="flex flex-col gap-4 px-4 pb-28">
          <DoneSession workout={workout} local={local} unit={home.data.unit} />
        </main>
      </>
    );
  }

  return (
    <>
      <ScreenHeader title={sessionName(workout)} subtitle={`Semaine ${week.position} · ${formatDayMonth(week.from)} au ${formatDayMonth(week.to)}`} back="/accueil" />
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

        {state === 'empty' ? <EmptyState title="Séance en préparation">{home.data.coachFirstName} n'a pas encore rempli cette séance. Elle apparaîtra ici dès qu'elle est prête.</EmptyState> : <SessionBody workout={workout} home={home.data} />}
        {state === 'in_progress' && (
          <button type="button" onClick={() => void abandon()} className="self-center py-2 text-sm font-semibold text-danger">
            Abandonner cette séance
          </button>
        )}
      </main>

      {state !== 'empty' && (
        <div className="fixed inset-x-0 bottom-[76px] z-20 mx-auto max-w-xl border-t border-line bg-paper/95 px-4 py-2 backdrop-blur">
          <Link to="go" className={cx('flex min-h-[54px] items-center justify-center gap-2 rounded-2xl text-base font-extrabold shadow-lg', before ? 'border border-line-2 bg-white text-ink' : 'bg-brand text-on-brand')}>
            <Play className="size-4 fill-current" aria-hidden="true" />
            {state === 'in_progress' ? 'Reprendre la séance' : before ? 'Commencer quand même' : 'Commencer la séance'}
          </Link>
        </div>
      )}
    </>
  );
}
