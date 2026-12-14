import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../web/src/', import.meta.url);
const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => ({ name: f, text: readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8') }));

test('dix tailles de texte, jamais une taille écrite à la main', () => {
  const css = files.find((f) => f.name === 'styles.css')!.text;
  assert.ok([...css.matchAll(/--text-[0-9a-z]+: \d+px/g)].length <= 10);
  const strays = files.flatMap((f) => [...f.text.matchAll(/text-\[[\d.]+(px|rem)\]|fontSize: ?['"\d]/g)].map((m) => `${f.name} : ${m[0]}`));
  assert.deepEqual(strays, []);
});

test('aucune couleur écrite à la main dans les écrans', () => {
  const strays = files.filter((f) => f.name.endsWith('.tsx')).flatMap((f) => [...f.text.matchAll(/(?:bg|text|border|ring|fill|stroke)-\[#[0-9a-fA-F]{3,8}\]/g)].map((m) => `${f.name} : ${m[0]}`));
  assert.deepEqual(strays, []);
});
