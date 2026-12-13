import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SITE_STARTERS, contactUrl, instagramName, isFilled, mainContact, siteContent, siteInput, siteSlug, slugOfHost, slugify, starterSite } from './site.ts';

test('adresse : le prénom et le nom, sans accent', () => {
  assert.equal(slugify('Lucas Martins'), 'lucas-martins');
  assert.equal(slugify(' Élodie  Dupré-Martin '), 'elodie-dupre-martin');
  assert.equal(slugify("Cœur d'Acier"), 'coeur-d-acier');
  assert.equal(slugify('李'), '');
  assert.ok(slugify('a'.repeat(39) + ' bcd').length <= 40 && !slugify('a'.repeat(39) + ' bcd').endsWith('-'));
});

test('adresse : réservée, trop courte ou mal écrite', () => {
  for (const bad of ['www', 'api', 'niikao', 'ab', '-lucas', 'lucas-', 'lu--cas', 'Lucas', 'lucas.martins', 'lucas martins']) assert.equal(siteSlug.safeParse(bad).success, false, bad);
  for (const ok of ['lucas-martins', 'coach75', 'lucas-martins-2']) assert.equal(siteSlug.safeParse(ok).success, true, ok);
});

test('sous-domaine : seulement ceux du domaine', () => {
  assert.equal(slugOfHost('lucas-martins.niikao.fr', 'niikao.fr'), 'lucas-martins');
  assert.equal(slugOfHost('Lucas-Martins.Niikao.fr.', 'niikao.fr'), 'lucas-martins');
  for (const host of ['niikao.fr', 'www.niikao.fr', 'faux-niikao.fr', 'lucas.niikao.fr.evil.com', 'localhost']) assert.equal(slugOfHost(host, 'niikao.fr'), null, host);
  assert.equal(slugOfHost('lucas.niikao.fr', ''), null, 'sous-domaines pas activés');
});

test('contacts : numéros français et internationaux, Instagram, liens sûrs', () => {
  const c = starterSite('vide', { firstName: 'Lucas' }).contact;
  assert.equal(contactUrl('whatsapp', { ...c, phone: '06 12 34 56 78' }), 'https://wa.me/33612345678');
  assert.equal(contactUrl('telephone', { ...c, phone: '+41 79 123 45 67' }), 'tel:+41791234567');
  assert.equal(contactUrl('whatsapp', { ...c, phone: '06' }), '');
  assert.equal(instagramName('https://www.instagram.com/lucas.coach/?hl=fr'), 'lucas.coach');
  assert.equal(instagramName('@lucas.coach'), 'lucas.coach');
  assert.equal(instagramName('javascript:alert(1)'), '');
  assert.equal(contactUrl('lien', { ...c, link: 'javascript:alert(1)' }), '');
  const bad = starterSite('vide', { firstName: 'Lucas' });
  assert.equal(siteContent.safeParse({ ...bad, contact: { ...bad.contact, link: 'javascript:alert(1)' } }).success, false);
});

test('le bouton principal prend le premier contact rempli', () => {
  const site = starterSite('muscle', { firstName: 'Lucas', email: 'lucas@exemple.fr' });
  assert.deepEqual(mainContact(site), { kind: 'email', url: 'mailto:lucas@exemple.fr' });
  assert.equal(mainContact(starterSite('muscle', { firstName: 'Lucas' })), null);
});

test('modèles : complets, valides, sans prix ni avis inventés', () => {
  for (const starter of SITE_STARTERS) {
    const site = starterSite(starter, { firstName: 'Lucas' });
    assert.ok(siteInput.safeParse({ slug: 'lucas-martins', published: false, content: site }).success, starter);
    for (const s of site.sections) {
      if (s.kind === 'offres') assert.ok(s.items.every((i) => i.price === ''), `${starter} : aucun prix inventé`);
      if (s.kind === 'avis' || s.kind === 'resultats' || s.kind === 'galerie') assert.equal(isFilled(s), false, `${starter} : ${s.kind} vide`);
    }
  }
});
