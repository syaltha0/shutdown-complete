import { inQuietHours } from '../../../server/src/quiet.mjs';
import type { Settings } from './model';
let notificationSettings: Settings | undefined;
export const setNotificationSettings = (s: Settings) => { notificationSettings = s; };
export const quietNow = () => inQuietHours(notificationSettings, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);

// Register the planner's service worker (public/sw.js).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());

function entryScript(doc: Document) {
  return doc.querySelector('script[type="module"][src]')?.getAttribute('src');
}

let checkingBuild: Promise<void> | undefined;
/** A tab can still be running the previous entry script after its lazy chunks have been replaced. */
export async function loadScreen<T>(load: () => Promise<T>): Promise<T> {
  try { return await load(); }
  catch (err) {
    if (import.meta.env.PROD && navigator.onLine) {
      checkingBuild ??= (async () => {
        const res = await fetch(location.href, { cache: 'no-store' });
        if (!res.ok) return;
        const next = entryScript(new DOMParser().parseFromString(await res.text(), 'text/html'));
        const current = entryScript(document);
        if (current && next && current !== next) location.reload();
      })().catch(() => {});
      await checkingBuild;
    }
    throw err;
  }
}

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent);

/** A notification through the service worker when there is one (needed on phones), otherwise from the page. */
export async function showNotification(title: string, body: string, url = '/focus', tag = 'focus') {
  if (quietNow()) return;
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url }, tag });
    else {
      const notification = new Notification(title, { body, icon: '/icons/icon-192.png', tag });
      notification.onclick = () => { window.focus(); location.assign(url); notification.close(); };
    }
  } catch { /* ignore */ }
}
