import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router';
import type { Role } from '../../shared/api.ts';
import { Access, Login, Privacy, Setup, Signup } from './auth/pages.tsx';
import { ExerciseSheetProvider } from './client/ExerciseSheet.tsx';
import { ClientLayout, Home } from './client/Home.tsx';
import { PlanningPage, ProgramPage } from './client/Program.tsx';
import { FormFill, MyLog, Profile, ProgressPage } from './client/Pages.tsx';
import { Learn, LessonPage, OneRmTool } from './client/Learn.tsx';
import { SessionRedirect } from './client/WorkoutPreview.tsx';
import { WorkoutRun } from './client/WorkoutRun.tsx';
import { ClientOverview, ClientPage } from './coach/ClientPage.tsx';
import { ClientFormAnswers, ClientForms, ClientLog, ClientLogs, ClientProgress } from './coach/ClientTabs.tsx';
import { Dashboard } from './coach/Dashboard.tsx';
import { FormEditor, Forms } from './coach/Forms.tsx';
import { BrandPage } from './coach/BrandPage.tsx';
import { CoachLayout } from './coach/Layout.tsx';
import { SitePage } from './coach/SiteEditor.tsx';
import { CoachLearn } from './coach/Learn.tsx';
import { CoachSettings, Exercises, Templates } from './coach/Library.tsx';
import { ProgramEditor } from './coach/ProgramEditor.tsx';
import { useAuth } from './lib/auth.tsx';
import { Landing } from './public/Landing.tsx';
import { Conditions, LegalNotice } from './public/Legal.tsx';
import { SiteRoute } from './public/SitePage.tsx';

const homeOf = (role: Role): string => (role === 'coach' ? '/coach' : '/accueil');

/** Page réservée à un rôle : sinon, direction la connexion ou l'espace de la personne. */
function Protected({ role, children }: { role: Role; children: ReactNode }) {
  const { state, user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to={state.needsSetup ? '/installation' : '/connexion'} replace state={{ from: location.pathname }} />;
  if (user.role !== role) return <Navigate to={homeOf(user.role)} replace />;
  return <>{children}</>;
}

/** L'app ouverte depuis l'écran d'accueil du téléphone (et non une page web). */
const isInstalledApp = (): boolean =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/**
 * La racine du site : la page d'accueil publique, pour tout le monde (connecté ou non : un bouton « Mon espace »
 * y mène à son espace). Depuis l'app installée sur le téléphone, on va directement à son espace (ou à la connexion).
 */
function RootGate() {
  const { state, user } = useAuth();
  if (isInstalledApp()) return <Navigate to={user ? homeOf(user.role) : state.needsSetup ? '/installation' : '/connexion'} replace />;
  return <Landing />;
}

/** L'espace du client (accueil, séances, progrès…) : réservé aux clients connectés. */
function ClientGate() {
  const { state, user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to={state.needsSetup ? '/installation' : '/connexion'} replace state={{ from: location.pathname }} />;
  if (user.role === 'coach') return <Navigate to="/coach" replace />;
  return (
    <ExerciseSheetProvider>
      <ClientLayout />
    </ExerciseSheetProvider>
  );
}

/** « Mon espace » : l'espace de la personne connectée, sinon la connexion. */
function SpaceRedirect() {
  const { user } = useAuth();
  return <Navigate to={user ? homeOf(user.role) : '/connexion'} replace />;
}

/** Une nouvelle version de l'app est prête : on propose de recharger, sans jamais interrompre une séance. */
function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const hadController = sw.controller !== null;
    const onChange = () => hadController && setReady(true);
    sw.addEventListener('controllerchange', onChange);
    return () => sw.removeEventListener('controllerchange', onChange);
  }, []);
  if (!ready) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-3 bg-ink px-4 py-2 text-sm font-semibold text-white">
      Une nouvelle version de l'app est prête.
      <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-brand px-3 py-1.5 font-bold text-on-brand">
        Recharger
      </button>
    </div>
  );
}

/** Chaque nouvelle page s'ouvre en haut (sauf retour arrière, où le navigateur restaure la position). */
function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (type !== 'POP') window.scrollTo(0, 0);
  }, [pathname, type]);
  return null;
}

export function App() {
  const { state, user } = useAuth();
  const guest = (page: ReactNode) => (user ? <Navigate to={homeOf(user.role)} replace /> : page);

  return (
    <>
      <UpdateBanner />
      <ScrollToTop />
      <Routes>
        <Route path="/connexion" element={guest(state.needsSetup ? <Navigate to="/installation" replace /> : <Login />)} />
        <Route path="/installation" element={guest(state.needsSetup ? <Setup /> : <Navigate to="/connexion" replace />)} />
        <Route path="/invitation/:token" element={<Access />} />
        <Route path="/nouveau-mot-de-passe/:token" element={<Access />} />
        <Route path="/inscription" element={guest(state.signupOpen ? <Signup /> : <Navigate to="/connexion" replace />)} />
        <Route path="/confidentialite" element={<Privacy />} />
        <Route path="/conditions" element={<Conditions />} />
        <Route path="/c/:slug" element={<SiteRoute />} />
        <Route path="/mentions-legales" element={<LegalNotice />} />

        <Route
          path="/coach"
          element={
            <Protected role="coach">
              <CoachLayout />
            </Protected>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="clients/:clientId" element={<ClientPage />}>
            <Route index element={<ClientOverview />} />
            <Route path="seances" element={<ClientLogs />} />
            <Route path="seances/:logId" element={<ClientLog />} />
            <Route path="progres" element={<ClientProgress />} />
            <Route path="formulaires" element={<ClientForms />} />
            <Route path="formulaires/:assignmentId" element={<ClientFormAnswers />} />
          </Route>
          <Route path="programmes/:programId" element={<ProgramEditor />} />
          <Route path="modeles" element={<Templates />} />
          <Route path="formulaires" element={<Forms />} />
          <Route path="formulaires/:formId" element={<FormEditor />} />
          <Route path="exercices" element={<Exercises />} />
          <Route path="apprendre" element={<CoachLearn />} />
          <Route path="marque" element={<BrandPage />} />
          <Route path="page" element={<SitePage />} />
          <Route path="reglages" element={<CoachSettings />} />
        </Route>

        {/* Le mode séance occupe tout l'écran, sans la barre de navigation. */}
        <Route
          path="/seance/:workoutId/go"
          element={
            <Protected role="client">
              <ExerciseSheetProvider>
                <WorkoutRun />
              </ExerciseSheetProvider>
            </Protected>
          }
        />
        <Route path="/" element={<RootGate />} />
        <Route path="/espace" element={<SpaceRedirect />} />
        <Route element={<ClientGate />}>
          <Route path="accueil" element={<Home />} />
          <Route path="programme" element={<ProgramPage />} />
          <Route path="planning" element={<PlanningPage />} />
          <Route path="seance/:workoutId" element={<SessionRedirect />} />
          <Route path="historique" element={<Navigate to="/progres?onglet=seances" replace />} />
          <Route path="historique/:logId" element={<MyLog />} />
          <Route path="progres" element={<ProgressPage />} />
          <Route path="formulaires/:assignmentId" element={<FormFill />} />
          <Route path="apprendre" element={<Learn />} />
          <Route path="apprendre/calcul-1rm" element={<OneRmTool />} />
          <Route path="apprendre/:lessonId" element={<LessonPage />} />
          <Route path="infos" element={<Navigate to="/apprendre" replace />} />
          <Route path="profil" element={<Profile />} />
        </Route>

        <Route path="*" element={<Navigate to={user ? homeOf(user.role) : '/'} replace />} />
      </Routes>
    </>
  );
}
