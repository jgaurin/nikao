import { z } from 'zod';

/**
 * Formulaires du coach (bilan initial, bilan de la semaine…). Le coach modifie tout :
 * parties, questions, types, réponses possibles, et la condition d'affichage d'une question
 * (« seulement si l'objectif est Force »). Le schéma est volontairement tolérant (libellés
 * vides acceptés) pour que l'enregistrement automatique ne bloque jamais pendant la saisie.
 */

export const QUESTION_TYPES = ['short', 'long', 'number', 'single', 'multi', 'scale', 'yesno', 'date'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  short: 'Texte court',
  long: 'Texte long',
  number: 'Nombre',
  single: 'Choix unique',
  multi: 'Choix multiples',
  scale: 'Échelle de 1 à 5',
  yesno: 'Oui / Non',
  date: 'Date',
};

export const YES = 'Oui';
export const NO = 'Non';

const id = z.string().min(1).max(40);

export const questionSchema = z.object({
  id,
  label: z.string().trim().max(300).default(''),
  help: z.string().trim().max(300).default(''),
  type: z.enum(QUESTION_TYPES),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().max(120)).max(30).default([]),
  unit: z.string().trim().max(12).default(''),
  showIf: z.object({ questionId: id, equals: z.string().max(120) }).nullable().default(null),
  /**
   * « goal » : la réponse devient l'objectif affiché sur la fiche du client.
   * « weight » : la réponse est ajoutée à son suivi de poids.
   */
  maps: z.enum(['goal', 'weight']).nullable().default(null),
});

export const sectionSchema = z.object({
  id,
  title: z.string().trim().max(120).default(''),
  questions: z.array(questionSchema).max(60).default([]),
});

export const formSchemaSchema = z.object({
  sections: z.array(sectionSchema).min(1).max(20),
});

export const answerSchema = z.union([z.string().max(4000), z.number(), z.array(z.string().max(200)).max(30), z.null()]);
export const answersSchema = z.record(z.string().max(40), answerSchema);

export type Question = z.infer<typeof questionSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type FormSchema = z.infer<typeof formSchemaSchema>;
export type Answer = z.infer<typeof answerSchema>;
export type Answers = Record<string, Answer>;

export const AUTO_ASSIGN = ['none', 'on_join', 'weekly'] as const;
export type AutoAssign = (typeof AUTO_ASSIGN)[number];

export const allQuestions = (schema: FormSchema): Question[] => schema.sections.flatMap((s) => s.questions);

export const isChoice = (type: QuestionType): boolean => type === 'single' || type === 'multi';

/** Réponses possibles d'une question qui peut servir de condition. */
export function conditionValues(q: Question): string[] {
  if (q.type === 'yesno') return [YES, NO];
  if (isChoice(q.type)) return q.options.filter(Boolean);
  if (q.type === 'scale') return ['1', '2', '3', '4', '5'];
  return [];
}

export const canBeCondition = (q: Question): boolean => conditionValues(q).length > 0;

export function isAnswered(value: Answer | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return Number.isFinite(value);
}

/** Une question s'affiche si elle n'a pas de condition, ou si sa condition est remplie (et visible elle-même). */
export function isVisible(q: Question, answers: Answers, byId: Map<string, Question>, depth = 0): boolean {
  if (!q.showIf) return true;
  const source = byId.get(q.showIf.questionId);
  if (!source || depth > 8) return true;
  if (!isVisible(source, answers, byId, depth + 1)) return false;
  const value = answers[source.id];
  if (Array.isArray(value)) return value.includes(q.showIf.equals);
  return value !== null && value !== undefined && String(value) === q.showIf.equals;
}

export function visibleQuestions(schema: FormSchema, answers: Answers): Question[] {
  const all = allQuestions(schema);
  const byId = new Map(all.map((q) => [q.id, q]));
  return all.filter((q) => isVisible(q, answers, byId));
}

/** Questions obligatoires, visibles, et encore sans réponse. */
export const missingRequired = (schema: FormSchema, answers: Answers): Question[] =>
  visibleQuestions(schema, answers).filter((q) => q.required && !isAnswered(answers[q.id]));

export function answerText(q: Question, value: Answer | undefined): string {
  if (!isAnswered(value)) return '';
  if (Array.isArray(value)) return value.join(', ');
  if (q.type === 'scale') return `${value} / 5`;
  if (q.type === 'date' && typeof value === 'string') {
    const [y, m, d] = value.split('-');
    return d && m && y ? `${d}/${m}/${y}` : value;
  }
  const text = String(value).replace('.', q.type === 'number' ? ',' : '.');
  return q.unit ? `${text} ${q.unit}` : text;
}

export const questionCount = (schema: FormSchema): number => allQuestions(schema).length;

/** Objectifs proposés par défaut (le coach peut en écrire d'autres). */
export const GOALS = [
  'Perte de poids',
  'Prise de muscle',
  'Force',
  'Remise en forme',
  'Performance dans un sport',
  'Préparer une épreuve',
  'Reprise après blessure',
  'Autre',
] as const;
