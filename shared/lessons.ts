import { z } from 'zod';

/** Pictogrammes et couleurs proposés pour une leçon ou un défi (l'interface sait les dessiner). */
export const LESSON_ICONS = ['gauge', 'battery', 'metronome', 'crown', 'hourglass', 'calculator', 'apple', 'moon', 'flame', 'heart', 'book', 'target', 'footprints', 'droplet', 'candy-off', 'dumbbell'] as const;
export const LESSON_COLORS = ['brand', 'warmup', 'ink', 'cooldown', 'drop', 'rest'] as const;

export const lessonInput = z.object({
  title: z.string().trim().min(1, 'Donne un titre à la leçon.').max(80),
  icon: z.enum(LESSON_ICONS).default('book'),
  color: z.enum(LESSON_COLORS).default('brand'),
  minutes: z.number().int().min(1).max(30).default(2),
  steps: z.array(z.string().trim().min(1).max(1500)).min(1, 'Écris au moins une étape.').max(8),
  quiz: z
    .object({
      question: z.string().trim().min(1).max(200),
      options: z.array(z.string().trim().min(1).max(80)).min(2).max(4),
      answer: z.number().int().min(0).max(3),
      explain: z.string().trim().max(300).default(''),
    })
    .refine((q) => q.answer < q.options.length, 'La bonne réponse doit être une des propositions.')
    .nullable()
    .default(null),
});
export type LessonInput = z.infer<typeof lessonInput>;

export const challengeInput = z
  .object({
    title: z.string().trim().min(1, 'Donne un nom au défi.').max(80),
    description: z.string().trim().max(400).default(''),
    icon: z.enum(LESSON_ICONS).default('target'),
    startsOn: z.iso.date(),
    endsOn: z.iso.date(),
  })
  .refine((c) => c.endsOn >= c.startsOn, 'La fin doit venir après le début.');

/**
 * Les leçons de départ de chaque coach : courtes, en étapes, avec une petite question. Il peut les modifier,
 * les supprimer et en écrire d'autres. Les explications reprennent celles de l'ancienne page Infos.
 */
export const DEFAULT_LESSONS: LessonInput[] = [
  {
    title: "C'est quoi le RPE ?",
    icon: 'gauge',
    color: 'brand',
    minutes: 2,
    steps: [
      'Le RPE est un chiffre de 1 à 10 qui dit à quel point une série doit être dure. Il te permet d’adapter ta charge à ta forme du jour.',
      'RPE 6 : il te reste environ 4 répétitions en réserve.\nRPE 7 : environ 3.\nRPE 8 : environ 2.\nRPE 9 : 1, en forçant.\nRPE 10 : effort maximal, plus rien en réserve.',
      'Exemple : 3 × 10 à RPE 7. Choisis une charge qui te permet de faire 10 répétitions propres, en sentant que tu aurais pu en faire environ 3 de plus. C’est une cible, pas un record à battre.',
    ],
    quiz: { question: 'Ta série à RPE 8 ressemble plutôt à un RPE 10. Que fais-tu ?', options: ['Je baisse un peu la charge', 'Je garde la charge', 'Je monte la charge'], answer: 0, explain: 'Le RPE est une cible : trop dur, on allège ; trop facile, on monte.' },
  },
  {
    title: 'Les répétitions en réserve (RIR)',
    icon: 'battery',
    color: 'warmup',
    minutes: 2,
    steps: [
      'RIR veut dire « répétitions en réserve » : combien de répétitions tu aurais encore pu faire à la fin de ta série.',
      'RIR 2 : tu t’arrêtes en sentant qu’il t’en restait 2. RIR 0 : tu ne pouvais plus en faire une seule.',
      'C’est la même idée que le RPE, vue dans l’autre sens : RIR 2 ≈ RPE 8.',
    ],
    quiz: { question: 'RIR 1, c’est à peu près…', options: ['RPE 9', 'RPE 7', 'RPE 10'], answer: 0, explain: 'Une répétition en réserve = RPE 9.' },
  },
  {
    title: 'Lire un tempo (3-1-1-0)',
    icon: 'metronome',
    color: 'ink',
    minutes: 2,
    steps: [
      'Le tempo dit combien de secondes dure chaque partie du mouvement. Il s’écrit avec 4 chiffres.',
      '1er chiffre : la descente. 2e : la pause en bas. 3e : la remontée. 4e : la pause en haut. X = le plus vite possible.',
      'Tempo 3010 au squat : tu descends en 3 secondes, pas de pause, tu remontes en 1 seconde, et tu enchaînes.',
    ],
    quiz: { question: 'Tempo 2-0-1-0 : tu fais une pause en bas ?', options: ['Non', 'Oui, 1 seconde', 'Oui, 2 secondes'], answer: 0, explain: 'Le 2e chiffre est 0 : tu enchaînes sans t’arrêter.' },
  },
  {
    title: 'Montée, top set, back off',
    icon: 'crown',
    color: 'cooldown',
    minutes: 2,
    steps: [
      'Montée : des séries pour monter en charge petit à petit, avant les séries lourdes. Elles ne doivent pas te fatiguer.',
      'Top set : ta série la plus lourde de l’exercice. Donne tout, en gardant une belle technique.',
      'Back off : des séries plus légères juste après la top set, pour ajouter du travail sans se griller. Dégressive : sans repos, tu baisses la charge et tu continues.',
    ],
    quiz: { question: 'Quelle série est la plus lourde ?', options: ['La top set', 'Le back off', 'La montée'], answer: 0, explain: 'Les back off viennent après, plus légères.' },
  },
  {
    title: 'Pourquoi respecter la récup',
    icon: 'hourglass',
    color: 'drop',
    minutes: 2,
    steps: [
      'La récupération entre deux séries laisse à tes muscles le temps de recharger leur énergie : la série suivante sera aussi bonne que la première.',
      'Sur les exercices lourds, 2 à 3 minutes. Sur les petits muscles et les séries longues, 1 à 2 minutes suffisent.',
      'L’app lance un chrono après chaque série validée : suis-le, même si tu te sens prêt avant.',
    ],
    quiz: null,
  },
  {
    title: 'Ton 1RM',
    icon: 'calculator',
    color: 'rest',
    minutes: 2,
    steps: [
      'Le 1RM est la charge maximale que tu peux soulever une seule fois, avec une bonne technique. Il sert de référence pour tes charges.',
      'Une série à 80 % d’un 1RM de 100 kg se fait à 80 kg. Pas besoin de le tester au maximum : il s’estime à partir d’une série de 2 à 12 répétitions.',
      'Calcul : poids ÷ (1,0278 − 0,0278 × répétitions). L’app le fait pour toi dans « Calcule ton max ».',
    ],
    quiz: null,
  },
];
