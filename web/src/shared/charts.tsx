import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { formatNumber } from '../../../shared/parse.ts';
import { cx } from '../lib/format.ts';

/**
 * Graphiques maison, sans bibliothèque : une courbe et des colonnes, une seule série chacun.
 * Règles suivies : trait de 2 px, point final avec anneau blanc, colonnes fines à bout arrondi,
 * grille discrète, une seule étiquette (la dernière valeur), infobulle au survol et au clavier,
 * et un tableau des chiffres toujours disponible sous le graphique.
 */

export type ChartPoint = { label: string; value: number; detail?: string };

const INK = 'var(--color-ink)';
const MUTE = 'var(--color-mute)';
const GRID = 'var(--color-line)';
/** La couleur du coach (ou l'encre si elle est trop claire sur du blanc) ; la dernière valeur est toujours en couleur. */
const SERIES = 'var(--color-chart)';
const LATEST = 'var(--color-brand)';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Graduations « rondes » couvrant l'intervalle. */
function niceTicks(min: number, max: number, target = 3): number[] {
  if (max <= min) max = min + 1;
  const rough = (max - min) / target;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= max + step * 0.999; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return ticks;
}

/** N'affiche qu'une étiquette sur n en abscisse, pour qu'elles ne se chevauchent jamais. */
const labelEvery = (count: number, width: number, labelWidth = 44): number => Math.max(1, Math.ceil((count * labelWidth) / Math.max(width, 1)));

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(x, 60), Math.max(width - 60, 60));
  return (
    <div role="status" className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg bg-ink px-2.5 py-1.5 text-center text-white shadow-lg" style={{ left }}>
      {children}
    </div>
  );
}

function DataTable({ points, unit, columns }: { points: ChartPoint[]; unit: string; columns: [string, string] }) {
  return (
    <details className="text-[13px]">
      <summary className="cursor-pointer select-none py-1 font-semibold text-mute">Voir les chiffres</summary>
      <table className="mt-1 w-full border-collapse">
        <thead>
          <tr className="text-left text-mute">
            <th className="py-1 font-semibold">{columns[0]}</th>
            <th className="py-1 text-right font-semibold">{columns[1]}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.label} className="border-t border-line">
              <td className="py-1">{p.label}</td>
              <td className="py-1 text-right font-semibold tabular-nums">
                {formatNumber(p.value)} {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

type ChartProps = { points: ChartPoint[]; unit: string; title: string; columns: [string, string]; height?: number };

const PAD = { top: 26, right: 14, bottom: 22, left: 40 };

export function LineChart({ points, unit, title, columns, height = 170 }: ChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const descId = useId();
  const n = points.length;
  const innerW = Math.max(width - PAD.left - PAD.right, 10);
  const innerH = height - PAD.top - PAD.bottom;
  const values = points.map((p) => p.value);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const margin = Math.max((hi - lo) * 0.25, hi * 0.03, 1);
  const ticks = niceTicks(Math.max(0, lo - margin), hi + margin);
  const [y0, y1] = [ticks[0], ticks[ticks.length - 1]];
  const x = (i: number) => PAD.left + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - ((v - y0) / (y1 - y0)) * innerH;
  const every = labelEvery(n, innerW);
  const last = n - 1;
  const shown = active ?? null;

  const nearest = (e: PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    setActive(best);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') setActive(Math.min(last, (active ?? last - 1) + 1));
    else if (e.key === 'ArrowLeft') setActive(Math.max(0, (active ?? 1) - 1));
    else if (e.key === 'Escape') setActive(null);
    else return;
    e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-1">
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && n > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={title}
            aria-describedby={descId}
            tabIndex={0}
            className="touch-pan-y rounded-lg outline-offset-4"
            onPointerMove={nearest}
            onPointerDown={nearest}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={onKey}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill={MUTE}>
                  {formatNumber(t)}
                </text>
              </g>
            ))}
            {points.map((p, i) =>
              i % every === (last % every) ? (
                <text key={p.label} x={x(i)} y={height - 5} textAnchor={i === last && n > 1 ? 'end' : i === 0 && n > 1 ? 'start' : 'middle'} fontSize={12} fill={MUTE}>
                  {p.label}
                </text>
              ) : null,
            )}
            {shown !== null && <line x1={x(shown)} x2={x(shown)} y1={PAD.top - 6} y2={PAD.top + innerH} stroke={INK} strokeWidth={1} />}
            {n > 1 && <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
            {points.map((p, i) =>
              i === last || i === shown ? <circle key={p.label} cx={x(i)} cy={y(p.value)} r={i === shown ? 5.5 : 4.5} fill={LATEST} stroke={SERIES} strokeWidth={2} /> : null,
            )}
            {shown === null && (
              <text x={Math.min(x(last), width - PAD.right)} y={y(points[last].value) + (last > 0 && points[last - 1].value > points[last].value ? 20 : -11)} textAnchor="end" fontSize={12} fontWeight={700} fill={INK}>
                {formatNumber(points[last].value)} {unit}
              </text>
            )}
          </svg>
        )}
        {shown !== null && width > 0 && (
          <Tooltip x={x(shown)} width={width}>
            <span className="block text-sm font-bold tabular-nums">
              {formatNumber(points[shown].value)} {unit}
            </span>
            <span className="block text-[12px] text-white/75">{points[shown].detail ?? points[shown].label}</span>
          </Tooltip>
        )}
      </div>
      <span id={descId} className="sr-only">
        {points.map((p) => `${p.label} : ${formatNumber(p.value)} ${unit}`).join(', ')}
      </span>
      <DataTable points={points} unit={unit} columns={columns} />
    </div>
  );
}

export function ColumnChart({ points, unit, title, columns, height = 150, format = formatNumber }: ChartProps & { format?: (v: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const n = points.length;
  const innerW = Math.max(width - PAD.left - PAD.right, 10);
  const innerH = height - PAD.top - PAD.bottom;
  const hi = Math.max(...points.map((p) => p.value), 1);
  const ticks = niceTicks(0, hi, 2);
  const top = ticks[ticks.length - 1];
  const band = innerW / Math.max(n, 1);
  const thickness = Math.min(24, Math.max(4, band - 2));
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const cx0 = (i: number) => PAD.left + band * i + band / 2;
  const every = labelEvery(n, innerW);
  const last = n - 1;
  const baseline = PAD.top + innerH;

  /** Colonne à sommet arrondi (4 px) et base carrée, posée sur la ligne de base. */
  const column = (i: number, v: number) => {
    const h = Math.max(baseline - y(v), v > 0 ? 2 : 0);
    const r = Math.min(4, h, thickness / 2);
    const left = cx0(i) - thickness / 2;
    const right = left + thickness;
    const topY = baseline - h;
    return `M${left},${baseline} V${topY + r} Q${left},${topY} ${left + r},${topY} H${right - r} Q${right},${topY} ${right},${topY + r} V${baseline} Z`;
  };

  return (
    <div className="flex flex-col gap-1">
      <div ref={ref} className="relative" style={{ height }} onPointerLeave={() => setActive(null)}>
        {width > 0 && n > 0 && (
          <svg width={width} height={height} role="group" aria-label={title}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill={MUTE}>
                  {format(t)}
                </text>
              </g>
            ))}
            {points.map((p, i) => (
              <g key={p.label}>
                <path d={column(i, p.value)} fill={i === points.length - 1 ? LATEST : SERIES} opacity={active === null || active === i ? 1 : 0.45} />
                {/* Zone de survol plus large que la colonne, et accessible au clavier. */}
                <rect
                  x={PAD.left + band * i}
                  y={PAD.top - 6}
                  width={band}
                  height={innerH + 6}
                  fill="transparent"
                  tabIndex={0}
                  role="img"
                  aria-label={`${p.detail ?? p.label} : ${format(p.value)} ${unit}`}
                  className={cx('outline-none', 'focus-visible:stroke-ink')}
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
                {i % every === last % every && (
                  <text x={cx0(i)} y={height - 5} textAnchor="middle" fontSize={12} fill={MUTE}>
                    {p.label}
                  </text>
                )}
              </g>
            ))}
            {active === null && points[last].value > 0 && (
              <text x={cx0(last)} y={y(points[last].value) - 7} textAnchor={last > 0 ? 'end' : 'middle'} dx={last > 0 ? thickness / 2 : 0} fontSize={12} fontWeight={700} fill={INK}>
                {format(points[last].value)} {unit}
              </text>
            )}
          </svg>
        )}
        {active !== null && width > 0 && (
          <Tooltip x={cx0(active)} width={width}>
            <span className="block text-sm font-bold tabular-nums">
              {format(points[active].value)} {unit}
            </span>
            <span className="block text-[12px] text-white/75">{points[active].detail ?? points[active].label}</span>
          </Tooltip>
        )}
      </div>
      <DataTable points={points} unit={unit} columns={columns} />
    </div>
  );
}

/**
 * Une toute petite courbe à côté d'un chiffre : ça monte ou ça descend ? Le chiffre lui-même est écrit juste avant.
 * `range` : bornes fixes (une échelle de 1 à 5) ; sinon la courbe occupe sa hauteur.
 */
export function Sparkline({ points, range, name }: { points: ChartPoint[]; range?: [number, number]; name: string }) {
  const [w, h, pad] = [112, 32, 5];
  const values = points.map((p) => p.value);
  const [low, high] = range ?? [Math.min(...values), Math.max(...values)];
  const step = (w - pad * 2) / Math.max(1, points.length - 1);
  const x = (i: number) => pad + i * step;
  const y = (v: number) => (high === low ? h / 2 : h - pad - ((v - low) / (high - low)) * (h - pad * 2));
  const last = points.length - 1;
  return (
    <svg width={w} height={h} role="img" aria-label={`${name} : ${points.map((p) => `${p.label}, ${formatNumber(p.value)}`).join(' ; ')}`} className="shrink-0">
      <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(values[last])} r={4} fill={LATEST} stroke={SERIES} strokeWidth={1.5} />
      {points.map((p, i) => (
        <rect key={i} x={x(i) - step / 2} y={0} width={step} height={h} fill="transparent">
          <title>{`${p.label} : ${formatNumber(p.value)}`}</title>
        </rect>
      ))}
    </svg>
  );
}
