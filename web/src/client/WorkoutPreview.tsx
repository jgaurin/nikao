import { useQueryClient } from '@tanstack/react-query';
import { MessageSquareText, Pencil, Play, Repeat } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import type { MyHome, MyWorkout, PreviousPerf } from '../../../shared/api.ts';
import { formatDayMonth } from '../../../shared/dates.ts';
import { emptySet, type LogData, type SetEntry } from '../../../shared/log.ts';
import { formatLoad, formatNumber, fromUnit, parseLoad, parseLoadKg, parsePct, prettyDuration, roundLoad, toUnit, type LoadUnit } from '../../../shared/parse.ts';
import { FORMAT_HINTS, FORMAT_LABELS, blockTitle, filledBlocks, formatText, isCircuit, isFilledItem, namedLines, plannedRounds, setPlan, type BlockKind, type SetPlan, type WorkoutBlock, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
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

/** Ce qui est prévu pour un exercice, en une ligne : « 3 × 5 · RPE 9 · récup 2 à 5 min ». Série par série : rien, chaque série l'écrit. */
export function PlanLine({ item, line, home, block }: { item: WorkoutItem; line: WorkoutLine; home: MyHome; block: WorkoutBlock }) {
  const circuit = isCircuit(block);
  if (line.rows && !circuit) return null;
  const sets = item.sets.trim();
  const amount = line.reps ? (/^[\d\sàa–-]+$/.test(line.reps) && (circuit || !sets) ? `${line.reps} rép.` : line.reps) : prettyDuration(line.time);
  const computed = !line.load ? loadFromPct(line.pctRm, line.exerciseId, home) : null;
  const parts = [
    !circuit && sets ? (/^\d+$/.test(sets) && amount ? `${sets} × ${amount}` : [sets, amount].filter(Boolean).join(' · ')) : amount,
    line.reps && line.time ? prettyDuration(line.time) : '',
    line.distance,
    line.intensity,
    line.load && loadText(line.load, home.unit),
    line.pctRm && `${line.pctRm.replace(/\s*%$/, '')} %1RM${computed !== null ? ` ≈ ${formatLoad(computed, home.unit)}` : ''}`,
    line.rpe && `RPE ${line.rpe}`,
    line.rir && `RIR ${line.rir}`,
    // Hors circuit, le tempo a son propre panneau (avec le bip).
    circuit && line.tempo && `tempo ${line.tempo}`,
    !circuit && item.rest && `récup ${prettyDuration(item.rest)}`,
  ].filter(Boolean);
  return parts.length ? <p className="text-[15px] font-semibold text-ink-2">{parts.join(' · ')}</p> : null;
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
                {!setPlan(item, line, i).reps.trim() && set.reps === null ? (
                  <span className="col-span-2 text-right text-[14px] text-mute">{prettyDuration(setPlan(item, line, i).time)}</span>
                ) : (
                <>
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
                </>
                )}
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
export function DoneSession({ workout, local, unit }: { workout: MyWorkout; local: LocalLog | null; unit: LoadUnit }) {
  const [correcting, setCorrecting] = useState(false);
  const logId = workout.log?.id;
  if (correcting && local) return <CorrectSets workout={workout} local={local} unit={unit} onDone={() => setCorrecting(false)} />;
  return (
    <>
      {logId ? <LogPanel logId={logId} hideTitle /> : <p className="rounded-xl bg-ok-soft p-3.5 text-[15px] font-semibold text-ok">Séance faite. Elle partira dès que tu auras du réseau.</p>}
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

/** Les anciens liens « /seance/… » mènent à la séance, dans l'onglet Programme : une séance ne s'affiche qu'à un endroit. */
export function SessionRedirect() {
  const { workoutId = '' } = useParams();
  return <Navigate to={`/programme?seance=${workoutId}`} replace />;
}
