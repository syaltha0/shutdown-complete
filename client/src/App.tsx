import { containOverlayTab, OverlayDialog } from './components/OverlayDialog';
import { setPageTitle } from './lib/pageTitle';
import { fmtDay } from './lib/dates';
import { loadScreen, setNotificationSettings } from './lib/pwa';
import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { api, isActiveAccount, signedOut, type AuthState, type User } from './lib/api';
import { navigate, navigateSection, onLinkClick, setRoutePreparer, usePath } from './lib/router';
import { useDoc, restorePending, type SaveStatus } from './lib/useDoc';
import type { HomeField } from './lib/drafts';
import { OfflineQueue } from './components/OfflineQueue';
import { SyncDetailsProvider } from './components/SyncDetails';
import { ConflictDraft } from './components/ConflictDraft';
import { defaultSettings, featureOff, fixedRailItem, navItemEnabled, phoneSlots, railMode, railOrder, type Settings } from './lib/model';
import { dict, getLang, loadLang, setLang, useLang, useT, type Lang } from './lib/i18n';
import { useA } from './lib/i18n-auth';
import { offerAction } from './lib/undo';
import { ScreenLoading } from './components/Common';
import { Opening } from './components/Opening';
import { ScreenBoundary } from './components/ScreenBoundary';
import { canonicalDateId, monthOf, quarterOf, setDateFormat, setDayStart, setTimeFormat, setWeekStart, today, displayWeekOf as weekOf } from './lib/dates';
import {
  IconSearch, IconValues, IconPlus, IconBoard, IconSidebarClose, IconSidebarOpen, IconDay, IconFocus, IconHome, IconHourglass, IconInbox, IconHabits, IconMetrics, IconMonth, IconMore, IconQuarter, IconYear, IconSettings, IconShutdown, IconWeek, IconX, Mark, IconKeyboard, IconGrades, IconTimeReport, IconRoutines, IconBills } from './components/Icons';
import { FocusRunner } from './components/FocusTimer';
import { BlockReminders } from './components/Reminders';
import { FriendsWatcher } from './components/Friends';
import { Tour } from './components/Tour';
import { Shortcuts } from './components/Shortcuts';
import { isAuthPath, setPasswordPolicy } from './lib/authRules';
import { Day } from './screens/Day';
import { Home } from './screens/Home';
import { emptyInbox, featureOn, type Feature, type InboxDoc } from './lib/model';
import { QuickCapture } from './components/QuickCapture';
import { inView } from './lib/tasks';

// The day and the overview come with the app; every other screen is its own file, fetched the first time it opens
// (and fetched ahead once the app is idle, so the service worker has it for working offline).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Screen = ComponentType<any>;
/** A screen in a file of its own. Once its file is here it renders at once: `lazy` alone would show the loading page for a third of a second even then. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const later = <M,>(load: () => Promise<M>, name: keyof M, need?: Feature | 'signedOut') => {
  let ready: Screen | undefined, coming: Promise<Screen> | undefined;
  const fetchScreen = () => coming ??= loadScreen(load).then((m) => ready = m[name] as Screen).catch((e) => { coming = undefined; throw e; });
  loaders.push({ load: fetchScreen, need });
  const Lazy = lazy(() => fetchScreen().then((s) => ({ default: s })));
  // chosen once per visit: a screen that began as Lazy keeps being it, or it would start over when its file arrives
  const Later = (props: Record<string, unknown>) => { const [Shown] = useState<Screen>(() => ready ?? Lazy); return <Shown {...props} />; };
  /** nothing when the screen can render now, else the wait for it */
  Later.prepare = () => ready ? undefined : fetchScreen().then(() => undefined, () => undefined);
  return Later;
};
/** The wait before the address `to` can be shown, if any (the router holds the old page for it). */
function prepareRoute(to: string): Promise<void> | undefined {
  let el = route(to.split(/[?#]/)[0])?.el as { type: unknown; props: { to?: string } } | undefined;
  if (el?.type === DateRedirect) el = route(el.props.to!)?.el as typeof el; // /week goes on to this week's own address
  return (el?.type as { prepare?: () => Promise<void> | undefined } | undefined)?.prepare?.();
}
setRoutePreparer(prepareRoute);
const loaders: { load: () => Promise<unknown>; need?: Feature | 'signedOut' }[] = [];
const Search = later(() => import('./screens/Search'), 'Search');
const Auth = later(() => import('./screens/Auth'), 'Auth', 'signedOut');
// a visitor on a sign-in page gets its screen while the session is being checked, not after
if (isAuthPath(location.pathname)) import('./screens/Auth').catch(() => {});
const MustChange = later(() => import('./screens/Auth'), 'MustChange', 'signedOut');
const AppSignIn = later(() => import('./screens/Auth'), 'AppSignIn', 'signedOut');
const Welcome = later(() => import('./screens/Welcome'), 'Welcome', 'signedOut');
const WeekPlan = later(() => import('./screens/WeekPlan'), 'WeekPlan');
const DayPlan = later(() => import('./screens/plan/DayPlan'), 'DayPlan');
const LongPlan = later(() => import('./screens/plan/LongPlan'), 'LongPlan', 'longTerm');
const YearPlan = later(() => import('./screens/plan/YearPlan'), 'YearPlan', 'longTerm');
const WeekReview = later(() => import('./screens/WeekReview'), 'WeekReview');
const Boards = later(() => import('./screens/boards/Projects'), 'Boards', 'boards');
const LegacyBoard = later(() => import('./screens/boards/Project'), 'LegacyBoard', 'boards');
const PersonalProject = later(() => import('./screens/boards/Project'), 'PersonalProject', 'boards');
const TeamProject = later(() => import('./screens/boards/Project'), 'TeamProject', 'boards');
const Week = later(() => import('./screens/Week'), 'Week');
const Month = later(() => import('./screens/Month'), 'Month');
const Year = later(() => import('./screens/Year'), 'Year');
const Quarter = later(() => import('./screens/Quarter'), 'Quarter');
const Focus = later(() => import('./screens/Focus'), 'Focus');
const Tasks = later(() => import('./screens/Tasks'), 'Tasks');
const Countdowns = later(() => import('./screens/Countdown'), 'Countdowns');
const Habits = later(() => import('./screens/Habits'), 'Habits', 'habits');
const Templates = later(() => import('./screens/Templates'), 'Templates');
const Metrics = later(() => import('./screens/Metrics'), 'Metrics', 'metrics');
const Grades = later(() => import('./screens/Grades'), 'Grades', 'grades');
const TimeReport = later(() => import('./screens/TimeReport'), 'TimeReport', 'timeReport');
const Routines = later(() => import('./screens/Routines'), 'Routines', 'routines');
const Values = later(() => import('./screens/Values'), 'Values', 'values');
const Bills = later(() => import('./screens/Bills'), 'Bills', 'bills');
const Shutdown = later(() => import('./screens/Shutdown'), 'Shutdown');
const Personalize = later(() => import('./screens/Personalize'), 'Personalize');
const SettingsScreen = later(() => import('./screens/Settings'), 'SettingsScreen');
/** Fetches the screens not opened yet, one at a time, while the browser has nothing else to do. */
function fetchAhead(skip: (need: Feature | 'signedOut') => boolean) {
  const wanted = loaders.filter((l) => !l.need || !skip(l.need)).map((l) => l.load);
  const idle = (fn: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1200));
  const next = (i: number) => { if (i < wanted.length) idle(() => { wanted[i]().catch(() => {}).finally(() => next(i + 1)); }); };
  window.setTimeout(() => next(0), 2500);
}
// the palette stays in the main bundle: Ctrl+K is pressed and typed into at once, before a lazy chunk could arrive
import CommandPalette from './components/CommandPalette';
import { flushSync } from 'react-dom';
const Agenda = lazy(() => loadScreen(() => import('./screens/Agenda')).then(m => ({default: m.Agenda})));

/** Stagger the outer screen cards after the route content has committed. */
function Stagger() {
  useLayoutEffect(() => {
    let index = 0;
    const cards = '.title-row, .panel, .kpis, .hv-summary, .hv-toolbar, .hv-ledger, .hc, .vl-focus, .vl-list, .kb-bar, .kb-lane, .home-card';
    document.querySelectorAll<HTMLElement>(`.canvas :is(${cards})`).forEach(card => {
      if (card.parentElement?.closest(cards)) return;
      card.style.setProperty('--entry-index', String(Math.min(index++, 4)));
      card.dataset.stagger = '';
    });
  });
  return null;
}

interface SettingsCtx {
  settings: Settings;
  update: (fn: (s: Settings) => Settings, field?: HomeField) => void | Promise<void>;
  status?: SaveStatus;
  retry?: () => void;
}
export const SettingsContext = createContext<SettingsCtx | null>(null);
export const useSettings = (): SettingsCtx => useContext(SettingsContext) ?? { settings: defaultSettings(), update: () => {}, status: 'loading', retry: () => {} };
const AccountContext = createContext<{ user: User; source: string; mail: boolean; attention: number; announcement?: AuthState['announcement']; refresh: () => void } | null>(null);
export const useAccount = () => useContext(AccountContext)!;

export function App() {
  useLang();
  const [state, setState] = useState<AuthState | null>(null);
  const needsOfflineSnapshot = useRef(!navigator.serviceWorker?.controller);
  const path = usePath();
  useEffect(() => {
    if (/^#together=[a-f0-9]{64}$/.test(location.hash)) {
      sessionStorage.setItem('together', location.hash.slice(10));
      history.replaceState(null, '', location.pathname);
    }
    const follow = () => {
      if (/^#together=[a-f0-9]{64}$/.test(location.hash)) {
        sessionStorage.setItem('together', location.hash.slice(10));
        location.href = '/focus';
      }
    };
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [path]);
  // a server that cannot be reached is said so (and tried again), not mistaken for a signed-out visitor
  const [unreachable, setUnreachable] = useState(false);
  const load = () => api.state().then(async (s) => {
    if (s.user) {
      await restorePending(s.user.id);
      if (!isActiveAccount(s.user.id)) return;
    }
    setPasswordPolicy(s.policy);
    setUnreachable(false);
    setState(s);
  }).catch(() => setUnreachable(true));
  useEffect(() => {
    load();
    // Recheck the cookie in a fresh page. Boot can keep this route for a new
    // account or send a signed-out visitor to sign-in.
    const out = () => { setState(null); location.reload(); };
    signedOut.addEventListener('signedout', out);
    return () => signedOut.removeEventListener('signedout', out);
  }, []);
  const accountId = state?.user?.id;
  const hasState = state !== null;
  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!hasState || !worker) return;
    const warmOffline = () => {
      if (!worker.controller) return;
      // An installed planner needs the sign-in screen even if the first sign-out is offline.
      if (accountId) void import('./screens/Auth').catch(() => {});
      if (!needsOfflineSnapshot.current) return;
      needsOfflineSnapshot.current = false;
      // The first reads can finish before the worker claims this page.
      void api.state().then(s => {
        if (accountId && s.user?.id === accountId) return api.get('settings');
      }).catch(() => {});
    };
    warmOffline();
    worker.addEventListener('controllerchange', warmOffline);
    return () => worker.removeEventListener('controllerchange', warmOffline);
  }, [accountId, hasState]);
  useEffect(() => {
    if (!state) return;
    if (path === '/app-sign-in' && location.hash) { try { sessionStorage.setItem('sc-app-sign-in', location.hash.slice(1)); } catch { /* Storage can be unavailable. */ } }
    if (state.user && isAuthPath(path)) navigate('/', true);
    if (!state.user && !isAuthPath(path)) navigate('/login', true);
  }, [state, path]);

  if (!state && unreachable) return <Unreachable onRetry={load} />;
  if (!state) return <Opening />;
  // signing in reloads the page, so no document of a previous account stays in memory
  if (!state.user) return <Suspense fallback={<ScreenLoading full label={useA().loading} />}><Auth state={state} onIn={() => { location.href = sessionStorage.getItem('sc-app-sign-in') ? '/app-sign-in' : sessionStorage.getItem('together') ? '/focus' : '/'; }} /></Suspense>;
  if (state.user.mustChange) return <Suspense fallback={<ScreenLoading full label={useA().loading} />}><MustChange user={state.user} source={state.source} /></Suspense>;
  if (path === '/app-sign-in') return <Suspense fallback={<ScreenLoading full label={useA().loading} />}><AppSignIn user={state.user} source={state.source} /></Suspense>;
  return (
    <AccountContext.Provider value={{ user: state.user, source: state.source, mail: state.mail, attention: state.attention ?? 0, announcement: state.announcement, refresh: load }}>
      <Planner />
    </AccountContext.Provider>
  );
}

/** The server did not answer (it is down or restarting): say so, and keep trying every few seconds. */
function Unreachable({ onRetry }: { onRetry: () => void }) {
  const T = useT();
  useEffect(() => { const t = window.setInterval(onRetry, 4000); return () => window.clearInterval(t); }, []);
  return (
    <div className="loading-screen opening-failed" role="alert">
      <div className="unreachable"><Mark /><p>{T.unreachable}</p><button type="button" className="btn" onClick={onRetry}>{T.retry}</button></div>
    </div>
  );
}

const ACCENTS = ['blue', 'teal', 'violet', 'amber', 'rose', 'graphite'];
export function applyAppearance(textSize: Settings['textSize'], density: Settings['density'], accent?: Settings['accent'] | null) {
  document.documentElement.dataset.text = textSize === 'small' || textSize === 'large' ? textSize : 'default';
  document.documentElement.dataset.density = density === 'compact' ? 'compact' : 'comfortable';
  document.documentElement.dataset.accent = accent && ACCENTS.includes(accent) ? accent : 'blue';
}

try {
  applyAppearance(localStorage.getItem('sc-text') as Settings['textSize'], localStorage.getItem('sc-density') as Settings['density'], localStorage.getItem('sc-accent') as Settings['accent']);
} catch {
  applyAppearance(undefined, undefined);
}

function Planner() {
  const { value, update, status, retry } = useDoc<Settings>('settings', () => defaultSettings());
  const savedLang = value?.lang;
  const [appliedLang, setAppliedLang] = useState<Lang>();
  const [languageError, setLanguageError] = useState(false);
  const [languageAttempt, retryLanguage] = useState(0);
  const applyingLang = savedLang && savedLang !== appliedLang && savedLang !== getLang();
  // The saved account language wins on load. A local preview leaves the saved value alone.
  useLayoutEffect(() => {
    if (!savedLang || savedLang === getLang()) { setAppliedLang(savedLang); return; }
    let active = true;
    void loadLang(savedLang).then(() => {
      if (!active) return;
      setLang(savedLang);
      setAppliedLang(savedLang);
    }, () => { if (active) setLanguageError(true); });
    return () => { active = false; };
  }, [savedLang, languageAttempt]);
  // the planner stopped speaking of work (2026-10-22): a deep-work metric still under its old default name is renamed
  const OLD_DEEP = ['Deep work', 'Derin çalışma'];
  useEffect(() => {
    if (!applyingLang && value?.metrics?.some((m) => m.id === 'deep' && OLD_DEEP.includes(m.name))) {
      const name = dict(savedLang ?? getLang()).defaults.metrics.deep.name;
      update((s) => ({ ...s, metrics: s.metrics.map((m) => (m.id === 'deep' && OLD_DEEP.includes(m.name) ? { ...m, name } : m)) }));
    }
  }, [applyingLang, savedLang, value?.metrics]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!value) return;
    applyAppearance(value.textSize, value.density, value.accent);
    try {
      const { text, density, accent } = document.documentElement.dataset;
      localStorage.setItem('sc-text', text!);
      localStorage.setItem('sc-density', density!);
      localStorage.setItem('sc-accent', accent!);
    } catch { /* Storage can be unavailable. */ }
  }, [value?.textSize, value?.density, value?.accent, !!value]);
  if (applyingLang && languageError) return <div className="loading-screen"><button type="button" className="btn" onClick={() => {
    setLanguageError(false);
    retryLanguage(n => n + 1);
  }}>{useT().retry}</button></div>;
  if (!value || applyingLang) return <Opening />;
  // "today" follows the day start chosen in Settings (midnight unless set later)
  setDayStart(value.dayStart ?? 0);
  setWeekStart(value.weekStart);
  setTimeFormat(value.timeFormat);
  setDateFormat(value.dateFormat);
  setNotificationSettings(value);
  return (
    <SettingsContext.Provider value={{ settings: { ...defaultSettings(), ...value }, update, status, retry }}>
      {/* a new account sets up its workday first; accounts that already took the tour never see this */}
      {!value.setupDone && !value.tourDone ? <Suspense fallback={<ScreenLoading full />}><Welcome /></Suspense> : <Shell />}
    </SettingsContext.Provider>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/, MONTH = /^\d{4}-\d{2}$/;

function DateRedirect({ to }: { to: string }) {
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) navigate(to, true); });
    return () => { active = false; };
  }, [to]);
  return null;
}

function route(path: string, startScreen?: string) {
  const [, section, arg] = path.split('/');
  if (['day', 'week', 'month', 'year', 'quarter', 'plan', 'review', 'habits', 'agenda', 'shutdown'].includes(section) && (arg || !['habits', 'agenda', 'shutdown'].includes(section))) {
    const canonical = canonicalDateId(section, arg ?? '', today());
    if (canonical !== arg) return { nav: section, el: <DateRedirect to={`/${section}/${canonical}`} /> };
  }
  switch (section) {
    case '': return startScreen === 'day' && !new URLSearchParams(location.search).has('customize') && !new URLSearchParams(location.search).has('overview') ? { nav: 'day', el: <DateRedirect to={`/day/${today()}`} /> } : { nav: 'home', el: <Home /> };
    case 'day': if (DATE.test(arg)) return { nav: 'day', el: <Day date={arg} key={arg} /> }; break;
    case 'week': if (/^\d{4}-W\d{2}$/.test(arg)) return { nav: 'week', el: <Week id={arg} key={arg} /> }; break;
    case 'month': if (MONTH.test(arg)) return { nav: 'month', el: <Month id={arg} key={arg} /> }; break;
    case 'year': if (/^[1-9]\d{3}$/.test(arg)) return { nav: 'year', el: <Year id={arg} key={arg} /> }; break;
    case 'quarter': if (/^\d{4}-Q[1-4]$/.test(arg)) return { nav: 'quarter', el: <Quarter id={arg} key={arg} /> }; break;
    case 'plan':
      if (/^\d{4}-W\d{2}$/.test(arg)) return { nav: 'week', el: <WeekPlan id={arg} key={arg} /> };
      if (DATE.test(arg)) return { nav: 'day', el: <DayPlan date={arg} key={arg} /> };
      if (MONTH.test(arg)) return { nav: 'month', el: <LongPlan scale="month" id={arg} key={arg} /> };
      if (/^\d{4}-Q[1-4]$/.test(arg)) return { nav: 'quarter', el: <LongPlan scale="quarter" id={arg} key={arg} /> };
      if (/^[1-9]\d{3}$/.test(arg)) return { nav: 'year', el: <YearPlan id={arg} key={arg} /> };
      break;
    case 'review': if (/^\d{4}-W\d{2}$/.test(arg)) return { nav: 'week', el: <WeekReview id={arg} key={arg} /> }; break;
    case 'focus': return { nav: 'focus', el: <Focus /> };
    // the task lists (the old inbox's address leads there too); the part after it is the list or collection shown
    case 'tasks': case 'inbox': return { nav: 'inbox', el: <Tasks view={arg} /> };
    case 'search': return { nav: 'search', el: <Search /> };
    case 'countdown': return { nav: 'countdown', el: <Countdowns /> };
    case 'boards': return { nav: 'boards', el: <Boards /> };
    case 'grades': return { nav: 'grades', el: <Grades /> };
    case 'time': return { nav: 'timeReport', el: <TimeReport /> };
    case 'routines': return { nav: 'routines', el: <Routines /> };
    case 'values': {
      const w = /^\d{4}-W\d{2}$/.test(arg) ? arg : weekOf(today());
      return { nav: 'values', el: <Values week={w} key={w} /> };
    }
    case 'bills': return { nav: 'bills', el: <Bills /> };
    case 'board': if (arg) return { nav: 'boards', el: <LegacyBoard id={arg} card={path.split('/')[3] || undefined} key={arg} /> }; break;
    case 'project': if (arg) return { nav: 'boards', el: <PersonalProject pid={arg} bid={path.split('/')[3] || undefined} card={path.split('/')[4] || undefined} key={arg} /> }; break;
    case 'team': if (arg) return { nav: 'boards', el: <TeamProject tid={arg} bid={path.split('/')[3] || undefined} card={path.split('/')[4] || undefined} key={arg} /> }; break;
    case 'habits': {
      const m = MONTH.test(arg) ? arg : monthOf(today());
      return { nav: 'habits', el: <Habits id={m} key={m} /> };
    }
    case 'agenda': return { nav: 'agenda', el: <Agenda date={DATE.test(arg) ? arg : today()} key={arg} /> };
    case 'templates': return { nav: 'day', el: <Templates /> };
    case 'metrics': return { nav: 'metrics', el: <Metrics /> };
    case 'shutdown': {
      const d = DATE.test(arg) ? arg : today();
      return { nav: 'shutdown', el: <Shutdown date={d} key={d} /> };
    }
    case 'personalize': return { nav: 'settings', el: <Personalize /> };
    case 'settings': return { nav: 'settings', el: <SettingsScreen key={arg === 'status' ? 'server' : arg || 'planner'} /> };
  }
  return null;
}

/** The screens that belong to a part one can turn off. */

interface NavItem { id: string; href: string; label: string; icon: React.ReactNode; tour?: string }

function Shell() {
  const { attention } = useAccount();
  const path = usePath();
  const previousPath = useRef(path);
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (previousPath.current !== path && document.activeElement === document.body) {
      main.current?.focus({ preventScroll: true });
    }
    previousPath.current = path;
  }, [path]);
  // Refresh links and relative views when the planning day changes, also after sleep.
  const [, tick] = useState(0);
  useEffect(() => {
    let day = today();
    const refresh = () => { const next = today(); if (next !== day) { day = next; tick(n => n + 1); } };
    const timer = window.setInterval(refresh, 1000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const { settings, update: updateSettings } = useSettings();
  // the desktop sidebar opens and collapses from its own button or [ ; the choice stays with the account
  const railOpen = railMode(settings) === 'open';
  // on hover: a click inside shuts the rail at once (no width animation into the page change) until the pointer leaves
  const [railRest, setRailRest] = useState(false);
  const toggleRail = () => updateSettings(s => railMode(s) === 'hover' ? s : ({ ...s, nav: { ...s.nav, rail: railMode(s) === 'open' ? 'icons' : 'open', labels: undefined } }));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], dialog[open]')) return;
      e.preventDefault(); toggleRail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const r = route(path, settings.startScreen);
  const dayCanvas = r?.el.type === Day;
  const T = useT();
  // the tab says which screen this is (lib/pageTitle.ts); a day keeps its date in the name
  const screenName = !r ? '' : r.nav === 'day' && DATE.test(path.split('/')[2] ?? '') ? fmtDay(path.split('/')[2], { weekday: 'long', day: 'numeric', month: 'long' })
    : r.nav === 'day' ? T.nav.today : r.nav === 'search' ? T.historySearch.title : r.nav === 'agenda' ? T.calendarViews.agenda
    : (T.nav as Record<string, string>)[r.nav] ?? '';
  useEffect(() => { setPageTitle(screenName || undefined); }, [screenName]);
  const [palette, setPalette] = useState(false);
  const [capture, setCapture] = useState(false);
  const [captured, setCaptured] = useState(false);
  useEffect(() => { if (captured) { const timer = window.setTimeout(() => setCaptured(false), 2500); return () => window.clearTimeout(timer); } }, [captured]);
  const [more, setMore] = useState(false);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const tourFromSettings = useRef(false);
  useEffect(() => {
    const rememberTourOrigin = (event: MouseEvent) => {
      const choice = (event.target as Element | null)?.closest('section[aria-labelledby="s-getting-started"] .set-menu-item');
      if (choice?.querySelector('b')?.textContent === T.showTour) tourFromSettings.current = true;
    };
    document.addEventListener('click', rememberTourOrigin, true);
    return () => document.removeEventListener('click', rememberTourOrigin, true);
  }, [T.showTour]);
  const returnFromTour = () => {
    if (!tourFromSettings.current) return;
    tourFromSettings.current = false;
    navigateSection('s-getting-started', heading => heading.closest('.set-row')?.querySelector<HTMLElement>('.set-menu > button'));
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const active = document.activeElement?.closest<HTMLDialogElement>('dialog:modal');
      if (active && !active.classList.contains('overlay-surface')) containOverlayTab(active, event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const on = (id: string) => navItemEnabled(settings, id);
  // a part turned off has no screen: its address leads to the overview, which says why and offers to turn it on
  useEffect(() => {
    if (r && on(r.nav)) return;
    const off = r && featureOff(settings, r.nav);
    navigate('/', true);
    if (off) offerAction(T.featureOff(T.featureNames[off][0]), T.featureTurnOn, () => {
      void updateSettings((s) => ({ ...s, features: { ...s.features, [off]: true } }));
      navigate(path);
    });
  }, [r?.nav, settings.features]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setMore(false), [path]);
  // signed in: never the sign-in screens or the welcome, and only the parts this account has turned on
  useEffect(() => fetchAhead((need) => need === 'signedOut' || !featureOn(settings, need)), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setMore(false); flushSync(() => setPalette(v => !v)); }
    };
    window.addEventListener('keydown', open);
    return () => window.removeEventListener('keydown', open);
  }, []);
  const t = today();

  const home: NavItem = { id: 'home', href: settings.startScreen === 'day' ? '/?overview' : '/', label: T.nav.home, icon: <IconHome /> };
  const { value: inboxDoc } = useDoc<InboxDoc>('inbox', emptyInbox);
  // the rail counts what is due or started by today
  const inboxCount = inboxDoc?.items.filter((x) => inView(x, 'today')).length ?? 0;
  const inbox: NavItem = { id: 'inbox', href: '/tasks', label: T.nav.inbox, icon: <IconInbox /> };
  const search: NavItem = { id: 'search', href: '/search', label: T.historySearch.title, icon: <IconSearch /> };
  const countdown: NavItem = { id: 'countdown', href: '/countdown', label: T.nav.countdown, icon: <IconHourglass /> };
  const boards: NavItem = { id: 'boards', href: '/boards', label: T.nav.boards, icon: <IconBoard /> };
  const personaItems: NavItem[] = [
    { id: 'grades', href: '/grades', label: T.nav.grades, icon: <IconGrades /> },
    { id: 'timeReport', href: '/time', label: T.nav.timeReport, icon: <IconTimeReport /> },
    { id: 'routines', href: '/routines', label: T.nav.routines, icon: <IconRoutines /> },
    { id: 'bills', href: '/bills', label: T.nav.bills, icon: <IconBills /> },
    { id: 'values', href: '/values', label: T.nav.values, icon: <IconValues /> },
  ].filter((x) => on(x.id));
  const plan: NavItem[] = [
    { id: 'day', href: `/day/${t}`, label: T.nav.today, icon: <IconDay /> },
    { id: 'week', href: `/week/${weekOf(t)}`, label: T.nav.week, icon: <IconWeek /> },
    { id: 'month', href: `/month/${monthOf(t)}`, label: T.nav.month, icon: <IconMonth /> },
    { id: 'year', href: `/year/${t.slice(0,4)}`, label: T.nav.year, icon: <IconYear /> },
    { id: 'quarter', href: `/quarter/${quarterOf(t)}`, label: T.nav.quarter, icon: <IconQuarter /> },
  ];
  const work: NavItem[] = [
    { id: 'focus', href: '/focus', label: T.nav.focus, icon: <IconFocus />, tour: 'nav-focus' },
    { id: 'habits', href: '/habits', label: T.nav.habits, icon: <IconHabits />, tour: 'nav-habits' },
    { id: 'metrics', href: '/metrics', label: T.nav.metrics, icon: <IconMetrics /> },
    { id: 'shutdown', href: `/shutdown/${t}`, label: T.nav.shutdown, icon: <IconShutdown />, tour: 'nav-shutdown' },
  ];
  const settingsItem: NavItem = { id: 'settings', href: '/settings', label: T.nav.settings, icon: <IconSettings /> };

  const link = (it: NavItem, cls = 'rail-item') => (
    <a key={it.id} href={it.href} className={cls} aria-current={r?.nav === it.id ? 'page' : undefined} onClick={onLinkClick} data-tour={it.tour}>
      {it.icon}
      {it.id === 'settings' && attention > 0 && <span className="attn" aria-label={T.needsAttention(attention)} />}
      {it.id === 'inbox' && inboxCount > 0 && <span className="count num" aria-label={T.tkCountLabel(inboxCount)}>{inboxCount > 99 ? '99+' : inboxCount}</span>}
      <span className="label">{it.label}</span>
      <span className="tip" aria-hidden="true">{it.label}</span>
    </a>
  );

  const agenda: NavItem = { id: 'agenda', href: '/agenda', label: T.calendarViews.agenda, icon: <IconDay /> };
  const railTools = [search, work[0], boards, countdown, work[1], work[2], ...personaItems, work[3]];
  const railItems = new Map([home, inbox, ...plan, ...railTools, settingsItem].map(item => [item.id, item]));
  const hidden = new Set(Array.isArray(settings.nav?.hidden) ? settings.nav.hidden : []);
  const showOnRail = (item: NavItem) => on(item.id) && (fixedRailItem(item.id) || !hidden.has(item.id));
  const customRailOrder = Array.isArray(settings.nav?.order) && settings.nav.order.length > 0;
  const orderedRail = customRailOrder ? railOrder(settings).flatMap(id => {
    const item = railItems.get(id);
    return item && showOnRail(item) ? [item] : [];
  }) : [];
  const phoneMain = phoneSlots(settings);
  const phoneMore = [search, plan[0], plan[1], work[0], agenda, boards, countdown, inbox, ...plan.slice(2), work[1], work[2], ...personaItems, work[3], settingsItem]
    .filter(item => on(item.id) && !phoneMain.includes(item.id));
  const moreActive = phoneMore.some((x) => x.id === r?.nav);
  // a rail longer than the window scrolls to the page that is open
  const rail = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = rail.current, at = bar?.querySelector<HTMLElement>('.rail-group [aria-current="page"]'), foot = bar?.querySelector<HTMLElement>('.bottom');
    if (!bar || !at || !foot || bar.scrollHeight <= bar.clientHeight) return;
    const over = at.getBoundingClientRect().bottom - foot.getBoundingClientRect().top, under = bar.getBoundingClientRect().top - at.getBoundingClientRect().top;
    if (over > 0) bar.scrollTop += over + 4; else if (under > 0) bar.scrollTop -= under + 12;
  }, [r?.nav, personaItems.length]);

  return (
    <div className={`app app-rail-${railMode(settings) === 'open' ? 'labels' : railMode(settings)}`}>
      {/* first stop for the keyboard: past the menu straight to the screen (WCAG 2.4.1) */}
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>{T.skipToMain}</a>
      <nav ref={rail} className={`rail${personaItems.length ? ' rail-expanded' : ''}${railRest ? ' rail-rest' : ''}`} aria-label="Shutdown Complete"
        onClick={event => { if (railMode(settings) === 'hover' && (event.target as Element).closest('a, button')) setRailRest(true); }}
        onPointerLeave={() => setRailRest(false)}>
        <a href="/" className="mark" onClick={onLinkClick} title="Shutdown Complete">
          <Mark /><span className="rail-brand" aria-hidden="true">Shutdown Complete</span><span className="sr-only">Shutdown Complete</span>
        </a>
        {customRailOrder ? <div className="rail-group" data-tour="nav-scales">{orderedRail.map(item => link(item))}</div> : <>
          <div className="rail-group">{[home, inbox].filter(showOnRail).map(item => link(item))}</div>
          <span className="rail-heading" aria-hidden="true">{T.personalize.railPlan}</span>
          <div className="rail-group" data-tour="nav-scales">{plan.filter(showOnRail).map(item => link(item))}</div>
          <span className="sep" aria-hidden="true" />
          <span className="rail-heading" aria-hidden="true">{T.personalize.railTools}</span>
          <div className="rail-group">{railTools.filter(showOnRail).map(item => link(item))}</div>
        </>}
        <div className="bottom">
          {/* on hover the rail opens by itself: no toggle there */}
          {railMode(settings) !== 'hover' && <button type="button" className="rail-item rail-toggle" aria-expanded={railOpen} onClick={toggleRail} title={railOpen ? T.personalize.railCollapse : undefined}
            aria-label={`${railOpen ? T.personalize.railCollapse : T.personalize.railExpand} ([)`}>
            {railOpen ? <IconSidebarClose /> : <IconSidebarOpen />}
            <span className="label" aria-hidden="true">{railOpen ? T.personalize.railCollapse : T.personalize.railExpand}</span>
            <span className="tip" aria-hidden="true">{T.personalize.railExpand} · [</span>
          </button>}
          {/* the keyboard shortcuts, one click away for those who never press ? (user, 2026-11-17) */}
          <button type="button" className="rail-item rail-keys" onClick={() => window.dispatchEvent(new CustomEvent('sc:help'))} aria-label={`${T.keys.title} (?)`}><IconKeyboard /><span className="label" aria-hidden="true">{T.keys.title}</span><span className="tip" aria-hidden="true">{T.keys.title} · ?</span></button>
          {!customRailOrder && link(settingsItem)}
        </div>
      </nav>

      <nav className={settings.nav?.capsule ? "tabbar capsule" : "tabbar"} aria-label="Shutdown Complete">
        {link(home, 'tab-item')}
        {phoneMain.map(id => {
          if (id === 'capture') return <button key={id} type="button" className="tab-item tab-add" aria-label={T.quickCapture.title}
            onClick={() => { setMore(false); setCapture(true); }}><IconPlus /><span className="label">{T.quickCapture.add}</span></button>;
          const item = id === 'agenda' ? agenda : railItems.get(id);
          return item && link(item, 'tab-item');
        })}
        <button ref={moreTrigger} type="button" className="tab-item" aria-expanded={more} aria-current={moreActive ? 'page' : undefined} onClick={() => { setCapture(false); setMore(true); }}>
          <IconMore />{attention > 0 && <span className="attn" aria-label={T.needsAttention(attention)} />}<span className="label">{T.nav.more}</span>
        </button>
      </nav>
      <OverlayDialog open={more} triggerRef={moreTrigger} className="more-sheet more-card" title={T.nav.more} onClose={() => setMore(false)}>
        <div className="more-list">{phoneMore.map((x) => link(x, 'more-item'))}</div>
      </OverlayDialog>

      <main ref={main} id="main" tabIndex={-1} className={dayCanvas ? 'canvas canvas-day' : 'canvas'} key={r?.nav}>
        <SyncDetailsProvider>
          <CanvasNotices path={path} grouped={dayCanvas} />
          <ScreenBoundary path={path}><Suspense fallback={<ScreenLoading path={path} />}>{r && on(r.nav) && r.el}<Stagger key={path} /></Suspense></ScreenBoundary>
        </SyncDetailsProvider>
      </main>
      <FocusRunner />
      <BlockReminders />
      <FriendsWatcher />
      <Shortcuts paletteOpen={palette} />
      {capture && <QuickCapture onClose={() => setCapture(false)} onSaved={() => { setCaptured(true); setCapture(false); }} />}
      <span className="capture-stamp" role="status">{captured ? T.save.saved : ''}</span>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {r?.nav === 'day' && <Tour onDismiss={returnFromTour} />}
    </div>
  );
}

function CanvasNotices({ path, grouped }: { path: string; grouped: boolean }) {
  const notices = <>
    <TimeZoneNotice />
    <AnnouncementBar />
    <OfflineQueue />
    <ConflictDraft path={path} />
  </>;
  return grouped ? <div className="day-canvas-notices">{notices}</div> : notices;
}

function AnnouncementBar() {
  const { announcement, user, refresh } = useAccount();
  const T = useT();
  const key = `sc-announcement:${user.id}`;
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(key); } catch { return null; } });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const tick = window.setInterval(() => { setNow(Date.now()); refresh(); }, 60000);
    return () => window.clearInterval(tick);
  }, [refresh]);
  if (!announcement || dismissed === announcement.text || (announcement.until && Date.parse(announcement.until) <= now)) return null;
  return <aside className="announcement-bar" aria-label={T.announcement.title}>
    <span>{announcement.text}</span><button type="button" aria-label={T.announcement.dismiss} onClick={() => {
      setDismissed(announcement.text); try { localStorage.setItem(key, announcement.text); } catch { /* Storage can be unavailable. */ }
    }}><IconX /></button>
  </aside>;
}

function TimeZoneNotice() {
  const { settings } = useSettings(), T = useT();
  const [change, setChange] = useState<{old:string; current:string} | null>(() => {
    const current = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      const old = localStorage.getItem('sc-device-time-zone');
      return old && old !== current ? {old,current} : null;
    } catch { return null; }
  });
  useEffect(() => {
    try { localStorage.setItem('sc-device-time-zone', Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { /* Private mode. */ }
  }, []);
  if (!change || settings.warnTimeZoneChange === false) return null;
  return <aside className="notice" role="status" data-testid="zone-notice"><p>{change.old} → {change.current}</p><p>{T.researchSettings.zoneExplanation}</p><button className="btn ghost" onClick={() => setChange(null)}>{T.close}</button></aside>;
}
