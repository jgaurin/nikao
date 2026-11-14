import { GOALS, NO, YES, type AutoAssign, type FormSchema, type Question, type QuestionType } from '../../../shared/forms.ts';

/** Ce qu'un nouveau coach trouve en arrivant : une bibliothèque d'exercices et trois formulaires prêts, tous modifiables. */

export const EXERCISE_CATEGORIES = ['Pectoraux', 'Dos', 'Épaules', 'Biceps', 'Triceps', 'Jambes', 'Fessiers', 'Abdos', 'Cardio', 'Mobilité', 'Autre'] as const;

export const DEFAULT_EXERCISES: Record<string, string[]> = {
  Pectoraux: ['Développé couché', 'Développé incliné', 'Bench haltère', 'Bench haltère incliné', 'Développé décliné', 'Écarté couché haltères', 'Écarté poulie vis-à-vis', 'Pec deck', 'Pompes', 'Dips'],
  Dos: ['Tractions', 'Tractions lestées', 'Tractions négatives lestées lourdes', 'Tirage vertical', 'Tirage horizontal', 'Rowing barre', 'Rowing haltère', 'Rowing T-bar', 'Pull-over poulie', 'Deadlift', 'Extensions lombaires'],
  Épaules: ['Développé militaire', 'Développé épaules haltères', 'Élévations latérales', 'Élévations frontales', 'Oiseau haltères', 'Face pull', 'Reverse pec deck', 'Shrugs', 'External Shoulder', 'Internal Shoulder'],
  Biceps: ['Curl barre', 'Curl barre EZ', 'Curl haltères', 'Curl biceps rotation', 'Curl marteau', 'Curl incliné', 'Curl pupitre', 'Curl poulie'],
  Triceps: ['Triceps barre EZ', 'Barre au front', 'Extensions triceps poulie', 'Extensions triceps corde', 'Extensions nuque haltère', 'Développé couché prise serrée', 'Kick-back'],
  Jambes: ['Squat', 'Front squat', 'Presse', 'Hack squat', 'Fentes', 'Fentes bulgares', 'Leg extension', 'Leg curl assis', 'Leg curl allongé', 'Soulevé de terre jambes tendues', 'Soulevé de terre roumain', 'Mollets debout', 'Mollets assis'],
  Fessiers: ['Hip thrust', 'Pont fessier', 'Abduction machine', 'Kickback poulie', 'Good morning'],
  Abdos: ['Crunch', 'Crunch poulie', 'Relevés de jambes', 'Gainage', 'Gainage latéral', 'Roue abdominale', 'Russian twist'],
  Cardio: ['Vélo', 'Rameur', 'Tapis', 'Elliptique', 'Corde à sauter', 'SkiErg', 'Assault bike'],
  Mobilité: ['90 To 90', 'Alternating Sagittarius', 'Cat-cow', 'World greatest stretch', 'Rotations thoraciques', 'Étirement des hanches'],
};

let seq = 0;
const nextId = (prefix: string) => `${prefix}${(++seq).toString(36)}`;

type QOptions = { required?: boolean; options?: string[]; unit?: string; help?: string; showIf?: [Question, string]; maps?: 'goal' | 'weight' };

function q(label: string, type: QuestionType, o: QOptions = {}): Question {
  return {
    id: nextId('q'),
    label,
    help: o.help ?? '',
    type,
    required: o.required ?? false,
    options: o.options ?? [],
    unit: o.unit ?? '',
    showIf: o.showIf ? { questionId: o.showIf[0].id, equals: o.showIf[1] } : null,
    maps: o.maps ?? null,
  };
}

const section = (title: string, questions: Question[]) => ({ id: nextId('s'), title, questions });

function intakeForm(): FormSchema {
  const goal = q('Ton objectif principal', 'single', { required: true, options: [...GOALS], maps: 'goal' });
  const followed = q('As-tu déjà suivi un programme ?', 'yesno', { required: true });
  const place = q("Où t'entraînes-tu ?", 'single', { required: true, options: ['Salle de sport', 'Chez moi avec du matériel', 'Chez moi sans matériel', 'Dehors'] });
  const pain = q('As-tu une douleur ou une blessure en ce moment ?', 'yesno', { required: true });
  const health = q('Un problème de santé à signaler (cœur, tension, asthme, diabète…) ?', 'yesno', { required: true });
  return {
    sections: [
      section('Toi', [
        q('Date de naissance', 'date', { required: true }),
        q('Sexe', 'single', { required: true, options: ['Femme', 'Homme', 'Je préfère ne pas répondre'] }),
        q('Taille', 'number', { required: true, unit: 'cm' }),
        q('Poids', 'number', { unit: 'kg', maps: 'weight' }),
        q('Ton activité dans la journée', 'single', { required: true, options: ['Assis la plupart du temps', 'Debout ou en mouvement', 'Métier physique'] }),
      ]),
      section('Ton objectif', [
        goal,
        q('Poids visé', 'number', { unit: 'kg', showIf: [goal, 'Perte de poids'] }),
        q('Les zones à développer en priorité', 'multi', { required: true, options: ['Haut du corps', 'Bas du corps', 'Dos', 'Épaules', 'Bras', 'Fessiers', 'Tout le corps'], showIf: [goal, 'Prise de muscle'] }),
        q('Sur quels mouvements veux-tu progresser ?', 'multi', { required: true, options: ['Squat', 'Développé couché', 'Soulevé de terre', 'Développé militaire', 'Tractions'], showIf: [goal, 'Force'] }),
        q('Tes records actuels', 'short', { help: 'Charge × répétitions, par exemple : squat 100 kg × 5.', showIf: [goal, 'Force'] }),
        q('Quel sport, à quel niveau, à quel poste ?', 'long', { required: true, showIf: [goal, 'Performance dans un sport'] }),
        q('Quand commence ta saison ou ta prochaine compétition ?', 'date', { showIf: [goal, 'Performance dans un sport'] }),
        q('Quelle épreuve, et à quelle date ?', 'short', { required: true, help: 'Trail, concours, test physique…', showIf: [goal, 'Préparer une épreuve'] }),
        q('Quelle blessure, et depuis quand ?', 'long', { required: true, showIf: [goal, 'Reprise après blessure'] }),
        q('As-tu le feu vert de ton médecin ou de ton kiné ?', 'single', { required: true, options: [YES, NO, 'En cours'], showIf: [goal, 'Reprise après blessure'] }),
        q('Décris ton objectif', 'long', { required: true, showIf: [goal, 'Autre'] }),
        q('Pour quand ?', 'date'),
        q("Pourquoi c'est important pour toi ?", 'long', { required: true }),
      ]),
      section('Ton expérience', [
        q('Depuis quand fais-tu de la musculation ?', 'single', { required: true, options: ['Jamais', 'Moins de 6 mois', '6 mois à 2 ans', '2 à 5 ans', 'Plus de 5 ans'] }),
        q('Autres sports pratiqués', 'short'),
        followed,
        q("Qu'est-ce qui a marché, ou pas ?", 'long', { showIf: [followed, YES] }),
      ]),
      section('Tes disponibilités', [
        q('Combien de séances par semaine ?', 'single', { required: true, options: ['1', '2', '3', '4', '5', '6'] }),
        q('Combien de temps par séance ?', 'single', { required: true, options: ['30 min', '45 min', '1 h', '1 h 15', '1 h 30 et plus'] }),
        q('Quels jours ?', 'multi', { options: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] }),
        place,
        q('Quel matériel as-tu ?', 'multi', { required: true, options: ['Haltères', 'Barre et disques', 'Banc', 'Barre de traction', 'Élastiques', 'Kettlebell'], showIf: [place, 'Chez moi avec du matériel'] }),
      ]),
      section('Ta santé', [
        pain,
        q('Où, et depuis quand ?', 'long', { required: true, showIf: [pain, YES] }),
        q('Opérations ou blessures passées', 'long'),
        health,
        q('Lequel ? As-tu un traitement ?', 'long', { required: true, showIf: [health, YES] }),
        q('Des exercices que tu ne peux pas faire ?', 'short'),
      ]),
      section('Ton mode de vie', [
        q("Combien d'heures dors-tu par nuit ?", 'number', { required: true, unit: 'h' }),
        q('La qualité de ton sommeil', 'scale', { required: true, help: '1 = très mauvaise, 5 = excellente.' }),
        q('Ton niveau de stress', 'scale', { required: true, help: '1 = très calme, 5 = très stressé.' }),
        q('Combien de pas par jour, environ ?', 'single', { options: ['Moins de 5 000', '5 000 à 10 000', 'Plus de 10 000', 'Je ne sais pas'] }),
      ]),
      section('Tes préférences', [
        q('Les exercices que tu aimes', 'short'),
        q("Ceux que tu n'aimes pas", 'short'),
        q("Qu'est-ce qui t'a déjà fait arrêter le sport ?", 'long'),
        q('Un message pour ton coach ?', 'long'),
      ]),
    ],
  };
}

function weeklyForm(): FormSchema {
  const pain = q('Une douleur ou une gêne cette semaine ?', 'yesno', { required: true });
  return {
    sections: [
      section('Ta semaine', [
        q('Ton poids ce matin', 'number', { unit: 'kg', maps: 'weight', help: 'Facultatif. Au réveil, à jeun, toujours dans les mêmes conditions.' }),
        q('Ton sommeil', 'scale', { required: true, help: '1 = très mauvais, 5 = excellent.' }),
        q('Ton énergie', 'scale', { required: true, help: '1 = épuisé, 5 = en pleine forme.' }),
        q('Ton stress', 'scale', { required: true, help: '1 = très calme, 5 = très stressé.' }),
        q('Ta motivation', 'scale', { required: true, help: '1 = au plus bas, 5 = au top.' }),
      ]),
      section('Tes séances', [
        q('Comment se sont passées tes séances ?', 'single', { required: true, options: ['Très bien', 'Bien', 'Moyen', 'Difficile'] }),
        pain,
        q('Où, et sur quel exercice ?', 'long', { required: true, showIf: [pain, YES] }),
        q('Un exercice à changer ou une question ?', 'long'),
      ]),
    ],
  };
}

function endForm(): FormSchema {
  return {
    sections: [
      section('Ton bilan', [
        q('Ta satisfaction sur ce programme', 'scale', { required: true, help: '1 = pas du tout satisfait, 5 = très satisfait.' }),
        q('As-tu atteint ton objectif ?', 'single', { required: true, options: ['Oui', 'En partie', 'Pas encore'] }),
        q('Ce que tu as préféré', 'long'),
        q('Ce qui a été le plus dur', 'long'),
        q('La charge de travail était…', 'single', { required: true, options: ['Trop légère', 'Bien dosée', 'Trop lourde'] }),
      ]),
      section('La suite', [
        q('Ton objectif pour le prochain programme', 'single', { required: true, options: [...GOALS], maps: 'goal' }),
        q('Tes disponibilités changent-elles ?', 'long'),
        q('Ce que tu aimerais changer', 'long'),
      ]),
    ],
  };
}

export type DefaultForm = { name: string; description: string; schema: FormSchema; autoAssign: AutoAssign; weeklyDay: number };

export function defaultForms(): DefaultForm[] {
  seq = 0;
  return [
    { name: 'Bilan initial', description: 'Pour bien démarrer : objectif, expérience, disponibilités, santé.', schema: intakeForm(), autoAssign: 'on_join', weeklyDay: 7 },
    { name: 'Bilan de la semaine', description: 'Sommeil, énergie, ressenti des séances.', schema: weeklyForm(), autoAssign: 'none', weeklyDay: 7 },
    { name: 'Bilan de fin de programme', description: 'Ce qui a marché, et la suite.', schema: endForm(), autoAssign: 'none', weeklyDay: 7 },
  ];
}
