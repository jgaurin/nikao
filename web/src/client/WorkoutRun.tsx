import { Check, ChevronLeft, ChevronRight, MessageSquareText, Minus, Plus, Timer, Trophy, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { MyHome } from '../../../shared/api.ts';
import { RPE_HINTS, doneSets, emptySet, plannedSets, summarizeLog, type LogData, type SetEntry } from '../../../shared/log.ts';
import { formatClock, formatKg, formatMinutes, formatNumber, parseDuration, parseLoadKg, parseRange, parseTempo, roundLoad, type Range } from '../../../shared/parse.ts';
import { BLOCK_KINDS, isFilledItem, type BlockKind, type WorkoutContent, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { useUser } from '../lib/auth.tsx';
import { cx, formatVolume } from '../lib/format.ts';
import { mergeServer, readLocal, setStoreUser, useLocalLog, writeLocal, type LocalLog } from '../lib/logStore.ts';
import { beep, keepScreenOn, unlockAudio, vibrate } from '../lib/sound.ts';
import { Button, ErrorNote, Modal, Spinner, Textarea, useFeedback } from '../ui.tsx';
import { findWorkout, sessionName, useHome } from './data.ts';
import { SyncBanner } from './Home.tsx';
import { ExerciseTitle } from '../shared/Video.tsx';
import { BLOCK_STYLE, Chips, LineExtras, loadFromPct, previousSets } from './WorkoutPreview.tsx';

type Step = { kind: BlockKind; item: WorkoutItem };

const stepsOf = (content: WorkoutContent): Step[] => BLOCK_KINDS.flatMap((kind) => content[kind].filter(isFilledItem).map((item) => ({ kind, item })));
const namedLines = (item: WorkoutItem): WorkoutLine[] => item.lines.filter((l) => l.name.trim());

/** Une ligne « au temps » (vélo 3', gainage 30'') : pas de charge ni de répétitions à noter. */
const timedSeconds = (line: WorkoutLine): Range | null => (line.reps.trim() ? null : parseDuration(line.time));
const isCounted = (line: WorkoutLine): boolean => line.reps.trim() !== '';

const setsOf = (data: LogData, item: WorkoutItem, line: WorkoutLine): SetEntry[] => data.items[item.id]?.lines[line.id]?.sets ?? [];

/** Nombre de séries à afficher : celles prévues, plus celles que le client a ajoutées. */
const roundsOf = (data: LogData, item: WorkoutItem): number => Math.max(plannedSets(item), ...namedLines(item).map((l) => setsOf(data, item, l).length));

const roundDone = (data: LogData, item: WorkoutItem, i: number): boolean => namedLines(item).every((l) => setsOf(data, item, l)[i]?.done);

function stepProgress(data: LogData, item: WorkoutItem): { done: number; total: number; skipped: boolean } {
  const total = roundsOf(data, item);
  let done = 0;
  for (let i = 0; i < total; i++) if (roundDone(data, item, i)) done++;
  return { done, total, skipped: data.items[item.id]?.skipped ?? false };
}

type Shown = { load: number | null; reps: number | null; dropLoad: number | null; dropReps: number | null };

/**
 * Ce qu'on propose pour une série pas encore validée : la série d'avant, sinon la charge
 * prescrite (ou calculée depuis le %RM), sinon ce que le client avait fait la dernière fois.
 */
function shownValues(home: MyHome, data: LogData, item: WorkoutItem, line: WorkoutLine, i: number): Shown {
  const sets = setsOf(data, item, line);
  const entry = sets[i];
  if (entry?.done) return { load: entry.load, reps: entry.reps, dropLoad: entry.dropLoad, dropReps: entry.dropReps };
  if (!isCounted(line)) return { load: null, reps: null, dropLoad: null, dropReps: null };

  const before = sets[i - 1]?.done ? sets[i - 1] : null;
  const history = (line.exerciseId ? home.previous[line.exerciseId]?.sets : undefined) ?? [];
  const pastMain = history.filter((s) => !s.isDrop);
  const pastDrop = history.filter((s) => s.isDrop);
  const range = parseRange(line.reps);

  const load = entry?.load ?? before?.load ?? parseLoadKg(line.load) ?? loadFromPct(line, home) ?? pastMain[i]?.loadKg ?? pastMain[0]?.loadKg ?? null;
  const reps = entry?.reps ?? before?.reps ?? pastMain[i]?.reps ?? range?.max ?? null;
  let dropLoad: number | null = null;
  let dropReps: number | null = null;
  if (item.drop) {
    dropLoad = entry?.dropLoad ?? before?.dropLoad ?? parseLoadKg(item.drop.load) ?? pastDrop[i]?.loadKg ?? (load !== null ? roundLoad(load * 0.75) : null);
    dropReps = entry?.dropReps ?? pastDrop[i]?.reps ?? parseRange(item.drop.reps)?.max ?? null;
  }
  return { load, reps, dropLoad, dropReps };
}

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
          <button type="button" aria-label={`${label} : ${text}. Appuie pour saisir une valeur`} onClick={() => setTyping(value === null ? '' : formatNumber(value))} className="display min-w-0 flex-1 truncate py-1 text-center text-[26px]">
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

const loadStep = (value: number | null): number => (value !== null && value < 20 ? 1 : 2.5);

function RpePicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-bold uppercase tracking-wide text-mute">Ressenti · RPE (facultatif)</span>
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
  const labels = ['1er mouvement', 'Pause', '2e mouvement', 'Pause'];
  return (
    <section aria-label="Tempo" className="flex flex-col gap-2.5 rounded-2xl border border-line bg-white p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="display text-[22px]">Tempo {tempo}</span>
        <button
          type="button"
          aria-pressed={on}
          onClick={() => {
            unlockAudio();
            setTick(0);
            setOn(!on);
          }}
          className={cx('inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border px-3 text-[13px] font-bold', on ? 'border-ink bg-ink text-white' : 'border-line-2 bg-white')}
        >
          {on ? <Volume2 className="size-4" aria-hidden="true" /> : <VolumeX className="size-4" aria-hidden="true" />}
          {on ? 'Bip activé' : 'Bip du tempo'}
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {phases.map((seconds, i) => (
          <span key={i} className={cx('flex flex-col items-center gap-0.5 rounded-[10px] px-0.5 py-2 transition', i === active ? 'bg-ink text-white' : 'bg-soft')}>
            <span className="display text-[26px]">{seconds} s</span>
            <span className="text-center text-[11px] font-bold leading-tight">{labels[i]}</span>
          </span>
        ))}
      </div>
      <span className="text-xs text-mute">Durée du premier mouvement, pause, durée du second mouvement, pause.</span>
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
  const message = over ? 'Récup maximale atteinte : on y retourne !' : ready ? (max > min ? `C'est reparti quand tu veux · jusqu'à ${formatClock(max)}` : "C'est reparti !") : `Récupère · prêt à ${formatClock(min)}`;
  return (
    <div role="timer" aria-label="Récupération" className={cx('flex items-center gap-3 rounded-2xl px-4 py-2.5 text-white', ready ? 'bg-ok' : 'bg-ink')}>
      <span className="display text-[40px] tabular-nums">{formatClock(elapsed)}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-[13px] font-semibold leading-tight">{message}</span>
        <span className="block h-1.5 overflow-hidden rounded-full bg-white/25">
          <span className="block h-full rounded-full bg-rest" style={{ width: `${Math.min(100, (elapsed / Math.max(max, 1)) * 100)}%` }} />
        </span>
      </div>
      <button type="button" onClick={onSkip} className="min-h-11 shrink-0 rounded-xl bg-white/15 px-3 text-sm font-bold">
        Passer
      </button>
    </div>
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

  const steps = useMemo(() => (workout ? stepsOf(workout.content) : []), [workout]);

  if (home.isPending) return <Spinner />;
  if (!home.data || !workout || !found) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 p-5">
        <ErrorNote error={home.error ?? new Error('Cette séance est introuvable.')} retry={home.isError ? () => home.refetch() : undefined} />
        <Button onClick={() => navigate('/')}>Retour à l'accueil</Button>
      </div>
    );
  }
  if (!local || steps.length === 0) {
    return (
      <div className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 p-5">
        {steps.length === 0 ? <p className="text-mute">{home.data.coachFirstName} n'a pas encore rempli cette séance.</p> : <Spinner label="Préparation de la séance…" />}
        <Button onClick={() => navigate('/')}>Retour à l'accueil</Button>
      </div>
    );
  }

  const data = local.data;
  const homeData = home.data;
  const firstOpen = steps.findIndex(({ item }) => {
    const p = stepProgress(data, item);
    return !p.skipped && p.done < p.total;
  });
  const current = Math.min(index ?? (firstOpen === -1 ? steps.length - 1 : firstOpen), steps.length - 1);
  const { item } = steps[current];
  const lines = namedLines(item);
  const itemLog = data.items[item.id];
  const rounds = roundsOf(data, item);
  const activeRound = Array.from({ length: rounds }, (_, i) => i).find((i) => !roundDone(data, item, i)) ?? -1;
  const done = local.status === 'done';
  const summary = summarizeLog(workout.content, data);
  const allDone = steps.every(({ item: it }) => {
    const p = stepProgress(data, it);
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

  const setField = (line: WorkoutLine, i: number, patch: Partial<SetEntry>) => update((draft) => void Object.assign(entryOf(draft, item, line, i), patch));

  const validate = (i: number) => {
    unlockAudio();
    vibrate(30);
    update((draft) => {
      for (const line of lines) {
        const shown = shownValues(homeData, draft, item, line, i);
        Object.assign(entryOf(draft, item, line, i), { done: true, load: shown.load, reps: shown.reps, dropLoad: item.drop && shown.dropReps ? shown.dropLoad : null, dropReps: item.drop ? shown.dropReps : null });
      }
      draft.items[item.id].skipped = false;
    });
    const range = parseDuration(item.rest);
    const lastRound = i >= rounds - 1;
    if (range && !(lastRound && current === steps.length - 1)) setRest({ startedAt: Date.now(), range });
  };

  const reopen = (i: number) => update((draft) => lines.forEach((line) => void (entryOf(draft, item, line, i).done = false)));
  const addRound = () => update((draft) => lines.forEach((line) => void entryOf(draft, item, line, rounds)));
  const removeRound = () =>
    update((draft) => {
      for (const line of lines) draft.items[item.id]?.lines[line.id]?.sets.pop();
    });
  const toggleSkip = () =>
    update((draft) => {
      const log = (draft.items[item.id] ??= { skipped: false, lines: {} });
      log.skipped = !log.skipped;
    });

  const go = (to: number) => {
    setIndex(Math.max(0, Math.min(steps.length - 1, to)));
    document.getElementById('seance-contenu')?.scrollTo({ top: 0 });
  };

  const elapsed = done ? null : Math.max(0, (clock - new Date(local.startedAt).getTime()) / 1000);
  const progress = stepProgress(data, item);
  const stepComplete = progress.skipped || progress.done >= progress.total;
  const isLast = current === steps.length - 1;
  const rpeOf = (i: number) => setsOf(data, item, lines[0])[i]?.rpe ?? null;

  return (
    <div className="mx-auto flex h-dvh w-full max-w-xl flex-col bg-paper">
      <header className="flex shrink-0 items-center gap-2.5 bg-ink px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-white">
        <button type="button" onClick={() => navigate('/')} aria-label="Quitter la séance (tout est gardé)" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink-2">
          <X className="size-5" aria-hidden="true" />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="display truncate text-[24px]">{sessionName(workout)}</span>
        </div>
        {elapsed !== null && elapsed < 6 * 3600 && <span className="display text-xl tabular-nums text-white">{formatClock(elapsed)}</span>}
      </header>
      <SyncBanner />

      <nav aria-label="Exercices de la séance" className="flex shrink-0 gap-1 px-3 pt-1">
        {steps.map((s, i) => {
          const p = stepProgress(data, s.item);
          const full = p.skipped || p.done >= p.total;
          const name = namedLines(s.item)
            .map((l) => l.name)
            .join(' + ');
          return (
            <button key={s.item.id} type="button" onClick={() => go(i)} aria-label={`Exercice ${i + 1} : ${name}${full ? ', fait' : ''}`} aria-current={i === current ? 'step' : undefined} className="flex h-6 flex-1 items-center">
              <span className={cx('h-2 w-full rounded-full transition-colors', full ? BLOCK_STYLE[s.kind].dot : i === current ? 'bg-ink' : 'bg-line-2')} />
            </button>
          );
        })}
      </nav>

      <main id="seance-contenu" className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 py-3.5">
        {done && <p className="rounded-xl bg-ok-soft px-3.5 py-2.5 text-sm font-semibold text-ok">Séance terminée : tu peux corriger ce que tu as noté, c'est enregistré tout seul.</p>}
        {local.error && <p className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm font-semibold text-danger">Cette séance n'a pas pu être envoyée : {local.error}</p>}

        <section aria-label="Exercice en cours" className="flex flex-col gap-3">
          {lines.length > 1 && <span className="self-start rounded-md bg-warmup px-2 py-0.5 text-xs font-extrabold text-white">Biset : enchaîne les {lines.length} exercices, puis récupère</span>}
          {lines.map((line) => (
            <div key={line.id} className="flex flex-col gap-2">
              <ExerciseTitle name={line.name} videoUrl={line.exerciseId ? homeData.exercises[line.exerciseId]?.videoUrl : undefined}>
                <h1 className="display text-[32px] leading-none">{line.name}</h1>
              </ExerciseTitle>
              <Chips item={item} line={line} home={homeData} />
              <LineExtras line={line} home={homeData} previous={false} />
              {line.tempo && <TempoPanel tempo={line.tempo} />}
            </div>
          ))}
          {item.note && (
            <p className="flex items-start gap-2 rounded-xl bg-white px-3.5 py-2.5 text-sm ring-1 ring-line">
              <MessageSquareText className="mt-0.5 size-4 shrink-0 text-mute" aria-hidden="true" />
              {item.note}
            </p>
          )}
        </section>

        {itemLog?.skipped ? (
          <div className="flex flex-col items-start gap-2.5 rounded-2xl border border-line bg-white p-4">
            <span className="font-bold">Exercice passé</span>
            <span className="text-sm text-mute">{homeData.coachFirstName} verra que tu ne l'as pas fait. Dis-lui pourquoi dans ton message de fin de séance.</span>
            <Button onClick={toggleSkip}>Finalement, je le fais</Button>
          </div>
        ) : (
          <section aria-label="Tes séries" className="flex flex-col gap-2">
            {Array.from({ length: rounds }, (_, i) => {
              const isDone = roundDone(data, item, i);
              const isActive = i === activeRound;
              if (!isActive) {
                const first = shownValues(homeData, data, item, lines[0], i);
                const entry = setsOf(data, item, lines[0])[i];
                const lastTime = previousSets(lines[0].exerciseId ? homeData.previous[lines[0].exerciseId] : undefined)?.sets[i];
                const text = !isDone ? (lastTime ? `dernière fois : ${lastTime}` : 'à faire') : isCounted(lines[0]) ? `${first.load !== null ? `${formatKg(first.load)} × ` : ''}${first.reps ?? '—'}${first.load === null ? ' rép.' : ''}${entry?.dropReps ? ` · D × ${entry.dropReps}` : ''}${entry?.rpe ? ` · RPE ${entry.rpe}` : ''}` : 'fait';
                return (
                  <button key={i} type="button" disabled={!isDone} onClick={() => reopen(i)} aria-label={isDone ? `Série ${i + 1} : ${text}. Appuie pour corriger` : `Série ${i + 1} à faire`} className="flex min-h-12 items-center gap-2.5 rounded-2xl border border-line bg-white px-3.5 text-left disabled:opacity-70">
                    <span aria-hidden="true" className={cx('flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold', isDone ? 'bg-ok-soft text-ok' : 'bg-soft text-ink-2')}>
                      {isDone ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="flex-1 font-bold">Série {i + 1}</span>
                    <span className={cx('text-sm font-semibold tabular-nums', isDone ? 'text-ok' : 'text-mute')}>
                      {text}
                      {lines.length > 1 && isDone ? ' …' : ''}
                    </span>
                  </button>
                );
              }
              return (
                <div key={i} className="flex flex-col gap-3.5 rounded-2xl border-2 border-ink bg-white p-3.5">
                  <div className="flex items-center gap-2.5">
                    <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full bg-brand text-[13px] font-extrabold">
                      {i + 1}
                    </span>
                    <span className="flex-1 font-bold">
                      Série {i + 1} sur {rounds}
                    </span>
                    {i >= plannedSets(item) && i === rounds - 1 && (
                      <button type="button" onClick={removeRound} className="text-[13px] font-semibold text-mute underline">
                        Retirer
                      </button>
                    )}
                  </div>

                  {lines.map((line) => {
                    const shown = shownValues(homeData, data, item, line, i);
                    const timed = timedSeconds(line);
                    const before = previousSets(line.exerciseId ? homeData.previous[line.exerciseId] : undefined)?.sets[i];
                    return (
                      <div key={line.id} className="flex flex-col gap-2.5">
                        {lines.length > 1 && <span className="text-sm font-bold">{line.name}</span>}
                        {before && (
                          <span className="text-[13px] text-mute">
                            La dernière fois : <strong className="font-semibold text-ink-2">{before}</strong>
                          </span>
                        )}
                        {isCounted(line) ? (
                          <div className="grid grid-cols-2 gap-2.5">
                            <Stepper label="Charge (kg)" value={shown.load} step={loadStep(shown.load)} onChange={(v) => setField(line, i, { load: v, reps: shown.reps })} />
                            <Stepper label="Répétitions" value={shown.reps} step={1} onChange={(v) => setField(line, i, { reps: v === null ? null : Math.round(v), load: shown.load })} />
                          </div>
                        ) : timed ? (
                          <Countdown key={`${line.id}-${i}`} seconds={timed.max} onFinished={() => undefined} />
                        ) : null}
                        {item.drop && isCounted(line) && (
                          <div className="flex flex-col gap-2 rounded-xl bg-drop-soft p-2.5">
                            <span className="text-sm font-bold">Tout de suite après : série dégressive</span>
                            <div className="grid grid-cols-2 gap-2.5">
                              <Stepper compact label="Charge (kg)" value={shown.dropLoad} step={loadStep(shown.dropLoad)} onChange={(v) => setField(line, i, { dropLoad: v, dropReps: shown.dropReps, load: shown.load, reps: shown.reps })} />
                              <Stepper compact label="Répétitions" value={shown.dropReps} step={1} onChange={(v) => setField(line, i, { dropReps: v === null ? null : Math.round(v), dropLoad: shown.dropLoad, load: shown.load, reps: shown.reps })} />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {lines.some(isCounted) && <RpePicker value={rpeOf(i)} onChange={(v) => update((draft) => lines.forEach((line) => void (entryOf(draft, item, line, i).rpe = v)))} />}

                  <button type="button" onClick={() => validate(i)} className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl bg-brand text-base font-extrabold text-ink active:brightness-90">
                    <Check className="size-5" strokeWidth={3} aria-hidden="true" />
                    {lines.some(isCounted) ? `Valider la série ${i + 1}` : `Fait`}
                  </button>
                </div>
              );
            })}

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" onClick={addRound} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-dashed border-line-2 px-3 text-[13px] font-semibold text-ink-2">
                <Plus className="size-4" aria-hidden="true" />
                Ajouter une série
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
            <button type="button" onClick={() => setFinishing(true)} className={cx('flex min-h-[52px] items-center justify-center gap-2 rounded-xl text-base font-extrabold', allDone ? 'bg-ink text-white' : 'border border-ink bg-white text-ink')}>
              {done ? 'Voir le résumé' : 'Terminer la séance'}
            </button>
          ) : (
            <button type="button" onClick={() => go(current + 1)} className={cx('flex min-h-[52px] items-center justify-center gap-2 rounded-xl text-base font-extrabold', stepComplete ? 'bg-ink text-white' : 'border border-line-2 bg-white text-ink')}>
              Exercice suivant
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </footer>

      <FinishSheet
        open={finishing}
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
          toast(done ? 'Modifications enregistrées.' : 'Séance enregistrée. Bien joué !');
          navigate(`/seance/${workout.id}`, { replace: true });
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

  // Records : meilleure estimation de 1RM de la séance, comparée à la référence connue.
  const records = useMemo(() => {
    const best = new Map<string, { name: string; e1rm: number }>();
    for (const s of doneSets(content, local.data)) {
      if (!s.exerciseId || s.e1rm === null || s.isDrop) continue;
      const known = best.get(s.exerciseId);
      if (!known || s.e1rm > known.e1rm) best.set(s.exerciseId, { name: s.name, e1rm: s.e1rm });
    }
    return [...best.entries()].filter(([id, b]) => home.oneRms[id] !== undefined && b.e1rm > home.oneRms[id]).map(([id, b]) => ({ ...b, before: home.oneRms[id] }));
  }, [content, local.data, home.oneRms]);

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
        <p className="rounded-xl bg-rest-soft p-3 text-sm text-rest-dark">
          Il reste {missing} série{missing > 1 ? 's' : ''} non faite{missing > 1 ? 's' : ''}. Tu peux terminer quand même : {home.coachFirstName} verra ce que tu as fait.
        </p>
      )}
      {records.map((r) => (
        <p key={r.name} className="flex items-center gap-2.5 rounded-xl bg-brand-soft p-3 text-sm font-semibold">
          <Trophy className="size-5 shrink-0 text-brand-dark" aria-hidden="true" />
          Record sur {r.name} : 1RM estimé à {formatKg(r.e1rm)} (avant : {formatKg(r.before)})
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
