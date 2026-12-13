import { Apple, ArrowRight, AtSign, BadgeCheck, CalendarDays, Check, Dumbbell, Flame, Heart, House, Link2, Mail, MapPin, Medal, MessageCircle, Phone, Play, Quote, ShieldCheck, Smartphone, Target, Timer, TrendingUp, Users } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { CTA_KINDS, contactUrl, isFilled, mainContact, siteImageUrl, siteVars, type CtaKind, type PublicSite, type SectionKind, type SectionOf, type SiteContent, type SiteIcon } from '../../../shared/site.ts';
import { parseYouTube } from '../../../shared/youtube.ts';
import { cx } from '../lib/format.ts';
import { Reveal } from './Reveal.tsx';

/**
 * La page publique d'un coach. Le même composant sert au visiteur et à l'aperçu du coach : les tailles suivent donc la
 * largeur de la page elle-même (@container), pas celle de l'écran. `still` : l'aperçu, sans animation.
 */

type Icon = ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean | 'true' }>;

export const SITE_ICON: Record<SiteIcon, Icon> = {
  dumbbell: Dumbbell,
  target: Target,
  heart: Heart,
  flame: Flame,
  calendar: CalendarDays,
  phone: Smartphone,
  message: MessageCircle,
  chart: TrendingUp,
  timer: Timer,
  apple: Apple,
  home: House,
  users: Users,
  medal: Medal,
  shield: ShieldCheck,
};

export const CTA_ICON: Record<CtaKind, Icon> = { whatsapp: MessageCircle, telephone: Phone, email: Mail, instagram: AtSign, lien: Link2 };
export const CTA_LABELS: Record<CtaKind, string> = { whatsapp: 'WhatsApp', telephone: 'Téléphone', email: 'E-mail', instagram: 'Instagram', lien: 'Lien' };

const wrap = 'mx-auto w-full max-w-6xl px-5 @3xl:px-8';
const h2 = 'display text-balance text-[38px] leading-[0.98] [overflow-wrap:anywhere] @3xl:text-[54px]';
const primary = 'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-brand px-6 text-[16px] font-bold text-on-brand transition hover:brightness-95';
const secondary = 'inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-line-2 bg-card px-6 text-[16px] font-bold text-ink transition hover:bg-soft';

/** Un « ? » ou un « ! » ne se retrouve jamais seul à la ligne. */
const tidy = (text: string) => text.replace(/ ([?!:;»€])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

const external = (url: string) => (url.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {});

/** Un message déjà commencé, quand le moyen de contact le permet. */
function withMessage(main: { kind: CtaKind; url: string }, offer: string): string {
  const text = `Bonjour, je suis intéressé par « ${offer} ».`;
  if (main.kind === 'whatsapp') return `${main.url}?text=${encodeURIComponent(text)}`;
  if (main.kind === 'email') return `${main.url}?subject=${encodeURIComponent(offer)}&body=${encodeURIComponent(text)}`;
  return main.url;
}

export function Site({ site, home, still }: { site: PublicSite; home: string; still?: boolean }) {
  const { brand, content } = site;
  const name = brand.name || `${site.firstName} ${site.lastName}`.trim();
  const main = mainContact(content);
  const sections = content.sections.filter((s) => s.on && isFilled(s));
  const menu = sections.filter((s) => ['offres', 'resultats', 'avis', 'faq'].includes(s.kind));
  const label = content.cta.label || 'Me contacter';
  const dark = content.mood === 'sombre';
  const Block = still ? Plain : Reveal;
  // Le bouton de contact du bas prend le relais quand celui de l'accueil n'est plus à l'écran.
  const top = useRef<HTMLDivElement>(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (still || !top.current) return;
    const observer = new IntersectionObserver(([e]) => setPast(!e.isIntersecting));
    observer.observe(top.current);
    return () => observer.disconnect();
  }, [still]);

  const logo = brand.logoUrl ? (
    // Un logo clair sur fond clair (ou l'inverse) reçoit sa pastille.
    <span className={cx('inline-flex items-center', brand.logoLight && !dark && 'rounded-lg bg-black px-2.5 py-1.5', !brand.logoLight && dark && 'rounded-lg bg-white px-2.5 py-1.5')}>
      <img src={brand.logoUrl} alt={name} className="max-h-9 w-auto max-w-[150px] object-contain object-left" />
    </span>
  ) : (
    <span className="display text-[22px] leading-none [overflow-wrap:anywhere]">{name}</span>
  );

  return (
    <div data-site data-titres={brand.titles} style={siteVars(brand, content.mood) as CSSProperties} className="bg-paper text-ink">
      <div className="@container">
        <header className="border-b border-line">
          <div className={cx(wrap, 'flex min-h-[68px] items-center justify-between gap-4 py-2')}>
            <div className="min-w-0">{logo}</div>
            <nav aria-label="Navigation" className="flex shrink-0 items-center gap-1">
              {menu.map((s) => (
                <a key={s.kind} href={`#${s.kind}`} className="hidden min-h-11 items-center px-3 text-[15px] font-semibold text-ink-2 hover:text-ink @4xl:flex">
                  {{ offres: 'Offres', resultats: 'Résultats', avis: 'Avis', faq: 'Questions' }[s.kind as 'offres']}
                </a>
              ))}
              <a href={`${home}/connexion`} className="flex min-h-11 items-center rounded-xl px-3 text-[14px] font-semibold text-ink-2 hover:bg-soft">
                Espace client
              </a>
            </nav>
          </div>
        </header>

        <main>
          <div ref={top}>
            <Hero site={site} name={name} label={label} main={main} offers={sections.some((s) => s.kind === 'offres')} />
          </div>
          {(content.contact.city || content.contact.card) && (
            <div className="border-y border-line bg-card">
              <ul className={cx(wrap, 'flex flex-wrap gap-x-8 gap-y-2 py-4 text-[15px] font-semibold text-ink-2')}>
                {content.contact.city && (
                  <li className="flex items-center gap-2">
                    <MapPin className="size-5 shrink-0 text-brand-dark" aria-hidden="true" />
                    {content.contact.city}
                  </li>
                )}
                {content.contact.card && (
                  <li className="flex items-center gap-2">
                    <BadgeCheck className="size-5 shrink-0 text-brand-dark" aria-hidden="true" />
                    Éducateur sportif, carte pro {content.contact.card}
                  </li>
                )}
              </ul>
            </div>
          )}
          {sections.map((s, i) => (
            <section key={s.kind} id={s.kind} data-section={s.kind} className={cx('scroll-mt-4', s.kind === 'contact' ? 'bg-brand text-on-brand' : i % 2 === 1 && 'border-y border-line bg-card')}>
              <div className={cx(wrap, 'flex flex-col gap-10 py-16 @3xl:gap-14 @3xl:py-24')}>
                {s.kind !== 'apropos' && s.kind !== 'contact' && s.title && (
                  <Block>
                    <h2 className={h2}>{tidy(s.title)}</h2>
                  </Block>
                )}
                <Block>
                  {s.kind === 'atouts' && <Strengths s={s} raised={i % 2 === 1} />}
                  {s.kind === 'apropos' && <About s={s} name={name} />}
                  {s.kind === 'methode' && <Steps s={s} />}
                  {s.kind === 'offres' && <Offers s={s} main={main} raised={i % 2 === 1} />}
                  {s.kind === 'resultats' && <Results s={s} raised={i % 2 === 1} />}
                  {s.kind === 'avis' && <Reviews s={s} raised={i % 2 === 1} />}
                  {s.kind === 'galerie' && <Gallery s={s} name={name} />}
                  {s.kind === 'video' && <SiteVideo url={s.url} />}
                  {s.kind === 'faq' && <Questions s={s} raised={i % 2 === 1} />}
                  {s.kind === 'contact' && <Contact s={s} content={content} />}
                </Block>
              </div>
            </section>
          ))}
        </main>

        <footer className={cx('border-t border-line', main && !still && 'max-sm:pb-20')}>
          <div className={cx(wrap, 'flex flex-col gap-3 py-8 text-[14px] text-mute @3xl:flex-row @3xl:items-center @3xl:justify-between')}>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{content.contact.legal || name}</p>
            <a href={home} className="flex min-h-11 items-center font-semibold hover:text-ink">
              Fait avec Niikao
            </a>
          </div>
        </footer>
      </div>
      {/* Téléphone : le contact reste sous le pouce. */}
      {!still && main && past && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper px-4 pt-2.5 pb-safe sm:hidden">
          <a href={main.url} {...external(main.url)} className={cx(primary, 'w-full')}>
            {label}
          </a>
        </div>
      )}
    </div>
  );
}

const Plain = ({ children, className }: { children: ReactNode; className?: string; delay?: number }) => <div className={className}>{children}</div>;

function Photo({ id, alt, className }: { id: string; alt: string; className?: string }) {
  return <img src={siteImageUrl(id)} alt={alt} decoding="async" className={cx('bg-soft object-cover', className)} />;
}

/* ───────── L'accroche : trois mises en page, belles aussi sans photo ───────── */

function Hero({ site, name, label, main, offers }: { site: PublicSite; name: string; label: string; main: { kind: CtaKind; url: string } | null; offers: boolean }) {
  const { layout, hero } = site.content;
  const full = layout === 'plein';
  const centre = layout === 'centre';
  const onPhoto = full && !!hero.image;
  const onBrand = full && !hero.image;
  const Picto = SITE_ICON[hero.icon];
  const MainIcon = main ? CTA_ICON[main.kind] : null;

  const words = (
    <div className={cx('flex flex-col gap-6', centre && 'items-center text-center', full && 'max-w-3xl')}>
      {hero.kicker && (
        <span className={cx('text-[14px] font-bold uppercase tracking-[0.14em]', onPhoto ? 'text-white' : onBrand ? 'text-on-brand' : 'text-brand-dark')}>{hero.kicker}</span>
      )}
      <h1 className={cx('display text-balance leading-[0.95] [overflow-wrap:anywhere]', full || centre ? 'text-[50px] @3xl:text-[84px] @5xl:text-[104px]' : 'text-[50px] @3xl:text-[66px] @5xl:text-[84px]')}>{tidy(hero.title || name)}</h1>
      {hero.text && <p className={cx('max-w-xl text-[18px] leading-relaxed @3xl:text-[21px]', onPhoto ? 'text-white' : onBrand ? 'text-on-brand' : 'text-ink-2')}>{hero.text}</p>}
      {(main || offers) && (
        <div className={cx('flex flex-wrap gap-3 pt-1', centre && 'justify-center')}>
          {main && MainIcon && (
            <a href={main.url} {...external(main.url)} className={cx(primary, onBrand && '!bg-on-brand !text-brand')}>
              <MainIcon className="size-5" aria-hidden="true" />
              {label}
            </a>
          )}
          {offers && (
            <a href="#offres" className={cx(secondary, (onPhoto || onBrand) && '!border-current !bg-transparent !text-inherit')}>
              Voir les offres
            </a>
          )}
        </div>
      )}
    </div>
  );

  if (full)
    return (
      <section data-section="hero" data-sur-photo={onPhoto || undefined} className={cx('relative isolate flex min-h-[560px] items-end overflow-hidden @3xl:min-h-[680px]', onPhoto ? 'text-white' : 'bg-brand text-on-brand')}>
        {onPhoto ? (
          <>
            <Photo id={hero.image} alt={name} className="absolute inset-0 -z-20 size-full" />
            <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-black/85 via-black/60 to-black/45" />
          </>
        ) : (
          <Picto aria-hidden="true" strokeWidth={1.2} className="absolute -right-16 -top-16 -z-10 size-[420px] opacity-15 @3xl:-right-10 @3xl:size-[720px]" />
        )}
        <div className={cx(wrap, 'py-16 @3xl:py-24')}>{words}</div>
      </section>
    );

  if (centre)
    return (
      <section data-section="hero" className={cx(wrap, 'flex flex-col items-center gap-12 py-16 @3xl:py-24')}>
        {words}
        {hero.image && <Photo id={hero.image} alt={name} className="aspect-[4/3] w-full rounded-[28px] @3xl:aspect-[16/8]" />}
      </section>
    );

  return (
    <section data-section="hero" className={cx(wrap, 'grid items-center gap-10 py-12 @3xl:grid-cols-[1.1fr_1fr] @3xl:gap-14 @3xl:py-20')}>
      {words}
      {hero.image ? (
        <Photo id={hero.image} alt={name} className="aspect-[4/5] max-h-[640px] w-full rounded-[28px]" />
      ) : (
        <div aria-hidden="true" className="relative flex aspect-[5/4] w-full items-center justify-center overflow-hidden rounded-[28px] bg-brand text-on-brand @3xl:aspect-[4/5] @3xl:max-h-[600px]">
          <Picto strokeWidth={1.4} className="size-[56%]" />
        </div>
      )}
    </section>
  );
}

/* ───────── Les sections ───────── */

const card = (raised: boolean) => cx('rounded-3xl border border-line', raised ? 'bg-paper' : 'bg-card');

function Strengths({ s, raised }: { s: SectionOf<'atouts'>; raised: boolean }) {
  return (
    <ul className="grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
      {s.items
        .filter((i) => i.title || i.text)
        .map((item, i) => {
          const Icon = SITE_ICON[item.icon];
          return (
            <li key={i} className={cx(card(raised), 'flex flex-col gap-4 p-6')}>
              <span className="flex size-12 items-center justify-center rounded-2xl bg-brand text-on-brand">
                <Icon className="size-6" aria-hidden="true" />
              </span>
              <strong className="display text-[27px] leading-none">{item.title}</strong>
              <span className="text-[17px] leading-snug text-ink-2">{item.text}</span>
            </li>
          );
        })}
    </ul>
  );
}

const Points = ({ points, inherit }: { points: string[]; inherit?: boolean }) => (
  <ul className="flex flex-col gap-3">
    {points.filter(Boolean).map((p, i) => (
      <li key={i} className="flex items-start gap-3 text-[17px] leading-snug">
        <Check className={cx('mt-0.5 size-5 shrink-0', !inherit && 'text-brand-dark')} strokeWidth={3} aria-hidden="true" />
        {p}
      </li>
    ))}
  </ul>
);

function About({ s, name }: { s: SectionOf<'apropos'>; name: string }) {
  return (
    <div className={cx('grid items-center gap-10 @3xl:gap-16', s.image && '@3xl:grid-cols-[1fr_1.2fr]')}>
      {s.image && <Photo id={s.image} alt={name} className="aspect-[4/5] max-h-[600px] w-full rounded-[28px]" />}
      <div className="flex max-w-2xl flex-col gap-6">
        {s.title && <h2 className={h2}>{tidy(s.title)}</h2>}
        {s.text && <p className="whitespace-pre-line text-[18px] leading-relaxed text-ink-2">{s.text}</p>}
        {s.points.some(Boolean) && <Points points={s.points} />}
      </div>
    </div>
  );
}

function Steps({ s }: { s: SectionOf<'methode'> }) {
  return (
    <ol className="grid gap-8 @3xl:grid-cols-3 @3xl:gap-10">
      {s.items
        .filter((i) => i.title || i.text)
        .map((item, i) => (
          <li key={i} className="flex gap-5 @3xl:flex-col @3xl:gap-4">
            <span className="display flex size-12 shrink-0 items-center justify-center rounded-full bg-brand text-[24px] text-on-brand">{i + 1}</span>
            <span className="flex flex-col gap-2">
              <strong className="display text-[27px] leading-none">{item.title}</strong>
              <span className="text-[17px] leading-snug text-ink-2">{item.text}</span>
            </span>
          </li>
        ))}
    </ol>
  );
}

function Offers({ s, main, raised }: { s: SectionOf<'offres'>; main: { kind: CtaKind; url: string } | null; raised: boolean }) {
  return (
    <ul className="grid items-stretch gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
      {s.items
        .filter((o) => o.name)
        .map((o, i) => {
          const url = main ? withMessage(main, o.name) : '';
          return (
            <li key={i} className={cx('flex flex-col gap-6 p-6 @3xl:p-7', o.star ? 'rounded-3xl bg-brand text-on-brand' : card(raised))}>
              <span className="flex flex-col gap-3">
                <strong className="display text-[28px] leading-none">{o.name}</strong>
                {(o.price || o.per) && (
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    {o.price && <span className="display text-[46px] leading-none">{o.price}</span>}
                    {o.per && <span className={cx('text-[16px] font-semibold', !o.star && 'text-mute')}>{o.per}</span>}
                  </span>
                )}
              </span>
              <Points points={o.points} inherit={o.star} />
              {url && (
                <a href={url} {...external(url)} aria-label={`Choisir : ${o.name}`} className={cx(o.star ? cx(primary, '!bg-on-brand !text-brand') : secondary, 'mt-auto')}>
                  Choisir
                  <ArrowRight className="size-5" aria-hidden="true" />
                </a>
              )}
            </li>
          );
        })}
    </ul>
  );
}

function Results({ s, raised }: { s: SectionOf<'resultats'>; raised: boolean }) {
  return (
    <ul className="grid gap-5 @3xl:grid-cols-2">
      {s.items
        .filter((r) => r.before || r.after || r.text)
        .map((r, i) => (
          <li key={i} className={cx(card(raised), 'flex flex-col gap-4 p-4')}>
            {(r.before || r.after) && (
              <div className={cx('grid gap-2', r.before && r.after && 'grid-cols-2')}>
                {([['Avant', r.before], ['Après', r.after]] as const).map(([when, id]) =>
                  id ? (
                    <figure key={when} className="relative overflow-hidden rounded-2xl">
                      <Photo id={id} alt={`${when}${r.name ? ` : ${r.name}` : ''}`} className={cx('w-full', r.before && r.after ? 'aspect-[3/4]' : 'aspect-[3/2] object-[50%_25%]')} />
                      <figcaption className={cx('absolute bottom-2 left-2 rounded-lg px-2.5 py-1 text-[13px] font-bold', when === 'Après' ? 'bg-brand text-on-brand' : 'bg-white text-black')}>{when}</figcaption>
                    </figure>
                  ) : null,
                )}
              </div>
            )}
            {(r.name || r.text) && (
              <p className="px-1 pb-1 text-[17px] leading-snug text-ink-2">
                {r.name && <strong className="text-ink">{r.name}</strong>}
                {r.name && r.text && ' · '}
                {r.text}
              </p>
            )}
          </li>
        ))}
    </ul>
  );
}

function Reviews({ s, raised }: { s: SectionOf<'avis'>; raised: boolean }) {
  return (
    <ul className="gap-4 space-y-4 @2xl:columns-2 @4xl:columns-3">
      {s.items
        .filter((r) => r.text)
        .map((r, i) => (
          <li key={i} className={cx(card(raised), 'flex break-inside-avoid flex-col gap-4 p-6')}>
            <Quote className="size-7 fill-current text-brand-dark" aria-hidden="true" />
            <p className="whitespace-pre-line text-[17px] leading-relaxed">{r.text}</p>
            {r.name && <strong className="text-[15px]">{r.name}</strong>}
          </li>
        ))}
    </ul>
  );
}

function Gallery({ s, name }: { s: SectionOf<'galerie'>; name: string }) {
  return (
    // Chaque photo garde son format : rien n'est coupé.
    <ul className={cx('gap-3 space-y-3', s.images.length > 1 && 'columns-2', s.images.length > 2 && '@3xl:columns-3')}>
      {s.images.map((id, i) => (
        <li key={id} className="break-inside-avoid">
          <Photo id={id} alt={`${name}, photo ${i + 1}`} className="max-h-[760px] w-full rounded-2xl" />
        </li>
      ))}
    </ul>
  );
}

function SiteVideo({ url }: { url: string }) {
  const [play, setPlay] = useState(false);
  const yt = parseYouTube(url);
  if (!yt)
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className={primary}>
        <Play className="size-5 fill-current" aria-hidden="true" />
        Voir la vidéo
      </a>
    );
  return (
    <div className={cx('relative overflow-hidden rounded-[28px] bg-black', yt.vertical ? 'mx-auto aspect-[9/16] w-full max-w-[360px]' : 'aspect-video w-full')}>
      {play ? (
        <iframe title="Vidéo" src={`https://www.youtube-nocookie.com/embed/${yt.id}?autoplay=1&rel=0${yt.start ? `&start=${yt.start}` : ''}`} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="size-full border-0" />
      ) : (
        // Rien n'est chargé chez YouTube avant le clic, à part l'image.
        <button type="button" onClick={() => setPlay(true)} aria-label="Lancer la vidéo" className="group size-full">
          <img src={`https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`} alt="" loading="lazy" className="size-full object-cover opacity-80" />
          <span className="absolute left-1/2 top-1/2 flex size-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-on-brand transition group-hover:scale-105">
            <Play className="size-8 translate-x-0.5 fill-current" aria-hidden="true" />
          </span>
        </button>
      )}
    </div>
  );
}

function Questions({ s, raised }: { s: SectionOf<'faq'>; raised: boolean }) {
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      {s.items
        .filter((i) => i.q && i.a)
        .map((item, i) => (
          <details key={i} className={cx(card(raised), 'group !rounded-2xl px-5 py-2')}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-bold [&::-webkit-details-marker]:hidden">
              {item.q}
              <span className="display text-2xl text-brand-dark transition group-open:rotate-45" aria-hidden="true">
                +
              </span>
            </summary>
            <p className="whitespace-pre-line pb-3 pt-1 text-[16px] leading-relaxed text-ink-2">{item.a}</p>
          </details>
        ))}
    </div>
  );
}

function Contact({ s, content }: { s: SectionOf<'contact'>; content: SiteContent }) {
  const main = mainContact(content);
  const ways = CTA_KINDS.map((kind) => ({ kind, url: contactUrl(kind, content.contact) })).filter((w) => w.url);
  const ordered = main ? [main, ...ways.filter((w) => w.kind !== main.kind)] : [];
  return (
    <div className="flex flex-col gap-8">
      <div className="flex max-w-2xl flex-col gap-4">
        {s.title && <h2 className={cx(h2, '@3xl:!text-[72px]')}>{tidy(s.title)}</h2>}
        {s.text && <p className="whitespace-pre-line text-[19px] leading-relaxed">{s.text}</p>}
      </div>
      <div className="flex flex-wrap gap-3">
        {ordered.map((w, i) => {
          const Icon = CTA_ICON[w.kind];
          return (
            <a key={w.kind} href={w.url} {...external(w.url)} className={cx('inline-flex min-h-[52px] items-center gap-2 rounded-xl px-5 text-[16px] font-bold', i === 0 ? 'bg-on-brand text-brand' : 'border border-current')}>
              <Icon className="size-5" aria-hidden="true" />
              {w.kind === 'lien' ? 'Prendre rendez-vous' : CTA_LABELS[w.kind]}
            </a>
          );
        })}
      </div>
    </div>
  );
}

export const sectionSelector = (kind: SectionKind | 'hero'): string => `[data-section="${kind}"]`;
