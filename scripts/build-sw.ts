import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Termine le build : écrit web/dist/sw.js à partir du modèle, avec la liste des fichiers
 * à garder sur le téléphone (l'app, ses styles, ses icônes et les polices latines).
 */
const dist = path.resolve(import.meta.dirname, '../web/dist');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
}

const files = walk(dist).map((file) => `/${path.relative(dist, file).split(path.sep).join('/')}`);
const precache = files
  .filter((file) => file === '/index.html' || file.startsWith('/icons/') || /\.(js|css)$/.test(file) || (/\.woff2$/.test(file) && /-latin-(?!ext)/.test(file)))
  .filter((file) => file !== '/sw.js')
  // La page de l'app est servie par le serveur à l'adresse « / » (nom de l'app inséré dedans).
  .map((file) => (file === '/index.html' ? '/' : file))
  .sort();

const hash = createHash('sha256');
for (const file of precache) hash.update(file).update(readFileSync(path.join(dist, file === '/' ? 'index.html' : file)));
const version = hash.digest('hex').slice(0, 12);

const template = readFileSync(path.resolve(import.meta.dirname, '../web/sw.template.js'), 'utf8');
writeFileSync(path.join(dist, 'sw.js'), template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache)));
console.log(`sw.js écrit : version ${version}, ${precache.length} fichiers gardés hors-ligne.`);
