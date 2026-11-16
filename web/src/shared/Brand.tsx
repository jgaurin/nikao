import { cx } from '../lib/format.ts';

/**
 * Le logo Niikao (lettres + haltère cuivre). `onDark` : lettres blanches pour un fond sombre ; sinon lettres noires.
 * Les fichiers sont découpés dans le logo d'origine (web/public/brand).
 */
export function BrandLogo({ name, onDark, className }: { name: string; onDark?: boolean; className?: string }) {
  return <img src={onDark ? '/brand/niikao-logo-blanc.png' : '/brand/niikao-logo.png'} alt={name} width={800} height={251} className={cx('h-8 w-auto', className)} />;
}
