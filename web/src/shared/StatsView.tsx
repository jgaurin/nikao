import { useMemo, useState, type ReactNode } from 'react';
import type { ClientStats } from '../../../shared/api.ts';
import { formatDayMonth } from '../../../shared/dates.ts';
import { formatKg, formatLoad, formatNumber, toUnit } from '../../../shared/parse.ts';
import { cx, formatDate, formatVolume } from '../lib/format.ts';
import { Card, EmptyState, Label, Select } from '../ui.tsx';
import { ColumnChart, LineChart } from './charts.tsx';

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <Label>{label}</Label>
      <span className="display text-[30px]">{value}</span>
      {detail && <span className="text-[13px] text-mute">{detail}</span>}
    </Card>
  );
}

/** Progression d'un client : la même vue pour lui et pour son coach. */
export function StatsView({ stats, you, weightSlot }: { stats: ClientStats; you: boolean; weightSlot?: ReactNode }) {
  const unit = stats.unit ?? 'kg';
  const tracked = useMemo(() => stats.exercises.filter((e) => e.series.length > 0), [stats.exercises]);
  const [selected, setSelected] = useState('');
  const exercise = tracked.find((e) => e.key === selected) ?? tracked[0];
  const hasSessions = stats.totals.sessions > 0;

  if (!hasSessions && !stats.weights.length && !weightSlot) {
    return (
      <EmptyState title="Pas encore de séance">
        {you ? 'Tes courbes apparaîtront ici dès ta première séance terminée : 1RM estimé, records, volume, assiduité.' : 'Les courbes apparaîtront ici dès sa première séance terminée.'}
      </EmptyState>
    );
  }

  const gain = exercise && exercise.series.length > 1 ? exercise.series[exercise.series.length - 1].e1rm - exercise.series[0].e1rm : null;
  const adherence = stats.adherence && stats.adherence.planned > 0 ? stats.adherence : null;

  return (
    <div className="flex flex-col gap-4">
      {hasSessions && (
        <div className={cx('grid grid-cols-2 gap-3', !you && 'lg:grid-cols-4')}>
          <Stat label="Séances faites" value={String(stats.totals.sessions)} detail="depuis le début" />
          <Stat label="Assiduité" value={adherence ? `${adherence.done} / ${adherence.planned}` : '—'} detail={adherence ? 'séances du programme en cours' : 'pas de programme en cours'} />
          {/* Le client garde l'essentiel ; le coach a aussi le ressenti et le volume. */}
          {!you && <Stat label="Ressenti moyen" value={stats.avgRpe !== null ? `RPE ${formatNumber(stats.avgRpe)}` : '—'} detail="sur les 4 dernières semaines" />}
          {!you && <Stat label="Volume soulevé" value={formatVolume(stats.totals.volumeKg)} detail="au total" />}
        </div>
      )}

      {exercise && (
        <Card className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <Label>{you ? 'Ton max estimé' : '1RM estimé'}</Label>
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="display text-[40px]">{formatLoad(exercise.series[exercise.series.length - 1].e1rm, unit)}</span>
                {gain !== null && gain !== 0 && (
                  <span className="rounded-md bg-soft px-2 py-0.5 text-[13px] font-bold text-ink">
                    {gain > 0 ? '+' : '−'}
                    {formatLoad(Math.abs(gain), unit)} depuis le début
                  </span>
                )}
              </div>
            </div>
            {tracked.length > 1 && (
              <Select aria-label="Choisir l'exercice" value={exercise.key} onChange={(e) => setSelected(e.target.value)} className="w-auto max-w-full">
                {tracked.map((e) => (
                  <option key={e.key} value={e.key}>
                    {e.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <LineChart
            title={`1RM estimé, ${exercise.name}, par semaine`}
            unit={unit}
            columns={['Semaine du', '1RM estimé']}
            points={exercise.series.map((p) => ({ label: formatDayMonth(p.week), value: toUnit(p.e1rm, unit), detail: `Semaine du ${formatDayMonth(p.week)}` }))}
          />
          <p className="text-[13px] text-mute">
            {you ? 'La charge que tu pourrais soulever une fois, estimée avec ta meilleure série de chaque semaine.' : `${exercise.name} · meilleure série de chaque semaine, avec la formule du coach : poids ÷ (1,0278 − 0,0278 × répétitions).`}
          </p>
        </Card>
      )}

      {tracked.length > 0 && (
        <Card className="flex flex-col gap-2 p-4 sm:p-5">
          <Label>{you ? 'Tes records' : 'Ses records'}</Label>
          <ul className="flex flex-col divide-y divide-line">
            {tracked
              .filter((e) => e.best)
              .slice(0, 8)
              .map((e) => (
                <li key={e.key} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-words font-semibold">{e.name}</span>
                  <span className="shrink-0 tabular-nums text-ink-2">
                    {formatLoad(e.best!.loadKg, unit)} × {e.best!.reps}
                    <span className="text-mute"> · {formatDayMonth(e.best!.on)}</span>
                  </span>
                </li>
              ))}
          </ul>
        </Card>
      )}

      {hasSessions && (
        <Card className="flex flex-col gap-3 p-4 sm:p-5">
          <Label>Volume soulevé par semaine</Label>
          <ColumnChart
            title="Volume soulevé par semaine, en tonnes"
            unit="t"
            columns={['Semaine du', 'Volume']}
            points={stats.weeks.map((w) => ({ label: formatDayMonth(w.week), value: Math.round(w.volumeKg / 100) / 10, detail: `Semaine du ${formatDayMonth(w.week)} · ${w.sessions} séance${w.sessions > 1 ? 's' : ''}` }))}
          />
          <p className="text-[13px] text-mute">{you ? 'Le poids total que tu as soulevé chaque semaine.' : 'Séries × répétitions × charge, toutes séances confondues, sur les 12 dernières semaines.'}</p>
        </Card>
      )}

      {(stats.weights.length > 0 || weightSlot) && (
        <Card className="flex flex-col gap-3 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <Label>Poids de corps</Label>
            {stats.weights.length > 0 && <span className="display text-2xl">{formatKg(stats.weights[stats.weights.length - 1].kg)}</span>}
          </div>
          {stats.weights.length > 1 && (
            <LineChart title="Poids de corps" unit="kg" columns={['Date', 'Poids']} height={150} points={stats.weights.map((w) => ({ label: formatDayMonth(w.on), value: w.kg, detail: `Le ${formatDate(w.on)}` }))} />
          )}
          {stats.weights.length === 1 && <p className="text-[13px] text-mute">Une seule pesée pour l'instant, le {formatDate(stats.weights[0].on)} : la courbe apparaîtra à la suivante.</p>}
          {weightSlot}
        </Card>
      )}
    </div>
  );
}
