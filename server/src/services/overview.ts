import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { ClientFlag, ClientRow, CoachOverview, InboxItem } from '../../../shared/api.ts';
import { addDays, dateOfInstant, daysBetween, todayIso, weekPositionAt } from '../../../shared/dates.ts';
import { rpeVerdict } from '../../../shared/log.ts';
import { db } from '../db/client.ts';
import { clients, comments, formAssignments, programWeeks, programs, users, workoutLogs, workouts } from '../db/schema.ts';
import type { AuthUser } from '../lib/auth.ts';
import { sessionTitle } from './logs.ts';

const DEFAULT_INACTIVE_DAYS = 5;

const excerpt = (text: string, max = 110): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const plural = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;

/**
 * Tout ce dont le coach a besoin en ouvrant l'app : où en est chaque client cette semaine,
 * ce qu'il doit regarder (séances faites, messages, bilans) et ce qu'il doit préparer.
 */
export async function coachOverview(coach: AuthUser, inactiveAfterDays = DEFAULT_INACTIVE_DAYS): Promise<CoachOverview> {
  const today = todayIso();
  const people = await db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, status: clients.status, goal: clients.goal, createdAt: clients.createdAt })
    .from(clients)
    .innerJoin(users, eq(users.id, clients.userId))
    .where(eq(clients.coachId, coach.id))
    .orderBy(users.firstName, users.lastName);
  const ids = people.map((p) => p.id);
  if (!ids.length) return { today, clients: [], inbox: [], totals: { active: 0, invited: 0, sessionsDone: 0, sessionsPlanned: 0 } };

  const activePrograms = await db
    .select()
    .from(programs)
    .where(and(eq(programs.coachId, coach.id), eq(programs.status, 'active'), inArray(programs.clientId, ids)));
  const programIds = activePrograms.map((p) => p.id);

  const [weeks, sessions, lastLogs, unseenLogs, unreadComments, unseenForms] = await Promise.all([
    programIds.length ? db.select().from(programWeeks).where(inArray(programWeeks.programId, programIds)) : [],
    programIds.length
      ? db
          .select({ id: workouts.id, weekId: workouts.weekId, itemCount: workouts.itemCount, logStatus: workoutLogs.status })
          .from(workouts)
          .leftJoin(workoutLogs, eq(workoutLogs.workoutId, workouts.id))
          .where(inArray(workouts.programId, programIds))
      : [],
    db
      .selectDistinctOn([workoutLogs.clientId], { clientId: workoutLogs.clientId, finishedAt: workoutLogs.finishedAt, rpeDelta: workoutLogs.rpeDelta })
      .from(workoutLogs)
      .where(and(inArray(workoutLogs.clientId, ids), eq(workoutLogs.status, 'done')))
      .orderBy(workoutLogs.clientId, desc(workoutLogs.finishedAt)),
    db
      .select()
      .from(workoutLogs)
      .where(and(inArray(workoutLogs.clientId, ids), eq(workoutLogs.status, 'done'), isNull(workoutLogs.coachSeenAt)))
      .orderBy(desc(workoutLogs.finishedAt))
      .limit(100),
    db
      .select({ id: comments.id, body: comments.body, createdAt: comments.createdAt, logId: comments.logId, clientId: workoutLogs.clientId, snapshot: workoutLogs.snapshot })
      .from(comments)
      .innerJoin(workoutLogs, eq(workoutLogs.id, comments.logId))
      .where(and(inArray(workoutLogs.clientId, ids), ne(comments.authorId, coach.id), isNull(comments.readAt)))
      .orderBy(desc(comments.createdAt))
      .limit(100),
    db
      .select({ id: formAssignments.id, name: formAssignments.name, clientId: formAssignments.clientId, submittedAt: formAssignments.submittedAt })
      .from(formAssignments)
      .where(and(eq(formAssignments.coachId, coach.id), eq(formAssignments.status, 'submitted'), isNull(formAssignments.coachSeenAt)))
      .orderBy(desc(formAssignments.submittedAt))
      .limit(100),
  ]);

  const nameOf = new Map(people.map((p) => [p.id, `${p.firstName} ${p.lastName}`.trim()]));
  const programOf = new Map(activePrograms.map((p) => [p.clientId as string, p]));
  const lastLogOf = new Map(lastLogs.map((l) => [l.clientId, l]));
  const count = <T,>(items: T[], keyOf: (item: T) => string) => {
    const map = new Map<string, number>();
    for (const item of items) map.set(keyOf(item), (map.get(keyOf(item)) ?? 0) + 1);
    return map;
  };
  const unseenLogCount = count(unseenLogs, (l) => l.clientId);
  const unreadCount = count(unreadComments, (c) => c.clientId);
  const formCount = count(unseenForms, (f) => f.clientId);

  let sessionsDone = 0;
  let sessionsPlanned = 0;

  const rows: ClientRow[] = people.map((p) => {
    const flags: ClientFlag[] = [];
    const program = programOf.get(p.id);
    const last = lastLogOf.get(p.id);
    const lastSessionOn = last?.finishedAt ? dateOfInstant(last.finishedAt) : null;
    let programInfo: ClientRow['program'] = null;
    let week: ClientRow['week'] = null;

    if (p.status === 'invited') flags.push({ kind: 'invite', label: 'Invitation en attente' });

    if (program?.startDate) {
      const programWeeksList = weeks.filter((w) => w.programId === program.id).sort((a, b) => a.position - b.position);
      const position = weekPositionAt(program.startDate, today, programWeeksList.length);
      programInfo = { id: program.id, title: program.title, weekPosition: position, weeksCount: programWeeksList.length };
      const current = programWeeksList.find((w) => w.position === position);
      const next = programWeeksList.find((w) => w.position === position + 1);
      const ended = daysBetween(program.startDate, today) >= programWeeksList.length * 7;
      const started = today >= program.startDate;

      if (current) {
        const planned = sessions.filter((s) => s.weekId === current.id && s.itemCount > 0);
        week = { planned: current.publishedAt ? planned.length : 0, done: planned.filter((s) => s.logStatus === 'done').length };
        if (p.status === 'active') {
          sessionsPlanned += week.planned;
          sessionsDone += week.done;
        }
      }

      if (ended) flags.push({ kind: 'to_prepare', label: 'Programme terminé' });
      else if (current && !current.publishedAt) flags.push({ kind: 'to_prepare', label: `Semaine ${position} à envoyer` });
      else if (next && !next.publishedAt && daysBetween(today, addDays(program.startDate, position * 7)) <= 2) {
        flags.push({ kind: 'to_prepare', label: `Semaine ${position + 1} à envoyer` });
      }

      if (p.status === 'active' && started && !ended && current?.publishedAt && week && week.done < week.planned) {
        const since = lastSessionOn && lastSessionOn > program.startDate ? lastSessionOn : program.startDate;
        const idle = daysBetween(since, today);
        if (idle >= inactiveAfterDays) flags.push({ kind: 'inactive', label: `Rien depuis ${plural(idle, 'jour', 'jours')}` });
      }
    } else if (p.status !== 'archived') {
      flags.push({ kind: 'no_program', label: 'Pas encore de programme' });
    }

    const logsToSee = unseenLogCount.get(p.id) ?? 0;
    if (logsToSee) flags.push({ kind: 'log', label: plural(logsToSee, 'séance à voir', 'séances à voir') });
    if (rpeVerdict(last?.rpeDelta ?? null) === 'harder' && logsToSee) flags.push({ kind: 'harder', label: 'Plus dur que prévu' });
    const messages = unreadCount.get(p.id) ?? 0;
    if (messages) flags.push({ kind: 'comment', label: plural(messages, 'nouveau message', 'nouveaux messages') });
    const forms = formCount.get(p.id) ?? 0;
    if (forms) flags.push({ kind: 'form', label: plural(forms, 'bilan reçu', 'bilans reçus') });

    return { id: p.id, firstName: p.firstName, lastName: p.lastName, status: p.status, goal: p.goal, program: programInfo, week, lastSessionOn, flags };
  });

  const inbox: InboxItem[] = [
    ...unseenLogs.map((l): InboxItem => {
      const verdict = rpeVerdict(l.rpeDelta);
      const parts = [`${plural(l.setsDone, 'série', 'séries')} sur ${l.setsPlanned}`];
      if (verdict === 'harder') parts.push('plus dur que prévu');
      if (verdict === 'easier') parts.push('plus facile que prévu');
      return {
        kind: 'log',
        id: l.id,
        clientId: l.clientId,
        clientName: nameOf.get(l.clientId) ?? '',
        title: `${sessionTitle(l.snapshot)} terminée`,
        detail: l.clientNote ? `« ${excerpt(l.clientNote)} »` : parts.join(' · '),
        at: (l.finishedAt ?? l.startedAt).toISOString(),
        link: `/coach/clients/${l.clientId}/seances/${l.id}`,
      };
    }),
    ...unreadComments.map(
      (c): InboxItem => ({
        kind: 'comment',
        id: c.id,
        clientId: c.clientId,
        clientName: nameOf.get(c.clientId) ?? '',
        title: `Message sur ${sessionTitle(c.snapshot).toLowerCase()}`,
        detail: `« ${excerpt(c.body)} »`,
        at: c.createdAt.toISOString(),
        link: `/coach/clients/${c.clientId}/seances/${c.logId}`,
      }),
    ),
    ...unseenForms.map(
      (f): InboxItem => ({
        kind: 'form',
        id: f.id,
        clientId: f.clientId,
        clientName: nameOf.get(f.clientId) ?? '',
        title: f.name,
        detail: 'Réponses reçues',
        at: (f.submittedAt ?? new Date()).toISOString(),
        link: `/coach/clients/${f.clientId}/formulaires/${f.id}`,
      }),
    ),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return {
    today,
    clients: rows,
    inbox,
    totals: {
      active: people.filter((p) => p.status === 'active').length,
      invited: people.filter((p) => p.status === 'invited').length,
      sessionsDone,
      sessionsPlanned,
    },
  };
}
