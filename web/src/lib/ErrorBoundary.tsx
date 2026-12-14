import { RotateCcw } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { Button } from '../ui.tsx';

/** Un écran qui casse (ou un morceau de l'app introuvable hors réseau) ne laisse jamais une page blanche. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
        <h1 className="display text-3xl">{navigator.onLine ? 'Un problème est survenu' : 'Pas de réseau'}</h1>
        <p className="max-w-sm text-mute">Ce que tu as enregistré est gardé.</p>
        <Button variant="primary" size="lg" onClick={() => window.location.reload()}>
          <RotateCcw className="size-5" aria-hidden="true" />
          Recharger
        </Button>
      </main>
    );
  }
}
