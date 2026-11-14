import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { Agent, startTestApp } from './helpers.ts';

/** Plateforme ouverte : plusieurs coachs s'inscrivent eux-mêmes, chacun ne voit que ses clients. */

let app: FastifyInstance;
let close: () => Promise<void>;
const PASSWORD = 'mot-de-passe-de-test';

before(async () => {
  process.env.COACH_SIGNUP = 'open';
  ({ app, close } = await startTestApp());
});
after(async () => {
  await close();
});

test('un coach crée son espace, et chaque coach reste chez soi', async () => {
  const visitor = new Agent(app);
  const state = (await visitor.get('/api/auth/state')).body;
  assert.equal(state.signupOpen, true);
  assert.equal(state.needsSetup, false, "pas de code d'installation quand les inscriptions sont ouvertes");

  const a = new Agent(app);
  const noTerms = await a.post('/api/auth/signup', { firstName: 'Alex', lastName: 'Morel', email: 'alex@test.fr', password: PASSWORD });
  assert.equal(noTerms.status, 400);
  const ok = await a.post('/api/auth/signup', { firstName: 'Alex', lastName: 'Morel', email: 'alex@test.fr', password: PASSWORD, terms: true });
  assert.equal(ok.status, 200);
  assert.equal((await a.get('/api/auth/state')).body.user.role, 'coach');
  assert.ok((await a.get('/api/coach/exercises')).body.length > 60, 'bibliothèque de départ');
  assert.equal((await a.get('/api/coach/forms')).body.length, 3, 'formulaires de départ');

  const dup = await new Agent(app).post('/api/auth/signup', { firstName: 'X', lastName: 'Y', email: 'ALEX@test.fr', password: PASSWORD, terms: true });
  assert.equal(dup.status, 409);
  const short = await new Agent(app).post('/api/auth/signup', { firstName: 'X', lastName: 'Y', email: 'x@test.fr', password: 'court', terms: true });
  assert.equal(short.status, 400);

  const b = new Agent(app);
  await b.post('/api/auth/signup', { firstName: 'Nina', lastName: 'Roux', email: 'nina@test.fr', password: PASSWORD, terms: true });
  const client = (await a.post('/api/coach/clients', { firstName: 'Léa' })).body;
  assert.equal((await b.get(`/api/coach/clients/${client.id}`)).status, 404);
  assert.equal((await b.get('/api/coach/overview')).body.clients.length, 0);
  assert.equal((await a.get('/api/coach/overview')).body.clients.length, 1);
});
