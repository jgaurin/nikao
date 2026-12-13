import { z } from 'zod';

/**
 * La marque d'un coach : son nom, son logo, sa couleur, le style des titres et le fond. Elle habille toute l'app de
 * ses clients. Les autres teintes (texte foncé, fond clair, texte posé sur la couleur) sont **calculées** : quelle
 * que soit la couleur choisie, tout reste lisible.
 */

export const TITLE_STYLES = ['sport', 'moderne', 'elegant'] as const;
export type TitleStyle = (typeof TITLE_STYLES)[number];
export const BACKGROUNDS = ['creme', 'blanc', 'gris'] as const;
export type Background = (typeof BACKGROUNDS)[number];

const HEX = /^#[0-9a-f]{6}$/;

export const brandInput = z.object({
  name: z.string().trim().max(40, 'Nom trop long (40 caractères au plus).').default(''),
  color: z
    .string()
    .trim()
    .toLowerCase()
    .regex(HEX, 'Couleur invalide.')
    .nullable()
    .default(null),
  titles: z.enum(TITLE_STYLES).default('sport'),
  background: z.enum(BACKGROUNDS).default('creme'),
});
export type BrandInput = z.infer<typeof brandInput>;

/** `color` null = la couleur de l'app. `logoLight` : logo clair, à poser sur un fond foncé. */
export type Brand = BrandInput & { logoUrl: string | null; iconUrl: string | null; logoLight: boolean };

export const DEFAULT_COLOR = '#f2b705';
export const DEFAULT_BRAND: Brand = { name: '', color: null, titles: 'sport', background: 'creme', logoUrl: null, iconUrl: null, logoLight: false };

/** Couleurs proposées d'un geste (le coach peut aussi choisir la sienne). */
export const COLOR_PRESETS = ['#f2b705', '#e63c00', '#d81e3a', '#c2187a', '#7a2fd0', '#2f55d4', '#0b7fab', '#0f8a6d', '#2f8f2f', '#1f2937'];

/* ───────── Calcul des teintes ───────── */

type Rgb = [number, number, number];
const INK = '#151515';
const WHITE = '#ffffff';

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb): string => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre deux couleurs (1 à 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Mélange : 0 = a, 1 = b. */
export function mix(a: string, b: string, t: number): string {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t) as Rgb);
}

/** Rapproche une couleur du noir ou du blanc jusqu'à atteindre le contraste voulu sur `on`. */
export function until(color: string, toward: string, on: string, min: number): string {
  for (let t = 0; t <= 1; t += 0.02) {
    const c = mix(color, toward, t);
    if (contrast(c, on) >= min) return c;
  }
  return toward;
}

const BACKGROUND_TOKENS: Record<Background, { paper: string; soft: string; line: string; line2: string }> = {
  creme: { paper: '#f7f5f1', soft: '#f2efe9', line: '#e6e3dd', line2: '#d6d2ca' },
  blanc: { paper: '#ffffff', soft: '#f3f3f4', line: '#e6e6e8', line2: '#cfcfd4' },
  gris: { paper: '#f1f3f7', soft: '#e8ecf2', line: '#dde2ea', line2: '#c6cedb' },
};

export type Tones = { brand: string; on: string; dark: string; soft: string; light: string; chart: string };

/**
 * Les teintes d'une couleur : la couleur posée en fond, le texte dessus, la version foncée (texte sur fond clair), la
 * version pâle (fonds discrets) et la version claire (traits et icônes sur fond noir), et celle des graphiques (au moins 3:1 sur blanc).
 */
export function tones(color: string): Tones {
  // Le blanc reste le premier choix (4,1 garde l'orange vif exact) ; une couleur claire reçoit un texte foncé.
  const white = contrast(color, WHITE) >= 4.1;
  const ink = contrast(color, INK) >= 5;
  const brand = white || ink ? color : until(color, '#000000', WHITE, 4.5);
  const soft = mix(brand, WHITE, 0.88);
  const on = white || !ink ? WHITE : INK;
  // Couleur claire (jaune, vert d'eau…) : assombrie, elle devient un brun terne. Les textes restent donc noirs.
  return { brand, on, dark: on === INK ? INK : until(brand, '#000000', mix(brand, '#e8ecf2', 0.86), 4.7), soft, light: until(brand, WHITE, INK, 4.5), chart: contrast(brand, WHITE) >= 3 ? brand : INK };
}

/** Les variables CSS d'une marque. Couleur de l'app non changée : on garde ses teintes d'origine telles quelles. */
export function brandVars(brand: Pick<Brand, 'color' | 'background'>): Record<string, string> {
  const vars: Record<string, string> = {};
  if (brand.color && brand.color !== DEFAULT_COLOR) {
    const t = tones(brand.color);
    Object.assign(vars, { '--color-brand': t.brand, '--color-on-brand': t.on, '--color-brand-dark': t.dark, '--color-brand-soft': t.soft, '--color-brand-light': t.light, '--color-chart': t.chart });
  }
  if (brand.background !== 'creme') {
    const b = BACKGROUND_TOKENS[brand.background];
    Object.assign(vars, { '--color-paper': b.paper, '--color-soft': b.soft, '--color-line': b.line, '--color-line-2': b.line2 });
  }
  return vars;
}
