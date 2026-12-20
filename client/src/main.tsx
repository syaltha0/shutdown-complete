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

// Neither language file could be loaded (offline before the app was cached): say so instead of leaving a blank page.
// No dictionary is available here, so the message is in both languages.
function cannotStart() {
  const root = document.getElementById('root')!;
  root.innerHTML = '';
  const box = Object.assign(document.createElement('main'), { className: 'boot-failed' });
  box.style.cssText = 'max-width:32rem;margin:20vh auto;padding:0 16px;font:400 15px/1.5 system-ui,sans-serif';
  box.append(
    Object.assign(document.createElement('p'), { textContent: 'The planner could not load. Check the connection and reload.' }),
    Object.assign(document.createElement('p'), { textContent: 'Planlayıcı yüklenemedi. Bağlantını kontrol edip sayfayı yenile.', lang: 'tr' }),
    Object.assign(document.createElement('button'), { type: 'button', textContent: 'Reload · Yenile', onclick: () => location.reload() }),
  );
  root.append(box);
}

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
}, cannotStart);
