import { ArrowRight, Check, Dumbbell } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth.tsx';
import { cx } from '../lib/format.ts';
import { buttonClass } from '../ui.tsx';

/**
 * Page d'accueil publique. Elle ne promet que ce que l'app fait déjà.
 * Les captures (web/public/landing) viennent d'une démo aux noms inventés : `DEMO_FICTIONAL=true`.
 */

const shot = (name: string) => `/landing/${name}.webp`;

function Logo({ name }: { name: string }) {
  return (
    <Link to="/" className="flex items-center gap-2.5" aria-label={`${name}, accueil`}>
      <span className="flex size-9 items-center justify-center rounded-[10px] bg-brand text-ink">
        <Dumbbell className="size-5" aria-hidden="true" />
      </span>
      <span className="display whitespace-nowrap text-[22px]">{name}</span>
    </Link>
  );
}

/** Capture dans un cadre de navigateur. */
function Browser({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return (
    <figure className={cx('overflow-hidden rounded-2xl border border-line-2 bg-white shadow-[0_24px_60px_-20px_rgb(21_21_21/0.35)]', className)}>
      <div className="flex items-center gap-1.5 border-b border-line bg-soft px-3 py-2.5" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="size-2.5 rounded-full bg-line-2" />
        <span className="size-2.5 rounded-full bg-line-2" />
      </div>
      <img src={src} alt={alt} loading="lazy" decoding="async" className="block w-full" />
    </figure>
  );
}

/** Capture dans un cadre de téléphone. */
function Phone({ src, alt, className, eager }: { src: string; alt: string; className?: string; eager?: boolean }) {
  return (
    <figure className={cx('overflow-hidden rounded-[34px] border-[7px] border-ink bg-ink shadow-[0_24px_60px_-18px_rgb(21_21_21/0.45)]', className)}>
      <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" className="block w-full rounded-[27px]" />
    </figure>
  );
}

function Feature({ kicker, title, text, points, visual, reverse }: { kicker: string; title: string; text: string; points: string[]; visual: ReactNode; reverse?: boolean }) {
  return (
    <section className={cx('mx-auto grid w-full max-w-6xl items-center gap-10 px-5 py-20 sm:py-24 lg:gap-16', reverse ? 'lg:grid-cols-[1.3fr_1fr]' : 'lg:grid-cols-[1fr_1.3fr]')}>
      <div className={cx('flex flex-col gap-4', reverse && 'lg:order-2')}>
        <span className="text-[13px] font-bold uppercase tracking-[0.14em] text-brand-dark">{kicker}</span>
        <h2 className="display text-[40px] leading-[0.95] sm:text-[52px]">{title}</h2>
        <p className="max-w-md text-[18px] text-ink-2">{text}</p>
        <ul className="flex flex-col gap-2.5 pt-2">
          {points.map((point) => (
            <li key={point} className="flex items-start gap-2.5 text-[16px]">
              <Check className="mt-0.5 size-5 shrink-0 text-brand-dark" strokeWidth={2.5} aria-hidden="true" />
              {point}
            </li>
          ))}
        </ul>
      </div>
      <div className={cx(reverse && 'lg:order-1')}>{visual}</div>
    </section>
  );
}

const FAQ: [string, string][] = [
  ['Mes clients doivent-ils installer une app ?', "Non : un lien suffit. Ils choisissent leur mot de passe, et peuvent ajouter l'app à l'écran d'accueil de leur téléphone."],
  ['Et s’il n’y a pas de réseau à la salle ?', 'Les séances marchent sans réseau : chaque série est gardée sur le téléphone, puis envoyée dès que la connexion revient.'],
  ['Je peux reprendre mes programmes existants ?', 'Oui : tu les recopies une fois, puis tu les gardes en modèles pour les réutiliser avec chaque client.'],
  ['Qui voit les données de mes clients ?', 'Toi et ton client, personne d’autre. Chaque client peut télécharger ou supprimer ses données.'],
  ['Combien ça coûte ?', 'Rien pendant le lancement. Si une formule payante arrive pour les coachs, tu seras prévenu à l’avance. Tes clients ne paient jamais.'],
];

export function Landing() {
  const { state } = useAuth();
  const name = state.appName;
  const signup = state.signupOpen;
  const primary = signup ? { to: '/inscription', label: 'Créer mon espace coach' } : { to: '/connexion', label: 'Se connecter' };

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-5">
          <Logo name={name} />
          <nav aria-label="Navigation" className="flex items-center gap-2">
            <Link to="/connexion" className={buttonClass('ghost', 'md', 'whitespace-nowrap')}>
              Se connecter
            </Link>
            {signup && (
              <Link to="/inscription" className={buttonClass('dark', 'md', 'whitespace-nowrap max-sm:hidden')}>
                Créer mon espace
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main>
        {/* ───────── Accroche ───────── */}
        <section className="relative overflow-hidden">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-5 pb-16 pt-12 sm:pt-16 lg:grid-cols-[1.05fr_1fr] lg:pb-24">
            <div className="flex flex-col gap-6">
              <span className="inline-flex items-center gap-2 self-start rounded-full bg-ink px-3.5 py-1.5 text-[13px] font-semibold text-white">
                <span className="size-2 rounded-full bg-brand" aria-hidden="true" />
                L'app des coachs sportifs
              </span>
              <h1 className="display text-[54px] leading-[0.92] sm:text-[76px]">
                Tes programmes.
                <br />
                Leurs séances.
                <br />
                <span className="text-brand-dark">Un seul endroit.</span>
              </h1>
              <p className="max-w-lg text-[19px] text-ink-2">Crée tes programmes, envoie-les en un clic et suis chaque séance. Tes clients ont tout sur leur téléphone, même sans réseau à la salle.</p>
              <div className="flex flex-wrap gap-3">
                <Link to={primary.to} className={buttonClass('primary', 'lg', 'gap-2')}>
                  {primary.label}
                  <ArrowRight className="size-5" aria-hidden="true" />
                </Link>
                <a href="#coach" className={buttonClass('outline', 'lg')}>
                  Voir comment ça marche
                </a>
              </div>
              <p className="text-sm text-mute">{signup ? 'Gratuit pendant le lancement, sans carte bancaire. ' : ''}Tu es client ? Ton coach t’envoie ton lien.</p>
            </div>
            <div className="relative pb-6 pr-2 sm:pr-10">
              <Browser src={shot('coach-dashboard')} alt="Le tableau de bord du coach : où en est chaque client cette semaine et ce qu'il y a à traiter." />
              <Phone src={shot('client-seance')} alt="Le mode séance sur téléphone : charge, répétitions, ressenti et minuteur de récupération." eager className="absolute -bottom-2 right-0 w-[34%] min-w-[130px] max-w-[210px] sm:-bottom-6" />
            </div>
          </div>
        </section>

        {/* ───────── En bref ───────── */}
        <section aria-label="En bref" className="border-y border-line bg-white">
          <ul className="mx-auto grid w-full max-w-6xl grid-cols-2 gap-x-6 gap-y-6 px-5 py-9 md:grid-cols-4">
            {[
              ['Des séances claires', 'Une fiche par exercice'],
              ['Chaque série notée', 'Charge, répétitions, ressenti'],
              ['Marche sans réseau', 'Rien ne se perd à la salle'],
              ['Rien à installer', 'Un lien suffit à tes clients'],
            ].map(([title, text]) => (
              <li key={title} className="flex flex-col gap-1">
                <strong className="display text-[22px]">{title}</strong>
                <span className="text-[15px] text-mute">{text}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* ───────── Côté coach ───────── */}
        <div id="coach" className="scroll-mt-16">
          <Feature
            kicker="Les programmes"
            title="Des séances claires, en quelques minutes"
            text="Chaque exercice a sa fiche : séries, répétitions, charge, tempo, récup. Ton client sait exactement quoi faire."
            points={['Bisets, séries dégressives et consignes', 'Une séance déjà prête ? Importe-la en un clic', 'Tes modèles, réutilisables pour chaque client', 'Ta bibliothèque d’exercices, avec tes vidéos YouTube']}
            visual={<Browser src={shot('coach-programme')} alt="L'éditeur de programme : une fiche par exercice avec ses séries, répétitions, charge, tempo et récup." />}
          />
          <div className="border-y border-line bg-white">
            <Feature
              reverse
              kicker="Le suivi"
              title="Vois qui progresse, et qui décroche"
              text="Chaque séance faite arrive dans ton tableau de bord : ce qui était prévu, ce qui a été fait, et le ressenti de ton client."
              points={['Les alertes utiles : client inactif, séance trop dure, semaine à envoyer', 'Une conversation par séance', 'Records, 1RM estimé et volume calculés tout seuls']}
              visual={<Browser src={shot('coach-suivi')} alt="Le détail d'une séance faite : prévu, réalisé et ressenti pour chaque exercice." />}
            />
          </div>
          <Feature
            kicker="Les bilans"
            title="Des formulaires sur mesure"
            text="Bilan initial, bilan de la semaine, bilan de fin de programme : tout se modifie, et chaque client ne voit que les questions qui le concernent."
            points={['Des questions qui dépendent des réponses précédentes', 'Envoi automatique à chaque nouveau client, ou chaque semaine']}
            visual={<Browser src={shot('coach-formulaire')} alt="L'éditeur de formulaire, avec une question posée seulement pour un objectif précis." />}
          />
        </div>

        {/* ───────── Côté client ───────── */}
        <section id="client" className="scroll-mt-16 bg-ink text-white">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-16 sm:py-24">
            <div className="flex max-w-2xl flex-col gap-4">
              <span className="text-[13px] font-bold uppercase tracking-[0.14em] text-brand">Pour tes clients</span>
              <h2 className="display text-[40px] leading-[0.95] sm:text-[56px]">Leur coach dans la poche</h2>
              <p className="text-[18px] text-white/80">Ils ouvrent leur séance, suivent tes consignes exercice par exercice et notent chaque série en deux gestes. Même sans réseau à la salle.</p>
            </div>
            <div className="grid grid-cols-3 items-end gap-3 sm:gap-8">
              {(
                [
                  ['client-accueil', 'Leur semaine', 'La prochaine séance à faire', "L'accueil du client : sa semaine et la prochaine séance à faire."],
                  ['client-seance', 'La séance guidée', 'Charges pré-remplies, minuteur de récup', 'Le mode séance : charges pré-remplies, ressenti et minuteur de récupération.'],
                  ['client-progres', 'Leurs progrès', 'Records, 1RM et volume', 'Les progrès du client : records et volume.'],
                ] as const
              ).map(([file, label, detail, alt], i) => (
                <div key={file} className={cx('flex flex-col items-center gap-4', i === 1 && '-translate-y-6')}>
                  <Phone src={shot(file)} alt={alt} className="w-full border-ink-2" />
                  <span className="flex flex-col items-center gap-0.5 text-center">
                    <strong className="text-[15px] sm:text-[17px]">{label}</strong>
                    <span className="text-[13px] text-white/70 sm:text-[15px]">{detail}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ───────── Comment ça marche ───────── */}
        <section className="mx-auto w-full max-w-6xl px-5 py-16 sm:py-24">
          <h2 className="display text-[40px] sm:text-[52px]">Prêt en 10 minutes</h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {[
              ['Crée ton espace', 'Ta bibliothèque d’exercices et trois bilans sont déjà prêts.'],
              ['Invite tes clients', 'Un lien par SMS ou WhatsApp : ils choisissent leur mot de passe.'],
              ['Envoie et suis', 'Envoie la semaine, regarde les séances arriver, ajuste la suivante.'],
            ].map(([title, text], i) => (
              <li key={title} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-6">
                <span className="display flex size-11 items-center justify-center rounded-xl bg-brand text-2xl text-ink">{i + 1}</span>
                <strong className="display text-[26px]">{title}</strong>
                <span className="text-ink-2">{text}</span>
              </li>
            ))}
          </ol>
        </section>

        {/* ───────── Tarif ───────── */}
        <section id="tarif" className="scroll-mt-16 border-y border-line bg-white">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-5 py-20 lg:grid-cols-2">
            <div className="flex flex-col gap-3">
              <span className="text-[13px] font-bold uppercase tracking-[0.14em] text-brand-dark">Tarif</span>
              <h2 className="display text-[40px] leading-[0.95] sm:text-[52px]">Gratuit pendant le lancement</h2>
              <p className="max-w-md text-[18px] text-ink-2">Toutes les fonctionnalités, sans carte bancaire. Tes clients, eux, ne paient jamais rien.</p>
            </div>
            <div className="flex flex-col gap-5 rounded-3xl bg-ink p-7 text-white sm:p-9">
              <span className="display text-[64px] leading-none">0 €</span>
              <ul className="flex flex-col gap-2.5">
                {['Programmes et modèles illimités', 'Séances sans réseau pour tes clients', 'Suivi, alertes et messages', 'Bilans modifiables'].map((t) => (
                  <li key={t} className="flex items-center gap-2.5">
                    <Check className="size-5 shrink-0 text-brand" strokeWidth={2.5} aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
              <Link to={primary.to} className={buttonClass('primary', 'lg', 'mt-1')}>
                {primary.label}
              </Link>
            </div>
          </div>
        </section>

        {/* ───────── Questions ───────── */}
        <section className="mx-auto w-full max-w-3xl px-5 py-16 sm:py-24">
          <h2 className="display text-[40px] sm:text-[52px]">Questions fréquentes</h2>
          <div className="mt-8 flex flex-col gap-3">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group rounded-2xl border border-line bg-white px-5 py-4 open:border-ink">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold [&::-webkit-details-marker]:hidden">
                  {q}
                  <span className="display text-2xl text-brand-dark transition group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="pt-3 text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ───────── Appel final ───────── */}
        <section className="bg-brand">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-5 py-16 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="display max-w-2xl text-[40px] leading-[0.95] text-ink sm:text-[56px]">Ton prochain programme mérite mieux qu'un PDF.</h2>
            <Link to={primary.to} className={buttonClass('dark', 'lg', 'shrink-0 gap-2')}>
              {primary.label}
              <ArrowRight className="size-5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-paper">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between">
          <Logo name={name} />
          <nav aria-label="Liens utiles" className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-ink-2">
            <Link to="/connexion" className="hover:text-ink">
              Se connecter
            </Link>
            <Link to="/conditions" className="hover:text-ink">
              Conditions d'utilisation
            </Link>
            <Link to="/confidentialite" className="hover:text-ink">
              Confidentialité
            </Link>
            <Link to="/mentions-legales" className="hover:text-ink">
              Mentions légales
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
