import { Apple, AudioWaveform, BatteryMedium, BookOpen, Calculator, CandyOff, Crown, Droplet, Dumbbell, Flame, Footprints, Gauge, Heart, Hourglass, Moon, Target } from 'lucide-react';
import type { ComponentType } from 'react';
import { LESSON_COLORS, LESSON_ICONS } from '../../../shared/lessons.ts';
import { cx } from '../lib/format.ts';

/** Les pictogrammes des leçons et des défis, et leurs couleurs (les mêmes chez le coach et chez le client). */
export const ICONS: Record<(typeof LESSON_ICONS)[number], ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>> = {
  gauge: Gauge,
  battery: BatteryMedium,
  metronome: AudioWaveform,
  crown: Crown,
  hourglass: Hourglass,
  calculator: Calculator,
  apple: Apple,
  moon: Moon,
  flame: Flame,
  heart: Heart,
  book: BookOpen,
  target: Target,
  footprints: Footprints,
  droplet: Droplet,
  'candy-off': CandyOff,
  dumbbell: Dumbbell,
};

/** Trois teintes seulement, tirées de la marque. Les anciens noms (bleu, violet…) restent acceptés. */
export const COLORS: Record<(typeof LESSON_COLORS)[number], string> = {
  brand: 'bg-brand text-on-brand',
  warmup: 'bg-brand-soft text-brand-dark',
  ink: 'bg-ink text-white',
  cooldown: 'bg-brand text-on-brand',
  drop: 'bg-brand-soft text-brand-dark',
  rest: 'bg-ink text-white',
};
export const COLOR_CHOICES = ['brand', 'warmup', 'ink'] as const;
const CANON: Record<string, (typeof COLOR_CHOICES)[number]> = { brand: 'brand', warmup: 'warmup', ink: 'ink', cooldown: 'brand', drop: 'warmup', rest: 'ink' };
/** La teinte proposée qui correspond à une couleur enregistrée. */
export const canonColor = (c: string): (typeof COLOR_CHOICES)[number] => CANON[c] ?? 'brand';

export function LessonIcon({ icon, color = 'brand', size = 'md' }: { icon: string; color?: string; size?: 'md' | 'lg' }) {
  const Icon = ICONS[icon as keyof typeof ICONS] ?? BookOpen;
  return (
    <span aria-hidden="true" className={cx('flex shrink-0 items-center justify-center rounded-2xl', COLORS[color as keyof typeof COLORS] ?? COLORS.brand, size === 'lg' ? 'size-14' : 'size-11')}>
      <Icon className={size === 'lg' ? 'size-7' : 'size-5'} aria-hidden="true" />
    </span>
  );
}
