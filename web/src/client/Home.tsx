import { ChartLine, Check, ChevronLeft, ChevronRight, ClipboardList, CloudOff, Dumbbell, House, Info, MessageCircle, Play, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import type { MyHome, MyWeek, MyWorkout } from '../../../shared/api.ts';
import { dateOfInstant, formatDayMonth, formatLongDate, weekdayName } from '../../../shared/dates.ts';
import { contentSummary } from '../../../shared/workout.ts';
import { useUser } from '../lib/auth.tsx';
import { cx, initials } from '../lib/format.ts';
import { mergeServer, readLocal, setStoreUser, syncNow, syncTrouble, useLocalLog, usePendingCount, useStoreVersion } from '../lib/logStore.ts';
import { Avatar, Card, EmptyState, ErrorNote, Spinner } from '../ui.tsx';
import { defaultWeek, sessionName, sessionState, useHome } from './data.ts';

const NAV = [
  { to: '/accueil', end: true, label: 'Accueil', icon: House },
  { to: '/progres', label: 'Progrès', icon: ChartLine },
  { to: '/infos', label: 'Infos', icon: Info },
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
        <div className="mx-auto grid max-w-xl grid-cols-3 px-1.5 pt-1.5 pb-safe">
          {NAV.map(({ to, end, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cx('flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl text-xs', isActive ? 'font-bold text-brand-dark' : 'font-semibold text-mute')}>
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

/** Nombre de séances faites dans une semaine (en comptant ce qui n'est encore que sur le téléphone). */
function WeekProgress({ week }: { week: MyWeek }) {
  const planned = week.workouts.filter((w) => w.itemCount > 0 || w.log);
  return (
    <>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(planned.length, 1)}, minmax(0, 1fr))` }} aria-hidden="true">
        {planned.map((w) => (
          <ProgressSegment key={w.id} workout={w} />
        ))}
      </div>
      <DoneCount workouts={planned} />
    </>
  );
}

function ProgressSegment({ workout }: { workout: MyWorkout }) {
  const state = sessionState(workout, useLocalLog(workout.id));
  return <span className={cx('h-2 rounded-full', state === 'done' ? 'bg-ink' : state === 'in_progress' ? 'bg-ink/50' : 'bg-white/55')} />;
}

function DoneCount({ workouts }: { workouts: MyWorkout[] }) {
  useStoreVersion();
  const done = workouts.filter((w) => sessionState(w, readLocal(w.id)) === 'done').length;
  const next = [...workouts].sort((a, b) => a.position - b.position).find((w) => sessionState(w, readLocal(w.id)) !== 'done');
  return (
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <strong>
        {done} séance{done > 1 ? 's' : ''} sur {workouts.length}
      </strong>
      <span>{workouts.length === 0 ? '' : next ? `Prochaine : séance ${next.position}` : 'Semaine terminée !'}</span>
    </div>
  );
}

function ProgramBlock({ home }: { home: MyHome }) {
  const program = home.program;
  const [weekId, setWeekId] = useState('');
  useStoreVersion();
  if (!program) {
    return (
      <EmptyState icon={<Dumbbell className="size-5" aria-hidden="true" />} title="Ton programme arrive">
        {home.coachFirstName} prépare ton programme. Il apparaîtra ici dès qu'il te l'envoie.
      </EmptyState>
    );
  }
  if (!program.weeks.length) {
    return (
      <EmptyState icon={<Dumbbell className="size-5" aria-hidden="true" />} title={program.title}>
        {home.coachFirstName} prépare ta première semaine. Elle apparaîtra ici dès qu'il te l'envoie.
      </EmptyState>
    );
  }
  const week = program.weeks.find((w) => w.id === weekId) ?? defaultWeek(home) ?? program.weeks[0];
  const index = program.weeks.indexOf(week);
  // Les séances se font dans l'ordre : on met en avant la première pas encore terminée
  // (ou celle qui est en cours, si le client en a commencé une autre).
  // Une séance encore vide ne concerne pas le client : on ne la montre pas.
  const ordered = [...week.workouts].sort((a, b) => a.position - b.position).filter((w) => sessionState(w, readLocal(w.id)) !== 'empty');
  const states = ordered.map((w) => ({ id: w.id, position: w.position, state: sessionState(w, readLocal(w.id)) }));
  const next = states.find((s) => s.state === 'in_progress') ?? states.find((s) => s.state === 'todo');

  return (
    <>
      <section aria-label="Ta semaine" className="flex flex-col gap-3 rounded-[20px] bg-brand p-4 text-on-brand">
        <div className="flex items-end justify-between gap-2">
          <span className="display text-[52px] leading-[0.9]">
            SEM {week.position}
            <span className="ml-1 text-[26px] opacity-60">/ {program.weeksCount}</span>
          </span>
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Semaine précédente" disabled={index === 0} onClick={() => setWeekId(program.weeks[index - 1].id)} className="flex size-10 items-center justify-center rounded-xl bg-black/15 disabled:opacity-35">
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
            <button type="button" aria-label="Semaine suivante" disabled={index === program.weeks.length - 1} onClick={() => setWeekId(program.weeks[index + 1].id)} className="flex size-10 items-center justify-center rounded-xl bg-black/15 disabled:opacity-35">
              <ChevronRight className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <span className="font-semibold">
          {program.title} · du {formatDayMonth(week.from)} au {formatDayMonth(week.to)}
        </span>
        <WeekProgress week={week} />
        {week.note && <p className="rounded-xl bg-black/15 px-3 py-2 text-sm font-medium">{week.note}</p>}
      </section>

      <section aria-label="Tes séances" className="flex flex-col gap-2">
        <h2 className="display px-1 pt-1 text-[22px]">Tes séances</h2>
        {ordered.length === 0 && <p className="rounded-2xl border border-line bg-white p-4 text-[15px] text-ink-2">{home.coachFirstName} prépare les séances de cette semaine.</p>}
        {ordered.map((w) => (
          <SessionRow key={w.id} workout={w} highlight={w.id === next?.id} after={next && w.position > next.position ? next.position : null} />
        ))}
      </section>
      {program.weeks.length < program.weeksCount && index === program.weeks.length - 1 && (
        <p className="px-1 text-[13px] text-mute">
          {home.coachFirstName} t'enverra la semaine {program.weeks[program.weeks.length - 1].position + 1} quand elle sera prête.
        </p>
      )}
    </>
  );
}

export function Home() {
  const user = useUser();
  const home = useHome();

  return (
    <>
      <header className="flex items-center justify-between gap-3 px-5 pb-3 pt-6">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[13px] text-mute first-letter:uppercase">{home.data ? formatLongDate(home.data.today) : ' '}</span>
          <h1 className="display truncate text-[32px]">Salut {user.firstName}</h1>
        </div>
        <Link to="/profil" aria-label="Mon profil">
          <Avatar text={initials(user)} />
        </Link>
      </header>

      <main className="flex flex-col gap-3.5 px-4">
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

            <ProgramBlock home={home.data} />
          </>
        )}
      </main>
    </>
  );
}
