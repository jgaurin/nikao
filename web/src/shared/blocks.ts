import type { BlockKind } from '../../../shared/workout.ts';

/** La pastille d'un bloc : l'intensité de la séance, dans la couleur de la marque (elle monte, pleine, elle redescend). */
export const BLOCK_DOT: Record<BlockKind, string> = { warmup: 'bg-brand/45', main: 'bg-brand', cooldown: 'bg-line-2' };
