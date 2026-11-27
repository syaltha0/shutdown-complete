import { DayChips } from './Templates';
import { TaskImport } from './TaskImport';
import { ScheduleExceptions } from './ScheduleExceptions';
import { ExportDownloads } from './Publication';
import { useRef, useState } from 'react';
import { useSettings } from '../App';
import { PushSetting } from '../components/PushSetting';
import { NotificationSettings } from '../components/NotificationSettings';
import { IconCalendar, IconX } from '../components/Icons';
import { api, ApiError } from '../lib/api';
import { refreshCalendars, useCalendar, viewerZone } from '../lib/calendar';
import { clock, today } from '../lib/dates';
import { navigate, onLinkClick, usePath } from '../lib/router';
import { useAccount } from '../App';
import { useA } from '../lib/i18n-auth';
import { AccountSettings, ServerSettings } from './AccountSettings';
import { getLang, setLang, useT, type Lang } from '../lib/i18n';
import { getMotionPref, getThemePref, setMotionPref, setThemePref, type MotionPref, type ThemePref } from '../lib/theme';
import { isIOS, useInstall } from '../lib/pwa';
import { translateDefaults, uid, type Repeat, FEATURES, featureOn } from '../lib/model';
import { ScheduleImport } from './ScheduleImport';
import { Segmented } from '../components/Segmented';
import { insertAt, offerUndo } from '../lib/undo';

export function SettingsScreen() {
  const T = useT();
  const { settings, update } = useSettings();
  const captureWords = useT().quickCapture;
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ data: unknown; count: number; dates: string[]; kinds: string[] } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [importError, setImportError] = useState(false);
  const [theme, setTheme] = useState<ThemePref>(getThemePref());
  const [motion, setMotion] = useState<MotionPref>(getMotionPref());
  const inst = useInstall();
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));
  const file = useRef<HTMLInputElement>(null);
  const hours = Array.from({ length: 25 }, (_, h) => h);
  function switchLang(to: Lang) {
    const from = getLang();
    if (from === to) return;
    setLang(to);
    update((s) => translateDefaults(s, from, to));
  }

  async function doImport(f: File) {
    setImported(null); setPreview(null); setImportError(false);
    try {
      const data = JSON.parse(await f.text());
      const docs = data?.docs;
      if (!Array.isArray(docs) || !docs.every((d) => d && typeof d.key === 'string' && /^(day:\d{4}-\d{2}-\d{2}|week:\d{4}-W\d{2}|month:\d{4}-\d{2}|quarter:\d{4}-Q[1-4]|year:\d{4}|settings|inbox|boards)$/.test(d.key) && d.value && typeof d.value === 'object')) throw new Error();
      setPreview({ data, count: docs.length, dates: docs.filter((d) => d.key.startsWith('day:')).map((d) => d.key.slice(4)).sort(), kinds: [...new Set<string>(docs.map((d) => d.key.split(':')[0]))] });
    } catch { setImportError(true); }
  }

  async function confirmImport() {
    if (!preview || restoreBusy) return;
    setRestoreBusy(true);
    try {
      const res = await api.import(preview.data);
      setImported(T.imported(res.count)); setPreview(null);
      setTimeout(() => location.reload(), 900);
    } catch { setImportError(true); }
    finally { setRestoreBusy(false); }
  }



  const A = useA();
  const { user, source } = useAccount();
  const path = usePath();
  const tab = path === '/settings/account' ? 'account' : path === '/settings/server' && user.isAdmin ? 'server' : 'planner';
  const groups = [{ label: T.plannerGroups.general, sections: [{ id: 's-lang', label: T.language },{ id: 's-theme', label: T.appearance },{ id: 's-features', label: T.featuresTitle },{ id: 's-install', label: T.installTitle },{ id: 's-start-screen', label: T.startScreen }] },{ label: T.plannerGroups.day, sections: [{ id: 's-block-length', label: T.blockLength },{ id: 's-week-start', label: T.firstDayOfWeek },{ id: 's-hours', label: T.workday },{ id: 's-sched', label: T.scheduleTitle },{ id: 's-exceptions', label: T.scheduleExceptions.title },{ id: 's-carry', label: T.carryTitle }] },{ label: T.plannerGroups.focus, sections: [{ id: 's-remind', label: T.remindTitle },{ id: 's-quiet', label: T.quietHours },{ id: 's-notif', label: T.notif.title }] },{ label: T.plannerGroups.calendars, sections: [{ id: 's-cal', label: T.calTitle }] },{ label: T.plannerGroups.data, sections: [{ id: 's-data', label: T.yourData },{ id: 's-tour', label: T.tourSettings },{ id: 's-about', label: A.source }] }];
  const tabs = [
    { id: 'planner', href: '/settings', label: A.tabPlanner },
    { id: 'account', href: '/settings/account', label: A.tabAccount },
    ...(user.isAdmin ? [{ id: 'server', href: '/settings/server', label: A.tabServer }] : []),
  ];

  return (
    <>
      <div className="title-row">
        <div>
          <h1>{T.settingsTitle}</h1>
          <p className="sub">{tab === 'planner' ? T.savesAsYouGo : `${user.name} · ${user.email}`}</p>
        </div>
      </div>
      {user.isAdmin && tab !== 'server' && <p><a href="/settings/status" onClick={onLinkClick}>{T.serverStatus.title}</a></p>}
      <nav className="tabs" aria-label={T.settingsTitle}>
        {tabs.map((x) => <a key={x.id} href={x.href} onClick={onLinkClick} aria-current={tab === x.id ? 'page' : undefined} aria-selected={tab === x.id}>{x.label}</a>)}
      </nav>

      {tab === 'account' ? <AccountSettings /> : tab === 'server' ? <ServerSettings /> : (
      <div className="settings-layout"><nav className="settings-index" id="settings-index" tabIndex={-1} aria-label={T.sectionNav}><b>{T.sectionNav}</b><div className="settings-section-links">{groups.map(g => <div key={g.label}><b>{g.label}</b>{g.sections.map(x => <a key={x.id} href={'#' + x.id}>{x.label}</a>)}</div>)}</div></nav><div className="settings" onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('a[href="#settings-index"]')) document.getElementById('settings-index')?.focus();

      }}>
        <h2 className="settings-group">{T.plannerGroups.general}</h2>
        <section className="set-row" aria-labelledby="s-lang">
          <div className="about">
            <h2 id="s-lang" tabIndex={-1}>{T.language}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.languageAbout}</p>
          </div>
          <div className="set-panel">
            <Segmented role="group" aria-labelledby="s-lang">
              <button type="button" lang="en" aria-pressed={getLang() === 'en'} onClick={() => switchLang('en')}>English</button>
              <button type="button" lang="tr" aria-pressed={getLang() === 'tr'} onClick={() => switchLang('tr')}>Türkçe</button>
            </Segmented>
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-theme">
          <div className="about">
            <h2 id="s-theme" tabIndex={-1}>{T.appearance}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.appearanceAbout}</p>
          </div>
          <div className="set-panel">
            <div className="field">
              <label><input type="checkbox" checked={settings.phoneQuickCapture !== false} onChange={e => update(s => ({ ...s, phoneQuickCapture: e.target.checked }))} />{captureWords.preference}</label>
              <span className="label" id="s-colour">{T.themeLabel}</span>
              <Segmented role="group" aria-labelledby="s-colour">
                {(['light', 'dark', 'system'] as ThemePref[]).map((p) => (
                  <button key={p} type="button" aria-pressed={theme === p} onClick={() => { setThemePref(p); setTheme(p); }}>
                    {p === 'light' ? T.themeLight : p === 'dark' ? T.themeDark : T.themeSystem}
                  </button>
                ))}
              </Segmented>
            </div>
            <div className="field">
              <span className="label" id="s-motion">{T.motionLabel}</span>
              <Segmented role="group" aria-labelledby="s-motion">
                {(['system', 'full', 'reduce'] as MotionPref[]).map((p) => (
                  <button key={p} type="button" aria-pressed={motion === p} onClick={() => { setMotionPref(p); setMotion(p); }}>
                    {p === 'full' ? T.motionFull : p === 'reduce' ? T.motionReduce : T.themeSystem}
                  </button>
                ))}
              </Segmented>
              <p className="hint">{T.motionAbout}</p>
            </div>
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-features">
          <div className="about">
            <h2 id="s-features" tabIndex={-1}>{T.featuresTitle}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.featuresAbout}</p>
          </div>
          <div className="set-panel features">
            <small className="muted" data-testid="feature-note">{T.featureOffNote}</small>
            {FEATURES.map((f) => (
              <label key={f} className="switch-row feature-row">
                <input type="checkbox" className="switch" checked={featureOn(settings, f)}
                  onChange={(e) => update((s) => ({ ...s, features: { ...s.features, [f]: e.target.checked } }))} />
                <span><b>{T.featureNames[f][0]}</b><small className="muted">{T.featureNames[f][1]}</small></span>
              </label>
            ))}
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-install">
          <div className="about">
            <h2 id="s-install" tabIndex={-1}>{T.installTitle}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.installAbout}</p>
          </div>
          <div className="set-panel">
            {inst.installed ? <p>{T.installedNote}</p>
              : inst.canPrompt ? <div><button type="button" className="btn primary" onClick={() => inst.install()}>{T.installBtn}</button></div>
              : <p className="muted">{isIOS() ? T.iosHint : T.otherHint}</p>}
            {'Notification' in window && (
              perm === 'granted' ? <p className="muted">{T.notifyOn}</p>
                : perm === 'denied' ? <p className="muted">{T.notifyBlocked}</p>
                : <div><button type="button" className="btn" onClick={() => Notification.requestPermission().then(setPerm)}>{T.notifyBtn}</button></div>
            )}
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-start-screen"><div className="about"><h2 id="s-start-screen">{T.startScreen}</h2></div><div className="set-panel"><select className="input" aria-label={T.startScreen} value={settings.startScreen ?? 'home'} onChange={e => update(s => ({ ...s, startScreen: e.target.value as 'home' | 'day' }))}><option value="home">{T.nav.home}</option><option value="day">{T.nav.today}</option></select></div></section>
        <h2 className="settings-group">{T.plannerGroups.day}</h2>
        <section className="set-row" aria-labelledby="s-block-length"><div className="about"><h2 id="s-block-length">{T.blockLength}</h2></div><div className="set-panel"><select className="input" aria-label={T.blockLength} value={settings.defaultBlockMinutes ?? ''} onChange={e => update(s => ({ ...s, defaultBlockMinutes: e.target.value ? Number(e.target.value) as 15 | 30 | 45 | 60 | 90 : undefined }))}><option value="">{T.blockLength}</option>{[15,30,45,60,90].map(n => <option key={n} value={n}>{n}</option>)}</select></div></section>
        <section className="set-row" aria-labelledby="s-week-start">
          <div className="about"><h2 id="s-week-start">{T.firstDayOfWeek}</h2></div>
          <div className="set-panel"><Segmented role="group" aria-labelledby="s-week-start">
            {([1, 0, 6] as const).map(day => <button key={day} type="button" aria-pressed={(settings.weekStart ?? 1) === day} onClick={() => update(s => ({ ...s, weekStart: day }))}>{new Intl.DateTimeFormat(T.locale, { weekday: 'long' }).format(new Date(2026, 10, 22 + day))}</button>)}
          </Segmented></div>
        </section>
        <section className="set-row" aria-labelledby="s-hours">
          <div className="about">
            <h2 id="s-hours" tabIndex={-1}>{T.workday}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.workdayAbout}</p>
          </div>
          <div className="set-panel">
            <Segmented role="group" aria-labelledby="s-hours">
              <button type="button" aria-pressed={!settings.wholeDay} onClick={() => update((s) => ({ ...s, wholeDay: false }))}>{T.setHours}</button>
              <button type="button" aria-pressed={!!settings.wholeDay} onClick={() => update((s) => ({ ...s, wholeDay: true }))}>{T.wholeDay}</button>
            </Segmented>
            {settings.wholeDay ? <p className="muted">{T.wholeDayAbout}</p> : (
            <div className="hours-row">
              <div className="field">
                <label htmlFor="s-start">{T.startsAt}</label>
                <select id="s-start" className="input num" value={settings.startHour}
                  onChange={(e) => update((s) => ({ ...s, startHour: Number(e.target.value), endHour: Math.max(s.endHour, Number(e.target.value) + 1) }))}>
                  {hours.slice(0, 24).map((h) => <option key={h} value={h}>{clock(h * 60)}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="s-end">{T.endsAt}</label>
                <select id="s-end" className="input num" value={settings.endHour} onChange={(e) => update((s) => ({ ...s, endHour: Number(e.target.value) }))}>
                  {hours.filter((h) => h > settings.startHour).map((h) => <option key={h} value={h}>{clock(h * 60)}</option>)}
                </select>
              </div>
              <span className="muted" style={{ paddingBottom: 9 }}>{T.hoursADay(settings.endHour - settings.startHour)}</span>
            </div>
            )}
            <div className="hours-row">
              <div className="field">
                <label htmlFor="s-daystart">{T.dayStartsAt}</label>
                <select id="s-daystart" className="input num" value={settings.dayStart ?? 0}
                  onChange={(e) => { const m = Number(e.target.value); update((s) => { const { dayStart: _, ...rest } = s; return m ? { ...rest, dayStart: m } : rest; }); }}>
                  {[0, 1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h * 60}>{clock(h * 60)}</option>)}
                </select>
              </div>
              <span className="muted" style={{ paddingBottom: 9 }}>{T.dayStartAbout}</span>
            </div>
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-sched">
          <div className="about">
            <h2 id="s-sched" tabIndex={-1}>{T.scheduleTitle}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.scheduleAbout}</p>
          </div>
          <div className="set-panel">
            {(settings.schedule ?? []).length === 0 && <div className="empty">{T.scheduleNone}</div>}
            <div><button type="button" className="btn" onClick={() => setImporting(true)}>{T.schedImport.open}</button></div>
            <ScheduleImport open={importing} onClose={() => setImporting(false)} onAdd={(add) => {
              update((s) => ({ ...s, schedule: [...(s.schedule ?? []), ...add] }));
              offerUndo(T.schedImport.added(add.length), () => update((s) => ({ ...s, schedule: (s.schedule ?? []).filter((x) => !add.some((a) => a.id === x.id)) })));
            }} />
            {[...(settings.schedule ?? [])].sort((a, b) => a.start - b.start).map((r) => {
              const setRep = (patch: Partial<Repeat>) => update((s) => ({ ...s, schedule: (s.schedule ?? []).map((x) => (x.id === r.id ? { ...x, ...patch } : x)) }));
              return (
                <div className="tpl-set" key={r.id}>
                  <div className="tpl-set-top">
                    <input className="input" aria-label={T.whatFor} value={r.label} placeholder={T.untitledBlock} onChange={(e) => setRep({ label: e.target.value })} />
                    <span className="muted num">{clock(r.start)}–{clock(r.end)} · {r.subject ? `${r.subject} · ` : ''}{T.kinds[r.kind].name}{(r.every ?? 1) > 1 ? ` · ${T.everyOtherWeek}` : ''}</span>
                    <button type="button" className="btn ghost icon" aria-label={T.scheduleRemove(r.label || T.untitledBlock)}
                      onClick={() => {
                        const at = (settings.schedule ?? []).findIndex((x) => x.id === r.id);
                        update((s) => ({ ...s, schedule: (s.schedule ?? []).filter((x) => x.id !== r.id) }));
                        offerUndo(T.deleted(r.label || T.untitledBlock), () => update((s) => ({ ...s, schedule: insertAt(s.schedule ?? [], at, r) })));
                      }}><IconX /></button>
                  </div>
                  <DayChips days={r.days} onChange={(days) => (days.length ? setRep({ days }) : undefined)} label={T.repeatWeekly} />
                </div>
              );
            })}
          </div>
        </section>
        <ScheduleExceptions settings={settings} update={update} />
        <section className="set-row" aria-labelledby="s-carry">
          <div className="about">
            <h2 id="s-carry" tabIndex={-1}>{T.carryTitle}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.carryAbout}</p>
          </div>
          <div className="set-panel">
            <label className="switch-row"><input type="checkbox" className="switch" checked={!!settings.unifiedTasks} onChange={e => update(s => ({ ...s, unifiedTasks: e.target.checked }))} />{T.unifiedTasks}</label>
            <Segmented role="group" aria-labelledby="s-carry">
              <button type="button" aria-pressed={(settings.carryTasks ?? 'ask') === 'ask'} onClick={() => update((s) => ({ ...s, carryTasks: 'ask' }))}>{T.carryAsk}</button>
              <button type="button" aria-pressed={settings.carryTasks === 'auto'} onClick={() => update((s) => ({ ...s, carryTasks: 'auto' }))}>{T.carryAuto}</button>
            </Segmented>
          </div>
        </section>
  <h2 className="settings-group">{T.plannerGroups.focus}</h2>
        <section className="set-row" aria-labelledby="s-remind">
          <div className="about">
            <h2 id="s-remind" tabIndex={-1}>{T.remindTitle}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.remindAbout}</p>
          </div>
          <div className="set-panel">
            <Segmented role="group" aria-labelledby="s-remind">
              {([null, 0, 5, 10] as (number | null)[]).map((v) => (
                <button key={String(v)} type="button" aria-pressed={(settings.reminders?.before ?? null) === v}
                  onClick={() => {
                    update((s) => ({ ...s, reminders: { autoFocus: s.reminders?.autoFocus ?? false, before: v } }));
                    if (v != null && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().then(setPerm);
                  }}>
                  {v == null ? T.remindOff : v === 0 ? T.remindAt : T.remindBefore(v)}
                </button>
              ))}
            </Segmented>
            <PushSetting />
            <label className="switch-row">
              <input type="checkbox" className="switch" checked={settings.reminders?.autoFocus ?? false}
                onChange={(e) => update((s) => ({ ...s, reminders: { before: s.reminders?.before ?? null, autoFocus: e.target.checked } }))} />
              {T.autoFocusLbl}
            </label>
            {settings.reminders?.before != null && 'Notification' in window && perm !== 'granted' && (
              <p className="muted">{perm === 'denied' ? T.notifyBlocked : <button type="button" className="btn" onClick={() => Notification.requestPermission().then(setPerm)}>{T.notifyBtn}</button>}</p>
            )}
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-quiet"><div className="about"><h2 id="s-quiet">{T.quietHours}</h2></div><div className="set-panel"><label><input type="checkbox" checked={settings.quietHours?.enabled ?? false} onChange={e => update(s => ({ ...s, quietHours: { from: '22:00', to: '07:00', ...s.quietHours, enabled: e.target.checked } }))} />{T.quietHours}</label>{(['from','to'] as const).map(key => <input key={key} className="input" type="time" aria-label={T.quietHours + ' ' + (key === 'from' ? T.workday : T.quietHours)} value={settings.quietHours?.[key] ?? (key === 'from' ? '22:00' : '07:00')} onChange={e => update(s => ({ ...s, quietHours: { enabled: false, from: '22:00', to: '07:00', ...s.quietHours, [key]: e.target.value } }))} />)}</div></section>
        <section className="set-row" aria-labelledby="s-notif">
          <div className="about">
            <h2 id="s-notif" tabIndex={-1}>{T.notif.title}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.notif.about}</p>
          </div>
          <div className="set-panel">
            <NotificationSettings />
          </div>
        </section>


        <h2 className="settings-group">{T.plannerGroups.calendars}</h2>
        <Calendars />
        <h2 className="settings-group">{T.plannerGroups.data}</h2>
        <section className="set-row" aria-labelledby="s-data">
          <div className="about">
            <h2 id="s-data" tabIndex={-1}>{T.yourData}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.dataAbout}</p>
          </div>
          <div className="set-panel">
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a className="btn" href="/api/export" download>{T.download}</a>
              <ExportDownloads />
              <TaskImport />
              <button type="button" className="btn" disabled={restoreBusy} onClick={() => file.current?.click()}>{T.importBackup}</button>
              <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = ''; }} />
            </div>
            {preview && <div className="panel" data-testid="restore-preview" aria-busy={restoreBusy}>
              <h3>{T.restorePreview}</h3>
              <p>{T.restoreCount(preview.count)}</p>
              <p>{T.restoreDates}: {preview.dates.length ? `${preview.dates[0]} ? ${preview.dates[preview.dates.length - 1]}` : T.restoreNoDays}</p>
              <p>{T.restoreKinds}: {preview.kinds.map((k) => T.restoreKindNames[k]).join(', ') || T.restoreNoDays}</p>
              <p className="notice">{T.restoreWarning}</p>
              <button type="button" className="btn primary" disabled={restoreBusy} onClick={() => void confirmImport()}>{T.restoreConfirm}</button>{' '}
              <button type="button" className="btn" disabled={restoreBusy} onClick={() => { setPreview(null); setImportError(false); }}>{T.cancel}</button>
            </div>}
            {importError && <p className="notice" role="alert">{T.restoreError}</p>}
            {imported && <span className="muted" role="status">{imported}</span>}
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-tour">
          <div className="about">
            <h2 id="s-tour" tabIndex={-1}>{T.tourSettings}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{T.tourAbout}</p>
          </div>
          <div className="set-panel">
            <div className="settings-actions"><button type="button" className="btn" onClick={() => { update((s) => ({ ...s, setupDone: true, tourDone: false })); navigate(`/day/${today()}`); }}>{T.showTour}</button>
              <button type="button" className="btn" onClick={() => update((x) => ({ ...x, setupDone: false, tourDone: false, setupAgain: true }))}>{T.runSetup}</button></div>
            <p className="hint">{T.keysHint}</p>
          </div>
        </section>
        <section className="set-row" aria-labelledby="s-about">
          <div className="about">
            <h2 id="s-about" tabIndex={-1}>{A.source}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
            <p>{A.sourceAbout}</p>
          </div>
          <div className="set-panel">
            <div><a className="btn" href={source} target="_blank" rel="noreferrer">{A.source}</a></div>
          </div>
        </section>

      </div></div>
      )}
    </>
  );
}

/** Calendars to plan around: read-only feeds, checked before they are kept. */
function Calendars() {
  const T = useT();
  const { settings, update } = useSettings();
  const cals = settings.calendars ?? [];
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [state, setState] = useState<{ busy?: boolean; error?: string; added?: number } | null>(null);
  const failing = useCalendarErrors();
  const [refreshed, setRefreshed] = useState<number | null>(null);
  const add = async () => {
    setState({ busy: true });
    try {
      const r = await api.checkCalendar(url.trim(), viewerZone());
      update((s) => ({ ...s, calendars: [...(s.calendars ?? []), { id: uid(), name: name.trim() || new URL(url.trim().replace(/^webcals?:/i, 'https:')).hostname, url: url.trim() }] }));
      refreshCalendars();
      setName(''); setUrl(''); setState({ added: r.upcoming });
    } catch (e) {
      const code = e instanceof ApiError ? e.code.replace(/^cal-/, '') : 'unreachable';
      setState({ error: T.calErrors[code] ?? T.calErrors.unreachable });
    }
  };
  return (
    <section className="set-row" aria-labelledby="s-cal">
      <div className="about">
        <h2 id="s-cal" tabIndex={-1}>{T.calTitle}</h2><a className="settings-back" href="#settings-index">{T.backSections}</a>
        <p>{T.calAbout}</p>
      </div>
      <div className="set-panel">
        {!!cals.length && <div><button className="btn" disabled={state?.busy} onClick={async () => { setState({ busy: true }); try { const result = await api.refreshCalendarFeeds(); refreshCalendars(); if (result.errors.length) setState({ error: result.errors.map(e => (cals.find(c => c.id === e.id)?.name ?? '') + ': ' + (T.calErrors[e.error] ?? T.calErrors.unreachable)).join('; ') }); else { setState(null); setRefreshed(result.updatedAt); } } catch { setState({ error: T.calErrors.unreachable }); } }}>{T.refreshNow}</button>{refreshed && <p role="status">{T.lastUpdated}: {new Date(refreshed).toLocaleString(T.locale)}</p>}</div>}
        {cals.length === 0 ? <p className="muted">{T.calNone}</p> : (
          <div className="cal-list">
            {cals.map((c) => (
              <div className="cal-row" key={c.id}>
                <IconCalendar />
                <div><b>{c.name}</b><small>{failing.has(c.id) ? T.calFailing : hostOf(c.url)}</small></div>
                <button type="button" className="btn ghost icon" aria-label={T.calRemove(c.name)}
                  onClick={() => {
                    const at = cals.findIndex((x) => x.id === c.id);
                    update((s) => ({ ...s, calendars: (s.calendars ?? []).filter((x) => x.id !== c.id) }));
                    refreshCalendars();
                    offerUndo(T.deleted(c.name), () => { update((s) => ({ ...s, calendars: insertAt(s.calendars ?? [], at, c) })); refreshCalendars(); });
                  }}><IconX /></button>
              </div>
            ))}
          </div>
        )}
        <form className="cal-form" onSubmit={(e) => { e.preventDefault(); if (!state?.busy) add(); }}>
          <div className="field">
            <label htmlFor="cal-name">{T.calName}</label>
            <input id="cal-name" className="input" maxLength={40} placeholder={T.calNamePh} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field grow">
            <label htmlFor="cal-url">{T.calUrl}</label>
            <input id="cal-url" className="input" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
              value={url} onChange={(e) => { setUrl(e.target.value); setState(null); }} />
          </div>
          <button type="submit" className="btn" disabled={!url.trim() || state?.busy}>{state?.busy ? T.calChecking : T.calAdd}</button>
        </form>
        {state?.error && <p className="err-line" role="alert">{state.error}</p>}
        {state?.added != null && <p className="ok-line" role="status">{T.calAdded(state.added)}</p>}
        <p className="hint">{T.calHowTo}</p>
      </div>
    </section>
  );
}

const hostOf = (u: string) => { try { return new URL(u.replace(/^webcals?:/i, 'https:')).hostname; } catch { return u; } };

/** Which linked calendars failed to load today (to say so beside them). */
function useCalendarErrors() {
  const d = today();
  const data = useCalendar(d, d);
  return new Set((data?.errors ?? []).map((e) => e.id));
}
