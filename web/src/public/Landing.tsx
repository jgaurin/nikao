import { ArrowDown, ArrowRight, Check, ChevronsDown, ClipboardList, Crown, Dumbbell, Gauge, Globe, Images, MessageCircle, Repeat, Scale, Timer, WifiOff, Palette } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';
import { BrandLogo } from '../shared/Brand.tsx';
import { Reveal } from '../shared/Reveal.tsx';
import { buttonClass } from '../ui.tsx';

/**
 * Page d'accueil publique. Elle ne promet que ce que l'app fait déjà, en phrases simples.
 * Les captures (web/public/landing) viennent d'une démo aux noms inventés : `DEMO_FICTIONAL=true`.
 * Elle reste visible une fois connecté (bouton « Mon espace ») ; l'app installée va directement à son espace.
 */

const shot = (name: string) => `/landing/${name}.webp`;
/** Les images du haut de page existent aussi en petit, pour les téléphones (scripts/captures-site.mjs). */
const small = (src: string) => src.replace('.webp', '-petit.webp');

function Logo({ name }: { name: string }) {
  return (
    <Link to="/" className="flex min-h-11 items-center" aria-label={`${name}, accueil`}>
      <BrandLogo name={name} />
    </Link>
  );
}

/** Capture dans un cadre de navigateur. */
function Browser({ src, alt, className, eager }: { src: string; alt: string; className?: string; eager?: boolean }) {
  return (
    <figure className={cx('overflow-hidden rounded-2xl border border-line-2 bg-white shadow-[0_30px_70px_-25px_rgb(21_21_21/0.4)]', className)}>
      <div className="flex items-center gap-1.5 border-b border-line bg-soft px-3 py-2.5" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="size-2.5 rounded-full bg-line-2" />
      </div>
      <img src={src} width={1920} height={1200} srcSet={eager ? `${small(src)} 800w, ${src} 1920w` : undefined} sizes="(min-width: 1024px) 620px, 92vw" alt={alt} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" className="block h-auto w-full" />
    </figure>
  );
}

/** Capture dans un cadre de téléphone. */
function Phone({ src, alt, className, eager }: { src: string; alt: string; className?: string; eager?: boolean }) {
  return (
    <figure className={cx('overflow-hidden rounded-[34px] border-[7px] border-ink bg-ink shadow-[0_30px_70px_-20px_rgb(21_21_21/0.5)]', className)}>
      <img src={eager ? small(src) : src} width={780} height={1688} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" className="block h-auto w-full rounded-[27px]" />
    </figure>
  );
}

const kicker = 'text-sm font-bold uppercase tracking-[0.16em] text-brand-dark';
const h2 = 'display text-4xl leading-[0.95] sm:text-4xl';

function Feature({ label, title, text, points, visual, reverse }: { label: string; title: string; text: string; points: string[]; visual: ReactNode; reverse?: boolean }) {
  return (
    <section className={cx('mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-24 sm:py-32 lg:gap-20', reverse ? 'lg:grid-cols-[1.25fr_1fr]' : 'lg:grid-cols-[1fr_1.25fr]')}>
      <Reveal className={cx('flex flex-col gap-5', reverse && 'lg:order-2')}>
        <span className={kicker}>{label}</span>
        <h2 className={h2}>{title}</h2>
        <p className="max-w-md text-lg leading-relaxed text-ink-2">{text}</p>
        <ul className="flex flex-col gap-3 pt-2">
          {points.map((point) => (
            <li key={point} className="flex items-start gap-3 text-lg">
              <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft">
                <Check className="size-4 text-brand-dark" strokeWidth={3} aria-hidden="true" />
              </span>
              {point}
            </li>
          ))}
        </ul>
      </Reveal>
      <Reveal delay={120} className={cx(reverse && 'lg:order-1')}>
        {visual}
      </Reveal>
    </section>
  );
}

/** Ce que le coaching devient avec l'app : des cartes qui défilent toutes seules (pause au survol). */
const HIGHLIGHTS: { icon: typeof Crown; title: string; text: string }[] = [
  { icon: Crown, title: 'Top set et back off', text: 'Chaque série a sa charge, ses répétitions, son tempo' },
  { icon: Timer, title: 'AMRAP, EMOM, fractionné', text: 'Le chrono tourne tout seul pendant la séance' },
  { icon: Gauge, title: 'RPE et RIR', text: 'Ton client note son ressenti à chaque série' },
  { icon: Scale, title: 'Charges calculées', text: 'À partir de son 1RM, en kg ou en livres' },
  { icon: Images, title: 'Vidéo et image', text: 'Chaque exercice montre le bon mouvement' },
  { icon: ChevronsDown, title: 'Séries dégressives', text: 'Enchaînées sans repos, comme tu les écris' },
  { icon: MessageCircle, title: 'Un message par séance', text: 'Tu réponds à ce qu’il a ressenti' },
  { icon: WifiOff, title: 'Sans réseau', text: 'Au sous-sol de la salle, rien ne se perd' },
  { icon: ClipboardList, title: 'Bilans à ton image', text: 'Tes questions, envoyées au bon moment' },
  { icon: Palette, title: 'Ton logo, ta couleur', text: 'L’app de tes clients porte ta marque' },
  { icon: Globe, title: 'Ton site', text: 'Une page à ton nom pour te faire connaître' },
  { icon: Repeat, title: 'Modèles réutilisables', text: 'Un bon programme sert à tous tes clients' },
];

function Carousel() {
  const card = (h: (typeof HIGHLIGHTS)[number], hidden: boolean) => {
    const Icon = h.icon;
    return (
      <li key={`${h.title}${hidden ? '-bis' : ''}`} aria-hidden={hidden || undefined} className="flex w-[270px] shrink-0 flex-col gap-4 rounded-3xl border border-line bg-white p-6 sm:w-[300px]">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-brand text-on-brand">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <strong className="display text-2xl leading-none">{h.title}</strong>
        <span className="text-base leading-snug text-ink-2">{h.text}</span>
      </li>
    );
  };
  return (
    <section aria-label="Ce que tu peux faire" className="overflow-hidden py-20 sm:py-28">
      <Reveal className="mx-auto mb-12 flex w-full max-w-6xl flex-col gap-4 px-5">
        <span className={kicker}>Pensé pour le coaching</span>
        <h2 className={h2}>Tout ce que tu fais déjà, en mieux</h2>
      </Reveal>
      <div className="marquee group relative">
        {/* La liste est doublée pour boucler sans à-coup ; la copie est cachée aux lecteurs d'écran. */}
        <ul className="marquee-track flex w-max gap-5 px-5 group-hover:[animation-play-state:paused]">
          {HIGHLIGHTS.map((h) => card(h, false))}
          {HIGHLIGHTS.map((h) => card(h, true))}
        </ul>
      </div>
    </section>
  );
}

const FAQ: [string, string][] = [
  ['Mes clients doivent-ils installer une app ?', "Non : un lien suffit. Ils choisissent leur mot de passe, et peuvent ajouter l'app à l'écran d'accueil de leur téléphone."],
  ['Et s’il n’y a pas de réseau à la salle ?', 'Les séances marchent sans réseau : chaque série est gardée sur le téléphone, puis envoyée dès que la connexion revient.'],
  ['Je peux reprendre mes programmes existants ?', 'Oui : tu les recopies une fois, puis tu les gardes en modèles pour les réutiliser avec chaque client.'],
  ['Qui voit les données de mes clients ?', 'Toi et ton client, personne d’autre. Chaque client peut télécharger ou supprimer ses données.'],
  ['Combien ça coûte ?', 'Rien pendant le lancement. Si une formule payante arrive pour les coachs, tu seras prévenu à l’avance. Tes clients ne paient jamais.'],
];

export function Landing() {
  const { state, user } = useAuth();
  const name = state.appName;
  const signup = state.signupOpen;
  const primary = user ? { to: '/espace', label: 'Aller à mon espace' } : signup ? { to: '/inscription', label: 'Créer mon espace coach' } : { to: '/connexion', label: 'Se connecter' };

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-5">
          <Logo name={name} />
          <nav aria-label="Navigation" className="flex items-center gap-2">
            {user ? (
              <Link to="/espace" className={buttonClass('primary', 'md', 'whitespace-nowrap')}>
                Mon espace
              </Link>
            ) : (
              <>
                <Link to="/connexion" className={buttonClass('ghost', 'md', 'whitespace-nowrap')}>
                  Se connecter
                </Link>
                {signup && (
                  <Link to="/inscription" className={buttonClass('primary', 'md', 'whitespace-nowrap max-sm:hidden')}>
                    Créer mon espace
                  </Link>
                )}
              </>
            )}
          </nav>
        </div>
      </header>

      <main>
        {/* ───────── Accroche : elle occupe tout le premier écran ───────── */}
        <section className="relative flex min-h-[calc(100svh-4rem)] items-center overflow-hidden">
          <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-40 size-[640px] rounded-full bg-brand/15 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-56 -left-40 size-[520px] rounded-full bg-brand/10 blur-3xl" />
          <div className="relative mx-auto grid w-full max-w-6xl items-center gap-14 px-5 py-14 lg:grid-cols-[1fr_1.05fr] lg:py-20">
            <div className="flex flex-col gap-8">
              <span className="hero-in inline-flex items-center gap-2 self-start rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">
                <Dumbbell className="size-4 text-brand-light" aria-hidden="true" />
                L'app des coachs sportifs
              </span>
              <h1 className="hero-in display text-4xl leading-[1.02] [animation-delay:80ms] sm:text-5xl lg:text-5xl">
                <span className="block whitespace-nowrap">Tes programmes</span>
                <span className="block whitespace-nowrap">Leurs séances</span>
                <span className="mt-2 block w-fit whitespace-nowrap rounded-2xl bg-brand px-3 pb-1 pt-2 text-on-brand sm:px-4">Un seul endroit</span>
              </h1>
              <div className="hero-in flex flex-wrap gap-3 [animation-delay:160ms]">
                <Link to={primary.to} className={buttonClass('primary', 'lg', 'gap-2')}>
                  {primary.label}
                  <ArrowRight className="size-5" aria-hidden="true" />
                </Link>
                <a href="#coach" className={buttonClass('outline', 'lg')}>
                  Voir comment ça marche
                </a>
              </div>
            </div>
            <div className="hero-visual relative pb-8 pr-4 sm:pr-12">
              <Browser src={shot('coach-dashboard')} eager alt="Le tableau de bord du coach : où en est chaque client cette semaine et ce qu'il y a à traiter." />
              <div className="float absolute -bottom-4 right-0 w-[34%] min-w-[130px] max-w-[220px] sm:-bottom-8">
                <Phone src={shot('client-seance')} eager alt="Le mode séance sur téléphone : la série en cours, la charge et les répétitions." />
              </div>
            </div>
          </div>
          <a href="#ce-que-tu-peux-faire" aria-label="Voir la suite" className="absolute bottom-5 left-1/2 hidden -translate-x-1/2 animate-bounce rounded-full p-2 text-mute hover:text-ink lg:block">
            <ArrowDown className="size-6" aria-hidden="true" />
          </a>
        </section>

        <div id="ce-que-tu-peux-faire" className="scroll-mt-16 border-y border-line bg-soft/60">
          <Carousel />
        </div>

        {/* ───────── Côté coach ───────── */}
        <div id="coach" className="scroll-mt-16">
          <Feature
            label="Les programmes"
            title="Écris une séance en quelques minutes"
            text="Une fiche par exercice. Tu remplis, ton client sait exactement quoi faire."
            points={['Chaque série peut avoir sa propre charge', 'Circuits, AMRAP, EMOM et fractionné', 'Tes modèles et tes exercices, avec leurs images', 'Une séance ou un bloc déjà prêt ? Importe-le']}
            visual={<Browser src={shot('coach-programme')} alt="L'éditeur de programme : une fiche par exercice, avec ses séries une par une." />}
          />
          <div className="border-y border-line bg-white">
            <Feature
              reverse
              label="Le suivi"
              title="Savoir où en est ton client"
              text="Chaque séance terminée arrive chez toi, avec ses charges et son ressenti."
              points={['Une alerte quand un client décroche', 'Un message pour réagir à chaque séance', 'Records et progrès calculés tout seuls']}
              visual={<Browser src={shot('coach-suivi')} alt="Le détail d'une séance faite : ce qui était prévu et ce qui a été fait, série par série." />}
            />
          </div>
          <Feature
            label="Les bilans"
            title="Des bilans à ton image"
            text="Tu choisis les questions. Ton client répond depuis son téléphone."
            points={['Trois bilans prêts à l’emploi, que tu modifies', 'Envoyés tout seuls, au moment que tu choisis']}
            visual={<Browser src={shot('coach-formulaire')} alt="L'éditeur de bilan : les questions posées au client." />}
          />
          <div className="border-t border-line bg-white">
            <Feature
              reverse
              label="Ta marque"
              title="Ton logo, ta couleur, ton app"
              text="Tes clients ouvrent ton app, pas la nôtre."
              points={['Ton logo, ton nom et ta couleur partout', 'Trois styles de titres, trois fonds', 'Ton icône sur leur téléphone']}
              visual={<Browser src={shot('coach-marque')} alt="La page Ma marque : logo, couleur et style, avec l'aperçu de l'app du client." />}
            />
          </div>
          <div className="border-t border-line">
            <Feature
              label="Ta page"
              title="Ton site, à ton nom"
              text="Une page publique pour te présenter et te faire contacter."
              points={['Cinq modèles déjà écrits, tout se modifie', 'Offres, avant / après, avis, photos, vidéo', 'À tes couleurs, claire ou sombre']}
              visual={
                <div className="relative pb-8 pr-4 sm:pr-12">
                  <Browser src={shot('page-coach')} alt="La page publique d'un coach : son accroche, son métier et le bouton pour le contacter." />
                  <div className="absolute -bottom-4 right-0 w-[30%] min-w-[110px] max-w-[190px] sm:-bottom-8">
                    <Phone src={shot('page-coach-tel')} alt="La même page sur téléphone." />
                  </div>
                </div>
              }
            />
          </div>
        </div>

        {/* ───────── Côté client ───────── */}
        <section id="client" className="scroll-mt-16 bg-ink text-white">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-16 px-5 py-24 sm:py-32">
            <Reveal className="flex max-w-2xl flex-col gap-4">
              <span className="text-sm font-bold uppercase tracking-[0.16em] text-brand-light">Pour tes clients</span>
              <h2 className={h2}>Leur coach dans la poche</h2>
            </Reveal>
            <div className="grid grid-cols-3 items-end gap-3 sm:gap-10">
              {(
                [
                  ['client-accueil', 'Leur semaine', 'La prochaine séance à faire', "L'accueil du client : sa semaine et la prochaine séance à faire."],
                  ['client-seance', 'La séance guidée', 'Série après série', 'Le mode séance : la série en cours, la charge et les répétitions.'],
                  ['client-progres', 'Leurs progrès', 'Records et 1RM', 'Les progrès du client : records et 1RM estimé.'],
                ] as const
              ).map(([file, label, detail, alt], i) => (
                <Reveal key={file} delay={i * 120} className={cx('flex flex-col items-center gap-5', i === 1 && 'sm:-translate-y-8')}>
                  <Phone src={shot(file)} alt={alt} className="w-full border-ink-2" />
                  <span className="flex flex-col items-center gap-1 text-center">
                    <strong className="text-base sm:text-lg">{label}</strong>
                    <span className="text-sm text-white/70 sm:text-base">{detail}</span>
                  </span>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── Comment ça marche ───────── */}
        <section className="mx-auto w-full max-w-6xl px-5 py-24 sm:py-32">
          <Reveal>
            <h2 className={h2}>Prêt en 10 minutes</h2>
          </Reveal>
          <ol className="mt-12 grid gap-6 md:grid-cols-3">
            {[
              ['Crée ton espace', 'Tes exercices et tes bilans sont déjà prêts.'],
              ['Invite tes clients', 'Tu leur envoies un lien, par SMS ou WhatsApp.'],
              ['Suis leurs séances', 'Tu vois ce qu’ils ont fait, et tu ajustes la suite.'],
            ].map(([title, text], i) => (
              <li key={title}>
                <Reveal delay={i * 100} className="flex h-full flex-col gap-4 rounded-3xl border border-line bg-white p-7">
                  <span className="display flex size-12 items-center justify-center rounded-2xl bg-brand text-xl text-on-brand">{i + 1}</span>
                  <strong className="display text-2xl">{title}</strong>
                  <span className="text-lg text-ink-2">{text}</span>
                </Reveal>
              </li>
            ))}
          </ol>
        </section>

        {/* ───────── Tarif ───────── */}
        <section id="tarif" className="scroll-mt-16 border-y border-line bg-white">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 py-24 sm:py-32 lg:grid-cols-2">
            <Reveal className="flex flex-col gap-4">
              <span className={kicker}>Tarif</span>
              <h2 className={h2}>Gratuit pendant le lancement</h2>
              <p className="max-w-md text-lg text-ink-2">Toutes les fonctionnalités, sans carte bancaire. Tes clients ne paient jamais rien.</p>
            </Reveal>
            <Reveal delay={120} className="flex flex-col gap-6 rounded-3xl bg-ink p-8 text-white sm:p-10">
              <span className="display text-5xl leading-none">0 €</span>
              <ul className="flex flex-col gap-3">
                {['Programmes et modèles illimités', 'Séances sans réseau pour tes clients', 'Suivi, alertes et messages', 'Bilans modifiables', 'Ta page publique à ton nom'].map((t) => (
                  <li key={t} className="flex items-center gap-3 text-lg">
                    <Check className="size-5 shrink-0 text-brand-light" strokeWidth={2.5} aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
              <Link to={primary.to} className={buttonClass('primary', 'lg', 'mt-1')}>
                {primary.label}
              </Link>
            </Reveal>
          </div>
        </section>

        {/* ───────── Questions ───────── */}
        <section className="mx-auto w-full max-w-3xl px-5 py-24 sm:py-32">
          <Reveal>
            <h2 className={h2}>Questions fréquentes</h2>
          </Reveal>
          <div className="mt-10 flex flex-col gap-3">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group rounded-2xl border border-line bg-white px-5 py-4 transition open:border-ink">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-bold [&::-webkit-details-marker]:hidden">
                  {q}
                  <span className="display text-xl text-brand-dark transition group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="pt-3 text-base text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ───────── Appel final ───────── */}
        <section className="bg-brand text-on-brand">
          <Reveal className="mx-auto flex w-full max-w-6xl flex-col items-start gap-8 px-5 py-24 sm:flex-row sm:items-center sm:justify-between">
            <h2 className={cx(h2, 'max-w-2xl')}>Ton prochain programme mérite mieux qu'un PDF</h2>
            <Link to={primary.to} data-bouton-noir className={buttonClass('dark', 'lg', 'shrink-0 gap-2')}>
              {primary.label}
              <ArrowRight className="size-5" aria-hidden="true" />
            </Link>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-line bg-paper">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-12 sm:flex-row sm:items-center sm:justify-between">
          <Logo name={name} />
          <nav aria-label="Liens utiles" className="flex flex-wrap gap-x-6 text-sm font-semibold text-ink-2">
            <Link to={user ? '/espace' : '/connexion'} className="flex min-h-11 items-center hover:text-ink">
              {user ? 'Mon espace' : 'Se connecter'}
            </Link>
            <Link to="/conditions" className="flex min-h-11 items-center hover:text-ink">
              Conditions d'utilisation
            </Link>
            <Link to="/confidentialite" className="flex min-h-11 items-center hover:text-ink">
              Confidentialité
            </Link>
            <Link to="/mentions-legales" className="flex min-h-11 items-center hover:text-ink">
              Mentions légales
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
