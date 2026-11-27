import { CalendarClock, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardList, CloudOff, Dumbbell, Flame, GraduationCap, House, MessageCircle, Play, RefreshCw, Sparkles, Timer, TrendingUp, Trophy } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import type { MyHome, MyWorkout, RecordDto } from '../../../shared/api.ts';
import { addDays, dateOfInstant, daysBetween, formatDayMonth, formatLongDate, mondayOf, weekdayName, type IsoDate } from '../../../shared/dates.ts';
import { formatLoad, formatMinutes, formatNumber, toUnit } from '../../../shared/parse.ts';
import { estimateSeconds } from '../../../shared/schedule.ts';
import { blockTitle, contentSummary, filledBlocks, isCircuit, isFilledItem, namedLines, setPlanText, type WorkoutBlock, type WorkoutItem, type WorkoutLine } from '../../../shared/workout.ts';
import { useUser } from '../lib/auth.tsx';
import { cx, initials } from '../lib/format.ts';
import { mergeServer, readLocal, setStoreUser, syncNow, syncTrouble, useLocalLog, usePendingCount, useStoreVersion } from '../lib/logStore.ts';
import { api, errorMessage } from '../lib/api.ts';
import { Avatar, Button, Card, Checkbox, EmptyState, ErrorNote, Modal, Spinner, useFeedback } from '../ui.tsx';
import { ExerciseThumbButton } from './ExerciseSheet.tsx';
import { InstallBanner } from './Pages.tsx';
import { nextSession, planOf, sessionName, sessionState, useHome, type PlannedSession } from './data.ts';

const NAV = [
  { to: '/accueil', end: true, label: 'Accueil', icon: House },
  { to: '/programme', label: 'Programme', icon: CalendarDays },
  { to: '/progres', label: 'Progrès', icon: TrendingUp },
  { to: '/apprendre', label: 'Apprendre', icon: GraduationCap },
];

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

/** Bandeau discret : hors-ligne, ou séances notées sur le téléphone et pas encore envoyées. */
export function SyncBanner() {
  const online = useOnline();
  const pending = usePendingCount();
  // En temps normal l'envoi se fait tout seul en quelques secondes : on n'affiche rien.
  if (online && (pending === 0 || !syncTrouble())) return null;
  return (
    <div role="status" className="flex items-center gap-2.5 bg-rest-soft px-4 py-2 text-[13px] font-semibold text-rest-dark">
      <CloudOff className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1">
        {!online ? 'Pas de réseau : tout ce que tu notes reste sur ton téléphone et partira tout seul.' : `${pending} séance${pending > 1 ? 's' : ''} en attente d'envoi.`}
      </span>
      {online && (
        <button type="button" onClick={() => void syncNow()} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-white/70 px-2.5">
          <RefreshCw className="size-3.5" aria-hidden="true" />
          Envoyer
        </button>
      )}
    </div>
  );
}

export function ClientLayout() {
  const user = useUser();
  const home = useHome();

  // Le téléphone garde les séances du client connecté, et les réconcilie avec celles du serveur.
  useEffect(() => setStoreUser(user.id), [user.id]);
  useEffect(() => {
    for (const week of home.data?.program?.weeks ?? []) for (const workout of week.workouts) mergeServer(workout.id, workout.log);
  }, [home.data]);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col bg-paper">
      <SyncBanner />
      <div className="flex flex-1 flex-col pb-24">
        <Outlet />
      </div>
      <nav aria-label="Navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white">
        <div className="mx-auto grid max-w-xl grid-cols-4 px-1.5 pt-1.5 pb-safe">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl text-[11px]', isActive ? 'font-extrabold text-brand-dark' : 'font-semibold text-mute')}>
              <Icon className="size-[22px]" aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function ScreenHeader({ title, subtitle, back, action }: { title: string; subtitle?: string; back?: string; action?: React.ReactNode }) {
  return (
    <header className="flex items-center gap-3 px-4 pb-3 pt-5">
      {back && (
        <Link to={back} aria-label="Retour" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-ink ring-1 ring-line">
          <ChevronLeft className="size-5" aria-hidden="true" />
        </Link>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {subtitle && <span className="truncate text-[13px] text-mute">{subtitle}</span>}
        <h1 className="display truncate text-[30px]">{title}</h1>
      </div>
      {action}
    </header>
  );
}

/* ───────── Une séance dans une liste ───────── */

export function SessionRow({ workout, highlight, after }: { workout: MyWorkout; highlight?: boolean; after?: number | null }) {
  const local = useLocalLog(workout.id);
  const state = sessionState(workout, local);
  const summary = contentSummary(workout.content);
  const finishedAt = local?.finishedAt ?? workout.log?.finishedAt;
  const to = `/seance/${workout.id}`;

  if (highlight && state !== 'done') {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-ink p-3.5 text-white">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand font-extrabold text-on-brand">
            {workout.position}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="font-bold">
              {sessionName(workout)}
              {state === 'in_progress' ? ' · en cours' : ''}
            </span>
            <span className="truncate text-[13px] text-white/75">{summary}</span>
          </span>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Link to={`${to}/go`} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand font-bold text-on-brand">
            <Play className="size-4 fill-current" aria-hidden="true" />
            {state === 'in_progress' ? 'Reprendre la séance' : 'Commencer la séance'}
          </Link>
          <Link to={to} className="flex min-h-12 items-center justify-center rounded-xl bg-ink-2 px-4 text-sm font-semibold text-white">
            Aperçu
          </Link>
        </div>
      </div>
    );
  }

  return (
    <Link to={to} className="flex items-center gap-3 rounded-2xl border border-line bg-white px-3.5 py-3 transition active:bg-soft">
      <span aria-hidden="true" className={cx('flex size-9 shrink-0 items-center justify-center rounded-full font-bold', state === 'done' ? 'bg-ok-soft text-ok' : state === 'in_progress' ? 'bg-brand text-on-brand' : 'bg-soft text-ink-2')}>
        {state === 'done' ? <Check className="size-[18px]" strokeWidth={3} /> : workout.position}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-bold">{sessionName(workout)}</span>
        <span className="truncate text-[13px] text-mute">{summary}</span>
      </span>
      <span className={cx('shrink-0 text-[13px] font-semibold', state === 'done' ? 'text-ok' : state === 'in_progress' ? 'text-brand-dark' : 'text-mute')}>
        {state === 'done' ? (finishedAt ? `Faite ${weekdayName(dateOfInstant(finishedAt))}` : 'Faite') : state === 'in_progress' ? 'En cours' : after ? `Après la séance ${after}` : ''}
      </span>
      <ChevronRight className="size-4 shrink-0 text-mute" aria-hidden="true" />
    </Link>
  );
}

/* ───────── L'accueil ───────── */

const DAY_LETTERS = ['LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM', 'DIM'];

/** « aujourd'hui », « demain », « vendredi 28 », « à rattraper ». */
function plannedLabel(date: IsoDate | null, today: IsoDate): string {
  if (!date) return '';
  const diff = daysBetween(today, date);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return 'Demain';
  if (diff < 0) return `Prévue ${weekdayName(date)} ${Number(date.slice(8))} · à rattraper`;
  return `Prévue ${weekdayName(date)} ${Number(date.slice(8))}`;
}

/** La semaine calendaire en cours, jour par jour : séances faites (coche) et prévues (point). */
function WeekStrip({ plan, today, onPick }: { plan: PlannedSession[]; today: IsoDate; onPick: (s: PlannedSession) => void }) {
  const monday = mondayOf(today);
  return (
    <section aria-label="Ta semaine" className="grid grid-cols-7 gap-1 text-center">
      {DAY_LETTERS.map((letter, i) => {
        const day = addDays(monday, i);
        const sessions = plan.filter((p) => p.date === day);
        const done = sessions.some((p) => p.state === 'done');
        const isToday = day === today;
        const first = sessions.find((p) => p.state !== 'done') ?? sessions[0];
        const label = `${weekdayName(day)} ${Number(day.slice(8))}${sessions.length ? ` : ${sessions.map((p) => `${sessionName(p.workout)}${p.state === 'done' ? ' (faite)' : ''}`).join(', ')}` : ''}`;
        return (
          <button
            key={day}
            type="button"
            disabled={!first}
            onClick={() => first && onPick(first)}
            aria-label={label}
            className={cx('flex flex-col items-center gap-1 rounded-xl py-1.5', isToday ? 'bg-ink text-white' : 'disabled:text-ink')}
          >
            <span className={cx('text-[11px] font-semibold', isToday ? 'text-white/70' : 'text-mute')}>{letter}</span>
            <span className="text-[17px] font-bold tabular-nums">{Number(day.slice(8))}</span>
            {done ? (
              <span className="flex size-4 items-center justify-center rounded-full bg-ok text-white">
                <Check className="size-3" strokeWidth={3.5} aria-hidden="true" />
              </span>
            ) : sessions.length ? (
              <span className={cx('my-1 size-2 rounded-full', isToday || day > today ? 'bg-brand' : 'bg-line-2')} />
            ) : (
              <span className="size-4" />
            )}
          </button>
        );
      })}
    </section>
  );
}

/** Une ligne de prescription très courte, pour les miniatures : « 3 × 8 · RPE 8 », « Top 1 × 5 ». */
function shortPlan(item: WorkoutItem, line: WorkoutLine, block: WorkoutBlock): string {
  if (isCircuit(block)) return setPlanText({ ...line, rpe: '', rir: '', pctRm: '', tempo: '', load: '', intensity: '', distance: line.distance }) || blockTitle(block);
  const rows = line.rows;
  if (rows?.length) {
    const top = rows.find((r) => r.tag === 'top');
    if (top) return `Top 1 × ${top.reps || '?'}`;
    const work = rows.filter((r) => r.tag !== 'ramp');
    const ref = work[0] ?? rows[0];
    return [`${work.length || rows.length} × ${ref.reps || ref.time || '?'}`, ref.rpe && `RPE ${ref.rpe}`].filter(Boolean).join(' · ');
  }
  return [item.sets && (line.reps || line.time) ? `${item.sets} × ${line.reps || line.time}` : '', line.rpe && `RPE ${line.rpe}`].filter(Boolean).join(' · ');
}

function TodayCard({ session, home, onMove }: { session: PlannedSession; home: MyHome; onMove: () => void }) {
  const { workout, week } = session;
  const minutes = estimateSeconds(workout.content);
  const label = session.state === 'in_progress' ? 'En cours' : plannedLabel(session.date, home.today);
  const exercises = filledBlocks(workout.content).flatMap((block) => block.items.filter(isFilledItem).flatMap((item) => namedLines(item).map((line) => ({ block, item, line }))));
  const main = exercises.filter((e) => e.block.kind === 'main');
  const shown = (main.length >= 3 ? main : exercises).slice(0, 8);

  return (
    <>
      <section aria-label="Ta prochaine séance" className="flex flex-col gap-3 rounded-[22px] bg-brand p-4 text-on-brand">
        <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-white/85">
          <span className="truncate">
            {home.program?.title} · semaine {week.position} sur {home.program?.weeksCount}
          </span>
          {label && <span className="shrink-0 rounded-full bg-white/20 px-2 py-0.5 font-bold text-white">{label}</span>}
        </div>
        <h2 className="display text-[44px] leading-[0.95]">
          Séance {workout.position}
          {workout.title && <span className="block text-[26px] text-white/85">{workout.title}</span>}
        </h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <Timer className="size-4" aria-hidden="true" />≈ {formatMinutes(minutes)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Dumbbell className="size-4" aria-hidden="true" />
            {exercises.length} exercice{exercises.length > 1 ? 's' : ''}
          </span>
        </div>
        <div className="flex gap-2">
          <Link to={`/seance/${workout.id}/go`} className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-2xl bg-white text-[16px] font-extrabold text-ink">
            <Play className="size-5 fill-current" aria-hidden="true" />
            {session.state === 'in_progress' ? 'Reprendre la séance' : 'Lancer la séance'}
          </Link>
          <button type="button" onClick={onMove} aria-label="Décaler la séance ou la voir" title="Décaler la séance" className="flex size-[52px] items-center justify-center rounded-2xl bg-white/20">
            <CalendarClock className="size-5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {shown.length > 0 && (
        <section aria-label="Au programme" className="flex flex-col gap-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-bold uppercase tracking-wide text-mute">Au programme</span>
            <Link to={`/seance/${workout.id}`} className="text-[13px] font-semibold text-brand-dark">
              Voir tout
            </Link>
          </div>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {shown.map(({ item, line, block }) => (
              <div key={line.id} className="flex w-[84px] shrink-0 flex-col items-center gap-1.5 text-center">
                <ExerciseThumbButton name={line.name} exerciseId={line.exerciseId} note={item.note} className="size-[76px]" />
                <span className="line-clamp-2 text-[13px] font-bold leading-tight">{line.name}</span>
                <span className="line-clamp-1 text-[11px] text-mute">{shortPlan(item, line, block)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** Décaler une séance : un jour des deux semaines à venir, et éventuellement les suivantes d'autant. */
function MoveModal({ session, today, onClose }: { session: PlannedSession | null; today: IsoDate; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const [day, setDay] = useState<IsoDate | null>(null);
  const [shift, setShift] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDay(null);
    setShift(true);
  }, [session?.workout.id]);
  if (!session) return null;
  const days = Array.from({ length: 14 }, (_, i) => addDays(mondayOf(today), i));
  const move = async () => {
    if (!day) return;
    setBusy(true);
    try {
      await api(`/me/workouts/${session.workout.id}/date`, { method: 'PUT', body: { date: day, shiftFollowing: shift } });
      await qc.invalidateQueries({ queryKey: ['me', 'home'] });
      toast(`Séance ${session.workout.position} déplacée ${weekdayName(day)} ${Number(day.slice(8))}.`);
      onClose();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Décaler la séance ${session.workout.position}`}
      footer={
        <Button variant="primary" className="w-full" busy={busy} disabled={!day || day === session.date} onClick={() => void move()}>
          {day ? `Déplacer à ${weekdayName(day)} ${Number(day.slice(8))}` : 'Choisis un jour'}
        </Button>
      }
    >
      <p className="-mt-1 text-[15px] text-mute">{session.date ? `${plannedLabel(session.date, today)}.` : "Pas encore de date."}</p>
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {DAY_LETTERS.map((l) => (
          <span key={l} className="text-[11px] font-semibold text-mute">
            {l}
          </span>
        ))}
        {days.map((d) => {
          const past = d < today;
          const current = d === session.date;
          return (
            <button
              key={d}
              type="button"
              disabled={past}
              onClick={() => setDay(d)}
              aria-pressed={day === d}
              aria-label={`${weekdayName(d)} ${Number(d.slice(8))}${current ? ' (jour prévu)' : ''}`}
              className={cx('flex h-11 items-center justify-center rounded-xl text-[15px] font-bold tabular-nums disabled:opacity-30', day === d ? 'bg-brand text-on-brand' : current ? 'bg-ink text-white' : 'bg-white ring-1 ring-line-2')}
            >
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      <Checkbox checked={shift} onChange={(e) => setShift(e.target.checked)} label="Décaler aussi les séances suivantes" hint="Elles gardent le même écart entre elles." />
      <div className="flex flex-col divide-y divide-line">
        <Link to={`/seance/${session.workout.id}`} onClick={onClose} className="flex min-h-12 items-center gap-3 text-[15px] font-semibold">
          <Play className="size-5 text-mute" aria-hidden="true" />
          Voir la séance sans la lancer
        </Link>
        <Link to="/planning" onClick={onClose} className="flex min-h-12 items-center gap-3 text-[15px] font-semibold">
          <CalendarDays className="size-5 text-mute" aria-hidden="true" />
          Replanifier tout le programme
        </Link>
      </div>
    </Modal>
  );
}

function WeekStats({ home, plan }: { home: MyHome; plan: PlannedSession[] }) {
  const monday = mondayOf(home.today);
  const sunday = addDays(monday, 6);
  const inWeek = plan.filter((p) => p.date && p.date >= monday && p.date <= sunday);
  const done = inWeek.filter((p) => p.state === 'done').length;
  const tons = home.insights.weekVolumeKg / 1000;
  const unit = home.unit;
  const volume = unit === 'lb' ? `${formatNumber(Math.round(toUnit(home.insights.weekVolumeKg, 'lb')) / 1000)}` : formatNumber(tons);
  const tile = 'flex flex-col gap-0.5 rounded-[18px] border border-line bg-white p-3';
  return (
    <section aria-label="Cette semaine" className="flex flex-col gap-2">
      <span className="px-1 text-xs font-bold uppercase tracking-wide text-mute">Cette semaine</span>
      <div className="grid grid-cols-3 gap-2">
        <div className={tile}>
          <span className="display text-[30px]">
            {done}
            <span className="text-[18px] text-mute">/{Math.max(inWeek.length, done)}</span>
          </span>
          <span className="text-[12px] font-semibold text-mute">séance{inWeek.length > 1 ? 's' : ''}</span>
        </div>
        <div className={tile}>
          <span className="display text-[30px]">
            {volume}
            <span className="text-[18px] text-mute">{unit === 'lb' ? ' k lb' : ' t'}</span>
          </span>
          <span className="text-[12px] font-semibold text-mute">soulevées</span>
        </div>
        <div className={tile}>
          <span className={cx('display flex items-center gap-1 text-[30px]', home.insights.streakWeeks > 0 ? 'text-brand' : 'text-mute')}>
            <Flame className={cx('size-6', home.insights.streakWeeks > 0 && 'fill-brand')} aria-hidden="true" />
            {home.insights.streakWeeks}
          </span>
          <span className="text-[12px] font-semibold leading-tight text-mute">semaine{home.insights.streakWeeks > 1 ? 's' : ''} d'affilée</span>
        </div>
      </div>
    </section>
  );
}

export function RecordCard({ record, unit }: { record: RecordDto; unit: MyHome['unit'] }) {
  return (
    <div className="flex flex-col gap-1 rounded-[18px] bg-ink p-3.5 text-white">
      <span className="flex items-center gap-1.5 text-[12px] font-bold text-white/75">
        {record.isNew ? <Sparkles className="size-4 shrink-0 text-rest" aria-hidden="true" /> : <Trophy className="size-4 shrink-0 text-rest" aria-hidden="true" />}
        <span className="truncate">{record.name}</span>
        {record.isNew && <span className="ml-auto shrink-0 rounded bg-brand px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-on-brand">Nouveau</span>}
      </span>
      <span className="display text-[36px]">
        {record.kind === 'estimated' ? '≈ ' : ''}
        {formatNumber(toUnit(record.valueKg, unit))}
        <span className="text-[18px]"> {unit}</span>
      </span>
      <span className="text-[12px] text-white/75">
        {record.kind === 'real' ? `1 rép. · le ${formatDayMonth(record.on)}` : `${formatLoad(record.loadKg, unit)} × ${record.reps}`}
        <span className="ml-1.5 rounded bg-white/15 px-1.5 py-0.5 font-bold text-white">{record.kind === 'real' ? 'réel' : 'estimé'}</span>
      </span>
    </div>
  );
}

function ProgramHome({ home }: { home: MyHome }) {
  useStoreVersion();
  const [moving, setMoving] = useState<PlannedSession | null>(null);
  const navigate = useNavigate();
  const program = home.program;
  if (!program) {
    return (
      <EmptyState icon={<Dumbbell className="size-5" aria-hidden="true" />} title="Ton programme arrive">
        {home.coachFirstName} prépare ton programme. Il apparaîtra ici dès qu'il te l'envoie.
      </EmptyState>
    );
  }
  const plan = planOf(home);
  const next = nextSession(plan);
  const lastWeek = program.weeks[program.weeks.length - 1];
  return (
    <>
      <WeekStrip plan={plan} today={home.today} onPick={(s) => navigate(`/seance/${s.workout.id}`)} />
      {next ? (
        <TodayCard session={next} home={home} onMove={() => setMoving(next)} />
      ) : (
        <EmptyState icon={<Check className="size-5" aria-hidden="true" />} title={program.weeks.length ? 'Tout est fait !' : program.title}>
          {program.weeks.length === 0
            ? `${home.coachFirstName} prépare ta première semaine. Elle apparaîtra ici dès qu'il te l'envoie.`
            : lastWeek && lastWeek.position < program.weeksCount
              ? `${home.coachFirstName} t'enverra la semaine ${lastWeek.position + 1} quand elle sera prête.`
              : 'Tu as fait toutes les séances envoyées. Bravo !'}
        </EmptyState>
      )}
      <WeekStats home={home} plan={plan} />
      <MoveModal session={moving} today={home.today} onClose={() => setMoving(null)} />
    </>
  );
}

export function Home() {
  const user = useUser();
  const home = useHome();

  return (
    <>
      <header className="flex items-center justify-between gap-3 px-5 pb-2 pt-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] text-mute first-letter:uppercase">{home.data ? formatLongDate(home.data.today) : ' '}</span>
          <h1 className="display truncate text-[32px]">Salut {user.firstName}</h1>
        </div>
        <Link to="/profil" aria-label="Mon profil">
          <Avatar text={initials(user)} />
        </Link>
      </header>

      <main className="flex flex-col gap-4 px-4">
        {home.isPending ? (
          <Spinner />
        ) : home.isError || !home.data ? (
          <ErrorNote error={home.error} retry={() => home.refetch()} />
        ) : (
          <>
            {home.data.pendingForms.map((form) => (
              <Link key={form.id} to={`/formulaires/${form.id}`} className="flex items-center gap-3 rounded-2xl bg-warmup-soft p-3.5 text-warmup-dark">
                <ClipboardList className="size-6 shrink-0" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-bold">{form.name}</span>
                  <span className="text-[13px]">{form.started ? 'Tu as commencé : termine quand tu veux.' : `${home.data.coachFirstName} a besoin de tes réponses.`}</span>
                </span>
                <span className="shrink-0 rounded-lg bg-white px-3 py-2 text-[13px] font-bold">{form.started ? 'Continuer' : 'Remplir'}</span>
              </Link>
            ))}

            <ProgramHome home={home.data} />

            {home.data.insights.records.length > 0 && (
              <section aria-label="Tes records" className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-bold uppercase tracking-wide text-mute">Tes records</span>
                  <Link to="/progres" className="text-[13px] font-semibold text-brand-dark">
                    Tous
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {home.data.insights.records.map((r) => (
                    <RecordCard key={r.key} record={r} unit={home.data.unit} />
                  ))}
                </div>
              </section>
            )}

            {home.data.replies.slice(0, 3).map((reply) => (
              <Link key={reply.logId + reply.at} to={`/historique/${reply.logId}`}>
                <Card className="flex flex-col gap-1.5 p-3.5">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-mute">
                    <MessageCircle className="size-4" aria-hidden="true" />
                    {home.data.coachFirstName} a répondu · {reply.title}
                  </span>
                  <span className="line-clamp-3">{reply.body}</span>
                </Card>
              </Link>
            ))}

            <InstallBanner />
          </>
        )}
      </main>
    </>
  );
}
