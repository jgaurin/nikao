import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AnswerHistory, ExerciseDto, FormAssignmentDto, FormTemplateDto } from '../../../shared/api.ts';
import { AUTO_ASSIGN, formSchemaSchema } from '../../../shared/forms.ts';
import { allItems, uid } from '../../../shared/workout.ts';
import { BANK_ID, bankIdFor } from '../../../shared/bank.ts';
import { db } from '../db/client.ts';
import { clients, exerciseImages, exercises, formAssignments, formTemplates, logSets, programs, users, workouts } from '../db/schema.ts';
import { requireCoach } from '../lib/auth.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { isUniqueViolation } from '../services/accounts.ts';
import { defaultForms } from '../services/defaults.ts';
import { answerHistory, toAssignmentDto } from '../services/forms.ts';

const idParam = z.object({ id: z.uuid() });

const url = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Le lien doit commencer par http:// ou https://');

const exerciseBody = z.object({
  name: z.string().trim().min(1, "Donne un nom à l'exercice.").max(120),
  category: z.string().trim().max(40).default(''),
  videoUrl: url.default(''),
  cues: z.string().trim().max(600).default(''),
  /** Image de la banque ; vide = aucune. */
  bankId: z.union([z.literal(''), z.string().regex(BANK_ID)]).optional(),
});

/** Adresse de la photo d'un exercice ; la date dans l'adresse change à chaque nouvelle photo (cache du téléphone). */
export const imageUrlOf = (e: { id: string; imageAt: Date | null }): string => (e.imageAt ? `/api/exercise-images/${e.id}?v=${e.imageAt.getTime()}` : '');

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const toExerciseDto = (e: typeof exercises.$inferSelect): ExerciseDto => ({
  id: e.id,
  name: e.name,
  category: e.category,
  videoUrl: e.videoUrl,
  imageUrl: imageUrlOf(e),
  bankId: e.bankId ?? '',
  cues: e.cues,
  archived: e.archivedAt !== null,
});

const DUPLICATE = 'Un exercice porte déjà ce nom.';

export async function coachLibraryRoutes(app: FastifyInstance): Promise<void> {
  // Une photo arrive telle quelle (déjà réduite par le téléphone), sans formulaire.
  app.addContentTypeParser(IMAGE_TYPES, { parseAs: 'buffer', bodyLimit: 3 * 1024 * 1024 }, (_req, body, done) => done(null, body));

  /* ───────── Exercices ───────── */

  app.put('/exercises/:id/image', async (req): Promise<ExerciseDto> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const mime = (req.headers['content-type'] ?? '').split(';')[0].trim();
    if (!IMAGE_TYPES.includes(mime) || !Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest('Envoie une photo (JPEG, PNG ou WebP).');
    const data = req.body;
    return db.transaction(async (tx) => {
      const [row] = await tx.update(exercises).set({ imageAt: new Date() }).where(and(eq(exercises.id, id), eq(exercises.coachId, coach.id))).returning();
      if (!row) throw notFound('Exercice introuvable.');
      await tx.insert(exerciseImages).values({ exerciseId: id, mime, data }).onConflictDoUpdate({ target: exerciseImages.exerciseId, set: { mime, data } });
      return toExerciseDto(row);
    });
  });

  app.delete('/exercises/:id/image', async (req): Promise<ExerciseDto> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    return db.transaction(async (tx) => {
      const [row] = await tx.update(exercises).set({ imageAt: null }).where(and(eq(exercises.id, id), eq(exercises.coachId, coach.id))).returning();
      if (!row) throw notFound('Exercice introuvable.');
      await tx.delete(exerciseImages).where(eq(exerciseImages.exerciseId, id));
      return toExerciseDto(row);
    });
  });

  app.get('/exercises', async (req): Promise<ExerciseDto[]> => {
    const coach = requireCoach(req);
    const rows = await db.select().from(exercises).where(eq(exercises.coachId, coach.id)).orderBy(asc(sql`lower(${exercises.name})`));
    return rows.map(toExerciseDto);
  });

  app.post('/exercises', async (req): Promise<ExerciseDto> => {
    const coach = requireCoach(req);
    const body = exerciseBody.parse(req.body);
    try {
      const [row] = await db
        .insert(exercises)
        .values({ coachId: coach.id, ...body, bankId: body.bankId ?? bankIdFor(body.name) })
        .returning();
      return toExerciseDto(row);
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(DUPLICATE);
      throw err;
    }
  });

  app.patch('/exercises/:id', async (req): Promise<ExerciseDto> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = exerciseBody.partial().extend({ archived: z.boolean().optional() }).parse(req.body);
    const [current] = await db
      .select()
      .from(exercises)
      .where(and(eq(exercises.id, id), eq(exercises.coachId, coach.id)));
    if (!current) throw notFound('Exercice introuvable.');
    const { archived, ...fields } = body;
    try {
      return await db.transaction(async (tx) => {
        const [row] = await tx
          .update(exercises)
          .set({ ...fields, ...(archived !== undefined && { archivedAt: archived ? (current.archivedAt ?? new Date()) : null }) })
          .where(eq(exercises.id, id))
          .returning();
        if (fields.name && fields.name !== current.name) {
          // Le nouveau nom suit l'exercice partout : séances déjà écrites et statistiques.
          const affected = await tx
            .select({ id: workouts.id, content: workouts.content })
            .from(workouts)
            .innerJoin(programs, eq(programs.id, workouts.programId))
            .where(and(eq(programs.coachId, coach.id), sql`${workouts.content}::text like ${`%${id}%`}`));
          for (const w of affected) {
            for (const item of allItems(w.content)) for (const line of item.lines) if (line.exerciseId === id) line.name = fields.name;
            await tx.update(workouts).set({ content: w.content }).where(eq(workouts.id, w.id));
          }
          await tx.update(logSets).set({ exerciseName: fields.name }).where(eq(logSets.exerciseId, id));
        }
        return toExerciseDto(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(DUPLICATE);
      throw err;
    }
  });

  /* ───────── Modèles de formulaires ───────── */

  const templateBody = z.object({
    name: z.string().trim().min(1, 'Donne un nom au formulaire.').max(120),
    description: z.string().trim().max(300).default(''),
    schema: formSchemaSchema,
    autoAssign: z.enum(AUTO_ASSIGN).default('none'),
    weeklyDay: z.number().int().min(1).max(7).default(7),
  });

  const ownedTemplate = async (coachId: string, id: string) => {
    const [row] = await db
      .select()
      .from(formTemplates)
      .where(and(eq(formTemplates.id, id), eq(formTemplates.coachId, coachId), isNull(formTemplates.archivedAt)));
    if (!row) throw notFound('Formulaire introuvable.');
    return row;
  };

  const templateDtos = async (coachId: string, onlyId?: string): Promise<FormTemplateDto[]> => {
    const rows = await db
      .select({
        template: formTemplates,
        // Sous-requêtes écrites à la main : les colonnes doivent être préfixées par leur table.
        pending: sql<number>`(select count(*)::int from form_assignments a where a.template_id = form_templates.id and a.status = 'pending')`,
        submitted: sql<number>`(select count(*)::int from form_assignments a where a.template_id = form_templates.id and a.status = 'submitted')`,
      })
      .from(formTemplates)
      .where(and(eq(formTemplates.coachId, coachId), isNull(formTemplates.archivedAt), onlyId ? eq(formTemplates.id, onlyId) : undefined))
      .orderBy(asc(formTemplates.createdAt), asc(formTemplates.name));
    return rows.map(({ template: t, pending, submitted }) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      schema: t.schema,
      autoAssign: t.autoAssign,
      weeklyDay: t.weeklyDay,
      updatedAt: t.updatedAt.toISOString(),
      pending,
      submitted,
    }));
  };

  app.get('/forms', async (req): Promise<FormTemplateDto[]> => templateDtos(requireCoach(req).id));

  app.get('/forms/:id', async (req): Promise<FormTemplateDto> => {
    const coach = requireCoach(req);
    const [dto] = await templateDtos(coach.id, idParam.parse(req.params).id);
    if (!dto) throw notFound('Formulaire introuvable.');
    return dto;
  });

  /** Nouveau formulaire : vide, copie d'un autre, ou les trois formulaires de départ. */
  app.post('/forms', async (req): Promise<{ id: string }> => {
    const coach = requireCoach(req);
    const body = z.object({ name: z.string().trim().max(120).default(''), sourceId: z.uuid().optional(), defaults: z.boolean().optional() }).parse(req.body);
    if (body.defaults) {
      const created = await db
        .insert(formTemplates)
        .values(defaultForms().map((f, i) => ({ coachId: coach.id, ...f, autoAssign: 'none' as const, createdAt: new Date(Date.now() + i) })))
        .returning({ id: formTemplates.id });
      return { id: created[0].id };
    }
    if (body.sourceId) {
      const source = await ownedTemplate(coach.id, body.sourceId);
      const [row] = await db
        .insert(formTemplates)
        .values({ coachId: coach.id, name: body.name || `${source.name} (copie)`, description: source.description, schema: source.schema, weeklyDay: source.weeklyDay })
        .returning({ id: formTemplates.id });
      return { id: row.id };
    }
    const [row] = await db
      .insert(formTemplates)
      .values({ coachId: coach.id, name: body.name || 'Nouveau formulaire', schema: { sections: [{ id: uid(), title: 'Première partie', questions: [] }] } })
      .returning({ id: formTemplates.id });
    return { id: row.id };
  });

  app.put('/forms/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = templateBody.parse(req.body);
    await ownedTemplate(coach.id, id);
    const updatedAt = new Date();
    await db
      .update(formTemplates)
      .set({ ...body, updatedAt })
      .where(eq(formTemplates.id, id));
    return { ok: true, updatedAt: updatedAt.toISOString() };
  });

  /** Supprimer un modèle ne touche pas aux formulaires déjà envoyés (ils gardent leur copie des questions). */
  app.delete('/forms/:id', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    await ownedTemplate(coach.id, id);
    await db.update(formTemplates).set({ archivedAt: new Date(), autoAssign: 'none' }).where(eq(formTemplates.id, id));
    return { ok: true };
  });

  app.post('/forms/:id/send', async (req): Promise<{ sent: number }> => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({ clientIds: z.array(z.uuid()).min(1, 'Choisis au moins un client.').max(500), message: z.string().trim().max(500).default('') }).parse(req.body);
    const template = await ownedTemplate(coach.id, id);
    const owned = await db
      .select({ id: clients.userId })
      .from(clients)
      .where(and(eq(clients.coachId, coach.id), inArray(clients.userId, body.clientIds)));
    if (!owned.length) throw badRequest('Choisis au moins un client.');
    await db.insert(formAssignments).values(owned.map((c) => ({ templateId: id, coachId: coach.id, clientId: c.id, name: template.name, schema: template.schema, message: body.message })));
    return { sent: owned.length };
  });

  /** Qui a reçu ce formulaire, et qui a répondu. */
  app.get('/forms/:id/assignments', async (req) => {
    const coach = requireCoach(req);
    const { id } = idParam.parse(req.params);
    const rows = await db
      .select({ a: formAssignments, firstName: users.firstName, lastName: users.lastName })
      .from(formAssignments)
      .innerJoin(users, eq(users.id, formAssignments.clientId))
      .where(and(eq(formAssignments.templateId, id), eq(formAssignments.coachId, coach.id)))
      .orderBy(desc(formAssignments.createdAt))
      .limit(200);
    return rows.map(({ a, firstName, lastName }) => ({
      id: a.id,
      clientId: a.clientId,
      clientName: `${firstName} ${lastName}`.trim(),
      status: a.status,
      createdAt: a.createdAt.toISOString(),
      submittedAt: a.submittedAt?.toISOString() ?? null,
      coachSeen: a.coachSeenAt !== null,
    }));
  });

  /* ───────── Formulaires envoyés ───────── */

  const ownedAssignment = async (coachId: string, id: string) => {
    const [row] = await db
      .select()
      .from(formAssignments)
      .where(and(eq(formAssignments.id, id), eq(formAssignments.coachId, coachId)));
    if (!row) throw notFound('Formulaire introuvable.');
    return row;
  };

  /** Ouvrir les réponses les marque comme lues. */
  app.get('/form-assignments/:id', async (req): Promise<FormAssignmentDto & { history: AnswerHistory }> => {
    const coach = requireCoach(req);
    const row = await ownedAssignment(coach.id, idParam.parse(req.params).id);
    if (row.status === 'submitted' && !row.coachSeenAt) {
      row.coachSeenAt = new Date();
      await db.update(formAssignments).set({ coachSeenAt: row.coachSeenAt }).where(eq(formAssignments.id, row.id));
    }
    return { ...toAssignmentDto(row), history: await answerHistory(row) };
  });

  /** Annule un envoi, ou supprime une réponse. */
  app.delete('/form-assignments/:id', async (req) => {
    const coach = requireCoach(req);
    const row = await ownedAssignment(coach.id, idParam.parse(req.params).id);
    await db.delete(formAssignments).where(eq(formAssignments.id, row.id));
    return { ok: true };
  });
}
