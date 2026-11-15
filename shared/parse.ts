/**
 * Lecture tolérante de ce que le coach écrit dans les cases d'une séance :
 * « 8 à 12 », « MAX », « 1/bras », « 90Kg », « ~70% », « 1-3' », « 20" par côté », « 3010 »…
 * Le texte reste toujours affiché tel quel ; ces fonctions n'en tirent que ce qui est
 * utile aux minuteurs, aux pré-remplissages et aux statistiques. Rien n'est jamais bloquant.
 */

export type Range = { min: number; max: number };

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const SEP = String.raw`\s*(?:-|–|à|a|/)\s*`;

const toNum = (s: string): number => Number(s.replace(',', '.'));
const range = (a: number, b: number): Range => ({ min: Math.min(a, b), max: Math.max(a, b) });

/** Nombre de séries : « 3 » → 3, « 1/bras » → 1, vide → 1 (borné à 20). */
export function parseCount(raw: string): number {
  const m = raw.match(/\d+/);
  const n = m ? Number(m[0]) : 1;
  return Math.min(Math.max(n, 1), 20);
}

/** Répétitions ou RPE : « 8 à 12 » → 8..12, « 8 par côté » → 8..8, « MAX » → null. */
export function parseRange(raw: string): Range | null {
  const s = raw.toLowerCase().trim();
  let m = s.match(new RegExp(`^(${NUM})${SEP}(${NUM})`));
  if (m) return range(toNum(m[1]), toNum(m[2]));
  m = s.match(new RegExp(`^(${NUM})`));
  if (m) return range(toNum(m[1]), toNum(m[1]));
  return null;
}

export type LoadUnit = 'kg' | 'lb';
/** 1 livre = 0,453 592 37 kg. */
export const KG_PER_LB = 0.45359237;

const LOAD_RE = new RegExp(`^[+~≈]?\\s*(${NUM})\\s*(kgs?|k|lbs?|livres?)?\\.?$`, 'i');
const unitOf = (word: string | undefined, fallback: LoadUnit): LoadUnit => (word ? (/^l/i.test(word) ? 'lb' : 'kg') : fallback);

/** Charge écrite : « 90Kg », « 115 kg », « 92,5 » (kg), « 200 lbs », « 45 lb » → valeur et unité ; « Élastique » → null. */
export function parseLoad(raw: string): { value: number; unit: LoadUnit } | null {
  const m = raw.trim().match(LOAD_RE);
  return m ? { value: toNum(m[1]), unit: unitOf(m[2], 'kg') } : null;
}

/** Charge en kg (les livres sont converties) : « 90Kg » → 90, « 200 lbs » → 90,7 ; « Élastique » → null. */
export function parseLoadKg(raw: string): number | null {
  const load = parseLoad(raw);
  return load === null ? null : load.unit === 'lb' ? load.value * KG_PER_LB : load.value;
}

/**
 * Le coach tape juste un nombre dans « Charge » : on lui ajoute l'unité (« 90 » → « 90 kg », « 200lbs » → « 200 lb »).
 * Le reste est laissé tel quel (« élastique », « poids du corps », « ~70 kg »).
 */
export function normalizeLoad(raw: string, unit: LoadUnit = 'kg'): string {
  const s = raw.trim();
  const m = s.match(new RegExp(`^(${NUM})\\s*(kgs?|k|lbs?|livres?)?\\.?$`, 'i'));
  return m ? `${m[1].replace('.', ',')} ${unitOf(m[2], unit)}` : s;
}

/** Une charge stockée en kg, affichée dans l'unité du client (au 0,5 lb près en livres). */
export const toUnit = (kg: number, unit: LoadUnit): number => (unit === 'lb' ? Math.round((kg / KG_PER_LB) * 2) / 2 : kg);
export const fromUnit = (value: number, unit: LoadUnit): number => (unit === 'lb' ? Math.round(value * KG_PER_LB * 1000) / 1000 : value);

/** Pourcentage du 1RM : « ~70% », « 75 % », « 75 » → nombre. */
export function parsePct(raw: string): number | null {
  const m = raw.trim().match(new RegExp(`^[~≈]?\\s*(${NUM})\\s*%?$`));
  if (!m) return null;
  const v = toNum(m[1]);
  return v > 0 && v <= 120 ? v : null;
}

function toSeconds(value: string, unit: string | undefined): number {
  const v = toNum(value);
  if (unit === "'" || unit === 'min' || unit === 'mn') return Math.round(v * 60);
  if (unit) return Math.round(v);
  // Sans unité : « 2 » veut dire 2 minutes, « 90 » veut dire 90 secondes.
  return v <= 10 ? Math.round(v * 60) : Math.round(v);
}

/**
 * Durée en secondes (récup ou temps d'effort), selon la légende du coach :
 * 2' = 2 minutes, 2'' = 2 secondes. « 1-3' » → 60..180, « 1'30 » → 90, « 20" par côté » → 20.
 */
export function parseDuration(raw: string): Range | null {
  const s = raw
    .toLowerCase()
    .replace(/[’′‘]/g, "'")
    .replace(/''|[”″“]/g, '"')
    .trim();
  if (!s) return null;
  const unit = String.raw`(['"]|min|mn|sec|s)?`;
  let m = s.match(/^(\d+)\s*(?:'|min|mn)\s*(\d{1,2})\s*(?:"|s|sec)?$/);
  if (m) {
    const v = Number(m[1]) * 60 + Number(m[2]);
    return range(v, v);
  }
  m = s.match(new RegExp(`^(${NUM})\\s*${unit}${SEP}(${NUM})\\s*${unit}`));
  if (m) {
    const u2 = m[4] ?? m[2];
    const u1 = m[2] ?? u2;
    return range(toSeconds(m[1], u1), toSeconds(m[3], u2));
  }
  m = s.match(new RegExp(`^(${NUM})\\s*${unit}`));
  if (m) {
    const v = toSeconds(m[1], m[2]);
    return v > 0 ? range(v, v) : null;
  }
  return null;
}

const UNIT_WORD: Record<string, string> = { "'": 'min', min: 'min', mn: 'min', '"': 's', s: 's', sec: 's' };

/**
 * Écrit une durée en toutes lettres, sans les codes des fiches papier :
 * « 2'' » → « 2 s », « 1-3' » → « 1 à 3 min », « 1'30 » → « 1 min 30 », « 30-45" » → « 30 à 45 s ».
 * Ce qui n'est pas reconnu est laissé tel quel (« 20" par côté » → « 20 s par côté »).
 */
export function prettyDuration(raw: string): string {
  const s = raw
    .trim()
    .replace(/[’′‘]/g, "'")
    .replace(/''|[”″“]/g, '"');
  if (!s) return '';
  let m = s.match(/^(\d+)\s*(?:'|min|mn)\s*(\d{1,2})\s*(?:"|s|sec)?$/i);
  if (m) return `${m[1]} min ${m[2].padStart(2, '0')}`;
  const unit = String.raw`('|"|min|mn|sec|s)`;
  m = s.match(new RegExp(String.raw`^(${NUM})\s*${unit}?${SEP}(${NUM})\s*${unit}(.*)$`, 'i'));
  if (m) {
    const u2 = UNIT_WORD[m[4].toLowerCase()];
    const u1 = m[2] ? UNIT_WORD[m[2].toLowerCase()] : u2;
    return `${m[1]}${u1 === u2 ? '' : ` ${u1}`} à ${m[3]} ${u2}${m[5]}`;
  }
  m = s.match(new RegExp(String.raw`^(${NUM})\s*${unit}(?![a-z])(.*)$`, 'i'));
  if (m) return `${m[1]} ${UNIT_WORD[m[2].toLowerCase()]}${m[3]}`;
  return raw.trim();
}

/** Tempo « 3010 » → [3, 0, 1, 0]. « X » = explosif (0 s). */
export function parseTempo(raw: string): [number, number, number, number] | null {
  const s = raw.replace(/[\s.\-/]/g, '').toUpperCase();
  if (!/^[0-9X]{4}$/.test(s)) return null;
  const d = [...s].map((c) => (c === 'X' ? 0 : Number(c)));
  return [d[0], d[1], d[2], d[3]];
}

/**
 * 1RM estimé avec la formule du coach : poids / (1,0278 − 0,0278 × répétitions).
 * Arrondi au kilo, comme sur ses fiches. Fiable jusqu'à 12 répétitions environ ; au-delà on ne l'estime pas.
 */
export function estimate1Rm(loadKg: number, reps: number): number | null {
  if (!(loadKg > 0) || !Number.isFinite(reps) || reps < 1 || reps > 12) return null;
  return Math.round(loadKg / (1.0278 - 0.0278 * reps));
}

/** Arrondi d'une charge conseillée : au 2,5 kg près à partir de 20 kg, au kilo près en dessous. */
export function roundLoad(kg: number): number {
  const step = kg >= 20 ? 2.5 : 1;
  return Math.round(kg / step) * step;
}

/** Nombre « à la française » : 92.5 → « 92,5 ». */
export function formatNumber(n: number, maxDecimals = 1): string {
  const f = 10 ** maxDecimals;
  return String(Math.round(n * f) / f).replace('.', ',');
}

export const formatKg = (kg: number): string => `${formatNumber(kg)} kg`;
/** Charge écrite dans une séance : « 92,5 kg ». */
export const formatLoadText = formatKg;
/** Une charge stockée en kg, dans l'unité choisie : « 90 kg » ou « 198,5 lb ». */
export const formatLoad = (kg: number, unit: LoadUnit = 'kg'): string => `${formatNumber(toUnit(kg, unit))} ${unit}`;

/** Chronomètre : 95 → « 1:35 ». */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Durée lisible : 3540 → « 59 min », 4500 → « 1 h 15 ». */
export function formatMinutes(totalSeconds: number): string {
  const min = Math.max(1, Math.round(totalSeconds / 60));
  if (min < 60) return `${min} min`;
  const rest = min % 60;
  return `${Math.floor(min / 60)} h${rest ? ` ${String(rest).padStart(2, '0')}` : ''}`;
}
