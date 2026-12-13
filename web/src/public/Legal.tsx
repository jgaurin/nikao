import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../lib/auth.tsx';

/**
 * Pages légales. Brouillons à faire relire et à compléter : les informations sur l'éditeur
 * ne sont pas inventées, elles sont signalées « À COMPLÉTER ».
 */

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-10">
      <Link to="/" className="self-start text-sm font-semibold text-brand-dark hover:underline">
        ← Retour à l'accueil
      </Link>
      <h1 className="display text-[40px]">{title}</h1>
      {children}
    </main>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="display text-[22px]">{title}</h2>
      <div className="flex flex-col gap-2 text-ink-2">{children}</div>
    </section>
  );
}

const Todo = ({ children }: { children: ReactNode }) => <mark className="rounded bg-warn px-1.5 font-semibold text-ink">[À COMPLÉTER : {children}]</mark>;

export function Conditions() {
  const { state } = useAuth();
  const name = state.appName;
  return (
    <LegalPage title="Conditions d'utilisation">
      <p className="rounded-xl bg-warn-soft p-3.5 text-sm text-warn-dark">Version provisoire, en cours de relecture.</p>
      <Part title="1. L'objet">
        <p>{name} est une application qui permet à des coachs sportifs de créer des programmes d'entraînement, de les transmettre à leurs clients et de suivre leurs séances. Ces conditions s'appliquent aux coachs et à leurs clients.</p>
      </Part>
      <Part title="2. Les comptes">
        <p>Un coach crée lui-même son espace. Un client ne s'inscrit pas seul : il rejoint l'espace de son coach grâce au lien que celui-ci lui envoie.</p>
        <p>Chacun garde son mot de passe pour lui et signale tout usage anormal de son compte.</p>
      </Part>
      <Part title="3. Le rôle du coach">
        <p>Le coach est seul responsable des programmes, des conseils et du suivi qu'il propose à ses clients, ainsi que de sa qualification professionnelle et de ses assurances.</p>
        <p>Il n'utilise les données de ses clients que pour leur suivi sportif, et n'invite que des personnes qui ont accepté d'être suivies par lui.</p>
        <p>S'il met en ligne une page publique, il est responsable de ce qu'il y écrit : informations exactes, avis réels, et accord écrit des personnes dont il montre le prénom, l'avis ou la photo.</p>
      </Part>
      <Part title="4. Pas d'avis médical">
        <p>{name} est un outil d'organisation. Il ne remplace ni un avis médical, ni l'avis d'un professionnel de santé. En cas de douleur, de blessure ou de problème de santé, il faut consulter.</p>
      </Part>
      <Part title="5. Tarif">
        <p>L'application est gratuite pendant la phase de lancement. Si une formule payante est proposée aux coachs, ils en seront informés à l'avance et resteront libres de ne pas y souscrire. Les clients n'ont jamais rien à payer.</p>
      </Part>
      <Part title="6. Les données">
        <p>
          Les données sont utilisées uniquement pour faire fonctionner le service. Le détail est expliqué sur la page{' '}
          <Link to="/confidentialite" className="font-semibold text-brand-dark underline">
            Confidentialité
          </Link>
          . Un client peut télécharger ou supprimer ses données depuis son profil.
        </p>
      </Part>
      <Part title="7. Fin d'utilisation">
        <p>Un client peut supprimer son compte à tout moment depuis son profil. Un coach peut archiver ou supprimer ses clients ; pour supprimer son propre espace, il écrit à l'éditeur.</p>
        <p>Un compte utilisé de façon abusive peut être suspendu, et une page publique trompeuse ou illégale retirée.</p>
      </Part>
      <Part title="8. Contact">
        <p>
          Voir les{' '}
          <Link to="/mentions-legales" className="font-semibold text-brand-dark underline">
            mentions légales
          </Link>
          .
        </p>
      </Part>
    </LegalPage>
  );
}

export function LegalNotice() {
  const { state } = useAuth();
  return (
    <LegalPage title="Mentions légales">
      <Part title="Éditeur du site">
        <p>
          {state.appName} est édité par <Todo>nom ou raison sociale</Todo>, <Todo>statut et numéro SIRET</Todo>, <Todo>adresse</Todo>.
        </p>
        <p>
          Directeur de la publication : <Todo>nom</Todo>. Contact : <Todo>adresse e-mail</Todo>.
        </p>
      </Part>
      <Part title="Hébergement">
        <p>
          Le site est hébergé par <Todo>nom de l'hébergeur, adresse et téléphone</Todo>.
        </p>
      </Part>
      <Part title="Données personnelles">
        <p>
          Voir la page{' '}
          <Link to="/confidentialite" className="font-semibold text-brand-dark underline">
            Confidentialité
          </Link>
          .
        </p>
      </Part>
    </LegalPage>
  );
}
