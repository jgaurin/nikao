import { z } from 'zod';
import { formatKg, parseLoadKg, prettyDuration } from './parse.ts';

/**
 * Contenu d'une séance, tel que le coach l'écrit : trois blocs (échauffement, corps de
 * séance, retour au calme), chacun fait de lignes. Une ligne « biset » regroupe plusieurs
 * exercices qui partagent séries et récup ; une série dégressive est rattachée à sa ligne.
 * Toutes les cases sont du texte libre et facultatives (« 8 à 12 », « MAX », « Élastique »).
 */

export const BLOCK_KINDS = ['warmup', 'main', 'cooldown'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const BLOCK_LABELS: Record<BlockKind, string> = {
  warmup: 'Échauffement',
  main: 'Corps de séance',
  cooldown: 'Retour au calme',
};

const cell = (max = 40) => z.string().trim().max(max).default('');

/**
 * Les champs qu'un coach peut afficher pour un exercice, dans l'ordre d'affichage. Musculation (séries, charge,
 * tempo…), force (%RM, RPE) comme cardio et perte de poids (durée, distance, intensité).
 */
export const FIELD_KEYS = ['sets', 'reps', 'time', 'distance', 'load', 'intensity', 'rpe', 'pctRm', 'tempo', 'rest'] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];
const id = z.string().min(1).max(40);

export const lineSchema = z.object({
  id,
  exerciseId: z.uuid().nullable().default(null),
  name: z.string().trim().max(120).default(''),
  reps: cell(),
  time: cell(),
  rpe: cell(20),
  load: cell(),
  pctRm: cell(20),
  tempo: cell(20),
  distance: cell(),
  /** Allure, vitesse, fréquence cardiaque ou zone (« 10 km/h », « 140 bpm », « zone 2 »). */
  intensity: cell(),
});

export const dropSchema = z.object({
  reps: cell(),
  rpe: cell(20),
  load: cell(),
  pctRm: cell(20),
});

export const itemSchema = z.object({
  id,
  sets: cell(20),
  rest: cell(20),
  note: z.string().trim().max(400).default(''),
  lines: z.array(lineSchema).min(1).max(4),
  drop: dropSchema.nullable().default(null),
  /** Champs choisis par le coach pour cet exercice ; null = ceux du bloc par défaut (et ceux déjà remplis). */
  fields: z.array(z.enum(FIELD_KEYS)).max(FIELD_KEYS.length).nullable().default(null),
});

export const workoutContentSchema = z.object({
  warmup: z.array(itemSchema).max(30).default([]),
  main: z.array(itemSchema).max(40).default([]),
  cooldown: z.array(itemSchema).max(30).default([]),
});

export type WorkoutLine = z.infer<typeof lineSchema>;
export type WorkoutDrop = z.infer<typeof dropSchema>;
export type WorkoutItem = z.infer<typeof itemSchema>;
export type WorkoutContent = z.infer<typeof workoutContentSchema>;

/** Identifiant court, utilisable aussi hors HTTPS (contrairement à crypto.randomUUID). */
export function uid(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return a[0].toString(36) + a[1].toString(36);
}

export const emptyContent = (): WorkoutContent => ({ warmup: [], main: [], cooldown: [] });

export const newLine = (patch: Partial<WorkoutLine> = {}): WorkoutLine => ({
  id: uid(),
  exerciseId: null,
  name: '',
  reps: '',
  time: '',
  rpe: '',
  load: '',
  pctRm: '',
  tempo: '',
  distance: '',
  intensity: '',
  ...patch,
});

export const newItem = (patch: Partial<WorkoutItem> = {}): WorkoutItem => ({
  id: uid(),
  sets: '',
  rest: '',
  note: '',
  lines: [newLine()],
  drop: null,
  fields: null,
  ...patch,
});

export const newDrop = (): WorkoutDrop => ({ reps: 'MAX', rpe: '10', load: '', pctRm: '' });

export const allItems = (content: WorkoutContent): WorkoutItem[] => BLOCK_KINDS.flatMap((k) => content[k]);

/** Une ligne compte si elle nomme au moins un exercice. */
export const isFilledItem = (item: WorkoutItem): boolean => item.lines.some((l) => l.name.trim() !== '');

export const countItems = (content: WorkoutContent): number => allItems(content).filter(isFilledItem).length;

export const itemTitle = (item: WorkoutItem): string =>
  item.lines
    .map((l) => l.name.trim())
    .filter(Boolean)
    .join(' + ');

/** Noms des premiers exercices du corps de séance, pour résumer une séance en une ligne. */
export function contentSummary(content: WorkoutContent, max = 3): string {
  const source = content.main.length ? content.main : allItems(content);
  const names = source.filter(isFilledItem).map(itemTitle);
  if (names.length <= max) return names.join(', ');
  return `${names.slice(0, max).join(', ')}…`;
}

const bump = (text: string, deltaKg: number): string => {
  const kg = parseLoadKg(text);
  return kg === null ? text : formatKg(Math.max(0, kg + deltaKg));
};

/** Copie d'une séance avec une progression : +2,5 kg sur toutes les charges chiffrées. */
export function bumpLoads(content: WorkoutContent, deltaKg: number): WorkoutContent {
  if (!deltaKg) return structuredClone(content);
  const next = structuredClone(content);
  for (const item of allItems(next)) {
    for (const line of item.lines) line.load = bump(line.load, deltaKg);
    if (item.drop) item.drop.load = bump(item.drop.load, deltaKg);
  }
  return next;
}

/** Résumé d'une prescription : « 3 × 8 à 12 · RPE 8 · 115 kg · tempo 3010 ». */
export function prescriptionText(item: WorkoutItem, line: WorkoutLine): string {
  const parts: string[] = [];
  const time = prettyDuration(line.time);
  const volume = line.reps || time;
  if (item.sets && volume) parts.push(`${item.sets} × ${volume}`);
  else if (item.sets) parts.push(`${item.sets} série${item.sets.trim() === '1' ? '' : 's'}`);
  else if (volume) parts.push(volume);
  if (line.reps && time) parts.push(time);
  if (line.distance) parts.push(line.distance);
  if (line.intensity) parts.push(line.intensity);
  if (line.rpe) parts.push(`RPE ${line.rpe}`);
  if (line.load) parts.push(line.load);
  if (line.pctRm) parts.push(`${line.pctRm.replace(/\s*%$/, '')} %`);
  if (line.tempo) parts.push(`tempo ${line.tempo}`);
  return parts.join(' · ');
}
