import { ArrowLeftRight, Check, ChevronLeft, ChevronRight, Info, Link2, MessageSquareText, Minus, Pause, Play, Plus, Repeat, RotateCcw, Send, Sparkles, Timer, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Photo } from '../shared/Media.tsx';
import { useNavigate, useParams } from 'react-router';
import type { MyHome } from '../../../shared/api.ts';
import { RPE_HINTS, applySwaps, doneSets, emptySet, summarizeLog, swapExercise, type LogData, type SetEntry } from '../../../shared/log.ts';
import { formatClock, formatLoad, formatMinutes, formatNumber, fromUnit, parseDuration, parseLoadKg, parseRange, parseTempo, roundLoad, toUnit, type LoadUnit, type Range } from '../../../shared/parse.ts';
import { BLOCK_KINDS, BLOCK_LABELS, SET_TAG_HINTS, SET_TAG_LABELS, blockRounds, blockTitle, filledBlocks, isCircuit, isFilledItem, lineSetCount, namedLines, plannedRounds, restAfter, setPlan, setPlanText, type SetPlan, type WorkoutBlock, type WorkoutContent, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { useUser } from '../lib/auth.tsx';
import { cx, formatVolume } from '../lib/format.ts';
import { mergeServer, readLocal, setStoreUser, useLocalLog, writeLocal, type LocalLog } from '../lib/logStore.ts';
import { beep, keepScreenOn, unlockAudio, vibrate } from '../lib/sound.ts';
import { Button, ErrorNote, Modal, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { findWorkout, sessionName, useHome } from './data.ts';
import { SyncBanner } from './Home.tsx';
import { SwapExercise } from './SwapExercise.tsx';
import { ExerciseThumbButton, useExerciseSheet } from './ExerciseSheet.tsx';
import { exerciseImages } from '../../../shared/bank.ts';
import { SetTagBadge } from '../shared/SetTag.tsx';
import { FormatBanner, PlanLine, loadFromPct, loadText, previousSets } from './WorkoutPreview.tsx';

/**
 * Une étape de la séance : un exercice d'un bloc classique, ou tout un bloc circuit (AMRAP, EMOM, fractionné…)
 * dont les exercices s'enchaînent tour après tour.
 */
type Step = { block: WorkoutBlock; items: WorkoutItem[]; circuit: boolean; id: string };

/** L'explication du type de série, dans la couleur de son étiquette. */
const TAG_BOX: Record<NonNullable<SetPlan['tag']>, string> = {
  ramp: 'bg-soft text-ink-2',
  top: 'bg-brand-soft text-brand-dark',
  backoff: 'bg-soft text-ink-2',
  drop: 'bg-soft text-ink-2',
};

const stepsOf = (content: WorkoutContent): Step[] =>
  filledBlocks(content).flatMap((block): Step[] => {
    const items = block.items.filter(isFilledItem);
    return isCircuit(block) ? [{ block, items, circuit: true, id: block.id }] : items.map((item) => ({ block, items: [item], circuit: false, id: item.id }));
  });

/** Une série « au temps » (vélo 3 min, gainage 30 s) : pas de charge ni de répétitions à noter. */
const timedSeconds = (plan: SetPlan): Range | null => (plan.reps.trim() ? null : parseDuration(plan.time));
const isCounted = (plan: SetPlan): boolean => plan.reps.trim() !== '';

const setsOf = (data: LogData, item: WorkoutItem, line: WorkoutLine): SetEntry[] => data.items[item.id]?.lines[line.id]?.sets ?? [];

/** Nombre de séries (ou de tours) à afficher : celles prévues, plus celles que le client a ajoutées. */
function roundsOf(data: LogData, step: Step): number {
  const logged = step.items.flatMap((item) => namedLines(item).map((l) => setsOf(data, item, l).length));
  const planned = step.circuit ? blockRounds(step.block) : plannedRounds(step.block, step.items[0]);
  return Math.max(planned, ...logged);
}

/** Biset : chaque exercice a son nombre de séries ; à la série i, seuls ceux qui en ont encore une sont concernés. */
const inRound = (step: Step, item: WorkoutItem, line: WorkoutLine, i: number): boolean => step.circuit || i >= plannedRounds(step.block, item) || i < lineSetCount(item, line);

const roundDone = (data: LogData, step: Step, i: number): boolean => step.items.every((item) => namedLines(item).every((l) => !inRound(step, item, l, i) || setsOf(data, item, l)[i]?.done));

function stepProgress(data: LogData, step: Step): { done: number; total: number; skipped: boolean } {
  const total = roundsOf(data, step);
  let done = 0;
  for (let i = 0; i < total; i++) if (roundDone(data, step, i)) done++;
  // Un AMRAP n'a pas de nombre de tours prévu : il est fait dès qu'un tour est noté.
  return { done, total: Math.max(total, 1), skipped: data.items[step.items[0].id]?.skipped ?? false };
}

type Shown = { load: number | null; reps: number | null };

/**
 * Ce qu'on propose pour une série pas encore validée : la série d'avant, sinon la charge
 * prescrite (ou calculée depuis le %1RM), sinon ce que le client avait fait la dernière fois.
 */
function shownValues(home: MyHome, data: LogData, item: WorkoutItem, line: WorkoutLine, i: number): Shown {
  const sets = setsOf(data, item, line);
  const entry = sets[i];
  if (entry?.done) return { load: entry.load, reps: entry.reps };
  const plan = setPlan(item, line, i);
  if (!isCounted(plan)) return { load: null, reps: null };

  // Une série détaillée garde sa propre charge : on ne recopie pas celle de la série d'avant (top set → back off).
  // Après un changement d'exercice, la série d'avant (et sa charge) n'est plus un repère.
  const last = data.items[item.id]?.lines[line.id]?.swaps?.at(-1)?.from === i ? undefined : sets[i - 1];
  const before = !line.rows && last?.done ? last : null;
  const history = (line.exerciseId ? home.previous[line.exerciseId]?.sets : undefined) ?? [];
  const past = history.filter((s) => !s.isDrop);
  const range = parseRange(plan.reps);
  const previousLoad = last?.done ? last.load : null;
  const prescribed = parseLoadKg(plan.load) ?? loadFromPct(plan.pctRm, line.exerciseId, home);
  if (line.rows) {
    // Série détaillée : ce que le coach a prévu pour cette série passe avant l'historique.
    const load = entry?.load ?? prescribed ?? (plan.tag === 'drop' && previousLoad !== null ? roundLoad(previousLoad * 0.75) : null) ?? past[i]?.loadKg ?? null;
    return { load, reps: entry?.reps ?? range?.max ?? (plan.tag === 'drop' ? null : past[i]?.reps) ?? null };
  }
  const load = entry?.load ?? before?.load ?? prescribed ?? past[i]?.loadKg ?? past[0]?.loadKg ?? null;
  const reps = entry?.reps ?? before?.reps ?? past[i]?.reps ?? range?.max ?? null;
  return { load, reps };
}

/** Une série validée sans rien toucher : ce qui était proposé. */
const doneEntry = (home: MyHome, data: LogData, item: WorkoutItem, line: WorkoutLine, i: number): Partial<SetEntry> => ({ done: true, ...shownValues(home, data, item, line, i) });

/* ───────── Petits contrôles ───────── */

function Stepper({ label, value, step, unit, onChange, compact }: { label: string; value: number | null; step: number; unit?: string; onChange: (v: number | null) => void; compact?: boolean }) {
  const [typing, setTyping] = useState<string | null>(null);
  const text = value === null ? '—' : `${formatNumber(value)}${unit ? ` ${unit}` : ''}`;
  const commit = () => {
    if (typing === null) return;
    const raw = typing.trim().replace(',', '.');
    const n = Number(raw);
    onChange(raw === '' || !Number.isFinite(n) || n < 0 ? null : Math.round(n * 100) / 100);
    setTyping(null);
  };
  const size = compact ? 'size-10' : 'size-11';
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-bold uppercase tracking-wide text-mute">{label}</span>
      <div className="flex items-center justify-between gap-1 rounded-xl bg-soft p-1">
        <button type="button" aria-label={`${label} : moins`} onClick={() => onChange(Math.max(0, (value ?? 0) - step))} className={cx(size, 'flex shrink-0 items-center justify-center rounded-[10px] bg-white text-ink active:bg-line')}>
          <Minus className="size-5" aria-hidden="true" />
        </button>
        {typing !== null ? (
          <input
            autoFocus
            inputMode="decimal"
            aria-label={label}
            value={typing}
            onChange={(e) => setTyping(e.target.value.replace(/[^\d.,]/g, ''))}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && commit()}
            className="display w-full min-w-0 rounded-lg bg-white py-1 text-center text-2xl focus:outline-none"
          />
        ) : (
          <button type="button" aria-label={`${label} : ${text}. Appuie pour saisir une valeur`} onClick={() => setTyping(value === null ? '' : formatNumber(value))} className="display min-h-11 min-w-0 flex-1 truncate text-center text-[26px]">
            {text}
          </button>
        )}
        <button type="button" aria-label={`${label} : plus`} onClick={() => onChange((value ?? 0) + step)} className={cx(size, 'flex shrink-0 items-center justify-center rounded-[10px] bg-white text-ink active:bg-line')}>
          <Plus className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

const loadStep = (value: number | null, unit: LoadUnit): number => (unit === 'lb' ? (value !== null && value < 45 ? 2.5 : 5) : value !== null && value < 20 ? 1 : 2.5);

function RpePicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-bold uppercase tracking-wide text-mute">Effort (RPE)</span>
      <div role="group" aria-label="RPE ressenti" className="grid grid-cols-5 gap-1.5">
        {[6, 7, 8, 9, 10].map((n) => (
          <button key={n} type="button" aria-pressed={value === n} onClick={() => onChange(value === n ? null : n)} className={cx('min-h-11 rounded-[10px] border text-base font-extrabold', value === n ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white text-ink')}>
            {n}
          </button>
        ))}
      </div>
      {value !== null && (
        <span className="text-[13px] text-ink-2">
          RPE {value} : {RPE_HINTS[value].toLowerCase()}
        </span>
      )}
    </div>
  );
}

/** Le tempo du coach, case par case, avec un bip pour tenir le rythme. */
function TempoPanel({ tempo }: { tempo: string }) {
  const phases = parseTempo(tempo);
  const [on, setOn] = useState(false);
  const [tick, setTick] = useState(0);
  const total = phases ? phases.reduce((a, b) => a + b, 0) : 0;

  useEffect(() => {
    if (!on || !phases || total === 0) return;
    const start = Date.now();
    let last = -1;
    const timer = setInterval(() => {
      const second = Math.floor((Date.now() - start) / 1000);
      if (second === last) return;
      last = second;
      setTick(second);
      // Bip aigu au début de chaque mouvement, bip grave sur les autres secondes.
      let t = second % total;
      let phaseStart = false;
      for (const p of phases) {
        if (p === 0) continue;
        if (t === 0) phaseStart = true;
        if (t < p) break;
        t -= p;
      }
      beep(phaseStart ? 1040 : 620, phaseStart ? 130 : 60, phaseStart ? 0.3 : 0.14);
    }, 100);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, tempo]);

  if (!phases) return null;
  let active = -1;
  if (on && total > 0) {
    let t = tick % total;
    for (let i = 0; i < 4; i++) {
      if (phases[i] === 0) continue;
      if (t < phases[i]) {
        active = i;
        break;
      }
      t -= phases[i];
    }
  }
  const labels = ['descente', 'pause', 'montée', 'pause'];
  return (
    <section aria-label={`Tempo ${tempo}`} className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1.5">
      <span className="col-span-2 text-xs font-bold uppercase tracking-wide text-mute">Tempo</span>
      <div className="grid grid-cols-4 gap-1">
        {phases.map((seconds, i) => (
          <span key={i} title={labels[i]} className={cx('flex min-h-11 flex-col items-center justify-center rounded-[10px] transition', i === active ? 'bg-ink text-white' : 'bg-soft')}>
            <span className="display text-[20px]">{seconds}</span>
            <span className={cx('text-[12px] font-semibold leading-tight', i === active ? 'text-white/80' : 'text-mute')}>{labels[i]}</span>
          </span>
        ))}
      </div>
      <button
        type="button"
        aria-pressed={on}
        aria-label="Bip du tempo"
        title="Bip du tempo"
        onClick={() => {
          unlockAudio();
          setTick(0);
          setOn(!on);
        }}
        className={cx('flex size-11 shrink-0 items-center justify-center rounded-[10px] border', on ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white')}
      >
        {on ? <Volume2 className="size-5" aria-hidden="true" /> : <VolumeX className="size-5" aria-hidden="true" />}
      </button>
    </section>
  );
}

/** Compte à rebours pour un exercice au temps. */
function Countdown({ seconds, onFinished }: { seconds: number; onFinished: () => void }) {
  const [end, setEnd] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (end === null) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= end) {
        clearInterval(timer);
        setEnd(null);
        beep(1040, 400, 0.35);
        vibrate([200, 100, 200]);
        onFinished();
      }
    }, 200);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end]);
  const left = end === null ? seconds : Math.max(0, Math.ceil((end - now) / 1000));
  return (
    <button
      type="button"
      onClick={() => {
        unlockAudio();
        setNow(Date.now());
        setEnd(end === null ? Date.now() + seconds * 1000 : null);
      }}
      className={cx('flex min-h-[52px] items-center justify-center gap-2 rounded-xl border text-base font-extrabold', end === null ? 'border-line-2 bg-white' : 'border-ink bg-ink text-white')}
    >
      <Timer className="size-5" aria-hidden="true" />
      {end === null ? `Lancer le chrono · ${formatClock(seconds)}` : `${formatClock(left)} · arrêter`}
    </button>
  );
}

/** Minuteur de récup : il compte depuis la fin de la série et prévient quand c'est reparti. */
function RestBar({ rest, onSkip }: { rest: { startedAt: number; range: Range }; onSkip: () => void }) {
  const [now, setNow] = useState(Date.now());
  const { min, max } = rest.range;
  useEffect(() => {
    const rang = { min: false, max: false };
    const timer = setInterval(() => {
      const seconds = (Date.now() - rest.startedAt) / 1000;
      if (seconds >= min && !rang.min) {
        rang.min = true;
        beep(880, 220, 0.35);
        vibrate(250);
      }
      if (max > min && seconds >= max && !rang.max) {
        rang.max = true;
        beep(880, 160, 0.35);
        setTimeout(() => beep(880, 160, 0.35), 240);
        vibrate([180, 100, 180]);
      }
      setNow(Date.now());
    }, 250);
    return () => clearInterval(timer);
  }, [rest.startedAt, min, max]);

  const elapsed = Math.max(0, (now - rest.startedAt) / 1000);
  const ready = elapsed >= min;
  const over = max > min && elapsed >= max;
  const message = over ? 'Récup maximale atteinte : on y retourne !' : ready ? (max > min ? `C'est reparti quand tu veux · jusqu'à ${formatClock(max)}` : "C'est reparti !") : `Récupère · prêt à ${formatClock(min)}`;
  return (
    <div role="timer" aria-label="Récupération" className={cx('flex items-center gap-3 rounded-2xl px-4 py-2.5 text-white', ready ? 'bg-ok' : 'bg-ink')}>
      <span className="display text-[40px] tabular-nums">{formatClock(elapsed)}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-[13px] font-semibold leading-tight">{message}</span>
        <span className="block h-1.5 overflow-hidden rounded-full bg-white/25">
          <span className="block h-full rounded-full bg-brand-light" style={{ width: `${Math.min(100, (elapsed / Math.max(max, 1)) * 100)}%` }} />
        </span>
      </div>
      <button type="button" onClick={onSkip} className="min-h-11 shrink-0 rounded-xl bg-white/15 px-3 text-sm font-bold">
        Passer
      </button>
    </div>
  );
}

/* ───────── Le chrono d'un bloc circuit ───────── */

/** Chrono qu'on peut mettre en pause : temps écoulé = cumul + course en cours. */
function useStopwatch() {
  const [state, setState] = useState<{ since: number | null; acc: number }>({ since: null, acc: 0 });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state.since === null) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [state.since]);
  const elapsed = (state.acc + (state.since !== null ? now - state.since : 0)) / 1000;
  return {
    elapsed,
    running: state.since !== null,
    started: state.since !== null || state.acc > 0,
    start: () => {
      unlockAudio();
      setNow(Date.now());
      setState((s) => ({ ...s, since: Date.now() }));
    },
    pause: () => setState((s) => ({ since: null, acc: s.acc + (s.since !== null ? Date.now() - s.since : 0) })),
    reset: () => setState({ since: null, acc: 0 }),
  };
}

type Segment = { start: number; end: number; kind: 'work' | 'rest'; round: number; label: string; lastOfRound: boolean };

/** Fractionné : pour chaque tour, effort puis récup sur chaque exercice, et la récup entre les tours à la fin du tour. */
function intervalSegments(block: WorkoutBlock, names: string[]): Segment[] {
  const work = parseDuration(block.work)?.max ?? 0;
  const rest = parseDuration(block.rest)?.max ?? 0;
  const between = parseDuration(block.restRounds)?.max ?? rest;
  const rounds = blockRounds(block);
  const list = names.length ? names : [''];
  const out: Segment[] = [];
  let t = 0;
  if (work <= 0) return out;
  for (let r = 0; r < rounds; r++) {
    list.forEach((name, j) => {
      const last = j === list.length - 1;
      out.push({ start: t, end: t + work, kind: 'work', round: r, label: name, lastOfRound: last });
      t += work;
      const pause = last ? (r === rounds - 1 ? 0 : between) : rest;
      if (pause > 0) {
        out.push({ start: t, end: t + pause, kind: 'rest', round: r, label: last ? 'Récup entre les tours' : 'Récup', lastOfRound: false });
        t += pause;
      }
    });
  }
  return out;
}

/**
 * Le chrono d'un bloc circuit. AMRAP : compte à rebours. EMOM : chaque intervalle bipe, le tour d'avant se coche.
 * Fractionné : effort / récup exercice par exercice, pause entre les tours, tours cochés tout seuls.
 * For time : le chrono monte jusqu'au dernier tour (ou au temps limite) et le temps est gardé.
 */
function BlockTimer({ block, names, done, recorded, onRound, onRecord }: { block: WorkoutBlock; names: string[]; done: boolean; recorded: number | undefined; onRound: (index: number) => void; onRecord: (seconds: number) => void }) {
  const watch = useStopwatch();
  const total = parseDuration(block.duration)?.max ?? 0;
  const every = parseDuration(block.every || '1 min')?.max ?? 60;
  const rounds = blockRounds(block);
  const segments = useMemo(() => (block.format === 'intervals' ? intervalSegments(block, names) : []), [block, names.join('|')]);
  const length = block.format === 'amrap' ? total : block.format === 'emom' ? (rounds ? rounds * every : total) : block.format === 'intervals' ? (segments.at(-1)?.end ?? 0) : total;
  const t = length ? Math.min(watch.elapsed, length) : watch.elapsed;
  const finished = length > 0 && watch.elapsed >= length;

  // Une phase = un intervalle (EMOM), un segment (fractionné) ; un bip et un vibreur à chaque changement.
  const phase = block.format === 'emom' ? Math.floor(t / every) + (finished ? 1 : 0) : block.format === 'intervals' ? (finished ? segments.length : segments.findIndex((sg) => t < sg.end)) : finished ? 1 : 0;
  const [mark, setMark] = useState(-1);
  useEffect(() => {
    if (!watch.started) return setMark(-1);
    if (phase === mark) return;
    const previous = mark;
    setMark(phase);
    if (previous === -1) return;
    if (finished) {
      beep(1040, 500, 0.35);
      vibrate([200, 100, 200]);
      watch.pause();
      if (block.format === 'fortime') onRecord(Math.round(length));
    } else beep(block.format === 'intervals' && segments[phase]?.kind === 'rest' ? 620 : 1040, 220, 0.35);
    vibrate(150);
    if (block.format === 'emom' && phase > previous) onRound(previous);
    if (block.format === 'intervals' && segments[previous]?.lastOfRound) onRound(segments[previous].round);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, watch.started]);

  // For time : le dernier tour coché arrête le chrono et garde le temps.
  useEffect(() => {
    if (block.format !== 'fortime' || !done || !watch.running) return;
    watch.pause();
    beep(1040, 500, 0.35);
    onRecord(Math.round(watch.elapsed));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  if (block.format === 'circuit' || (block.format !== 'fortime' && length <= 0)) return null;
  let big = formatClock(block.format === 'amrap' ? length - t : t);
  let label = block.format === 'fortime' ? (total ? `Chrono · max ${formatClock(total)}` : 'Chrono') : 'Temps restant';
  let rest = false;
  if (block.format === 'emom') {
    const n = Math.min(Math.floor(t / every) + 1, Math.max(1, Math.round(length / every)));
    big = formatClock(every - (t % every));
    label = `${every === 60 ? 'Minute' : 'Intervalle'} ${n} sur ${Math.round(length / every)}`;
  }
  if (block.format === 'intervals') {
    const sg = segments[Math.max(0, phase)] ?? segments.at(-1);
    if (sg) {
      rest = sg.kind === 'rest';
      big = formatClock(sg.end - t);
      label = `${rest ? sg.label : sg.label || 'Effort'} · tour ${sg.round + 1} sur ${rounds}`;
    }
  }
  if (finished) label = 'Terminé !';
  const stopped = block.format === 'fortime' && recorded !== undefined && !watch.running;
  const start = block.format === 'amrap' ? length : block.format === 'emom' ? every : block.format === 'intervals' ? (segments[0]?.end ?? 0) : 0;
  return (
    <section aria-label="Chrono du bloc" className={cx('flex items-center gap-3 rounded-2xl px-4 py-3 text-white', finished || stopped ? 'bg-ok' : rest && watch.started ? 'bg-ok' : 'bg-ink')}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] font-bold uppercase tracking-wide text-white/75">{stopped ? 'Ton temps' : watch.started ? label : length ? `Chrono · ${formatClock(length)}` : 'Chrono'}</span>
        <span role="timer" className="display text-[48px] leading-none tabular-nums">
          {stopped ? formatClock(recorded) : watch.started ? big : formatClock(start)}
        </span>
      </div>
      {watch.started && !watch.running && (
        <button type="button" onClick={watch.reset} aria-label="Remettre le chrono à zéro" className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
          <RotateCcw className="size-5" aria-hidden="true" />
        </button>
      )}
      {!finished && !stopped && (
        <button type="button" onClick={watch.running ? watch.pause : watch.start} className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-xl bg-white px-4 text-base font-extrabold text-ink">
          {watch.running ? <Pause className="size-5" aria-hidden="true" /> : <Play className="size-5 fill-current" aria-hidden="true" />}
          {watch.running ? 'Pause' : watch.started ? 'Reprendre' : 'Lancer'}
        </button>
      )}
      {block.format === 'fortime' && watch.started && !stopped && (
        <button type="button" onClick={() => (watch.pause(), onRecord(Math.round(watch.elapsed)))} className="inline-flex min-h-12 shrink-0 items-center rounded-xl bg-brand px-3 text-base font-extrabold text-on-brand">
          Fini
        </button>
      )}
    </section>
  );
}

/* ───────── L'écran de séance ───────── */

export function WorkoutRun() {
  const { workoutId = '' } = useParams();
  const user = useUser();
  const home = useHome();
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const local = useLocalLog(workoutId);
  const found = findWorkout(home.data, workoutId);
  const workout = found?.workout;

  const [index, setIndex] = useState<number | null>(null);
  const [rest, setRest] = useState<{ startedAt: number; range: Range } | null>(null);
  const [finishing, setFinishing] = useState(false);
  const openSheet = useExerciseSheet();
  const [clock, setClock] = useState(Date.now());

  // Même réconciliation que sur l'accueil, puis démarrage de la séance si elle n'existe pas encore.
  useEffect(() => setStoreUser(user.id), [user.id]);
  useEffect(() => {
    if (!workout) return;
    mergeServer(workout.id, workout.log);
    if (!readLocal(workout.id) && workout.itemCount > 0) {
      writeLocal({ workoutId: workout.id, status: 'in_progress', startedAt: new Date().toISOString(), finishedAt: null, durationS: null, sessionRpe: null, clientNote: '', data: { items: {} } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workout?.id, workout?.log?.clientUpdatedAt]);

  useEffect(() => keepScreenOn(), []);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // La séance telle qu'il la fait : un exercice remplacé prend la place de celui qui était prévu.
  const steps = useMemo(() => (workout ? stepsOf(applySwaps(workout.content, local?.data)) : []), [workout, local?.data]);
  const [swapping, setSwapping] = useState<{ item: WorkoutItem; line: WorkoutLine } | null>(null);

  if (home.isPending) return <Spinner />;
  if (!home.data || !workout || !found) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 p-5">
        <ErrorNote error={home.error ?? new Error('Cette séance est introuvable.')} retry={home.isError ? () => home.refetch() : undefined} />
        <Button onClick={() => navigate('/accueil')}>Retour à l'accueil</Button>
      </div>
    );
  }
  if (!local || steps.length === 0) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 p-5">
        {steps.length === 0 ? <p className="text-mute">{home.data.coachFirstName} n'a pas encore rempli cette séance.</p> : <Spinner label="Préparation de la séance…" />}
        <Button onClick={() => navigate('/accueil')}>Retour à l'accueil</Button>
      </div>
    );
  }

  const data = local.data;
  const homeData = home.data;
  const unit = homeData.unit;
  const firstOpen = steps.findIndex((st) => {
    const p = stepProgress(data, st);
    return !p.skipped && p.done < p.total;
  });
  const current = Math.min(index ?? (firstOpen === -1 ? steps.length - 1 : firstOpen), steps.length - 1);
  const step = steps[current];
  const item = step.items[0];
  const lines = namedLines(item);
  const itemLog = data.items[item.id];
  const rounds = roundsOf(data, step);
  const activeRound = Array.from({ length: rounds }, (_, i) => i).find((i) => !roundDone(data, step, i)) ?? -1;
  const done = local.status === 'done';
  const summary = summarizeLog(workout.content, data);
  const allDone = steps.every((st) => {
    const p = stepProgress(data, st);
    return p.skipped || p.done >= p.total;
  });

  /** Toute modification passe par ici : écrite sur le téléphone tout de suite, envoyée ensuite. */
  const update = (fn: (draft: LogData) => void, patch: Partial<LocalLog> = {}) => {
    const latest = readLocal(workout.id);
    if (!latest) return;
    // On reste sur l'exercice affiché : finir ses séries ne fait jamais passer tout seul au suivant.
    if (index === null) setIndex(current);
    const draft = structuredClone(latest.data);
    fn(draft);
    const { dirty: _dirty, clientUpdatedAt: _at, error: _error, ...rest } = latest;
    writeLocal({ ...rest, ...patch, data: draft });
  };
  const entryOf = (draft: LogData, it: WorkoutItem, line: WorkoutLine, i: number): SetEntry => {
    const log = (draft.items[it.id] ??= { skipped: false, lines: {} });
    const sets = (log.lines[line.id] ??= { sets: [] }).sets;
    while (sets.length <= i) sets.push(emptySet());
    return sets[i];
  };
  const eachLine = (fn: (it: WorkoutItem, line: WorkoutLine) => void, round?: number) => step.items.forEach((it) => namedLines(it).forEach((line) => (round === undefined || inRound(step, it, line, round)) && fn(it, line)));
  const linesAt = (i: number) => lines.filter((l) => inRound(step, item, l, i));

  const setField = (line: WorkoutLine, i: number, patch: Partial<SetEntry>) => update((draft) => void Object.assign(entryOf(draft, item, line, i), patch));

  /** Valide la série (ou le tour) n° i : chaque exercice de l'étape garde ce qui était proposé ou saisi. */
  const validate = (i: number, withRest = true) => {
    unlockAudio();
    vibrate(30);
    update((draft) => {
      eachLine((it, line) => {
        if (!setsOf(draft, it, line)[i]?.done) Object.assign(entryOf(draft, it, line, i), doneEntry(homeData, draft, it, line, i));
      }, i);
      for (const it of step.items) draft.items[it.id].skipped = false;
    });
    const range = parseDuration(step.circuit ? (step.block.format === 'circuit' ? step.block.rest : '') : restAfter(item, i));
    const lastRound = i >= rounds - 1;
    if (withRest && range && !(lastRound && current === steps.length - 1)) setRest({ startedAt: Date.now(), range });
  };

  const reopen = (i: number) => update((draft) => eachLine((it, line) => void (entryOf(draft, it, line, i).done = false), i));
  const addRound = () => update((draft) => eachLine((it, line) => void entryOf(draft, it, line, rounds)));
  const removeRound = () => update((draft) => eachLine((it, line) => void draft.items[it.id]?.lines[line.id]?.sets.pop()));
  const toggleSkip = () =>
    update((draft) => {
      const log = (draft.items[item.id] ??= { skipped: false, lines: {} });
      log.skipped = !log.skipped;
    });

  const go = (to: number) => {
    setIndex(Math.max(0, Math.min(steps.length - 1, to)));
    setRest(null);
    document.getElementById('seance-contenu')?.scrollTo({ top: 0 });
  };

  /** Ce que le coach avait prévu pour cette ligne. */
  const plannedLine = (line: WorkoutLine): WorkoutLine => workout.content.blocks.flatMap((b) => b.items).flatMap((it) => it.lines).find((l) => l.id === line.id) ?? line;
  const swap = (to: { exerciseId: string; name: string } | null) => {
    const { item: it, line } = swapping!;
    const plan = plannedLine(line);
    update((draft) => {
      const log = (draft.items[it.id] ??= { skipped: false, lines: {} });
      log.skipped = false;
      log.lines[line.id] = swapExercise(plan, log.lines[line.id] ?? { sets: [] }, to ?? plan);
    });
    setSwapping(null);
  };
  const insteadOf = (line: WorkoutLine) =>
    plannedLine(line).name !== line.name && (
      <span className="flex items-center gap-1.5 text-[13px] text-mute">
        <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden="true" />
        Prévu : {plannedLine(line).name}
      </span>
    );
  const swapButton = (it: WorkoutItem, line: WorkoutLine) =>
    !done && (
      <button type="button" onClick={() => setSwapping({ item: it, line })} aria-label={`Remplacer ${line.name}`} title="Remplacer" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-line">
        <ArrowLeftRight className="size-5" aria-hidden="true" />
      </button>
    );

  const infoButton = (line: WorkoutLine) => (
    <button type="button" onClick={() => openSheet({ name: line.name, exerciseId: line.exerciseId, note: item.note })} aria-label={`Fiche de l'exercice : ${line.name}`} className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-line">
      <Info className="size-5" aria-hidden="true" />
    </button>
  );

  const elapsed = done ? null : Math.max(0, (clock - new Date(local.startedAt).getTime()) / 1000);
  const progress = stepProgress(data, step);
  const stepComplete = progress.skipped || progress.done >= progress.total;
  const isLast = current === steps.length - 1;
  const rpeOf = (i: number) => setsOf(data, item, linesAt(i)[0] ?? lines[0])[i]?.rpe ?? null;
  const planned = step.circuit ? blockRounds(step.block) : plannedRounds(step.block, item);
  const word = step.circuit ? 'Tour' : 'Série';
  const shownLoad = (kg: number | null) => (kg === null ? null : toUnit(kg, unit));

  /** Une ligne repliée (série faite ou à venir) : « 100 kg × 3 · RPE 9 », ou ce qui est prévu. */
  const roundText = (i: number, isDone: boolean): string => {
    if (step.circuit) return isDone ? 'fait' : 'à faire';
    const first = linesAt(i)[0] ?? lines[0];
    const plan = setPlan(item, first, i);
    const entry = setsOf(data, item, first)[i];
    if (!isDone) {
      const lastTime = previousSets(first.exerciseId ? homeData.previous[first.exerciseId] : undefined, unit)?.sets[i];
      if (first.rows) return setPlanText({ ...plan, load: loadText(plan.load, unit) }) || 'à faire';
      return lastTime ? `dernière fois : ${lastTime}` : 'à faire';
    }
    if (!isCounted(plan) || !entry) return 'fait';
    return `${entry.load !== null ? `${formatLoad(entry.load, unit)} × ` : ''}${entry.reps ?? '—'}${entry.load === null ? ' rép.' : ''}${entry.dropReps ? ` · D × ${entry.dropReps}` : ''}${entry.rpe ? ` · RPE ${entry.rpe}` : ''}`;
  };

  if (finishing && !done) {
    return (
      <Celebration
        workoutName={sessionName(workout)}
        firstName={user.firstName}
        local={local}
        home={homeData}
        content={workout.content}
        summary={summary}
        onBack={() => setFinishing(false)}
        onSave={(sessionRpe, clientNote) => {
          const finishedAt = local.finishedAt ?? new Date().toISOString();
          const seconds = Math.round((new Date(finishedAt).getTime() - new Date(local.startedAt).getTime()) / 1000);
          update(() => undefined, { status: 'done', finishedAt, durationS: local.durationS ?? (seconds > 0 && seconds < 5 * 3600 ? seconds : null), sessionRpe, clientNote });
          setFinishing(false);
          toast(clientNote ? `Séance enregistrée, ${homeData.coachFirstName} a ton message.` : 'Séance enregistrée. Bien joué !');
          navigate('/accueil', { replace: true });
        }}
      />
    );
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-xl flex-col bg-paper">
      <header className="flex shrink-0 items-center gap-2.5 bg-ink px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-white">
        <button type="button" onClick={() => navigate('/accueil')} aria-label="Quitter la séance (tout est gardé)" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink-2">
          <X className="size-5" aria-hidden="true" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className={cx('display break-words', sessionName(workout).length > 20 ? 'text-[17px]' : 'text-[24px]')}>{sessionName(workout)}</span>
        </div>
        {elapsed !== null && elapsed < 6 * 3600 && <span className="display text-xl tabular-nums text-white">{formatClock(elapsed)}</span>}
      </header>
      <SyncBanner />

      <StepsHeader steps={steps} current={current} data={data} onGo={go} onInfo={(name, exerciseId, note) => openSheet({ name, exerciseId, note })} />

      <main id="seance-contenu" className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 py-3.5">
        {done && <p className="rounded-xl bg-ok-soft px-3.5 py-2.5 text-sm font-semibold text-ok">Séance terminée : tu peux corriger ce que tu as noté, c'est enregistré tout seul.</p>}
        {local.error && <p className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm font-semibold text-danger">Cette séance n'a pas pu être envoyée : {local.error}</p>}

        {step.circuit ? (
          <section aria-label="Bloc en cours" className="flex flex-col gap-3">
            <h1 className="display text-[32px] leading-none">{blockTitle(step.block)}</h1>
            <FormatBanner block={step.block} />
            <BlockTimer
              key={step.block.id}
              block={step.block}
              names={step.items.flatMap((it) => namedLines(it).map((l) => l.name))}
              done={rounds > 0 && Array.from({ length: rounds }, (_, i) => i).every((i) => roundDone(data, step, i))}
              recorded={data.times?.[step.block.id]}
              onRound={(i) => !roundDone(data, step, i) && validate(i, false)}
              onRecord={(seconds) => update((draft) => void ((draft.times ??= {})[step.block.id] = seconds))}
            />
            <ol className="flex flex-col gap-2">
              {step.items.map((it, n) =>
                namedLines(it).map((line, li) => (
                  <li key={line.id} className="flex flex-col gap-1.5 rounded-2xl border border-line bg-white p-3">
                    <div className="flex items-center gap-3">
                      <ExerciseThumbButton name={line.name} exerciseId={line.exerciseId} note={it.note} className="size-12" />
                      <h2 className="min-w-0 flex-1 text-[17px] font-bold leading-tight">
                        <span className="mr-1.5 text-mute">{n + 1}{it.lines.length > 1 ? 'abcd'[li] : ''}.</span>
                        {line.name}
                      </h2>
                      {swapButton(it, line)}
                    </div>
                    {insteadOf(line)}
                    <PlanLine item={it} line={line} home={homeData} block={step.block} />
                    {it.note && li === 0 && <p className="text-sm text-ink-2">{it.note}</p>}
                  </li>
                )),
              )}
            </ol>
          </section>
        ) : (
          <section aria-label="Exercice en cours" className="flex flex-col gap-3">
            {lines.length > 1 ? (
              // Biset : le nom et la fiche de chaque exercice sont dans la série, juste au-dessus de ses réglages.
              <h1 className="display flex items-center gap-2 text-[26px]">
                <Link2 className="size-6 text-mute" aria-hidden="true" />
                {lines.length === 2 ? 'Biset' : 'Enchaînement'}
              </h1>
            ) : (
              lines.map((line) => (
                <div key={line.id} className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <h1 className="display min-w-0 flex-1 text-[30px] leading-none">{line.name}</h1>
                    {swapButton(item, line)}
                    {infoButton(line)}
                  </div>
                  {insteadOf(line)}
                  {/* Séries détaillées : chaque série montre ses valeurs plus bas, une par une. */}
                  <PlanLine item={item} line={line} home={homeData} block={step.block} />
                  {!line.rows && line.tempo && <TempoPanel tempo={line.tempo} />}
                </div>
              ))
            )}
            {item.note && (
              <p className="flex items-start gap-2 rounded-xl bg-white px-3.5 py-2.5 text-sm ring-1 ring-line">
                <MessageSquareText className="mt-0.5 size-4 shrink-0 text-mute" aria-hidden="true" />
                {item.note}
              </p>
            )}
          </section>
        )}

        {itemLog?.skipped && !step.circuit ? (
          <div className="flex flex-col items-start gap-2.5 rounded-2xl border border-line bg-white p-4">
            <span className="font-bold">Exercice passé</span>
            <Button onClick={toggleSkip}>Finalement, je le fais</Button>
          </div>
        ) : step.block.format === 'amrap' ? (
          <section aria-label="Tes tours" className="flex flex-col gap-2.5 rounded-2xl border-2 border-ink bg-white p-3.5">
            <span className="font-bold">Tours terminés</span>
            <div className="flex items-center gap-3">
              <button type="button" aria-label="Retirer un tour" disabled={progress.done === 0} onClick={() => update((draft) => eachLine((it, line) => void draft.items[it.id]?.lines[line.id]?.sets.splice(progress.done - 1)))} className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-line-2 bg-white disabled:opacity-35">
                <Minus className="size-6" aria-hidden="true" />
              </button>
              <span className="display flex-1 text-center text-[56px] leading-none tabular-nums">{progress.done}</span>
              <button type="button" aria-label="Un tour de plus" onClick={() => validate(progress.done, false)} className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-brand text-on-brand active:brightness-90">
                <Plus className="size-6" aria-hidden="true" />
              </button>
            </div>
            <span className="text-[13px] text-mute">Appuie sur + à la fin de chaque tour.</span>
          </section>
        ) : (
          <section aria-label={step.circuit ? 'Tes tours' : 'Tes séries'} className="flex flex-col gap-2">
            {Array.from({ length: rounds }, (_, i) => {
              const isDone = roundDone(data, step, i);
              const isActive = i === activeRound;
              const first = linesAt(i)[0] ?? lines[0];
              const plan = setPlan(item, first, i);
              const tag = !step.circuit && first.rows ? plan.tag : null;
              if (!isActive || step.circuit) {
                const text = roundText(i, isDone);
                return (
                  <button key={i} type="button" disabled={!isDone && !(step.circuit && isActive)} onClick={() => (isDone ? reopen(i) : validate(i))} aria-label={isDone ? `${word} ${i + 1} : ${text}. Appuie pour corriger` : step.circuit && isActive ? `Valider le tour ${i + 1}` : `${word} ${i + 1} à faire`} className={cx('flex min-h-12 items-center gap-2.5 rounded-2xl border bg-white px-3.5 text-left disabled:opacity-70', step.circuit && isActive ? 'border-2 border-ink' : 'border-line')}>
                    <span aria-hidden="true" className={cx('flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold', isDone ? 'bg-ok-soft text-ok' : step.circuit && isActive ? 'bg-brand text-on-brand' : 'bg-soft text-ink-2')}>
                      {isDone ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="flex shrink-0 flex-col items-start gap-0.5 whitespace-nowrap font-bold">
                      {word} {i + 1}
                      {tag && <SetTagBadge tag={tag} />}
                    </span>
                    <span className={cx('min-w-0 flex-1 text-right text-sm font-semibold tabular-nums', isDone ? 'text-ok' : step.circuit && isActive ? 'text-ink' : 'text-mute')}>
                      {step.circuit && isActive ? 'Valider le tour' : text}
                      {lines.length > 1 && isDone && !step.circuit ? ' …' : ''}
                    </span>
                  </button>
                );
              }
              return (
                <div key={i} className="flex flex-col gap-3.5 rounded-2xl border-2 border-ink bg-white p-3.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-brand text-[13px] font-extrabold text-on-brand">
                      {i + 1}
                    </span>
                    <span className="font-bold">
                      Série {i + 1} sur {rounds}
                    </span>
                    {tag && <SetTagBadge tag={tag} />}
                    <span className="flex-1" />
                    {i >= planned && i === rounds - 1 && (
                      <button type="button" onClick={removeRound} className="min-h-11 px-1 text-[14px] font-semibold text-ink-2 underline">
                        Retirer
                      </button>
                    )}
                  </div>
                  {tag && Array.from({ length: i }, (_, k) => setPlan(item, first, k).tag).every((t) => t !== tag) && (
                    <p className={cx('-mt-1 rounded-xl px-3 py-2 text-[13px]', TAG_BOX[tag])}>
                      <strong>{SET_TAG_LABELS[tag]}</strong> : {SET_TAG_HINTS[tag].charAt(0).toLowerCase() + SET_TAG_HINTS[tag].slice(1)}
                    </p>
                  )}

                  {linesAt(i).map((line) => {
                    const linePlanI = setPlan(item, line, i);
                    const shown = shownValues(homeData, data, item, line, i);
                    const timed = timedSeconds(linePlanI);
                    const before = previousSets(line.exerciseId ? homeData.previous[line.exerciseId] : undefined, unit)?.sets[i];
                    return (
                      <div key={line.id} className="flex flex-col gap-2.5">
                        {lines.length > 1 && (
                          <div className="flex items-center gap-2 border-t border-line pt-2.5">
                            <div className="flex min-w-0 flex-1 flex-col">
                              <strong className="break-words text-[16px] leading-snug">{line.name}</strong>
                              {insteadOf(line)}
                              <span className="text-[13px] text-ink-2">{[setPlanText({ ...linePlanI, tempo: '', load: loadText(linePlanI.load, unit) }), before && `avant ${before}`].filter(Boolean).join(' · ')}</span>
                            </div>
                            {swapButton(item, line)}
                            {infoButton(line)}
                          </div>
                        )}
                        {lines.length === 1 && ((line.rows && setPlanText(linePlanI)) || before) && (
                          <div className="flex flex-col gap-0.5 rounded-xl bg-soft px-3 py-2 text-[14px]">
                            {line.rows && setPlanText(linePlanI) && (
                              <span>
                                <span className="text-mute">Prévu</span> <strong>{setPlanText({ ...linePlanI, tempo: '', load: loadText(linePlanI.load, unit) })}</strong>
                              </span>
                            )}
                            {before && (
                              <span>
                                <span className="text-mute">Dernière fois</span> <strong>{before}</strong>
                              </span>
                            )}
                          </div>
                        )}
                        {(line.rows || lines.length > 1) && linePlanI.tempo && <TempoPanel key={`${line.id}-${i}`} tempo={linePlanI.tempo} />}
                        {isCounted(linePlanI) ? (
                          <div className="grid grid-cols-2 gap-2.5">
                            <Stepper label={`Charge (${unit})`} value={shownLoad(shown.load)} step={loadStep(shownLoad(shown.load), unit)} onChange={(v) => setField(line, i, { load: v === null ? null : fromUnit(v, unit), reps: shown.reps })} />
                            <Stepper label="Répétitions" value={shown.reps} step={1} onChange={(v) => setField(line, i, { reps: v === null ? null : Math.round(v), load: shown.load })} />
                          </div>
                        ) : timed ? (
                          <Countdown key={`${line.id}-${i}`} seconds={timed.max} onFinished={() => undefined} />
                        ) : null}
                      </div>
                    );
                  })}

                  {linesAt(i).some((l) => isCounted(setPlan(item, l, i))) && <RpePicker value={rpeOf(i)} onChange={(v) => update((draft) => linesAt(i).forEach((line) => void (entryOf(draft, item, line, i).rpe = v)))} />}

                  {/* Toujours à l'écran, même quand la série est longue (biset, tempo). */}
                  <div className="sticky -bottom-3.5 z-10 -mx-3 -mb-3 rounded-b-2xl bg-white px-3 pb-3 pt-1">
                    <button type="button" onClick={() => validate(i)} className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-brand text-base font-extrabold text-on-brand active:brightness-90">
                      <Check className="size-5" strokeWidth={3} aria-hidden="true" />
                      {linesAt(i).some((l) => isCounted(setPlan(item, l, i))) ? `Valider la série ${i + 1}` : `Fait`}
                    </button>
                  </div>
                </div>
              );
            })}

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={addRound} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-dashed border-line-2 px-3 text-[13px] font-semibold text-ink-2">
                <Plus className="size-4" aria-hidden="true" />
                {step.circuit ? 'Ajouter un tour' : 'Ajouter une série'}
              </button>
            </div>
          </section>
        )}
      </main>

      <footer className="flex shrink-0 flex-col gap-2 border-t border-line bg-white px-3 pt-2.5 pb-safe">
        {rest && <RestBar rest={rest} onSkip={() => setRest(null)} />}
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button type="button" onClick={() => go(current - 1)} disabled={current === 0} aria-label="Exercice précédent" className="flex min-h-[52px] w-14 items-center justify-center rounded-xl border border-line-2 bg-white disabled:opacity-35">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          {isLast || allDone ? (
            <button type="button" onClick={() => setFinishing(true)} className={cx('flex min-h-[52px] items-center justify-center gap-2 rounded-xl text-base font-extrabold', allDone ? 'bg-brand text-on-brand' : 'border border-ink bg-white text-ink')}>
              {done ? 'Voir le résumé' : 'Terminer la séance'}
            </button>
          ) : (
            <button type="button" onClick={() => go(current + 1)} className={cx('flex min-h-[52px] items-center justify-center gap-2 rounded-xl text-base font-extrabold', stepComplete ? 'bg-brand text-on-brand' : 'border border-line-2 bg-white text-ink')}>
              {steps[current + 1]?.circuit ? 'Bloc suivant' : 'Exercice suivant'}
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </footer>

      {swapping && <SwapExercise planned={plannedLine(swapping.line)} current={swapping.line} home={homeData} onPick={swap} onClose={() => setSwapping(null)} />}

      <FinishSheet
        open={finishing && local.status === 'done'}
        onClose={() => setFinishing(false)}
        local={local}
        home={homeData}
        content={workout.content}
        summary={summary}
        onSave={(sessionRpe, clientNote) => {
          const finishedAt = local.finishedAt ?? new Date().toISOString();
          const seconds = Math.round((new Date(finishedAt).getTime() - new Date(local.startedAt).getTime()) / 1000);
          update(() => undefined, { status: 'done', finishedAt, durationS: local.durationS ?? (seconds > 0 && seconds < 5 * 3600 ? seconds : null), sessionRpe, clientNote });
          setFinishing(false);
          toast('Modifications enregistrées.');
          navigate(`/programme?seance=${workout.id}`, { replace: true });
        }}
      />
    </div>
  );
}

function FinishSheet({ open, onClose, local, home, content, summary, onSave }: { open: boolean; onClose: () => void; local: LocalLog; home: MyHome; content: WorkoutContent; summary: ReturnType<typeof summarizeLog>; onSave: (sessionRpe: number | null, note: string) => void }) {
  const [rpe, setRpe] = useState<number | null>(local.sessionRpe);
  const [note, setNote] = useState(local.clientNote);
  useEffect(() => {
    if (open) {
      setRpe(local.sessionRpe);
      setNote(local.clientNote);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const records = useSessionRecords(content, local.data, home.oneRms);

  const missing = summary.setsPlanned - summary.setsDone;
  const started = new Date(local.startedAt).getTime();
  const minutes = local.durationS ?? Math.round(((local.finishedAt ? new Date(local.finishedAt).getTime() : Date.now()) - started) / 1000);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={local.status === 'done' ? 'Résumé de la séance' : 'Terminer la séance'}
      footer={
        <>
          <Button onClick={onClose}>{local.status === 'done' ? 'Fermer' : 'Continuer la séance'}</Button>
          <Button variant="primary" onClick={() => onSave(rpe, note.trim())}>
            {local.status === 'done' ? 'Enregistrer' : 'Enregistrer la séance'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-2">
        {[
          ['Séries', `${summary.setsDone} / ${summary.setsPlanned}`],
          ['Volume', summary.volumeKg > 0 ? formatVolume(summary.volumeKg) : '—'],
          ['Durée', minutes > 0 && minutes < 5 * 3600 ? formatMinutes(minutes) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5 rounded-xl bg-soft p-3">
            <span className="text-xs font-bold uppercase tracking-wide text-mute">{label}</span>
            <span className="display text-2xl">{value}</span>
          </div>
        ))}
      </div>
      {missing > 0 && local.status !== 'done' && (
        <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-dark">
          Il reste {missing} série{missing > 1 ? 's' : ''} non faite{missing > 1 ? 's' : ''}. Tu peux terminer quand même : {home.coachFirstName} verra ce que tu as fait.
        </p>
      )}
      {records.map((r) => (
        <p key={r.name} className="flex items-center gap-2.5 rounded-xl bg-brand-soft p-3 text-sm font-semibold">
          <Trophy className="size-5 shrink-0 text-brand-dark" aria-hidden="true" />
          Record sur {r.name} : 1RM estimé à {formatLoad(r.e1rm, home.unit)} (avant : {formatLoad(r.before, home.unit)})
        </p>
      ))}
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink-2">Difficulté de la séance (facultatif)</span>
        <div role="group" aria-label="Difficulté de la séance, de 1 à 10" className="grid grid-cols-10 gap-1">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
            <button key={n} type="button" aria-pressed={rpe === n} onClick={() => setRpe(rpe === n ? null : n)} className={cx('min-h-11 rounded-lg border text-sm font-extrabold', rpe === n ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white')}>
              {n}
            </button>
          ))}
        </div>
        <span className="text-[13px] text-mute">{rpe !== null ? RPE_HINTS[rpe] : '1 = très facile, 10 = effort maximal.'}</span>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink-2">Un mot pour {home.coachFirstName} (facultatif)</span>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Ex. la dernière série de deadlift était dure." />
      </label>
    </Modal>
  );
}

/* ───────── En haut : les blocs en onglets, les exercices du bloc en miniatures ───────── */

function StepsHeader({ steps, current, data, onGo, onInfo }: { steps: Step[]; current: number; data: LogData; onGo: (i: number) => void; onInfo: (name: string, exerciseId: string | null, note: string) => void }) {
  const home = useHome().data;
  const kinds = BLOCK_KINDS.filter((k) => steps.some((st) => st.block.kind === k));
  const kind = steps[current].block.kind;
  const complete = (st: Step) => {
    const p = stepProgress(data, st);
    return p.skipped || p.done >= p.total;
  };
  const inKind = steps.map((st, i) => ({ st, i })).filter(({ st }) => st.block.kind === kind);
  return (
    <div className="flex shrink-0 flex-col gap-2.5 pb-2.5">
      {kinds.length > 1 && (
        <nav aria-label="Blocs de la séance" className="flex gap-1 bg-ink px-3 pb-3">
          {kinds.map((k) => {
            const first = steps.findIndex((st) => st.block.kind === k);
            const allDone = steps.filter((st) => st.block.kind === k).every(complete);
            return (
              <button key={k} type="button" aria-current={k === kind ? 'step' : undefined} onClick={() => onGo(first)} className={cx('flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl px-1 text-[13px] leading-tight', k === kind ? 'bg-white font-extrabold text-ink' : 'bg-white/10 font-bold text-white/85')}>
                {allDone && <Check className="size-3.5 shrink-0" strokeWidth={3} aria-hidden="true" />}
                {BLOCK_LABELS[k]}
              </button>
            );
          })}
        </nav>
      )}
      <nav aria-label="Exercices de la séance" className="flex gap-2 overflow-x-auto px-3.5 py-1 [scrollbar-width:none]">
        {inKind.map(({ st, i }) => {
          const line = st.circuit ? null : namedLines(st.items[0])[0];
          const name = st.circuit ? blockTitle(st.block) : namedLines(st.items[0]).map((l) => l.name).join(' + ');
          const images = line ? exerciseImages(line.exerciseId ? home?.exercises[line.exerciseId] : undefined) : [];
          const on = i === current;
          const full = complete(st);
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => (on && line ? onInfo(line.name, line.exerciseId, st.items[0].note) : onGo(i))}
              aria-label={`${on ? 'Fiche de l’exercice' : `Étape ${i + 1}`} : ${name}${full ? ', fait' : ''}`}
              aria-current={on ? 'step' : undefined}
              className={cx('relative size-[58px] shrink-0 overflow-hidden rounded-[14px] bg-white', on ? 'ring-[3px] ring-brand' : 'ring-1 ring-line', full && !on && 'opacity-60')}
            >
              <Photo src={images[0]} fallback={st.circuit ? <Repeat className="m-auto size-6 text-ink-2" aria-hidden="true" /> : undefined} />
              {full && (
                <span className="absolute right-1 top-1 flex size-5 items-center justify-center rounded-full bg-ok text-white">
                  <Check className="size-3" strokeWidth={3.5} aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

/* ───────── La fin de la séance : bravo, ce qui a été fait, un mot pour le coach ───────── */

function useSessionRecords(content: WorkoutContent, data: LogData, oneRms: Record<string, number>) {
  return useMemo(() => {
    const best = new Map<string, { name: string; e1rm: number }>();
    for (const s of doneSets(content, data)) {
      if (!s.exerciseId || s.e1rm === null || s.isDrop) continue;
      const known = best.get(s.exerciseId);
      if (!known || s.e1rm > known.e1rm) best.set(s.exerciseId, { name: s.name, e1rm: s.e1rm });
    }
    return [...best.entries()].filter(([id, b]) => oneRms[id] !== undefined && b.e1rm > oneRms[id]).map(([id, b]) => ({ ...b, before: oneRms[id] }));
  }, [content, data, oneRms]);
}

const FEELINGS: { label: string; rpe: number }[] = [
  { label: 'Facile', rpe: 5 },
  { label: 'Bien', rpe: 7 },
  { label: 'Dur', rpe: 9 },
  { label: 'À fond', rpe: 10 },
];

function Celebration({ workoutName, firstName, local, home, content, summary, onBack, onSave }: { workoutName: string; firstName: string; local: LocalLog; home: MyHome; content: WorkoutContent; summary: ReturnType<typeof summarizeLog>; onBack: () => void; onSave: (sessionRpe: number | null, note: string) => void }) {
  const [rpe, setRpe] = useState<number | null>(local.sessionRpe);
  const [note, setNote] = useState(local.clientNote);
  const records = useSessionRecords(content, local.data, home.oneRms);
  const seconds = Math.round((Date.now() - new Date(local.startedAt).getTime()) / 1000);
  const missing = summary.setsPlanned - summary.setsDone;
  const streak = home.insights.streakWeeks;
  useEffect(() => {
    vibrate([60, 40, 120]);
    beep(1040, 180, 0.25);
  }, []);
  const tile = 'flex flex-col rounded-[18px] border border-line bg-white p-3';
  return (
    <div className="mx-auto flex h-dvh w-full max-w-xl flex-col bg-paper">
      <header className="relative flex shrink-0 flex-col items-center gap-2 bg-brand px-6 pb-7 pt-[max(2.5rem,env(safe-area-inset-top))] text-center text-on-brand">
        <button type="button" onClick={onBack} aria-label="Revenir à la séance" className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] flex size-11 items-center justify-center rounded-xl bg-on-brand/15">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <span className="flex size-20 items-center justify-center rounded-full bg-on-brand/15">
          <Trophy className="size-10" aria-hidden="true" />
        </span>
        <h1 className="display text-[44px]">Bravo {firstName} !</h1>
        <p className="text-[16px] font-semibold">
          {workoutName} bouclée{streak > 1 ? ` · ${streak} semaines de suite` : ''}
        </p>
      </header>
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <div className="grid grid-cols-3 gap-2">
          <div className={tile}>
            <span className="display text-[28px]">{seconds > 0 && seconds < 5 * 3600 ? formatMinutes(seconds) : '—'}</span>
            <span className="text-[12px] font-semibold text-mute">durée</span>
          </div>
          <div className={tile}>
            <span className="display text-[28px]">{summary.volumeKg > 0 ? formatVolume(summary.volumeKg) : '—'}</span>
            <span className="text-[12px] font-semibold text-mute">soulevés</span>
          </div>
          <div className={tile}>
            <span className="display text-[28px]">{summary.setsDone}</span>
            <span className="text-[12px] font-semibold text-mute">{summary.setsDone > 1 ? 'séries' : 'série'}</span>
          </div>
        </div>
        {records.map((r) => (
          <p key={r.name} className="flex items-center gap-3 rounded-[18px] bg-ink p-3.5 text-[14px] text-white">
            <Sparkles className="size-6 shrink-0 text-brand-light" aria-hidden="true" />
            <span>
              <strong>Nouveau record</strong> sur {r.name} : 1RM estimé à {formatLoad(r.e1rm, home.unit)} (avant {formatLoad(r.before, home.unit)})
            </span>
          </p>
        ))}
        {missing > 0 && (
          <p className="rounded-xl bg-warn-soft p-3 text-sm text-warn-dark">
            {missing} série{missing > 1 ? 's' : ''} pas faite{missing > 1 ? 's' : ''}
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <span className="text-[15px] font-bold">C'était comment ?</span>
          <div role="group" aria-label="Difficulté de la séance" className="grid grid-cols-4 gap-2">
            {FEELINGS.map((f) => (
              <button key={f.label} type="button" aria-pressed={rpe === f.rpe} onClick={() => setRpe(rpe === f.rpe ? null : f.rpe)} className={cx('min-h-11 rounded-xl text-[14px] font-bold', rpe === f.rpe ? 'bg-ink text-white' : 'bg-white ring-1 ring-line')}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-bold">Un mot pour {home.coachFirstName} ?</span>
          <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Une douleur, une série trop dure…" />
        </label>
      </main>
      <footer className="shrink-0 border-t border-line bg-white px-4 pt-2.5 pb-safe">
        <button type="button" onClick={() => onSave(rpe, note.trim())} className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-base font-extrabold text-on-brand">
          {note.trim() ? <Send className="size-5" aria-hidden="true" /> : <Check className="size-5" strokeWidth={3} aria-hidden="true" />}
          {note.trim() ? `Enregistrer et envoyer à ${home.coachFirstName}` : 'Enregistrer la séance'}
        </button>
      </footer>
    </div>
  );
}
