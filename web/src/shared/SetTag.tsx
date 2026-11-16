import { ChevronsDown, Crown, TrendingDown, TrendingUp } from 'lucide-react';
import type { ComponentType } from 'react';
import { SET_TAG_LABELS, type SetTag } from '../../../shared/workout.ts';
import { cx } from '../lib/format.ts';

/** Le rôle d'une série détaillée : une icône et une couleur, les mêmes chez le coach et chez le client. */
export const TAG_ICON: Record<SetTag, ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>> = {
  ramp: TrendingUp,
  top: Crown,
  backoff: TrendingDown,
  drop: ChevronsDown,
};

export const TAG_STYLE: Record<SetTag, string> = {
  ramp: 'bg-warmup-soft text-warmup-dark',
  top: 'bg-brand text-on-brand',
  backoff: 'bg-soft text-ink-2 ring-1 ring-line-2',
  drop: 'bg-drop-soft text-ok',
};

export function SetTagBadge({ tag, className }: { tag: SetTag; className?: string }) {
  const Icon = TAG_ICON[tag];
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-extrabold', TAG_STYLE[tag], className)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {SET_TAG_LABELS[tag]}
    </span>
  );
}
