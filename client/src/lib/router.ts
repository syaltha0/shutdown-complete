import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { today } from './dates';
import { reducedMotion } from './theme';

// A small history router: /day/2026-10-21, /week/2026-W43, /quarter/2026-Q4, /metrics, /shutdown/2026-10-21, /settings
let navigationGuard: ((retry: () => void) => boolean) | null = null;
const historyIndexKey = 'scRouteIndex';
let acceptedIndex = Number(history.state?.[historyIndexKey] ?? 0);
history.replaceState({ ...history.state, [historyIndexKey]: acceptedIndex }, '');
let restoring = false;
let routedEvent = false;
window.addEventListener('popstate', e => {
  const index = Number(history.state?.[historyIndexKey] ?? acceptedIndex);
  if (routedEvent) { acceptedIndex = index; return; }
  if (restoring) { restoring = false; e.stopImmediatePropagation(); return; }
  if (navigationGuard && !navigationGuard(() => history.go(index - acceptedIndex))) {
    const distance = acceptedIndex - index;
    if (distance) { restoring = true; history.go(distance); }
    e.stopImmediatePropagation();
  } else acceptedIndex = index;
});
document.addEventListener('click', e => {
  const link = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
  if (!link || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || link.target === '_blank' || link.hasAttribute('download')) return;
  if (isPlannerPath(location.pathname) && link.origin === location.origin && isPlannerPath(link.pathname)) { e.preventDefault(); navigate(link.pathname + link.hash); return; }
  if (navigationGuard && !navigationGuard(() => location.assign(link.href))) { e.preventDefault(); e.stopImmediatePropagation(); }
});
export function setNavigationGuard(guard: (retry: () => void) => boolean) {
  navigationGuard = guard;
  return () => { if (navigationGuard === guard) navigationGuard = null; };
}

const isPlannerPath = (path: string) => /^\/settings(?:\/(?:general|day|focus|calendars|data))?$/.test(path);

let preparer: ((to: string) => Promise<void> | undefined) | undefined;
/** The app says how long an address has to be waited for (its screen's file); see navigate. */
export const setRoutePreparer = (prepare: typeof preparer) => { preparer = prepare; };
const PATIENCE = 400;
let latest = 0;

export function navigate(to: string, replace = false) {
  if (to.startsWith('/settings#')) to = '/settings/' + settingsGroupForSection(to.split('#')[1]) + '#' + to.split('#')[1];
  if (isPlannerPath(location.pathname) && isPlannerPath(to.split('#')[0])) {
    history.replaceState(history.state, '', to);
    const id = to.split('#')[1] || 'group-' + (to.split('/')[2] || 'general');
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'instant' : 'smooth' });
    return;
  }
  if (to === location.pathname) return;
  if (!replace && navigationGuard && !navigationGuard(() => navigate(to, replace))) return;
  const turn = ++latest;
  const go = (inTransition: boolean) => {
    const index = replace ? acceptedIndex : acceptedIndex + 1;
    history[replace ? 'replaceState' : 'pushState']({ ...history.state, [historyIndexKey]: index }, '', to);
    const fire = () => { routedEvent = true; window.dispatchEvent(new PopStateEvent('popstate')); routedEvent = false; };
    // inside a view transition the new screen must render now, so the browser can cross-fade old and new;
    // a redirect (often from an effect, where React cannot render synchronously) just announces the change
    if (inTransition) flushSync(fire); else fire();
    window.scrollTo(0, 0);
  };
  const reduce = reducedMotion();
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  // the settings tabs (/settings, /settings/account…) switch in place: a whole-page cross-fade reads as a jump
  const sameScreen = /^\/settings(\/|$)/.test(to) && /^\/settings(\/|$)/.test(location.pathname);
  if (doc.startViewTransition && !reduce && !replace && !sameScreen) {
    // the previous or next day, week, month… slides in from its side; any other move cross-fades
    const step = /^\/(day|week|month|quarter|year|values|habits|review)\/([^/?#]+)/;
    const from = step.exec(location.pathname), next = step.exec(to.split(/[?#]/)[0]);
    const root = document.documentElement;
    const start = () => {
      if (turn !== latest) return; // another place was asked for meanwhile
      if (from && next && from[1] === next[1] && from[2] !== next[2]) root.dataset.navStep = next[2] > from[2] ? 'forward' : 'back';
      const t = doc.startViewTransition!(() => go(true)) as { finished?: Promise<void> } | undefined;
      const done = () => { delete root.dataset.navStep; };
      if (t?.finished) t.finished.finally(done); else done();
    };
    // the old page stays until the new one can be drawn: fading to an empty page and then popping the screen in was the
    // roughest moment of the app. A slow network gets the loading page after a moment instead of a dead click.
    const wait = preparer?.(to);
    if (wait) void Promise.race([wait, new Promise((ok) => window.setTimeout(ok, PATIENCE))]).then(start); else start();
  } else go(false);
}

export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

/** Plain left-clicks on internal links go through the router. */
export function onLinkClick(e: React.MouseEvent<HTMLAnchorElement>) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const href = e.currentTarget.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('/api/')) return;
  e.preventDefault();
  navigate(href);
}

/** Wait for a destination section to mount, including during view transitions. */
export function navigateSection(id: string, focusTarget?: (section: HTMLElement) => HTMLElement | null | undefined) {
  const destinations: Record<string,string> = {'s-focus':'/focus','s-metrics':'/metrics','s-ritual':'/shutdown/'+today(),'s-tpl':'/templates'};
  const path = destinations[id] ?? '/settings/' + settingsGroupForSection(id);
  const reveal = () => {
    const el = document.getElementById(id);
    if (!el || location.pathname !== path) return false;
    el.scrollIntoView({block:'start'});
    if (focusTarget) {
      // Settings also focuses the hash heading on mount. Restore the control after that reveal.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (el.isConnected && location.pathname === path) (focusTarget(el) ?? el).focus({preventScroll:true});
      }));
    } else el.focus({preventScroll:true});
    return true;
  };
  const observer = new MutationObserver(()=>{if(reveal()) observer.disconnect();});
  observer.observe(document.body,{childList:true,subtree:true});
  navigate(path+'#'+id);
  requestAnimationFrame(()=>{if(reveal()) observer.disconnect();});
  setTimeout(()=>observer.disconnect(),5000);
}

/** Legacy row links and command targets resolve to the group that owns the row. */
export function settingsGroupForSection(id: string) {
  if (id === 's-weekly-mail') return 'day';
  if (id === 's-focus-durations') return 'focus';
  if (id === 's-reset-settings' || id === 's-getting-started') return 'data';
  if (/^s-(workload|block-length|week-start|work-days|review-day|hours|daystart|carry|unified|sched)/.test(id) || /^s-(start|end)$/.test(id)) return 'day';
  if (/^s-(remind|autofocus|quiet|notif)/.test(id)) return 'focus';
  if (/^s-cal/.test(id)) return 'calendars';
  if (/^s-(data|download|import|tour|setup|keys|about)/.test(id)) return 'data';
  return 'general';
}
