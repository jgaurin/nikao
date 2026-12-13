import { z } from 'zod';
import { DEFAULT_COLOR, brandVars, mix, tones, until, type Brand } from './brand.ts';

/**
 * La page publique d'un coach (sa vitrine) : `prenom-nom.niikao.fr`. Elle porte sa marque (logo, couleur, titres, fond)
 * et se compose de sections qu'il active, déplace et remplit. Rien ne vient jamais des données de ses clients : photos
 * et avis sont ajoutés à la main, avec leur accord.
 */

export const SITE_LAYOUTS = ['cote', 'plein', 'centre'] as const;
export type SiteLayout = (typeof SITE_LAYOUTS)[number];
export const SITE_MOODS = ['clair', 'sombre'] as const;
export type SiteMood = (typeof SITE_MOODS)[number];
export const CTA_KINDS = ['whatsapp', 'telephone', 'email', 'instagram', 'lien'] as const;
export type CtaKind = (typeof CTA_KINDS)[number];
export const SITE_ICONS = ['dumbbell', 'target', 'heart', 'flame', 'calendar', 'phone', 'message', 'chart', 'timer', 'apple', 'home', 'users', 'medal', 'shield'] as const;
export type SiteIcon = (typeof SITE_ICONS)[number];

const line = (max: number) => z.string().trim().max(max, `Trop long (${max} caractères au plus).`).default('');
/** Une image envoyée par le coach (son numéro), ou rien. */
const image = z.union([z.literal(''), z.uuid()]).default('');
const webUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || isWebUrl(v), 'Ce lien doit commencer par https://')
  .default('');

export function isWebUrl(v: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
}

const section = <K extends string, S extends z.ZodRawShape>(kind: K, shape: S) => z.object({ kind: z.literal(kind), on: z.boolean().default(true), title: line(80), ...shape });

export const siteSection = z.discriminatedUnion('kind', [
  section('atouts', { items: z.array(z.object({ icon: z.enum(SITE_ICONS).default('dumbbell'), title: line(60), text: line(200) })).max(6).default([]) }),
  section('apropos', { text: line(1500), image, points: z.array(line(100)).max(6).default([]) }),
  section('methode', { items: z.array(z.object({ title: line(60), text: line(240) })).max(6).default([]) }),
  section('offres', { items: z.array(z.object({ name: line(60), price: line(20), per: line(30), points: z.array(line(100)).max(8).default([]), star: z.boolean().default(false) })).max(6).default([]) }),
  section('resultats', { items: z.array(z.object({ before: image, after: image, name: line(60), text: line(240) })).max(8).default([]) }),
  section('avis', { items: z.array(z.object({ name: line(60), text: line(500) })).max(12).default([]) }),
  section('galerie', { images: z.array(z.uuid()).max(12).default([]) }),
  section('video', { url: webUrl }),
  section('faq', { items: z.array(z.object({ q: line(140), a: line(800) })).max(12).default([]) }),
  section('contact', { text: line(300) }),
]);
export type SiteSection = z.infer<typeof siteSection>;
export type SectionKind = SiteSection['kind'];
export type SectionOf<K extends SectionKind> = Extract<SiteSection, { kind: K }>;

export const siteContent = z.object({
  layout: z.enum(SITE_LAYOUTS).default('cote'),
  mood: z.enum(SITE_MOODS).default('clair'),
  /** `icon` : le pictogramme qui tient lieu de photo. */
  hero: z.object({ kicker: line(60), title: line(90), text: line(300), image, icon: z.enum(SITE_ICONS).default('dumbbell') }),
  cta: z.object({ kind: z.enum(CTA_KINDS).default('whatsapp'), label: line(40) }),
  contact: z.object({
    phone: line(30),
    email: z.union([z.literal(''), z.email('Adresse e-mail invalide.')]).default(''),
    instagram: line(60),
    link: webUrl,
    city: line(80),
    /** Numéro de carte professionnelle d'éducateur sportif : il rassure, et il doit pouvoir être montré. */
    card: line(40),
    /** Mentions du coach (nom, SIRET…) en bas de page. */
    legal: line(300),
  }),
  sections: z.array(siteSection).max(20),
});
export type SiteContent = z.infer<typeof siteContent>;

/* ───────── L'adresse ───────── */

const RESERVED = new Set(['www', 'api', 'app', 'admin', 'administrateur', 'mail', 'smtp', 'imap', 'pop', 'pop3', 'ftp', 'sftp', 'ssh', 'vpn', 'webdisk', 'calendar', 'email', 'server', 'coachs', 'ns', 'ns1', 'ns2', 'mx', 'webmail', 'autodiscover', 'autoconfig', 'cpanel', 'coach', 'client', 'clients', 'niikao', 'nikao', 'support', 'aide', 'help', 'contact', 'blog', 'status', 'static', 'cdn', 'assets', 'dev', 'test', 'staging', 'demo', 'connexion', 'inscription', 'espace', 'compte', 'paiement', 'facture', 'securite', 'security', 'localhost']);

/** « Élodie Dupré-Martin » → « elodie-dupre-martin ». */
export const slugify = (text: string): string =>
  text
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');

export const isFreeSlug = (slug: string): boolean => !RESERVED.has(slug);

export const siteSlug = z
  .string()
  .trim()
  .min(3, "L'adresse doit faire au moins 3 caractères.")
  .max(40, "L'adresse doit faire 40 caractères au plus.")
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Des lettres sans accent, des chiffres et des tirets seulement.')
  .refine(isFreeSlug, 'Cette adresse est réservée.');

/** Le nom du coach dans un nom d'hôte : « lucas-martins.niikao.fr » → « lucas-martins ». Null : ce n'est pas une vitrine. */
export function slugOfHost(hostname: string, domain: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!domain || !host.endsWith(`.${domain}`)) return null;
  const slug = host.slice(0, -domain.length - 1);
  return slug && slug !== 'www' ? slug : null;
}

export const siteInput = z.object({ slug: siteSlug, published: z.boolean(), content: siteContent });
export type SiteInput = z.infer<typeof siteInput>;

/** Ce que voit un visiteur. */
export type PublicSite = { slug: string; firstName: string; lastName: string; brand: Brand; content: SiteContent };
/** Ce que voit le coach : `content` null = il n'a pas encore choisi de modèle. `domain` vide = l'adresse est niikao.fr/c/… */
export type CoachSite = { slug: string; published: boolean; content: SiteContent | null; domain: string };

export const siteImageUrl = (id: string): string => (id ? `/api/site-images/${id}` : '');

/* ───────── Contacts ───────── */

/** « 06 12 34 56 78 » → « 33612345678 » (WhatsApp et tel: veulent le numéro entier). */
export function fullPhone(phone: string): string {
  const raw = phone.trim();
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) return digits;
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('0')) return `33${digits.slice(1)}`;
  return digits;
}

/** « @lucas.coach », « https://instagram.com/lucas.coach/?x=1 » → « lucas.coach ». */
export function instagramName(value: string): string {
  const name = value.trim().replace(/^https?:\/\//i, '').replace(/^(www\.)?instagram\.com\//i, '').replace(/^@/, '').split(/[/?#\s]/)[0];
  return /^[\w.]{1,30}$/.test(name) ? name : '';
}

export function contactUrl(kind: CtaKind, c: SiteContent['contact']): string {
  if (kind === 'whatsapp') return fullPhone(c.phone).length >= 8 ? `https://wa.me/${fullPhone(c.phone)}` : '';
  if (kind === 'telephone') return fullPhone(c.phone).length >= 8 ? `tel:+${fullPhone(c.phone)}` : '';
  if (kind === 'email') return c.email ? `mailto:${c.email}` : '';
  if (kind === 'instagram') return instagramName(c.instagram) ? `https://www.instagram.com/${instagramName(c.instagram)}` : '';
  return isWebUrl(c.link) ? c.link : '';
}

/** Le bouton principal : celui choisi par le coach, sinon le premier moyen de contact rempli. */
export function mainContact(content: SiteContent): { kind: CtaKind; url: string } | null {
  for (const kind of [content.cta.kind, ...CTA_KINDS]) {
    const url = contactUrl(kind, content.contact);
    if (url) return { kind, url };
  }
  return null;
}

/* ───────── Ce qui s'affiche ───────── */

/** Une section vide n'apparaît jamais sur la page : le coach peut la laisser activée et la remplir plus tard. */
export function isFilled(s: SiteSection): boolean {
  switch (s.kind) {
    case 'apropos':
      return !!(s.text || s.image || s.points.some(Boolean));
    case 'atouts':
    case 'methode':
      return s.items.some((i) => i.title || i.text);
    case 'offres':
      return s.items.some((i) => i.name);
    case 'resultats':
      return s.items.some((i) => i.before || i.after || i.text);
    case 'avis':
      return s.items.some((i) => i.text);
    case 'galerie':
      return s.images.length > 0;
    case 'video':
      return !!s.url;
    case 'faq':
      return s.items.some((i) => i.q && i.a);
    case 'contact':
      return true;
  }
}

export const imagesOf = (content: SiteContent): string[] =>
  [content.hero.image, ...content.sections.flatMap((s) => (s.kind === 'apropos' ? [s.image] : s.kind === 'galerie' ? s.images : s.kind === 'resultats' ? s.items.flatMap((i) => [i.before, i.after]) : []))].filter(Boolean);

export const SECTION_LABELS: Record<SectionKind, string> = {
  atouts: 'Atouts',
  apropos: 'À propos',
  methode: 'Méthode',
  offres: 'Offres',
  resultats: 'Avant / après',
  avis: 'Avis',
  galerie: 'Photos',
  video: 'Vidéo',
  faq: 'Questions',
  contact: 'Contact',
};

/* ───────── Modèles prêts à l'emploi ───────── */

export const SITE_STARTERS = ['muscle', 'forme', 'performance', 'distance', 'vide'] as const;
export type SiteStarter = (typeof SITE_STARTERS)[number];
export const STARTER_LABELS: Record<SiteStarter, string> = { muscle: 'Muscle et force', forme: 'Remise en forme', performance: 'Performance', distance: 'Coaching à distance', vide: 'Page vide' };

type Words = {
  layout: SiteLayout;
  mood: SiteMood;
  kicker: string;
  title: string;
  text: string;
  atouts: [SiteIcon, string, string][];
  about: string;
  points: string[];
  steps: [string, string][];
  offers: { name: string; per: string; points: string[]; star?: boolean }[];
  faq: [string, string][];
};

const COMMON_FAQ: [string, string][] = [
  ['Je débute, c’est pour moi ?', 'Oui. On part de ton niveau, et chaque exercice est expliqué en image.'],
  ['Comment je reçois mon programme ?', 'Sur ton téléphone. Tu vois ta séance du jour, tu notes tes charges, et je suis tes progrès.'],
];

const WORDS: Record<Exclude<SiteStarter, 'vide'>, Words> = {
  muscle: {
    layout: 'cote',
    mood: 'sombre',
    kicker: 'Coach musculation',
    title: 'Plus fort, séance après séance',
    text: 'Un programme écrit pour toi, des charges qui montent et un coach qui regarde chaque séance.',
    atouts: [
      ['dumbbell', 'Un programme à toi', 'Tes jours, ton matériel, ton niveau.'],
      ['chart', 'Des progrès mesurés', 'Tes charges et tes records, semaine après semaine.'],
      ['message', 'Un vrai suivi', 'Je lis tes séances et je te réponds.'],
    ],
    about: "La musculation, c'est mon terrain : j'aide ceux qui veulent prendre du muscle et de la force sans perdre leur temps à la salle.",
    points: ['Technique avant tout', 'Progression planifiée', 'Zéro programme copié-collé'],
    steps: [
      ['On fait le point', 'Ton objectif, ton niveau, tes blessures, ton emploi du temps.'],
      ['Je t’écris ton programme', 'Chaque série, chaque charge, chaque temps de repos.'],
      ['On ajuste ensemble', 'Tu notes tes séances, je fais évoluer la suite.'],
    ],
    offers: [
      { name: 'Programme seul', per: '', points: ['Programme sur mesure', 'Accès à l’app'] },
      { name: 'Suivi complet', per: 'par mois', points: ['Programme ajusté chaque semaine', 'Retour sur chaque séance', 'Bilan tous les mois'], star: true },
      { name: 'Séance en salle', per: 'la séance', points: ['Une heure avec moi', 'Correction de ta technique'] },
    ],
    faq: [['Il me faut une salle de sport ?', 'Une salle est l’idéal, mais on peut commencer avec le matériel que tu as.'], ...COMMON_FAQ],
  },
  forme: {
    layout: 'cote',
    mood: 'clair',
    kicker: 'Coach remise en forme',
    title: 'Retrouve la forme, à ton rythme',
    text: 'Bouger régulièrement, se sentir mieux, et tenir dans la durée. Sans te dégoûter du sport.',
    atouts: [
      ['heart', 'À ton rythme', 'On commence là où tu en es aujourd’hui.'],
      ['calendar', 'Dans ton planning', 'Des séances qui tiennent dans ta semaine.'],
      ['home', 'Chez toi ou en salle', 'Avec ou sans matériel.'],
    ],
    about: "J'accompagne ceux qui reprennent le sport ou qui n'ont jamais vraiment commencé. Pas de jugement, pas de régime impossible : des séances claires et des habitudes qui restent.",
    points: ['Débutants bienvenus', 'Séances courtes', 'Des habitudes qui tiennent'],
    steps: [
      ['On discute', 'Ce que tu veux, ce que tu aimes, ce qui t’a bloqué avant.'],
      ['Tu suis tes séances', 'Tout est expliqué sur ton téléphone, en image.'],
      ['On avance', 'Un point régulier pour garder le cap et ajuster.'],
    ],
    offers: [
      { name: 'Premier échange', per: '', points: ['On fait connaissance', 'On fixe ton objectif'] },
      { name: 'Accompagnement', per: 'par mois', points: ['Séances adaptées chaque semaine', 'Bilan régulier', 'Réponse à tes questions'], star: true },
      { name: 'Séance à domicile', per: 'la séance', points: ['Je viens chez toi', 'Matériel fourni'] },
    ],
    faq: [['Je n’ai pas fait de sport depuis des années ?', 'C’est le cas de beaucoup de gens. On reprend doucement, avec des séances courtes.'], ...COMMON_FAQ],
  },
  performance: {
    layout: 'plein',
    mood: 'sombre',
    kicker: 'Préparation physique',
    title: 'Prêt le jour J',
    text: 'Force, vitesse, endurance : une préparation construite autour de ton sport et de tes échéances.',
    atouts: [
      ['target', 'Un objectif, une date', 'Le plan part de ta compétition.'],
      ['timer', 'Chaque qualité au bon moment', 'Force, puissance, cardio, récupération.'],
      ['shield', 'Solide et disponible', 'On travaille aussi la prévention.'],
    ],
    about: "Je prépare des sportifs qui veulent passer un cap : être plus explosifs, tenir plus longtemps et arriver en forme quand ça compte.",
    points: ['Planification par cycles', 'Charge d’entraînement suivie', 'Adapté à ton sport'],
    steps: [
      ['Tests', 'On mesure où tu en es.'],
      ['Cycles', 'Chaque bloc a un but précis.'],
      ['Affûtage', 'On arrive frais et prêt le jour J.'],
    ],
    offers: [
      { name: 'Bilan physique', per: '', points: ['Tests complets', 'Points forts et axes de travail'] },
      { name: 'Préparation', per: 'par mois', points: ['Plan par cycles', 'Ajusté à tes matchs ou courses', 'Retour sur chaque séance'], star: true },
      { name: 'Équipe ou club', per: '', points: ['Séances en groupe', 'Plan de saison'] },
    ],
    faq: [['Ça s’ajoute à mes entraînements en club ?', 'Oui : le plan tient compte de tes entraînements et de tes matchs.'], ...COMMON_FAQ],
  },
  distance: {
    layout: 'centre',
    mood: 'clair',
    kicker: 'Coaching 100 % en ligne',
    title: 'Ton coach dans ta poche',
    text: 'Où que tu sois : ton programme, tes séances guidées et mes retours, sur ton téléphone.',
    atouts: [
      ['phone', 'Tout sur ton téléphone', 'La séance s’ouvre et te guide, même sans réseau.'],
      ['calendar', 'Quand tu veux', 'Tu choisis tes jours et tu peux décaler.'],
      ['message', 'Jamais seul', 'Un message après ta séance, et je te réponds.'],
    ],
    about: "Je coache à distance : tu t'entraînes où tu veux, et tu gardes un vrai coach derrière toi.",
    points: ['Séances guidées', 'Vidéos des mouvements', 'Suivi chaque semaine'],
    steps: [
      ['Tu réponds au bilan', 'Cinq minutes pour que je comprenne ta situation.'],
      ['Tu reçois ton programme', 'Dans l’app, prêt à lancer.'],
      ['Je te suis', 'Je vois tes séances et j’ajuste.'],
    ],
    offers: [
      { name: 'Essentiel', per: 'par mois', points: ['Programme sur mesure', 'Accès à l’app'] },
      { name: 'Suivi', per: 'par mois', points: ['Tout l’Essentiel', 'Ajustements chaque semaine', 'Retour sur tes séances'], star: true },
    ],
    faq: [['Et si je fais mal un mouvement ?', 'Chaque exercice a son image ou sa vidéo, et tu peux m’envoyer la tienne.'], ...COMMON_FAQ],
  },
};

/** Une page complète à partir d'un modèle. Les prix, les avis et les photos restent à remplir : on n'invente rien. */
const HERO_ICON: Record<SiteStarter, SiteIcon> = { muscle: 'dumbbell', forme: 'heart', performance: 'timer', distance: 'phone', vide: 'dumbbell' };

export function starterSite(starter: SiteStarter, coach: { firstName: string; email?: string }): SiteContent {
  const w = starter === 'vide' ? null : WORDS[starter];
  return siteContent.parse({
    layout: w?.layout ?? 'cote',
    mood: w?.mood ?? 'clair',
    hero: { kicker: w?.kicker ?? 'Coach sportif', title: w?.title ?? coach.firstName, text: w?.text ?? '', icon: HERO_ICON[starter] },
    cta: { kind: 'whatsapp', label: 'Me contacter' },
    contact: { email: coach.email ?? '' },
    sections: [
      { kind: 'atouts', title: 'Pourquoi moi', items: w?.atouts.map(([icon, title, text]) => ({ icon, title, text })) ?? [] },
      { kind: 'apropos', title: `Moi, c’est ${coach.firstName}`, text: w?.about ?? '', points: w?.points ?? [] },
      { kind: 'methode', title: 'Comment ça se passe', items: w?.steps.map(([title, text]) => ({ title, text })) ?? [] },
      { kind: 'resultats', title: 'Leurs résultats', items: [] },
      { kind: 'offres', title: 'Mes offres', items: w?.offers.map((o) => ({ name: o.name, per: o.per, points: o.points, star: o.star ?? false })) ?? [] },
      { kind: 'avis', title: 'Ils en parlent', items: [] },
      { kind: 'galerie', title: 'En images', images: [] },
      { kind: 'video', title: 'En vidéo', url: '' },
      { kind: 'faq', title: 'Tes questions', items: w?.faq.map(([q, a]) => ({ q, a })) ?? [] },
      { kind: 'contact', title: 'On commence\u00a0?', text: 'Écris-moi, je te réponds vite.' },
    ],
  });
}

/* ───────── Style ───────── */

/** Les couleurs de la page : celles de la marque, et leur version sombre si le coach la préfère. */
export function siteVars(brand: Pick<Brand, 'color' | 'background'>, mood: SiteMood): Record<string, string> {
  if (mood === 'clair') return brandVars(brand);
  // Une marque foncée s'éclaircit juste assez pour se voir sur le fond sombre.
  const t = tones(until(brand.color ?? DEFAULT_COLOR, '#ffffff', '#242424', 2.4));
  const card = '#242424';
  const readable = until(t.brand, '#ffffff', card, 4.6);
  return {
    '--color-brand': t.brand,
    '--color-on-brand': t.on,
    '--color-brand-dark': readable,
    '--color-brand-light': readable,
    '--color-brand-soft': mix(t.brand, '#151515', 0.84),
    '--color-paper': '#151515',
    '--color-card': card,
    '--color-soft': '#2e2e2e',
    '--color-line': '#383838',
    '--color-line-2': '#505050',
    '--color-ink': '#ffffff',
    '--color-ink-2': '#e2e2e2',
    '--color-mute': '#b5b5b5',
  };
}
