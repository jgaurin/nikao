import { eq, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { pool, runMigrations, db } from './db/client.ts';
import { coachSites, users } from './db/schema.ts';
import { accessPath, issueAccessToken } from './lib/auth.ts';
import { createCoach, normalizeEmail } from './services/accounts.ts';
import { createDemoSpace } from './services/demo.ts';

/**
 * Outils d'administration, à lancer sur le serveur :
 *   npm run cli -- creer-coach <prénom> <nom> <e-mail>
 *   npm run cli -- lien-mot-de-passe <e-mail>
 *   npm run cli -- comptes-test <e-mail du coach> <e-mail du client>   (un espace de test rempli ; ne touche à rien d'autre)
 *   npm run cli -- retirer-page <prenom-nom>   (page publique signalée : elle n'est plus en ligne)
 * Les trois premières affichent un lien à ouvrir pour choisir le mot de passe.
 */
const [command, ...args] = process.argv.slice(2);

async function resetLink(email: string): Promise<string> {
  const [user] = await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, normalizeEmail(email)));
  if (!user) throw new Error(`Aucun compte avec l'adresse ${email}.`);
  return accessPath('reset', await issueAccessToken(user.id, 'reset'));
}

try {
  await runMigrations();
  if (command === 'creer-coach' && args.length === 3) {
    const [firstName, lastName, email] = args;
    await createCoach({ firstName, lastName, email, password: randomBytes(24).toString('base64url') });
    console.log(`Compte coach créé pour ${firstName} ${lastName}.`);
    console.log(`Lien pour choisir le mot de passe (valable 3 jours) : ${await resetLink(email)}`);
  } else if (command === 'comptes-test' && args.length === 2) {
    const [coachEmail, clientEmail] = args;
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, normalizeEmail(coachEmail)));
    if (exists) console.log('Les comptes de test existent déjà : rien n’est recréé, voici de nouveaux liens.');
    else {
      // Mot de passe aléatoire jamais affiché : chacun choisit le sien avec son lien.
      await createDemoSpace({ coachEmail, clientEmail, password: randomBytes(24).toString('base64url'), names: { coach: ['Coach', 'Test'], client: ['Client', 'Test'] } });
      console.log('Espace de test créé : un coach, son client « Client Test » avec un programme en cours, et deux autres clients.');
    }
    console.log(`Coach  : ${await resetLink(coachEmail)}`);
    console.log(`Client : ${await resetLink(clientEmail)}`);
    console.log('Chaque lien sert une fois et reste valable 3 jours.');
  } else if (command === 'lien-mot-de-passe' && args.length === 1) {
    console.log(`Lien pour choisir un nouveau mot de passe (valable 3 jours) : ${await resetLink(args[0])}`);
  } else if (command === 'retirer-page' && args.length === 1) {
    const gone = await db.update(coachSites).set({ published: false }).where(eq(coachSites.slug, args[0])).returning({ slug: coachSites.slug });
    console.log(gone.length ? `La page « ${args[0]} » n'est plus en ligne.` : `Aucune page à l'adresse « ${args[0]} ».`);
  } else {
    console.log('Commandes :\n  creer-coach <prénom> <nom> <e-mail>\n  lien-mot-de-passe <e-mail>\n  retirer-page <prenom-nom>');
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
