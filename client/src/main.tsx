import { Component, StrictMode, lazy, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { initLang, warmLanguages } from './lib/i18n';
import './styles/index.css';
import './lib/theme';
import './lib/pwa';
import { installTooltips } from './lib/tooltips';
import { installDatePicker } from './lib/datePicker';
import { keepNumbersFromWheel } from './lib/numberWheel';
import { installSelectPicker } from './lib/selectPicker';

installTooltips();
installSelectPicker();
installDatePicker();
keepNumbersFromWheel();

// development only: the Agentation toolbar sends notes on the page to a coding agent (left out of the build)
const Agentation = import.meta.env.DEV ? lazy(() => import('agentation').then((m) => ({ default: m.Agentation }))) : null;

// A dictionary or screen may be unavailable. The fallback can render without either one.
function CannotStart() {
  return <main className="boot-failed" style={{ maxWidth: '32rem', margin: '20vh auto', padding: '0 16px', font: '400 15px/1.5 system-ui,sans-serif' }}>
    <p>The planner could not load. Check the connection and reload.</p>
    <p lang="tr">Planlayıcı yüklenemedi. Bağlantını kontrol edip sayfayı yenile.</p>
    <button type="button" onClick={() => location.reload()}>Reload · Yenile</button>
  </main>;
}

class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <CannotStart /> : this.props.children; }
}

const root = createRoot(document.getElementById('root')!);
void initLang().then(() => {
  root.render(
    <StrictMode>
      <AppBoundary><App /></AppBoundary>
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
}, () => root.render(<CannotStart />));
