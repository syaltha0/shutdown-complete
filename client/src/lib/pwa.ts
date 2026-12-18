import { inQuietHours } from '../../../server/src/quiet.mjs';
import type { Settings } from './model';
let notificationSettings: Settings | undefined;
export const setNotificationSettings = (s: Settings) => { notificationSettings = s; };

// Register the planner's service worker (public/sw.js).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
window.addEventListener('beforeinstallprompt', (e) => e.preventDefault());

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent);

/** A notification through the service worker when there is one (needed on phones), otherwise from the page. */
export async function showNotification(title: string, body: string, url = '/focus', tag = 'focus') {
  if (inQuietHours(notificationSettings, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone)) return;
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url }, tag });
    else new Notification(title, { body, icon: '/icons/icon-192.png' });
  } catch { /* ignore */ }
}
