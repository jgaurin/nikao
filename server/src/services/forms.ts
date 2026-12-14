import { and, desc, eq, isNotNull, lte } from 'drizzle-orm';
import type { AnswerHistory, FormAssignmentDto, FormAssignmentSummary } from '../../../shared/api.ts';
import { dateOfInstant, todayIso } from '../../../shared/dates.ts';
import { allQuestions, isAnswered, missingRequired, visibleQuestions, type Answers } from '../../../shared/forms.ts';
import { db } from '../db/client.ts';
import { bodyWeights, clients, formAssignments } from '../db/schema.ts';
import { HttpError, conflict, notFound } from '../lib/errors.ts';

type Assignment = typeof formAssignments.$inferSelect;

export const toAssignmentSummary = (a: Assignment): FormAssignmentSummary => ({
  id: a.id,
  name: a.name,
  status: a.status,
  createdAt: a.createdAt.toISOString(),
  submittedAt: a.submittedAt?.toISOString() ?? null,
  coachSeen: a.coachSeenAt !== null,
  started: Object.keys(a.answers).length > 0,
});

export const toAssignmentDto = (a: Assignment): FormAssignmentDto => ({ ...toAssignmentSummary(a), schema: a.schema, answers: a.answers, message: a.message });

/** Les huit derniers envois du même bilan : le coach voit d'un coup d'œil ce qui monte et ce qui descend. */
export async function answerHistory(a: Assignment): Promise<AnswerHistory> {
  const out: AnswerHistory = {};
  if (!a.templateId || !a.submittedAt) return out;
  const rows = await db
    .select({ answers: formAssignments.answers, on: formAssignments.submittedAt })
    .from(formAssignments)
    .where(and(eq(formAssignments.clientId, a.clientId), eq(formAssignments.templateId, a.templateId), isNotNull(formAssignments.submittedAt), lte(formAssignments.submittedAt, a.submittedAt)))
    .orderBy(desc(formAssignments.submittedAt))
    .limit(8);
  rows.reverse();
  for (const q of allQuestions(a.schema)) {
    if (q.type !== 'scale' && q.type !== 'number') continue;
    const points = rows.flatMap((r) => (typeof r.answers[q.id] === 'number' ? [{ on: dateOfInstant(r.on as Date), value: r.answers[q.id] as number }] : []));
    if (points.length > 1 && typeof a.answers[q.id] === 'number') out[q.id] = points;
  }
  return out;
}

/**
 * Enregistre les réponses du client. Tant qu'il n'a pas envoyé, c'est un brouillon qu'il
 * peut reprendre plus tard ; à l'envoi, on vérifie les questions obligatoires visibles.
 */
export async function saveAnswers(clientId: string, assignmentId: string, input: Answers, submit: boolean): Promise<FormAssignmentDto> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(formAssignments)
      .where(and(eq(formAssignments.id, assignmentId), eq(formAssignments.clientId, clientId)));
    if (!row) throw notFound('Formulaire introuvable.');
    if (row.status === 'submitted') throw conflict('Ce formulaire a déjà été envoyé à ton coach.');

    const known = new Set(allQuestions(row.schema).map((q) => q.id));
    const answers: Answers = {};
    for (const [key, value] of Object.entries(input)) if (known.has(key) && isAnswered(value)) answers[key] = value;

    if (!submit) {
      const [saved] = await tx.update(formAssignments).set({ answers }).where(eq(formAssignments.id, row.id)).returning();
      return toAssignmentDto(saved);
    }

    const missing = missingRequired(row.schema, answers);
    if (missing.length) {
      throw new HttpError(400, 'missing_answers', `Il reste ${missing.length} question${missing.length > 1 ? 's' : ''} obligatoire${missing.length > 1 ? 's' : ''}.`);
    }
    // On ne garde que les réponses aux questions réellement affichées.
    const visible = visibleQuestions(row.schema, answers);
    const kept: Answers = {};
    for (const q of visible) if (q.id in answers) kept[q.id] = answers[q.id];

    for (const q of visible) {
      const value = kept[q.id];
      if (q.maps === 'goal' && typeof value === 'string') {
        await tx.update(clients).set({ goal: value.slice(0, 80) }).where(eq(clients.userId, clientId));
      }
      if (q.maps === 'weight' && typeof value === 'number' && value >= 20 && value <= 400) {
        await tx
          .insert(bodyWeights)
          .values({ clientId, measuredOn: todayIso(), weightKg: value })
          .onConflictDoUpdate({ target: [bodyWeights.clientId, bodyWeights.measuredOn], set: { weightKg: value } });
      }
    }
    const [saved] = await tx
      .update(formAssignments)
      .set({ answers: kept, status: 'submitted', submittedAt: new Date(), coachSeenAt: null })
      .where(eq(formAssignments.id, row.id))
      .returning();
    return toAssignmentDto(saved);
  });
}
