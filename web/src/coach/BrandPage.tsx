import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, GraduationCap, House, ImagePlus, Minus, Play, Plus, RotateCcw, Timer, Trash2, TrendingUp, Dumbbell } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BACKGROUNDS, COLOR_PRESETS, DEFAULT_BRAND, DEFAULT_COLOR, TITLE_STYLES, brandVars, tones, type Background, type Brand, type TitleStyle } from '../../../shared/brand.ts';
import { api, errorMessage } from '../lib/api.ts';
import { useUser } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';
import { prepareLogo, type PreparedLogo } from '../lib/logo.ts';
import { CoachMark, brandScope } from '../shared/Brand.tsx';
import { Button, Card, ErrorNote, Field, Input, PageTitle, Spinner, useFeedback } from '../ui.tsx';

/**
 * « Ma marque » : le coach met l'app de ses clients à ses couleurs. Tout se règle sur cet écran, avec un téléphone qui
 * montre le résultat en direct ; rien n'est visible par les clients avant « Enregistrer ».
 */
const brandQuery = { queryKey: ['coach', 'brand'], queryFn: () => api<Brand>('/coach/brand') } as const;

const TITLE_LABELS: Record<TitleStyle, string> = { sport: 'Sport', moderne: 'Moderne', elegant: 'Élégant' };
const BACKGROUND_LABELS: Record<Background, string> = { creme: 'Crème', blanc: 'Blanc', gris: 'Gris' };

type LogoChange = PreparedLogo | 'remove' | null;

export function BrandPage() {
  const query = useQuery(brandQuery);
  return (
    <>
      <PageTitle title="Ma marque" />
      {query.isPending ? <Spinner /> : query.isError ? <ErrorNote error={query.error} retry={() => query.refetch()} /> : <Editor saved={query.data} />}
    </>
  );
}

const Label = ({ children }: { children: string }) => <h2 className="text-[15px] font-bold">{children}</h2>;

function Editor({ saved }: { saved: Brand }) {
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const file = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(saved);
  const [logo, setLogo] = useState<LogoChange>(null);
  const [reading, setReading] = useState(false);
  const [screen, setScreen] = useState<'accueil' | 'seance'>('accueil');

  const color = draft.color ?? DEFAULT_COLOR;
  const shown: Brand = { ...draft, ...(logo === 'remove' ? { logoUrl: null } : logo ? { logoUrl: `data:image/png;base64,${logo.logo}`, logoLight: logo.light } : {}) };
  const dirty = logo !== null || (['name', 'color', 'titles', 'background'] as const).some((k) => draft[k] !== saved[k]);
  const custom = draft.color !== null || draft.titles !== 'sport' || draft.background !== 'creme' || draft.name !== '' || shown.logoUrl !== null;

  const save = useMutation({
    mutationFn: async () => {
      let next = await api<Brand>('/coach/brand', { method: 'PUT', body: { name: draft.name, color: draft.color, titles: draft.titles, background: draft.background } });
      if (logo === 'remove') next = await api<Brand>('/coach/brand/logo', { method: 'DELETE' });
      else if (logo) next = await api<Brand>('/coach/brand/logo', { method: 'PUT', body: { logo: logo.logo, icon: logo.icon, light: logo.light } });
      return next;
    },
    onSuccess: (next) => {
      qc.setQueryData(brandQuery.queryKey, next);
      setDraft(next);
      setLogo(null);
      toast('Enregistré : tes clients voient ta marque.');
    },
  });

  // Quitter la page avec des changements pas enregistrés : le navigateur demande confirmation.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setReading(true);
    try {
      const prepared = await prepareLogo(f);
      setLogo(prepared);
      // Le premier logo donne sa couleur à l'app ; si le coach en avait déjà choisi une, on la garde.
      if (draft.color === null && prepared.colors[0]) setDraft((d) => ({ ...d, color: prepared.colors[0] }));
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setReading(false);
    }
  };

  const presets = [...(logo && logo !== 'remove' ? logo.colors : []), ...COLOR_PRESETS.filter((c) => !(logo && logo !== 'remove' && logo.colors.includes(c)))].slice(0, 12);
  const option = (on: boolean) => cx('flex min-h-14 items-center justify-center rounded-xl bg-white px-3 transition', on ? 'ring-2 ring-ink' : 'ring-1 ring-line-2 hover:ring-ink-2');

  return (
    <div className="grid items-start gap-6 pb-24 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-0">
      <Card className="flex flex-col gap-7 p-4 sm:p-6">
        <section className="flex flex-col gap-3">
          <Label>Logo</Label>
          <input ref={file} type="file" accept="image/*" aria-label="Choisir un logo" className="hidden" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => (e.preventDefault(), void pick(e.dataTransfer.files[0]))}
            className={cx('flex min-h-32 flex-wrap items-center justify-center gap-4 rounded-2xl border border-dashed border-line-2 p-4', shown.logoLight && shown.logoUrl ? 'bg-ink' : 'bg-paper')}
          >
            {shown.logoUrl ? (
              <img src={shown.logoUrl} alt="Ton logo" className="max-h-24 max-w-full object-contain" />
            ) : (
              <Button busy={reading} onClick={() => file.current?.click()}>
                <ImagePlus className="size-4" aria-hidden="true" />
                Ajouter mon logo
              </Button>
            )}
          </div>
          {shown.logoUrl && (
            <div className="flex flex-wrap gap-2">
              <Button busy={reading} onClick={() => file.current?.click()}>
                <ImagePlus className="size-4" aria-hidden="true" />
                Changer
              </Button>
              <Button onClick={() => setLogo(saved.logoUrl ? 'remove' : null)} aria-label="Retirer le logo" title="Retirer le logo">
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </section>

        <Field label="Nom de l'app">
          <Input value={draft.name} maxLength={40} placeholder="Ex. Martins Coaching" onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="sm:max-w-sm" />
        </Field>

        <section className="flex flex-col gap-3">
          <Label>Couleur</Label>
          <div role="group" aria-label="Couleur" data-couleurs className="flex flex-wrap gap-2.5">
            {presets.map((c) => (
              <button key={c} type="button" aria-pressed={color === c} aria-label={`Couleur ${c}`} onClick={() => setDraft({ ...draft, color: c === DEFAULT_COLOR ? null : c })} style={{ background: c, color: tones(c).on }} className={cx('flex size-11 items-center justify-center rounded-full', color === c && 'ring-2 ring-ink ring-offset-2')}>
                {color === c && <Check className="size-5" strokeWidth={3} aria-hidden="true" />}
              </button>
            ))}
            <label title="Une autre couleur" className={cx('relative flex size-11 cursor-pointer items-center justify-center rounded-full bg-[conic-gradient(red,yellow,lime,aqua,blue,magenta,red)]', !presets.includes(color) && 'ring-2 ring-ink ring-offset-2')}>
              <span className="sr-only">Une autre couleur</span>
              <span className="flex size-7 items-center justify-center rounded-full bg-white">
                <Plus className="size-4" aria-hidden="true" />
              </span>
              <input type="color" value={color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" />
            </label>
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <Label>Titres</Label>
          <div role="group" aria-label="Style des titres" className="grid grid-cols-3 gap-2">
            {TITLE_STYLES.map((t) => (
              <button key={t} type="button" aria-pressed={draft.titles === t} data-titres={t} onClick={() => setDraft({ ...draft, titles: t })} className={option(draft.titles === t)}>
                <span className="display text-[22px]">{TITLE_LABELS[t]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3">
          <Label>Fond</Label>
          <div role="group" aria-label="Fond" data-couleurs className="grid grid-cols-3 gap-2">
            {BACKGROUNDS.map((b) => (
              <button key={b} type="button" aria-pressed={draft.background === b} onClick={() => setDraft({ ...draft, background: b })} style={brandVars({ color: null, background: b })} className={cx(option(draft.background === b), '!bg-paper text-[15px] font-semibold')}>
                {BACKGROUND_LABELS[b]}
              </button>
            ))}
          </div>
        </section>
        {save.isError && <ErrorNote error={save.error} />}
      </Card>

      <aside aria-label="Aperçu" className="z-10 flex flex-col items-center gap-3 max-lg:sticky max-lg:top-0 max-lg:order-first max-lg:-mx-4 max-lg:border-b max-lg:border-line max-lg:bg-soft max-lg:pt-3 lg:sticky lg:top-6">
        <div role="group" aria-label="Écran de l'aperçu" className="flex rounded-full bg-soft p-1 max-lg:hidden">
          {(['accueil', 'seance'] as const).map((s) => (
            <button key={s} type="button" aria-pressed={screen === s} onClick={() => setScreen(s)} className={cx('min-h-11 rounded-full px-4 text-[14px] font-bold lg:min-h-9', screen === s ? 'bg-white shadow-sm' : 'text-mute')}>
              {s === 'accueil' ? 'Accueil' : 'Séance'}
            </button>
          ))}
        </div>
        <PhonePreview brand={shown} screen={screen} />
      </aside>

      <div className="fixed inset-x-0 bottom-[68px] z-20 flex items-center justify-end gap-2 border-t border-line bg-white px-4 py-2.5 lg:static lg:border-0 lg:bg-transparent lg:p-0">
        {custom && (
          <Button
            onClick={() => {
              setDraft({ ...DEFAULT_BRAND });
              setLogo(saved.logoUrl ? 'remove' : null);
            }}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Style d'origine
          </Button>
        )}
        <Button variant="primary" busy={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
          Enregistrer
        </Button>
      </div>
    </div>
  );
}

/** Un petit téléphone qui montre l'app du client avec la marque en cours de réglage. */
function PhonePreview({ brand, screen }: { brand: Brand; screen: 'accueil' | 'seance' }) {
  const coach = useUser();
  const scope = brandScope(brand);
  return (
    <div aria-hidden="true" data-apercu className="w-[300px] select-none rounded-[40px] bg-ink p-2.5 shadow-xl max-lg:h-[232px] max-lg:overflow-hidden max-lg:rounded-b-none max-lg:pb-0 max-lg:shadow-none max-lg:[zoom:.86]">
      <div {...scope} className="relative flex h-[580px] flex-col overflow-hidden rounded-[31px] bg-paper text-ink">
        {screen === 'accueil' ? (
          <>
            <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-6">
              <div className="flex min-w-0 flex-col gap-1.5">
                <CoachMark brand={brand} />
                <span className="display text-[26px]">Salut Léa</span>
              </div>
              <span className="flex size-9 shrink-0 items-center justify-center self-start rounded-full bg-ink text-xs font-bold text-white">LM</span>
            </div>
            <div className="flex flex-1 flex-col gap-3 px-3.5">
              <div className="flex flex-col gap-2.5 rounded-[20px] bg-brand p-3.5 text-on-brand">
                <span className="text-[12px] font-bold">Aujourd'hui</span>
                <span className="display text-[34px]">Séance 3</span>
                <span className="flex items-center gap-3 text-[12px] font-semibold">
                  <span className="flex items-center gap-1">
                    <Timer className="size-3.5" />1 h
                  </span>
                  <span className="flex items-center gap-1">
                    <Dumbbell className="size-3.5" />6 exercices
                  </span>
                </span>
                <span className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-white text-[14px] font-extrabold text-ink">
                  <Play className="size-4 fill-current" />
                  Lancer la séance
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  ['2/3', 'séances'],
                  ['6,2 t', 'soulevées'],
                  ['5', 'semaines'],
                ].map(([v, l]) => (
                  <span key={l} className="flex flex-col rounded-2xl border border-line bg-white p-2.5">
                    <span className="display text-[22px]">{v}</span>
                    <span className="text-[11px] font-semibold text-mute">{l}</span>
                  </span>
                ))}
              </div>
              <div className="flex items-center justify-between px-1">
                <span className="display text-[20px]">Tes records</span>
                <span className="text-[12px] font-bold text-brand-dark">Tous</span>
              </div>
              <div className="flex items-center justify-between rounded-2xl bg-ink p-3 text-white">
                <span className="text-[13px] font-semibold">Squat</span>
                <span className="display text-[22px]">120 kg</span>
              </div>
            </div>
            <div className="grid grid-cols-4 border-t border-line bg-white pb-3 pt-2">
              {[House, CalendarDays, TrendingUp, GraduationCap].map((Icon, i) => (
                <span key={i} className="flex justify-center">
                  <span className={cx('flex h-6 w-11 items-center justify-center rounded-full', i === 0 ? 'bg-brand text-on-brand' : 'text-mute')}>
                    <Icon className="size-[18px]" />
                  </span>
                </span>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between bg-ink px-4 pb-3 pt-6 text-white">
              <span className="display text-[22px]">Séance 3</span>
              <span className="display text-[18px] text-brand-light">24:10</span>
            </div>
            <div className="flex flex-1 flex-col gap-3 p-3.5">
              <span className="display text-[28px]">Développé couché</span>
              <div className="flex flex-col gap-3 rounded-2xl border-2 border-ink bg-white p-3.5">
                <span className="flex items-center gap-2 text-[14px] font-bold">
                  <span className="flex size-7 items-center justify-center rounded-full bg-brand text-[12px] font-extrabold text-on-brand">3</span>
                  Série 3 sur 4
                </span>
                <span className="rounded-lg bg-brand-soft px-2.5 py-1.5 text-[12px] font-semibold text-brand-dark">Top set : ta série la plus lourde</span>
                <div className="grid grid-cols-2 gap-2">
                  {['80', '5'].map((v) => (
                    <span key={v} className="flex h-11 items-center justify-between rounded-xl bg-soft px-2">
                      <Minus className="size-4" />
                      <span className="display text-[22px]">{v}</span>
                      <Plus className="size-4" />
                    </span>
                  ))}
                </div>
                <span className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand text-[14px] font-extrabold text-on-brand">
                  <Check className="size-4" strokeWidth={3} />
                  Valider la série 3
                </span>
              </div>
              <span className="mt-auto text-center text-[12px] text-mute">Programme de {coach.firstName}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
