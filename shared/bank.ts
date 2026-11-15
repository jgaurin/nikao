/**
 * Banque d'images d'exercices : free-exercise-db (https://github.com/yuhonas/free-exercise-db), domaine public
 * (Unlicense). 873 exercices, deux photos chacun (position de départ et d'arrivée), convertis en WebP 480 px dans
 * web/public/banque/<id>/0.webp et 1.webp ; l'index (noms anglais, muscles et matériel en français) est banque/index.json.
 */

/** Une entrée de l'index : id, nom anglais, nom(s) français connus, muscles, matériel, type, nombre d'images. */
export type BankEntry = { id: string; n: string; f: string; m: string; e: string; k: string; i: number };

export const BANK_ID = /^[A-Za-z0-9_-]{1,100}$/;

export const bankImages = (id: string, count = 2): string[] => Array.from({ length: count }, (_, n) => `/banque/${id}/${n}.webp`);

/** Les images d'un exercice : la photo du coach si elle existe, sinon celles de la banque. */
export function exerciseImages(e: { imageUrl?: string; bankId?: string } | undefined): string[] {
  if (!e) return [];
  if (e.imageUrl) return [e.imageUrl];
  return e.bankId ? bankImages(e.bankId) : [];
}

/** Exercices de la bibliothèque de départ → leur image dans la banque. */
export const BANK_DEFAULTS: Record<string, string> = {
  'Développé couché': 'Barbell_Bench_Press_-_Medium_Grip',
  'Développé incliné': 'Barbell_Incline_Bench_Press_-_Medium_Grip',
  'Bench haltère': 'Dumbbell_Bench_Press',
  'Bench haltère incliné': 'Incline_Dumbbell_Press',
  'Développé décliné': 'Decline_Barbell_Bench_Press',
  'Écarté couché haltères': 'Dumbbell_Flyes',
  'Écarté poulie vis-à-vis': 'Cable_Crossover',
  'Pec deck': 'Butterfly',
  'Pompes': 'Pushups',
  'Dips': 'Dips_-_Chest_Version',
  'Tractions': 'Pullups',
  'Tractions lestées': 'Weighted_Pull_Ups',
  'Tractions négatives lestées lourdes': 'Pullups',
  'Tirage vertical': 'Wide-Grip_Lat_Pulldown',
  'Tirage horizontal': 'Seated_Cable_Rows',
  'Rowing barre': 'Bent_Over_Barbell_Row',
  'Rowing haltère': 'One-Arm_Dumbbell_Row',
  'Rowing T-bar': 'T-Bar_Row_with_Handle',
  'Pull-over poulie': 'Straight-Arm_Pulldown',
  'Deadlift': 'Barbell_Deadlift',
  'Extensions lombaires': 'Hyperextensions_Back_Extensions',
  'Développé militaire': 'Standing_Military_Press',
  'Développé épaules haltères': 'Dumbbell_Shoulder_Press',
  'Élévations latérales': 'Side_Lateral_Raise',
  'Élévations frontales': 'Front_Dumbbell_Raise',
  'Oiseau haltères': 'Seated_Bent-Over_Rear_Delt_Raise',
  'Face pull': 'Face_Pull',
  'Reverse pec deck': 'Reverse_Machine_Flyes',
  'Shrugs': 'Dumbbell_Shrug',
  'External Shoulder': 'External_Rotation_with_Band',
  'Internal Shoulder': 'Internal_Rotation_with_Band',
  'Curl barre': 'Barbell_Curl',
  'Curl barre EZ': 'EZ-Bar_Curl',
  'Curl haltères': 'Dumbbell_Bicep_Curl',
  'Curl biceps rotation': 'Dumbbell_Alternate_Bicep_Curl',
  'Curl marteau': 'Hammer_Curls',
  'Curl incliné': 'Alternate_Incline_Dumbbell_Curl',
  'Curl pupitre': 'Preacher_Curl',
  'Curl poulie': 'Standing_Biceps_Cable_Curl',
  'Triceps barre EZ': 'EZ-Bar_Skullcrusher',
  'Barre au front': 'Lying_Triceps_Press',
  'Extensions triceps poulie': 'Triceps_Pushdown',
  'Extensions triceps corde': 'Triceps_Pushdown_-_Rope_Attachment',
  'Extensions nuque haltère': 'Standing_Dumbbell_Triceps_Extension',
  'Développé couché prise serrée': 'Close-Grip_Barbell_Bench_Press',
  'Kick-back': 'Tricep_Dumbbell_Kickback',
  'Squat': 'Barbell_Squat',
  'Front squat': 'Front_Barbell_Squat',
  'Presse': 'Leg_Press',
  'Hack squat': 'Hack_Squat',
  'Fentes': 'Dumbbell_Lunges',
  'Fentes bulgares': 'Split_Squat_with_Dumbbells',
  'Leg extension': 'Leg_Extensions',
  'Leg curl assis': 'Seated_Leg_Curl',
  'Leg curl allongé': 'Lying_Leg_Curls',
  'Soulevé de terre jambes tendues': 'Stiff-Legged_Barbell_Deadlift',
  'Soulevé de terre roumain': 'Romanian_Deadlift',
  'Mollets debout': 'Standing_Calf_Raises',
  'Mollets assis': 'Seated_Calf_Raise',
  'Hip thrust': 'Barbell_Hip_Thrust',
  'Pont fessier': 'Barbell_Glute_Bridge',
  'Abduction machine': 'Thigh_Abductor',
  'Kickback poulie': 'One-Legged_Cable_Kickback',
  'Good morning': 'Good_Morning',
  'Crunch': 'Crunches',
  'Crunch poulie': 'Cable_Crunch',
  'Relevés de jambes': 'Hanging_Leg_Raise',
  'Gainage': 'Plank',
  'Gainage latéral': 'Side_Bridge',
  'Roue abdominale': 'Ab_Roller',
  'Russian twist': 'Russian_Twist',
  'Vélo': 'Bicycling_Stationary',
  'Rameur': 'Rowing_Stationary',
  'Tapis': 'Running_Treadmill',
  'Elliptique': 'Elliptical_Trainer',
  'Corde à sauter': 'Rope_Jumping',
  'Assault bike': 'Bicycling_Stationary',
  '90 To 90': '90_90_Hamstring',
  'Cat-cow': 'Cat_Stretch',
  'World greatest stretch': 'Worlds_Greatest_Stretch',
  'Étirement des hanches': 'Kneeling_Hip_Flexor',
  // Noms courants hors bibliothèque de départ (souvent écrits directement dans une séance).
  'Kettlebell swing': 'One-Arm_Kettlebell_Swings',
  'Squats sautés': 'Freehand_Jump_Squat',
  'Mountain climbers': 'Mountain_Climbers',
  'Box jump': 'Front_Box_Jump',
  'Goblet squat': 'Goblet_Squat',
  'Farmer walk': 'Farmers_Walk',
  'Battle rope': 'Battling_Ropes',
  'Sled push': 'Sled_Push',
  'Thruster': 'Kettlebell_Thruster',
};

/** L'image de la banque pour un nom d'exercice connu (sans tenir compte des majuscules). */
const DEFAULTS_LOWER = new Map(Object.entries(BANK_DEFAULTS).map(([name, id]) => [name.toLowerCase(), id]));
export const bankIdFor = (name: string): string | null => DEFAULTS_LOWER.get(name.trim().toLowerCase()) ?? null;

const strip = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Mots français courants → mots anglais de la banque (plusieurs possibilités séparées par « | »). */
const GLOSSARY: Record<string, string> = {
  developpe: 'press',
  couche: 'bench',
  incline: 'incline',
  decline: 'decline',
  haltere: 'dumbbell',
  halteres: 'dumbbell',
  barre: 'barbell|bar',
  poulie: 'cable',
  ecarte: 'fly|flye|flyes',
  pompe: 'push',
  pompes: 'push',
  traction: 'pull|chin',
  tractions: 'pull|chin',
  tirage: 'pulldown|row|pull',
  rowing: 'row',
  souleve: 'deadlift',
  terre: 'deadlift',
  fente: 'lunge',
  fentes: 'lunge|split',
  bulgare: 'split',
  bulgares: 'split',
  mollet: 'calf',
  mollets: 'calf',
  elevation: 'raise',
  elevations: 'raise',
  laterale: 'lateral|side',
  laterales: 'lateral|side',
  frontale: 'front',
  frontales: 'front',
  oiseau: 'rear|reverse',
  marteau: 'hammer',
  pupitre: 'preacher',
  presse: 'press',
  gainage: 'plank|bridge',
  releve: 'raise',
  releves: 'raise',
  jambe: 'leg',
  jambes: 'leg',
  fessier: 'glute|hip|butt',
  fessiers: 'glute|hip|butt',
  pont: 'bridge',
  abducteur: 'abduct',
  adducteur: 'adduct',
  etirement: 'stretch',
  epaules: 'shoulder',
  corde: 'rope',
  velo: 'bicycl|bike',
  rameur: 'rowing',
  tapis: 'treadmill|running',
  course: 'running|run',
  saut: 'jump',
  sauts: 'jump',
  dos: 'back',
  lombaires: 'back|hyperextension',
  assis: 'seated',
  debout: 'standing',
  allonge: 'lying',
  serre: 'close',
  serree: 'close',
  prise: 'grip',
  rotation: 'rotation|twist',
  machine: 'machine|lever',
  elastique: 'band',
  kettlebell: 'kettlebell',
  abdos: 'crunch|ab',
  roue: 'roller|wheel',
  epaule: 'shoulder|clean',
  arrache: 'snatch',
};

/** Cherche dans la banque, en français ou en anglais (« développé couché haltères », « curl marteau », « squat »). */
export function searchBank(index: BankEntry[], query: string, max = 60): BankEntry[] {
  const words = strip(query).split(' ').filter((w) => w.length > 1 && !['de', 'du', 'des', 'la', 'le', 'les', 'a', 'au', 'aux', 'et', 'en'].includes(w));
  if (!words.length) return index.slice(0, max);
  const out: BankEntry[] = [];
  for (const e of index) {
    const text = strip(`${e.n} ${e.f} ${e.m} ${e.e}`);
    if (words.every((w) => text.includes(w) || (GLOSSARY[w] ?? '').split('|').some((alt) => alt && text.includes(alt)))) out.push(e);
    if (out.length >= max) break;
  }
  return out;
}
