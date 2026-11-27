import { z } from 'zod';
import { parseCount, parseDuration, parseLoadKg, prettyDuration, formatLoadText } from './parse.ts';

/**
 * Contenu d'une séance, tel que le coach l'écrit : une suite de **blocs** (échauffement, un ou plusieurs
 * corps de séance, retour au calme). Chaque bloc a un **format** : classique (exercice par exercice, séries
 * et récup) ou un circuit (tours, AMRAP, EMOM, fractionné) où l'on enchaîne les exercices du bloc.
 * Un exercice est une fiche ; un biset regroupe plusieurs exercices qui partagent séries et récup.
 * Les séries d'un exercice sont soit identiques (une seule ligne de valeurs), soit **détaillées une par une**
 * (montée, top set, back off, dégressive…), chacune avec ses propres valeurs.
 * Toutes les cases sont du texte libre et facultatives (« 8 à 12 », « MAX », « Élastique »).
 */

export const BLOCK_KINDS = ['warmup', 'main', 'cooldown'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export const BLOCK_LABELS: Record<BlockKind, string> = {
  warmup: 'Échauffement',
  main: 'Corps de séance',
  cooldown: 'Retour au calme',
};

export const BLOCK_FORMATS = ['classic', 'circuit', 'fortime', 'amrap', 'emom', 'intervals'] as const;
export type BlockFormat = (typeof BLOCK_FORMATS)[number];

export const FORMAT_LABELS: Record<BlockFormat, string> = {
  classic: 'Classique',
  circuit: 'Circuit',
  fortime: 'For time',
  amrap: 'AMRAP',
  emom: 'EMOM',
  intervals: 'Fractionné',
};

/** Explication courte de chaque format, pour le coach comme pour le client. */
export const FORMAT_HINTS: Record<BlockFormat, string> = {
  classic: 'Exercice par exercice, avec ses séries et sa récup.',
  circuit: 'On enchaîne les exercices du bloc, puis on recommence pour le tour suivant.',
  fortime: 'Tous les tours, le plus vite possible : le chrono tourne jusqu’à la fin.',
  amrap: 'Le plus de tours possible dans le temps donné.',
  emom: 'Au début de chaque minute, on fait les exercices, puis on récupère le reste de la minute.',
  intervals: 'Effort puis récup sur chaque exercice, et une pause entre les tours.',
};

const cell = (max = 40) => z.string().trim().max(max).default('');

/**
 * Les champs qu'un coach peut afficher pour un exercice, dans l'ordre d'affichage. Musculation (séries, charge,
 * tempo…), force (%1RM, RPE, RIR) comme cardio et perte de poids (durée, distance, intensité).
 */
export const FIELD_KEYS = ['sets', 'reps', 'time', 'distance', 'load', 'intensity', 'rpe', 'rir', 'pctRm', 'tempo', 'rest'] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];
/** Les valeurs qu'une série peut avoir (tout sauf le nombre de séries). */
export const SET_KEYS = ['reps', 'time', 'distance', 'load', 'intensity', 'rpe', 'rir', 'pctRm', 'tempo', 'rest'] as const;
export type SetKey = (typeof SET_KEYS)[number];

const id = z.string().min(1).max(40);

export const SET_TAGS = ['ramp', 'top', 'backoff', 'drop'] as const;
export type SetTag = (typeof SET_TAGS)[number];
export const SET_TAG_LABELS: Record<SetTag, string> = { ramp: 'Montée', top: 'Top set', backoff: 'Back off', drop: 'Dégressive' };
export const SET_TAG_HINTS: Record<SetTag, string> = {
  ramp: 'Série de montée en charge, avant les séries lourdes.',
  top: 'La série la plus lourde de l’exercice.',
  backoff: 'Série allégée, après la top set.',
  drop: 'Juste après la série d’avant, sans repos : on baisse la charge et on continue.',
};

/** Une série détaillée : ses propres valeurs, et éventuellement son rôle (top set, back off…). */
export const setRowSchema = z.object({
  id,
  tag: z.enum(SET_TAGS).nullable().default(null),
  reps: cell(),
  time: cell(),
  distance: cell(),
  load: cell(),
  intensity: cell(),
  rpe: cell(20),
  rir: cell(20),
  pctRm: cell(20),
  tempo: cell(20),
  /** Récup après cette série (pour un exercice seul ; un biset garde sa récup commune). */
  rest: cell(20),
});

export const lineSchema = z.object({
  id,
  exerciseId: z.uuid().nullable().default(null),
  name: z.string().trim().max(120).default(''),
  reps: cell(),
  time: cell(),
  rpe: cell(20),
  /** Répétitions en réserve (« 2 », « 1 à 2 »). */
  rir: cell(20),
  load: cell(),
  pctRm: cell(20),
  tempo: cell(20),
  distance: cell(),
  /** Allure, vitesse, fréquence cardiaque ou zone (« 10 km/h », « 140 bpm », « zone 2 »). */
  intensity: cell(),
  /** Séries détaillées une par une ; null = toutes les séries identiques (valeurs ci-dessus). */
  rows: z.array(setRowSchema).min(1).max(20).nullable().default(null),
  /** Biset : colonnes propres à cet exercice ; null = celles de l'exercice (item). */
  fields: z.array(z.enum(FIELD_KEYS)).max(FIELD_KEYS.length).nullable().default(null),
});

export const itemSchema = z.object({
  id,
  sets: cell(20),
  rest: cell(20),
  note: z.string().trim().max(400).default(''),
  lines: z.array(lineSchema).min(1).max(4),
  /** Champs choisis par le coach pour cet exercice ; null = ceux du bloc par défaut (et ceux déjà remplis). */
  fields: z.array(z.enum(FIELD_KEYS)).max(FIELD_KEYS.length).nullable().default(null),
});

export const blockSchema = z.object({
  id,
  kind: z.enum(BLOCK_KINDS),
  /** Nom donné par le coach (« Force », « Finisher ») ; vide = le nom du type de bloc. */
  title: z.string().trim().max(60).default(''),
  format: z.enum(BLOCK_FORMATS).default('classic'),
  /** Circuit et fractionné : nombre de tours. */
  rounds: cell(20),
  /** AMRAP et EMOM : durée totale (« 12 min ») ; for time : temps limite. */
  duration: cell(20),
  /** EMOM : toutes les combien (« 1 min » par défaut). */
  every: cell(20),
  /** Fractionné : temps d'effort (« 30 s »). */
  work: cell(20),
  /** Circuit : récup entre les tours ; fractionné : récup entre les efforts. */
  rest: cell(20),
  /** Fractionné : récup entre les tours. */
  restRounds: cell(20),
  items: z.array(itemSchema).max(40).default([]),
});

export type SetRow = z.infer<typeof setRowSchema>;
export type WorkoutLine = z.infer<typeof lineSchema>;
export type WorkoutItem = z.infer<typeof itemSchema>;
export type WorkoutBlock = z.infer<typeof blockSchema>;
export type WorkoutContent = { blocks: WorkoutBlock[] };

/** Identifiant court, utilisable aussi hors HTTPS (contrairement à crypto.randomUUID). */
export function uid(): string {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return a[0].toString(36) + a[1].toString(36);
}

/* ───────── Mise à jour des séances écrites avant les blocs et les séries détaillées ───────── */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Un ancien exercice avec « série dégressive après chaque série » : ses séries deviennent détaillées (série, dégressive, série…). */
function upgradeItem(raw: unknown): unknown {
  if (!isObj(raw)) return raw;
  const { drop, ...item } = raw;
  if (!isObj(drop) || !Array.isArray(item.lines)) return item;
  const count = parseCount(str(item.sets));
  const single = item.lines.length === 1;
  item.lines = item.lines.map((line, li) => {
    if (!isObj(line) || Array.isArray(line.rows)) return line;
    const rows: Obj[] = [];
    for (let i = 0; i < count; i++) {
      rows.push({ id: `${str(line.id) || li}-s${i}`, tag: null, reps: str(line.reps), time: str(line.time), distance: str(line.distance), load: str(line.load), intensity: str(line.intensity), rpe: str(line.rpe), rir: '', pctRm: str(line.pctRm), tempo: str(line.tempo), rest: '' });
      rows.push({ id: `${str(line.id) || li}-d${i}`, tag: 'drop', reps: str(drop.reps), time: '', distance: '', load: str(drop.load), intensity: '', rpe: str(drop.rpe), rir: '', pctRm: str(drop.pctRm), tempo: '', rest: single ? str(item.rest) : '' });
    }
    return { ...line, rows };
  });
  return item;
}

/**
 * Lit une séance de n'importe quelle version : l'ancienne forme à trois blocs fixes ({ warmup, main, cooldown })
 * devient trois blocs classiques (mêmes identifiants d'exercices et de lignes), les séries dégressives deviennent
 * des séries détaillées. Sans effet sur une séance déjà à jour.
 */
export function upgradeContent(raw: unknown): unknown {
  if (!isObj(raw)) return raw;
  if (Array.isArray(raw.blocks)) return { ...raw, blocks: raw.blocks.map((b) => (isObj(b) && Array.isArray(b.items) ? { ...b, items: b.items.map(upgradeItem) } : b)) };
  if (!('warmup' in raw || 'main' in raw || 'cooldown' in raw)) return raw;
  return {
    blocks: BLOCK_KINDS.map((kind) => ({
      id: kind,
      kind,
      title: '',
      format: 'classic',
      rounds: '',
      duration: '',
      every: '',
      work: '',
      rest: '',
      items: Array.isArray(raw[kind]) ? raw[kind].map(upgradeItem) : [],
    })),
  };
}

/** Ancienne forme d'un journal : la dégressive était notée dans la même série ; elle devient la série d'après. */
export function upgradeLogData(oldContent: unknown, data: unknown): unknown {
  if (!isObj(oldContent) || Array.isArray(oldContent.blocks) || !isObj(data) || !isObj(data.items)) return data;
  const items: Obj = { ...data.items };
  for (const kind of BLOCK_KINDS) {
    const list = oldContent[kind];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!isObj(item) || !isObj(item.drop) || !isObj(items[str(item.id)])) continue;
      const log = items[str(item.id)] as Obj;
      if (!isObj(log.lines)) continue;
      const lines: Obj = {};
      for (const [lineId, entry] of Object.entries(log.lines)) {
        if (!isObj(entry) || !Array.isArray(entry.sets)) {
          lines[lineId] = entry;
          continue;
        }
        const sets: unknown[] = [];
        for (const s of entry.sets) {
          if (!isObj(s)) continue;
          const { dropLoad, dropReps, ...main } = s;
          sets.push(main);
          const hasDrop = typeof dropReps === 'number' && dropReps > 0;
          sets.push({ done: Boolean(main.done) && hasDrop, load: typeof dropLoad === 'number' ? dropLoad : null, reps: hasDrop ? dropReps : null, rpe: null, dropLoad: null, dropReps: null });
        }
        lines[lineId] = { ...entry, sets };
      }
      items[str(item.id)] = { ...log, lines };
    }
  }
  return { ...data, items };
}

export const workoutContentSchema: z.ZodType<WorkoutContent, unknown> = z.preprocess(
  upgradeContent,
  z.object({ blocks: z.array(blockSchema).max(12).default([]) }),
) as unknown as z.ZodType<WorkoutContent, unknown>;

/* ───────── Créer ───────── */

export const newBlock = (kind: BlockKind, patch: Partial<WorkoutBlock> = {}): WorkoutBlock => ({
  id: uid(),
  kind,
  title: '',
  format: 'classic',
  rounds: '',
  duration: '',
  every: '',
  work: '',
  rest: '',
  restRounds: '',
  items: [],
  ...patch,
});

/** Une séance neuve : échauffement, corps de séance, retour au calme (vides). */
export const emptyContent = (): WorkoutContent => ({ blocks: BLOCK_KINDS.map((kind) => newBlock(kind)) });

export const newLine = (patch: Partial<WorkoutLine> = {}): WorkoutLine => ({
  id: uid(),
  exerciseId: null,
  name: '',
  reps: '',
  time: '',
  rpe: '',
  rir: '',
  load: '',
  pctRm: '',
  tempo: '',
  distance: '',
  intensity: '',
  rows: null,
  fields: null,
  ...patch,
});

export const newItem = (patch: Partial<WorkoutItem> = {}): WorkoutItem => ({
  id: uid(),
  sets: '',
  rest: '',
  note: '',
  lines: [newLine()],
  fields: null,
  ...patch,
});

export const newSetRow = (patch: Partial<SetRow> = {}): SetRow => ({
  id: uid(),
  tag: null,
  reps: '',
  time: '',
  distance: '',
  load: '',
  intensity: '',
  rpe: '',
  rir: '',
  pctRm: '',
  tempo: '',
  rest: '',
  ...patch,
});

/** Copie d'un bloc (import, duplication) avec de nouveaux identifiants partout. */
export function cloneBlock(block: WorkoutBlock): WorkoutBlock {
  const copy = structuredClone(block);
  copy.id = uid();
  for (const item of copy.items) {
    item.id = uid();
    for (const line of item.lines) {
      line.id = uid();
      if (line.rows) for (const row of line.rows) row.id = uid();
    }
  }
  return copy;
}

/** Ajoute un bloc à sa place : après les blocs du même type (un corps de séance passe avant le retour au calme). */
export function insertBlock(content: WorkoutContent, block: WorkoutBlock): void {
  const order = BLOCK_KINDS.indexOf(block.kind);
  let at = 0;
  content.blocks.forEach((b, i) => {
    if (BLOCK_KINDS.indexOf(b.kind) <= order) at = i + 1;
  });
  content.blocks.splice(at, 0, block);
}

/**
 * Pour l'éditeur : dans un bloc classique, chaque série est écrite en entier (une ligne par série).
 * Les séances écrites avant (« 3 séries » + valeurs communes) sont dépliées en séries identiques.
 */
export function withRows(content: WorkoutContent): WorkoutContent {
  const next = structuredClone(content);
  for (const block of next.blocks) {
    if (block.format !== 'classic') continue;
    for (const item of block.items) {
      const single = item.lines.length === 1;
      for (const line of item.lines) {
        if (line.rows) continue;
        const count = Math.max(1, parseCount(item.sets));
        line.rows = Array.from({ length: count }, () =>
          newSetRow({ reps: line.reps, time: line.time, distance: line.distance, load: line.load, intensity: line.intensity, rpe: line.rpe, rir: line.rir ?? '', pctRm: line.pctRm, tempo: line.tempo, rest: single ? item.rest : '' }),
        );
      }
    }
  }
  return next;
}

/* ───────── Lire ───────── */

export const allItems = (content: WorkoutContent): WorkoutItem[] => content.blocks.flatMap((b) => b.items);

/** Une ligne compte si elle nomme au moins un exercice. */
export const isFilledItem = (item: WorkoutItem): boolean => item.lines.some((l) => l.name.trim() !== '');
export const namedLines = (item: WorkoutItem): WorkoutLine[] => item.lines.filter((l) => l.name.trim() !== '');

export const countItems = (content: WorkoutContent): number => allItems(content).filter(isFilledItem).length;

/** Les blocs qui ont au moins un exercice (ceux que le client voit). */
export const filledBlocks = (content: WorkoutContent): WorkoutBlock[] => content.blocks.filter((b) => b.items.some(isFilledItem));

export const blockTitle = (block: WorkoutBlock): string => block.title.trim() || BLOCK_LABELS[block.kind];

export const isCircuit = (block: WorkoutBlock): boolean => block.format !== 'classic';

export const itemTitle = (item: WorkoutItem): string =>
  item.lines
    .map((l) => l.name.trim())
    .filter(Boolean)
    .join(' + ');

/** Noms des premiers exercices du corps de séance, pour résumer une séance en une ligne. */
export function contentSummary(content: WorkoutContent, max = 3): string {
  const main = content.blocks.filter((b) => b.kind === 'main').flatMap((b) => b.items);
  const source = main.some(isFilledItem) ? main : allItems(content);
  const names = source.filter(isFilledItem).map(itemTitle);
  if (names.length <= max) return names.join(', ');
  return `${names.slice(0, max).join(', ')}…`;
}

/** Durée d'un EMOM découpée en tours : 12 min toutes les 1 min → 12 ; toutes les 2 min → 6. */
function emomRounds(block: WorkoutBlock): number {
  const total = parseDuration(block.duration)?.max ?? 0;
  const every = parseDuration(block.every || '1 min')?.max ?? 60;
  return total > 0 && every > 0 ? Math.min(60, Math.max(1, Math.floor(total / every))) : 0;
}

/**
 * Nombre de tours prévus d'un bloc circuit (0 si on ne le sait pas d'avance : AMRAP, ou rien d'écrit).
 */
export function blockRounds(block: WorkoutBlock): number {
  if (block.format === 'circuit' || block.format === 'intervals' || block.format === 'fortime') return block.rounds.trim() ? parseCount(block.rounds) : 0;
  if (block.format === 'emom') return emomRounds(block);
  return 0;
}

/** Nombre de séries prévues d'une ligne : ses séries détaillées, sinon le nombre écrit (1 par défaut). */
export const lineSetCount = (item: WorkoutItem, line: WorkoutLine): number => line.rows?.length ?? parseCount(item.sets);

/** Séries (ou tours) prévues pour un exercice, selon son bloc. */
export function plannedRounds(block: WorkoutBlock, item: WorkoutItem): number {
  if (isCircuit(block)) return blockRounds(block);
  const lines = namedLines(item);
  return lines.length ? Math.max(...lines.map((l) => lineSetCount(item, l))) : parseCount(item.sets);
}

export type SetPlan = Omit<SetRow, 'id'>;

/** Ce qui est prévu pour la série n° i d'une ligne : sa série détaillée, ou les valeurs communes. */
export function setPlan(item: WorkoutItem, line: WorkoutLine, i: number): SetPlan {
  const row = line.rows ? line.rows[Math.min(i, line.rows.length - 1)] : null;
  if (row) {
    const { id: _id, ...plan } = row;
    // Un biset garde sa récup commune ; une série seule a la sienne.
    return { ...plan, rest: item.lines.length > 1 ? item.rest : row.rest };
  }
  return { tag: null, reps: line.reps, time: line.time, distance: line.distance, load: line.load, intensity: line.intensity, rpe: line.rpe, rir: line.rir ?? '', pctRm: line.pctRm, tempo: line.tempo, rest: item.rest };
}

/** Récup après la série (ou le tour) n° i d'un exercice classique. */
export function restAfter(item: WorkoutItem, i: number): string {
  const lines = namedLines(item);
  const last = lines[lines.length - 1];
  return last ? setPlan(item, last, i).rest : item.rest;
}

const bump = (text: string, deltaKg: number): string => {
  const kg = parseLoadKg(text);
  return kg === null || /lb/i.test(text) ? text : formatLoadText(Math.max(0, kg + deltaKg));
};

/** Copie d'une séance avec une progression : +2,5 kg sur toutes les charges chiffrées. */
export function bumpLoads(content: WorkoutContent, deltaKg: number): WorkoutContent {
  const next = structuredClone(content);
  if (!deltaKg) return next;
  for (const item of allItems(next)) {
    for (const line of item.lines) {
      line.load = bump(line.load, deltaKg);
      if (line.rows) for (const row of line.rows) row.load = bump(row.load, deltaKg);
    }
  }
  return next;
}

/** Une série en une ligne : « 8 à 12 · 115 kg · RPE 8 · tempo 3010 » (sans le nombre de séries). */
export function setPlanText(plan: Pick<SetPlan, Exclude<SetKey, 'rest'>>): string {
  const parts: string[] = [];
  const time = prettyDuration(plan.time);
  if (plan.reps) parts.push(/^[\d\sàa–-]+$/.test(plan.reps) ? `${plan.reps} rép.` : plan.reps);
  if (time) parts.push(time);
  if (plan.distance) parts.push(plan.distance);
  if (plan.load) parts.push(plan.load);
  if (plan.intensity) parts.push(plan.intensity);
  if (plan.rpe) parts.push(`RPE ${plan.rpe}`);
  if (plan.rir) parts.push(`RIR ${plan.rir}`);
  if (plan.pctRm) parts.push(`${plan.pctRm.replace(/\s*%$/, '')} %1RM`);
  if (plan.tempo) parts.push(`tempo ${plan.tempo}`);
  return parts.join(' · ');
}

/** Résumé d'une prescription : « 3 × 8 à 12 · RPE 8 · 115 kg · tempo 3010 », ou série par série si elles sont détaillées. */
export function prescriptionText(item: WorkoutItem, line: WorkoutLine): string {
  if (line.rows) {
    return line.rows.map((row, i) => `S${i + 1}${row.tag ? ` ${SET_TAG_LABELS[row.tag].toLowerCase()}` : ''} : ${setPlanText(row) || '—'}`).join(' / ');
  }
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
  if (line.rir) parts.push(`RIR ${line.rir}`);
  if (line.load) parts.push(line.load);
  if (line.pctRm) parts.push(`${line.pctRm.replace(/\s*%$/, '')} %1RM`);
  if (line.tempo) parts.push(`tempo ${line.tempo}`);
  return parts.join(' · ');
}

/** Le format d'un bloc en une ligne : « AMRAP · 12 min », « Fractionné · 8 tours · 30 s / 15 s ». */
export function formatText(block: WorkoutBlock): string {
  const d = (s: string) => prettyDuration(s);
  switch (block.format) {
    case 'classic':
      return '';
    case 'circuit':
      return [block.rounds && `${block.rounds} tour${parseCount(block.rounds) > 1 ? 's' : ''}`, block.rest && `${d(block.rest)} de récup entre les tours`].filter(Boolean).join(' · ');
    case 'fortime':
      return [block.rounds && `${block.rounds} tour${parseCount(block.rounds) > 1 ? 's' : ''}`, 'le plus vite possible', block.duration && `max ${d(block.duration)}`].filter(Boolean).join(' · ');
    case 'amrap':
      return block.duration ? `le plus de tours possible en ${d(block.duration)}` : 'le plus de tours possible';
    case 'emom':
      return [(parseDuration(block.every || '1 min')?.max ?? 60) === 60 ? 'chaque minute' : `toutes les ${d(block.every)}`, block.duration && `pendant ${d(block.duration)}`].filter(Boolean).join(' ');
    case 'intervals':
      return [block.rounds && `${block.rounds} tour${parseCount(block.rounds) > 1 ? 's' : ''}`, block.work && `${d(block.work)} d'effort`, block.rest && `${d(block.rest)} de récup`, block.restRounds && `${d(block.restRounds)} entre les tours`].filter(Boolean).join(' · ');
  }
}
