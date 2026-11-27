import { useQueryClient } from '@tanstack/react-query';
import { CalendarCog, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Play, Timer } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { MyHome, MyWorkout } from '../../../shared/api.ts';
import { addDays, formatDayMonth, formatLongDate, isoWeekday, nextMonday, todayIso, weekdayName, type IsoDate } from '../../../shared/dates.ts';
import { formatMinutes, prettyDuration } from '../../../shared/parse.ts';
import { defaultDays, estimateSeconds, scheduleSchema } from '../../../shared/schedule.ts';
import { api, errorMessage } from '../lib/api.ts';
import { cx } from '../lib/format.ts';
import { useStoreVersion } from '../lib/logStore.ts';
import { Button, EmptyState, ErrorNote, Field, Input, Spinner, useFeedback } from '../ui.tsx';
import { nextSession, planOf, sessionName, useHome, type PlannedSession } from './data.ts';
import { ScreenHeader } from './Home.tsx';
import { BLOCK_STYLE, loadText } from './WorkoutPreview.tsx';
import { ExerciseThumbButton } from './ExerciseSheet.tsx';
import { SetTagBadge } from '../shared/SetTag.tsx';
import { FORMAT_LABELS, blockTitle, filledBlocks, formatText, isCircuit, isFilledItem, lineSetCount, namedLines, setPlan, setPlanText, type WorkoutBlock, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';

const shortDate = (iso: IsoDate) => `${weekdayName(iso).slice(0, 3)}. ${Number(iso.slice(8))}/${iso.slice(5, 7)}`;

/**
 * L'onglet Programme : tout le programme envoyé, semaine par semaine et séance par séance, avec la date prévue
 * de chaque séance. Le client s'y promène librement (et lance la séance qu'il veut).
 */
export function ProgramPage() {
  const home = useHome();
  useStoreVersion();
  const [picked, setPicked] = useState<string | null>(null);
  const [weekId, setWeekId] = useState<string | null>(null);

  if (home.isPending) return <Spinner />;
  if (home.isError || !home.data) return <ErrorNote error={home.error} retry={() => home.refetch()} />;
  const program = home.data.program;
  if (!program || !program.weeks.length) {
    return (
      <>
        <ScreenHeader title="Programme" />
        <main className="px-4">
          <EmptyState icon={<CalendarDays className="size-5" aria-hidden="true" />} title="Ton programme arrive">
            {home.data.coachFirstName} prépare ton programme. Il apparaîtra ici dès qu'il te l'envoie.
          </EmptyState>
        </main>
      </>
    );
  }

  const plan = planOf(home.data);
  const next = nextSession(plan);
  const current: PlannedSession | undefined = plan.find((p) => p.workout.id === picked) ?? (weekId ? plan.find((p) => p.week.id === weekId) : undefined) ?? next ?? plan[plan.length - 1];
  const week = program.weeks.find((w) => w.id === (weekId ?? current?.week.id)) ?? program.weeks[0];
  const inWeek = plan.filter((p) => p.week.id === week.id);
  const done = plan.filter((p) => p.state === 'done').length;
  const shown = current && current.week.id === week.id ? current : inWeek[0];
  const weekIndex = program.weeks.indexOf(week);
  const weekDone = inWeek.length > 0 && inWeek.every((p) => p.state === 'done');
  const goWeek = (i: number) => {
    setWeekId(program.weeks[i].id);
    setPicked(null);
  };

  return (
    <>
      <header className="flex flex-col gap-3 bg-ink px-4 pb-4 pt-6 text-white">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] text-white/70">Programme de {home.data.coachFirstName}</div>
            <h1 className="display truncate text-[34px]">{program.title}</h1>
          </div>
          <Link to="/planning" aria-label="Mon planning" title="Mon planning" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <CalendarCog className="size-5" aria-hidden="true" />
          </Link>
        </div>
        <span className="text-[13px] text-white/80">
          Semaine {next?.week.position ?? week.position} sur {program.weeksCount} · {done} séance{done > 1 ? 's' : ''} faite{done > 1 ? 's' : ''} sur {plan.length}
        </span>
        <div className="h-1.5 rounded-full bg-white/15" aria-hidden="true">
          <div className="h-full rounded-full bg-brand" style={{ width: `${plan.length ? Math.round((done / plan.length) * 100) : 0}%` }} />
        </div>
      </header>

      {/* La semaine : une seule à la fois, avec des flèches ; puis ses séances, toutes au même format. */}
      <section aria-label="Semaine" className="flex flex-col gap-2.5 px-4 pt-3">
        <div className="flex items-center gap-2 rounded-2xl bg-white p-1.5 ring-1 ring-line">
          <button type="button" aria-label="Semaine précédente" disabled={weekIndex === 0} onClick={() => goWeek(weekIndex - 1)} className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-soft disabled:opacity-30">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <div className="flex min-w-0 flex-1 flex-col items-center">
            <span className="display flex items-center gap-1.5 text-[22px]">
              Semaine {week.position}
              {weekDone && <Check className="size-5 text-ok" strokeWidth={3} aria-label="faite" />}
            </span>
            <span className="text-[12px] text-mute">
              du {formatDayMonth(week.from)} au {formatDayMonth(week.to)}
            </span>
          </div>
          <button type="button" aria-label="Semaine suivante" disabled={weekIndex === program.weeks.length - 1} onClick={() => goWeek(weekIndex + 1)} className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-soft disabled:opacity-30">
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
        </div>
        {weekIndex === program.weeks.length - 1 && program.weeks.length < program.weeksCount && <p className="text-center text-[12px] text-mute">La semaine {week.position + 1} arrive dès que {home.data.coachFirstName} te l'envoie.</p>}

        {inWeek.length === 0 ? (
          <p className="text-[14px] text-mute">{home.data.coachFirstName} prépare les séances de cette semaine.</p>
        ) : (
          <nav aria-label="Séances de la semaine" className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(inWeek.length, 4)}, minmax(0, 1fr))` }}>
            {inWeek.map((p) => {
              const on = p.workout.id === shown?.workout.id;
              const sub = p.state === 'done' ? 'faite' : p.state === 'in_progress' ? 'en cours' : p.date ? shortDate(p.date).split(' ').slice(0, 2).join(' ') : '';
              return (
                <button key={p.workout.id} type="button" aria-pressed={on} onClick={() => setPicked(p.workout.id)} className={cx('flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-xl px-1', on ? 'bg-brand text-on-brand' : 'bg-white ring-1 ring-line')}>
                  <span className="text-[14px] font-extrabold">Séance {p.workout.position}</span>
                  <span className={cx('flex items-center gap-0.5 text-[12px] font-semibold', on ? 'text-white/85' : p.state === 'done' ? 'text-ok' : 'text-mute')}>
                    {p.state === 'done' && <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />}
                    {sub}
                  </span>
                </button>
              );
            })}
          </nav>
        )}
      </section>

      {shown && (
        <main className="flex flex-col gap-3 px-4 pb-6 pt-3">
          <div className="flex items-center justify-between gap-2 text-[13px] text-mute">
            <span className="inline-flex items-center gap-1.5">
              {shown.state === 'done' ? <Check className="size-4 text-ok" aria-hidden="true" /> : <CalendarDays className="size-4" aria-hidden="true" />}
              {shown.state === 'done' ? `Faite ${shown.date ? shortDate(shown.date) : ''}` : shown.date ? `Prévue ${shortDate(shown.date)}` : 'Pas encore de date'}
              <span aria-hidden="true">·</span>
              <Timer className="size-4" aria-hidden="true" />≈ {formatMinutes(estimateSeconds(shown.workout.content))}
            </span>
            <Link to={shown.state === 'done' ? `/seance/${shown.workout.id}` : `/seance/${shown.workout.id}/go`} className="inline-flex items-center gap-1 font-bold text-brand-dark">
              {shown.state === 'done' ? 'Voir ce que j’ai fait' : shown.state === 'in_progress' ? 'Reprendre' : 'Lancer'}
              {shown.state !== 'done' && <Play className="size-3.5 fill-current" aria-hidden="true" />}
            </Link>
          </div>
          {shown.workout.title && <h2 className="display text-[24px]">{shown.workout.title}</h2>}
          <ProgramSession workout={shown.workout} home={home.data} />
        </main>
      )}
    </>
  );
}

/* ───────── Le planning ───────── */

const DAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const DAY_NAMES = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

function perWeek(home: MyHome): number {
  const counts = (home.program?.weeks ?? []).map((w) => w.workouts.filter((x) => x.itemCount > 0).length);
  return Math.max(1, ...counts);
}

/** Au début du programme (et quand il veut ensuite) : quand il commence, et comment il s'entraîne. */
export function PlanningPage() {
  const home = useHome();
  if (home.isPending) return <Spinner />;
  if (home.isError || !home.data) return <ErrorNote error={home.error} retry={() => home.refetch()} />;
  if (!home.data.program) {
    return (
      <>
        <ScreenHeader title="Ton planning" back="/programme" />
        <main className="px-4">
          <EmptyState title="Pas encore de programme">Ton planning se règle dès que ton coach t'envoie ton programme.</EmptyState>
        </main>
      </>
    );
  }
  return <PlanningForm home={home.data} />;
}

function PlanningForm({ home }: { home: MyHome }) {
  const program = home.program!;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const count = perWeek(home);
  const saved = program.schedule ? scheduleSchema.parse(program.schedule) : null;
  const [start, setStart] = useState(program.startDate);
  const [mode, setMode] = useState<'fixed' | 'sequence'>(saved?.mode ?? 'fixed');
  const [days, setDays] = useState<number[]>(saved?.days.length ? saved.days : defaultDays(count));
  const [on, setOn] = useState(saved?.on ?? Math.min(3, count));
  const [off, setOff] = useState(saved?.off ?? 1);
  const [busy, setBusy] = useState(false);
  const toggle = (d: number) => setDays((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d].sort((a, b) => a - b)));
  const offsets = days.map((d) => (d - isoWeekday(start) + 7) % 7).sort((a, b) => a - b);
  const preview =
    mode === 'fixed'
      ? offsets
          .slice(0, count)
          .map((o, i) => `séance ${i + 1} le ${DAY_NAMES[isoWeekday(addDays(start, o)) - 1]}`)
          .join(', ')
      : `${on} séance${on > 1 ? 's' : ''} d'affilée, ${off} jour${off > 1 ? 's' : ''} de repos, et on reprend`;

  const save = async () => {
    setBusy(true);
    try {
      await api('/me/schedule', { method: 'PUT', body: { startDate: start, schedule: { mode, days, on, off } } });
      await qc.invalidateQueries({ queryKey: ['me', 'home'] });
      toast('Planning enregistré.');
      navigate('/accueil');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const radio = (value: 'fixed' | 'sequence', title: string, hint: string) => (
    <button type="button" aria-pressed={mode === value} onClick={() => setMode(value)} className={cx('flex items-start gap-3 rounded-2xl bg-white p-3.5 text-left', mode === value ? 'ring-2 ring-ink' : 'ring-1 ring-line')}>
      <span aria-hidden="true" className={cx('mt-0.5 size-6 shrink-0 rounded-full', mode === value ? 'border-[7px] border-brand' : 'border-2 border-line-2')} />
      <span className="flex flex-col gap-0.5">
        <strong className="text-[15px]">{title}</strong>
        <span className="text-[13px] text-mute">{hint}</span>
      </span>
    </button>
  );

  return (
    <>
      <ScreenHeader title="Ton planning" subtitle={`${program.title} · ${count} séance${count > 1 ? 's' : ''} par semaine`} back="/programme" />
      <main className="flex flex-col gap-4 px-4 pb-8">
        <Field label="Je commence le" hint={`Ta semaine 1 va du ${formatLongDate(start)} au ${formatLongDate(addDays(start, 6))}.`}>
          <Input type="date" value={start} min={addDays(todayIso(), -60)} onChange={(e) => e.target.value && setStart(e.target.value)} />
        </Field>
        {start !== nextMonday(todayIso()) && start > todayIso() && (
          <button type="button" onClick={() => setStart(nextMonday(todayIso()))} className="-mt-2 self-start text-[13px] font-semibold text-brand-dark">
            Commencer lundi prochain
          </button>
        )}

        <span className="text-xs font-bold uppercase tracking-wide text-mute">Comment tu t'entraînes ?</span>
        {radio('fixed', 'Des jours fixes chaque semaine', 'Par exemple lundi, mercredi et vendredi.')}
        {mode === 'fixed' && (
          <div className="-mt-1 flex flex-col gap-2 rounded-2xl bg-white p-3.5 ring-1 ring-line">
            <div className="grid grid-cols-7 gap-1.5">
              {DAYS.map((l, i) => (
                <button key={i} type="button" aria-pressed={days.includes(i + 1)} aria-label={DAY_NAMES[i]} onClick={() => toggle(i + 1)} className={cx('h-11 rounded-xl text-[15px] font-bold', days.includes(i + 1) ? 'bg-brand text-on-brand' : 'bg-soft')}>
                  {l}
                </button>
              ))}
            </div>
            <span className={cx('text-[13px]', days.length < count ? 'font-semibold text-rest-dark' : 'text-mute')}>
              {days.length < count ? `Choisis ${count} jours pour tes ${count} séances (ou moins : les dernières tomberont le même jour).` : `${preview.charAt(0).toUpperCase()}${preview.slice(1)}.`}
            </span>
          </div>
        )}
        {radio('sequence', 'À la suite, avec des jours de repos', 'Par exemple 3 séances d’affilée, 2 jours de repos, et on reprend.')}
        {mode === 'sequence' && (
          <div className="-mt-1 grid grid-cols-2 gap-3 rounded-2xl bg-white p-3.5 ring-1 ring-line">
            <Stepper label="Séances d'affilée" value={on} min={1} max={7} onChange={setOn} />
            <Stepper label="Jours de repos" value={off} min={0} max={7} onChange={setOff} />
            <span className="col-span-2 text-[13px] text-mute">{preview.charAt(0).toUpperCase() + preview.slice(1)}.</span>
          </div>
        )}

        <Button variant="primary" size="lg" busy={busy} disabled={mode === 'fixed' && !days.length} onClick={() => void save()}>
          {program.schedule ? 'Enregistrer' : "C'est parti"}
        </Button>
        <p className="text-center text-[13px] text-mute">Tu pourras tout changer quand tu veux, et décaler une séance depuis l'accueil.</p>
      </main>
    </>
  );
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[13px] font-semibold">{label}</span>
      <div className="flex h-12 items-center justify-between rounded-xl bg-soft px-1">
        <button type="button" aria-label={`${label} : moins`} disabled={value <= min} onClick={() => onChange(value - 1)} className="flex size-10 items-center justify-center rounded-lg bg-white text-xl font-bold disabled:opacity-30">
          −
        </button>
        <span className="display text-[26px] tabular-nums">{value}</span>
        <button type="button" aria-label={`${label} : plus`} disabled={value >= max} onClick={() => onChange(value + 1)} className="flex size-10 items-center justify-center rounded-lg bg-white text-xl font-bold disabled:opacity-30">
          +
        </button>
      </div>
    </div>
  );
}

/* ───────── Une séance, en version courte : une ligne par exercice, le détail au toucher ───────── */

const uniq = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))];

/** « 4 séries · 5 à 8 rép. · récup 2 à 3 min » */
function exerciseSummary(item: WorkoutItem, line: WorkoutLine, block: WorkoutBlock): string {
  if (isCircuit(block)) return setPlanText({ ...line, rpe: line.rpe, rir: '', pctRm: '', tempo: '', intensity: '', distance: line.distance, load: line.load, reps: line.reps, time: line.time });
  const count = lineSetCount(item, line);
  const plans = Array.from({ length: count }, (_, i) => setPlan(item, line, i));
  const reps = uniq(plans.map((p) => p.reps || prettyDuration(p.time)));
  const rest = uniq(plans.map((p) => prettyDuration(p.rest)))[0];
  return [`${count} série${count > 1 ? 's' : ''}`, reps.length === 1 ? `${reps[0]}${/^[\d\sàa–-]+$/.test(reps[0]) ? ' rép.' : ''}` : reps.length > 1 ? 'séries détaillées' : '', rest && `récup ${rest}`].filter(Boolean).join(' · ');
}

function SetsTable({ item, line, unit }: { item: WorkoutItem; line: WorkoutLine; unit: MyHome['unit'] }) {
  const count = lineSetCount(item, line);
  const plans = Array.from({ length: count }, (_, i) => setPlan(item, line, i));
  const hasLoad = plans.some((p) => p.load || p.pctRm);
  const hasRpe = plans.some((p) => p.rpe || p.rir);
  const cols = `56px 1fr${hasLoad ? ' 1fr' : ''}${hasRpe ? ' 1fr' : ''}`;
  const head = 'text-[11px] font-bold uppercase tracking-wide text-mute';
  return (
    <div className="grid items-center gap-x-2 gap-y-2 text-[15px] tabular-nums" style={{ gridTemplateColumns: cols }}>
      <span className={head}>Série</span>
      <span className={head}>Rép.</span>
      {hasLoad && <span className={head}>Charge</span>}
      {hasRpe && <span className={head}>Effort</span>}
      {plans.map((p, i) => (
        <Fragment key={i}>
          <span>{p.tag ? <SetTagBadge tag={p.tag} className="!px-1.5" /> : <span className="flex size-7 items-center justify-center rounded-full bg-soft text-[13px] font-bold">{i + 1}</span>}</span>
          <span className={cx(p.tag === 'top' && 'font-bold')}>{p.reps || prettyDuration(p.time) || '—'}</span>
          {hasLoad && <span className={cx(p.tag === 'top' && 'font-bold')}>{p.load ? loadText(p.load, unit) : p.pctRm ? `${p.pctRm.replace(/\s*%$/, '')} %` : '—'}</span>}
          {hasRpe && <span className={cx(p.tag === 'top' && 'font-bold')}>{p.rpe ? `RPE ${p.rpe}` : p.rir ? `RIR ${p.rir}` : '—'}</span>}
        </Fragment>
      ))}
    </div>
  );
}

export function ProgramSession({ workout, home }: { workout: MyWorkout; home: MyHome }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-4">
      {filledBlocks(workout.content).map((block) => {
        const items = block.items.filter(isFilledItem);
        return (
          <section key={block.id} aria-label={blockTitle(block)} className="flex flex-col gap-2">
            <h3 className={cx('flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-wide', BLOCK_STYLE[block.kind].text)}>
              <span className={cx('size-2.5 rounded-full', BLOCK_STYLE[block.kind].dot)} aria-hidden="true" />
              {blockTitle(block)}
              {isCircuit(block) && <span className="font-semibold normal-case tracking-normal text-mute">· {FORMAT_LABELS[block.format]}{formatText(block) ? ` ${formatText(block)}` : ''}</span>}
            </h3>
            <div className="flex flex-col divide-y divide-line overflow-hidden rounded-[18px] border border-line bg-white">
              {items.flatMap((item) =>
                namedLines(item).map((line, li) => {
                  const expandable = !isCircuit(block);
                  const isOpen = open === line.id;
                  return (
                    <div key={line.id} className="flex flex-col">
                      <div className="flex items-center gap-3 px-3 py-2.5">
                        <ExerciseThumbButton name={line.name} exerciseId={line.exerciseId} note={item.note} className="size-12" />
                        <button type="button" disabled={!expandable} aria-expanded={expandable ? isOpen : undefined} onClick={() => setOpen(isOpen ? null : line.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-[16px] font-bold">
                              {item.lines.length > 1 && <span className="mr-1 text-warmup-dark">{li === 0 ? 'Biset ·' : '+'}</span>}
                              {line.name}
                            </span>
                            <span className="truncate text-[13px] text-mute">{exerciseSummary(item, line, block)}</span>
                          </span>
                          {expandable && <ChevronDown className={cx('size-5 shrink-0 text-mute transition', isOpen && 'rotate-180')} aria-hidden="true" />}
                        </button>
                      </div>
                      {isOpen && (
                        <div className="flex flex-col gap-2.5 px-3 pb-3.5">
                          <SetsTable item={item} line={line} unit={home.unit} />
                          {item.note && li === 0 && <p className="rounded-xl bg-rest-soft px-3 py-2 text-[14px] text-rest-dark">{item.note}</p>}
                        </div>
                      )}
                    </div>
                  );
                }),
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
