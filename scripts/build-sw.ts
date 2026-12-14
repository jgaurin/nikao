import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, gzipSync } from 'node:zlib';

/**
 * Termine le build : compresse les fichiers une fois pour toutes, vérifie leur poids, et écrit web/dist/sw.js à partir du modèle, avec la liste des fichiers
 * à garder sur le téléphone (l'app, ses styles, ses icônes et les polices latines).
 */
const dist = path.resolve(import.meta.dirname, '../web/dist');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
}

const files = walk(dist).map((file) => `/${path.relative(dist, file).split(path.sep).join('/')}`);
const entry = readFileSync(path.join(dist, 'index.html'), 'utf8');
const precache = files
  .filter((file) => file === '/index.html' || file.startsWith('/icons/') || /\.(js|css)$/.test(file) || (/\.woff2$/.test(file) && /-latin-(?!ext)/.test(file)))
  .filter((file) => file !== '/sw.js')
  // L'espace du coach et le site public ne vont pas sur le téléphone d'un client : seul ce que la page d'entrée charge est gardé.
  .filter((file) => !file.endsWith('.js') || entry.includes(file))
  // La page de l'app est servie par le serveur à l'adresse « / » (nom de l'app inséré dedans).
  .map((file) => (file === '/index.html' ? '/' : file))
  .sort();

const hash = createHash('sha256');
for (const file of precache) hash.update(file).update(readFileSync(path.join(dist, file === '/' ? 'index.html' : file)));
const version = hash.digest('hex').slice(0, 12);

const template = readFileSync(path.resolve(import.meta.dirname, '../web/sw.template.js'), 'utf8');
writeFileSync(path.join(dist, 'sw.js'), template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache)));
console.log(`sw.js écrit : version ${version}, ${precache.length} fichiers gardés hors-ligne.`);

// Compressés au plus fort ici, une seule fois : le serveur les envoie tels quels.
let client = 0;
for (const file of files.filter((f) => /\.(js|css|svg|json)$/.test(f))) {
  const raw = readFileSync(path.join(dist, file));
  const small = brotliCompressSync(raw);
  writeFileSync(path.join(dist, `${file}.br`), small);
  writeFileSync(path.join(dist, `${file}.gz`), gzipSync(raw, { level: 9 }));
  if (entry.includes(file) && file.endsWith('.js')) client += small.length;
}
// Critère M3 (docs/criteres-perfection.md) : ce qu'un client télécharge à la première ouverture.
const LIMIT = 160 * 1024;
console.log(`Première ouverture d'un client : ${Math.round(client / 1024)} Ko de JavaScript (limite ${LIMIT / 1024}).`);
if (client > LIMIT) throw new Error('Trop lourd pour le téléphone d’un client : charge la nouveauté à part (web/src/lib/parts.ts).');
