import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initLang, warmLanguages } from './lib/i18n';
import './styles/index.css';
import './lib/theme';
import './lib/pwa';
import { installTooltips } from './lib/tooltips';

installTooltips();

// development only: the Agentation toolbar sends notes on the page to a coding agent (left out of the build)
const Agentation = import.meta.env.DEV ? lazy(() => import('agentation').then((m) => ({ default: m.Agentation }))) : null;

void initLang().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
      {Agentation && <Suspense fallback={null}><Agentation endpoint="http://localhost:4747" /></Suspense>}
    </StrictMode>,
  );

  if (import.meta.env.PROD && navigator.serviceWorker) {
    const worker = navigator.serviceWorker;
    const warm = () => {
      if (!worker.controller) return;
      worker.removeEventListener('controllerchange', warm);
      // Wait until after startup, just as fetchAhead does for lazy screens.
      window.setTimeout(() => { void warmLanguages().catch(() => {}); }, 2500);
    };
    worker.addEventListener('controllerchange', warm);
    warm();
  }
});
