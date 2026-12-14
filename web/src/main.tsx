import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { homeQuery } from './client/data.ts';
import { ApiFailure } from './lib/api.ts';
import { AuthProvider } from './lib/auth.tsx';
import { onSynced } from './lib/logStore.ts';
import './styles.css';
import { Vitrine } from './lib/parts.ts';
import { joined, ownAddress } from './lib/vitrine.ts';
import { BrandProvider } from './shared/Brand.tsx';
import { FeedbackProvider } from './ui.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      // Même sans réseau, on tente la requête : le cache hors-ligne de l'app peut y répondre.
      networkMode: 'offlineFirst',
      retry: (count, error) => !(error instanceof ApiFailure && error.status >= 400 && error.status < 500) && count < 2,
    },
    mutations: { networkMode: 'offlineFirst' },
  },
});

// Une séance vient d'être envoyée au serveur : l'accueil, l'historique et les progrès se mettent à jour.
onSynced(() => void queryClient.invalidateQueries({ queryKey: ['me'] }));

// Un client qui ouvre l'app : ses séances sont demandées en même temps que son compte, pas après.
if (!ownAddress && /^\/(accueil|programme|seance)/.test(window.location.pathname)) void queryClient.prefetchQuery(homeQuery);

const app = (
  <QueryClientProvider client={queryClient}>
    <BrowserRouter>
      <FeedbackProvider>
        <AuthProvider>
          <BrandProvider>
            <App />
          </BrandProvider>
        </AuthProvider>
      </FeedbackProvider>
    </BrowserRouter>
  </QueryClientProvider>
);

// L'adresse d'un coach (prenom-nom.niikao.fr) ne montre que sa page : ni compte, ni hors-ligne.
createRoot(document.getElementById('root') as HTMLElement).render(<StrictMode>{ownAddress && joined ? <Suspense><Vitrine site={joined.site} home={joined.home} /></Suspense> : app}</StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD && !ownAddress) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}
