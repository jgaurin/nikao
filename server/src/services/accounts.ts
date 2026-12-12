import { brandOf } from './brand.ts';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { UserDto } from '../../../shared/api.ts';
import { daysBetween, todayIso, weekKey, isoWeekday } from '../../../shared/dates.ts';
import { db, type DbOrTx } from '../db/client.ts';
import { clients, exercises, formAssignments, formTemplates, users, workoutLogs } from '../db/schema.ts';
import { hashPassword, type AuthUser } from '../lib/auth.ts';
import { conflict } from '../lib/errors.ts';
import { bankIdFor } from '../../../shared/bank.ts';
import { DEFAULT_EXERCISES, defaultForms } from './defaults.ts';

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Violation d'unicité Postgres (adresse e-mail déjà prise, nom d'exercice en double…). */
export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

const EMAIL_TAKEN = 'Cette adresse e-mail est déjà utilisée.';

export async function createCoach(input: { firstName: string; lastName: string; email: string; password: string }): Promise<string> {
  const passwordHash = await hashPassword(input.password);
  try {
    return await db.transaction(async (tx) => {
      const [coach] = await tx
        .insert(users)
        .values({ role: 'coach', firstName: input.firstName, lastName: input.lastName, email: normalizeEmail(input.email), passwordHash })
        .returning({ id: users.id });
      await seedCoachDefaults(tx, coach.id);
      return coach.id;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(EMAIL_TAKEN, 'email_taken');
    throw err;
  }
}

async function seedCoachDefaults(tx: DbOrTx, coachId: string): Promise<void> {
  const rows = Object.entries(DEFAULT_EXERCISES).flatMap(([category, names]) => names.map((name) => ({ coachId, name, category, bankId: bankIdFor(name) })));
  await tx.insert(exercises).values(rows).onConflictDoNothing();
  // Dates décalées d'une milliseconde : les formulaires gardent leur ordre d'origine dans les listes.
  const now = Date.now();
  await tx.insert(formTemplates).values(defaultForms().map((f, i) => ({ coachId, ...f, createdAt: new Date(now + i) })));
}

export async function createClient(coachId: string, input: { firstName: string; lastName: string; email?: string | null; goal?: string }): Promise<string> {
  try {
    return await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ role: 'client', firstName: input.firstName, lastName: input.lastName, email: input.email ? normalizeEmail(input.email) : null })
        .returning({ id: users.id });
      await tx.insert(clients).values({ userId: user.id, coachId, goal: input.goal ?? '' });
      return user.id;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(EMAIL_TAKEN, 'email_taken');
    throw err;
  }
}

/** Le client accepte l'invitation : il choisit son e-mail et son mot de passe, et reçoit les formulaires « à l'arrivée ». */
export async function activateClient(tx: DbOrTx, userId: string, coachId: string, input: { email: string; password: string }): Promise<void> {
  const passwordHash = await hashPassword(input.password);
  try {
    await tx.update(users).set({ email: normalizeEmail(input.email), passwordHash }).where(eq(users.id, userId));
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(EMAIL_TAKEN, 'email_taken');
    throw err;
  }
  await tx.update(clients).set({ status: 'active' }).where(eq(clients.userId, userId));
  await assignAutomaticForms(tx, coachId, userId, 'on_join');
}

/**
 * Envois automatiques : « à l'arrivée » (une seule fois) et « chaque semaine » (à partir du jour choisi).
 * Appelé quand le client ouvre l'app : pas besoin de tâche planifiée, et rien n'est envoyé à un client absent.
 */
export async function assignAutomaticForms(tx: DbOrTx, coachId: string, clientId: string, mode: 'on_join' | 'weekly'): Promise<void> {
  const templates = await tx
    .select()
    .from(formTemplates)
    .where(and(eq(formTemplates.coachId, coachId), eq(formTemplates.autoAssign, mode), isNull(formTemplates.archivedAt)));
  if (!templates.length) return;
  const today = todayIso();
  if (mode === 'weekly') {
    // Pas de bilan de semaine à quelqu'un qui vient d'arriver et n'a encore rien fait.
    const [client] = await tx.select({ createdAt: clients.createdAt }).from(clients).where(eq(clients.userId, clientId));
    const recent = client ? daysBetween(todayIso(client.createdAt), today) < 5 : false;
    if (recent) {
      const [done] = await tx
        .select({ id: workoutLogs.id })
        .from(workoutLogs)
        .where(and(eq(workoutLogs.clientId, clientId), eq(workoutLogs.status, 'done')))
        .limit(1);
      if (!done) return;
    }
  }
  const rows = templates
    .filter((t) => mode === 'on_join' || isoWeekday(today) >= t.weeklyDay)
    .map((t) => ({
      templateId: t.id,
      coachId,
      clientId,
      name: t.name,
      schema: t.schema,
      periodKey: mode === 'on_join' ? 'arrivee' : weekKey(today),
    }));
  if (rows.length) await tx.insert(formAssignments).values(rows).onConflictDoNothing();
}

export async function toUserDto(user: AuthUser): Promise<UserDto> {
  let coachFirstName: string | null = null;
  if (user.role === 'client') {
    const [coach] = await db.select({ firstName: users.firstName }).from(users).where(eq(users.id, user.coachId));
    coachFirstName = coach?.firstName ?? null;
  }
  const brand = user.role === 'client' ? await brandOf(user.coachId) : null;
  return { id: user.id, role: user.role, email: user.email, firstName: user.firstName, lastName: user.lastName, coachFirstName, brand };
}

export async function coachCount(): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.role, 'coach'));
  return row.n;
}
