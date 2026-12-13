import { z } from 'zod';

const bool = z
  .enum(['true', 'false', ''])
  .default('false')
  .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL est obligatoire'),
  APP_NAME: z.string().trim().min(1).default('Niikao'),
  LOG_LEVEL: z.string().default('info'),
  /**
   * open : n'importe quel coach peut créer son espace depuis la page d'accueil (gratuit pour l'instant).
   * closed : pas d'inscription publique ; le premier coach passe par le code d'installation,
   * les suivants sont créés à la main (npm run cli -- creer-coach).
   */
  COACH_SIGNUP: z.enum(['open', 'closed']).default('closed'),
  /** Code demandé pour créer le tout premier compte coach (inscriptions fermées). */
  SETUP_CODE: z.string().trim().default(''),
  /**
   * Domaine des pages publiques des coachs : « niikao.fr » donne prenom-nom.niikao.fr (il faut l'entrée DNS « * » et un
   * certificat qui la couvre, voir README). Vide : elles restent sur <adresse de l'app>/c/prenom-nom. En local : « localhost ».
   */
  SITE_DOMAIN: z.string().trim().toLowerCase().default(''),
  SEED_DEMO: bool,
  /** Démo avec des noms et un programme inventés (captures pour la page d'accueil publique). */
  DEMO_FICTIONAL: bool,
  DEMO_COACH_EMAIL: z.string().trim().default(''),
  DEMO_CLIENT_EMAIL: z.string().trim().default(''),
  DEMO_PASSWORD: z.string().default(''),
});

export const config = schema.parse(process.env);
export type Config = typeof config;
