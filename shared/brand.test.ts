import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BACKGROUNDS, COLOR_PRESETS, brandInput, brandVars, contrast, DEFAULT_COLOR, tones } from './brand.ts';

test('une couleur choisie par un coach reste toujours lisible', () => {
  // Les couleurs proposées, des extrêmes, et toute une grille de couleurs.
  const colors = [...COLOR_PRESETS, '#ffffff', '#000000', '#ffff00', '#00ff00', '#0a1a3f', '#808080'];
  for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let b = 0; b < 256; b += 51) colors.push(`#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  for (const c of colors) {
    const t = tones(c);
    assert.ok(contrast(t.brand, t.on) >= 4.1, `${c} : texte sur la couleur ${contrast(t.brand, t.on).toFixed(2)}`);
    assert.ok(contrast(t.dark, t.soft) >= 4.5, `${c} : texte foncé sur fond pâle ${contrast(t.dark, t.soft).toFixed(2)}`);
    for (const paper of ['#ffffff', '#f7f5f1', '#f1f3f7', '#e8ecf2']) assert.ok(contrast(t.dark, paper) >= 4.5, `${c} : texte foncé sur ${paper} ${contrast(t.dark, paper).toFixed(2)}`);
    assert.ok(contrast(t.light, '#151515') >= 4.5, `${c} : sur fond noir ${contrast(t.light, '#151515').toFixed(2)}`);
  }
});

test('sans réglage, rien ne change ; le jaune et l’orange restent exacts', () => {
  assert.deepEqual(brandVars({ color: null, background: 'creme' }), {});
  assert.deepEqual(brandVars({ color: DEFAULT_COLOR, background: 'creme' }), {});
  assert.equal(tones(DEFAULT_COLOR).brand, DEFAULT_COLOR);
  assert.equal(tones(DEFAULT_COLOR).on, '#151515');
  assert.equal(tones('#e63c00').brand, '#e63c00');
  assert.equal(tones('#e63c00').on, '#ffffff');
  for (const background of BACKGROUNDS) assert.equal(Object.keys(brandVars({ color: null, background })).length, background === 'creme' ? 0 : 4);
});

test('réglages de marque', () => {
  assert.equal(brandInput.parse({ color: '#AA00FF' }).color, '#aa00ff');
  assert.throws(() => brandInput.parse({ color: 'rouge' }));
  assert.throws(() => brandInput.parse({ color: 'url(x)' }));
  assert.throws(() => brandInput.parse({ name: 'x'.repeat(41) }));
});

test('les teintes de l’app (styles.css) suivent la couleur par défaut et restent lisibles', () => {
  const css = readFileSync(new URL('../web/src/styles.css', import.meta.url), 'utf8');
  const v = (name: string) => css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))![1];
  assert.equal(v('brand'), DEFAULT_COLOR);
  assert.ok(contrast(v('brand'), v('on-brand')) >= 4.1);
  for (const bg of ['brand-soft', 'paper', 'soft']) assert.ok(contrast(v('brand-dark'), v(bg)) >= 4.5, bg);
  assert.ok(contrast(v('brand-light'), v('ink')) >= 4.5);
  assert.ok(contrast(v('chart'), '#ffffff') >= 3);
});
