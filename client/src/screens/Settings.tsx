import { settingMetadata } from '../lib/settingMetadata';
import { SettingsSearch } from '../components/SettingsSearch';
import { confirmAction } from '../components/ConfirmDialog';
import { TimeSelect } from '../components/TimeSelect';
import { ActionRow, MenuButton, SettingDisclosure, SettingRow, Switch, SwitchRow } from '../components/SettingRow';
import { SettingsGroup } from '../components/SettingsGroup';
import { DayChips } from '../components/TemplatesDialog';
import { SettingsIndex } from '../components/SettingsIndex';
import { TaskImport } from './TaskImport';

import { FocusSessionsExport, useExportDownload } from './Publication';
import { useEffect, useRef, useState } from 'react';
import { SettingsContext, useSettings } from '../App';
import { SettingsDrafts, useSettingsDraft, useSettingsDraftStatus } from '../lib/settingsDraft';
import { NotificationSettings } from '../components/NotificationSettings';
import { IconCalendar, IconX } from '../components/Icons';
import { api, ApiError, type CalendarFeedState } from '../lib/api';
import { checkCalendar, refreshCalendars, useCalendar, type CalendarCheck } from '../lib/calendar';
import { interruptionReserves } from '../lib/forecast';
import { clock, clockOf, today } from '../lib/dates';
import { navigate, onLinkClick, settingsGroupForSection, usePath } from '../lib/router';
import { useAccount } from '../App';
import { useA } from '../lib/i18n-auth';
import { AccountSettings, ServerSettings } from './AccountSettings';
import { getLang, setLang, useT, type Lang } from '../lib/i18n';
import { getMotionPref, getThemePref, setMotionPref, setThemePref, type MotionPref, type ThemePref } from '../lib/theme';
import { translateDefaults, uid, type Repeat, FEATURES, FEATURE_GROUPS, PERSONA_PRESETS, applyPreset, featureOn, workDaysOf, reviewDayOf } from '../lib/model';
import { ScheduleImport } from './ScheduleImport';
import { Segmented } from '../components/Segmented';
import { insertAt, offerUndo } from '../lib/undo';
import { saveKey, useDoc } from '../lib/useDoc';
import { activeColumn, emptyDay, defaultSettings } from '../lib/model';

function plannerGroup(path: string) {
  const group = path.split('/')[2];
  return ['general', 'day', 'focus', 'calendars', 'data'].includes(group) ? group : settingsGroupForSection(location.hash.slice(1));
}

export function SettingsScreen() {
  return <SettingsDrafts><SettingsDraftBody /></SettingsDrafts>;
}

function SettingsDraftBody() {
  const saved = useSettings();
  const [draft, setDraft] = useState<typeof saved.settings | null>(null);
  // Undo callbacks can outlive the render that offered them.
  const currentSettings = useRef(draft ?? saved.settings);
  currentSettings.current = draft ?? saved.settings;
  const [device, setDevice] = useState(() => {
    if (saved.settings.lang) setLang(saved.settings.lang);
    return { theme: getThemePref(), motion: getMotionPref(), lang: getLang() };
  });
  const initialDevice = useRef(device);
  useEffect(() => {
    sessionStorage.setItem('sc-settings-preview', JSON.stringify(initialDevice.current));
    return () => { sessionStorage.removeItem('sc-settings-preview'); };
  }, []);
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved.settings) || JSON.stringify(device) !== JSON.stringify(initialDevice.current);
  const reset = () => {
    setDraft(null); setThemePref(initialDevice.current.theme); setMotionPref(initialDevice.current.motion); setLang(initialDevice.current.lang); setDevice(initialDevice.current);
  };
  useSettingsDraft('planner', dirty, async () => {
    if (draft) { await saved.update(() => draft); await saveKey('settings'); }
    initialDevice.current = device; sessionStorage.setItem('sc-settings-preview', JSON.stringify(device)); setDraft(null); setDevice({ ...device });
  }, reset);
  useEffect(() => {
    const preview = () => setDevice({ theme: getThemePref(), motion: getMotionPref(), lang: getLang() });
    window.addEventListener('settings-preview', preview);
    return () => window.removeEventListener('settings-preview', preview);
  }, []);
  return <SettingsContext.Provider value={{ settings: draft ?? saved.settings, update: fn => {
    const current = currentSettings.current;
    const next = fn(current);
    if (next.setupDone !== current.setupDone || next.tourDone !== current.tourDone || next.setupAgain !== current.setupAgain) {
      saved.update(s => ({ ...s, setupDone: next.setupDone, tourDone: next.tourDone, setupAgain: next.setupAgain }));
    } else {
      currentSettings.current = next;
      setDraft(next);
    }
  } }}><SettingsContent /></SettingsContext.Provider>;
}

function SettingsContent() {
  const T = useT();
  const draftStatus = useSettingsDraftStatus();
  const A = useA();
  const { user } = useAccount();
  const path = usePath();
  const { status } = useDoc('settings', defaultSettings);
  const previousStatus = useRef(status);
  const [showConflict, setShowConflict] = useState(false);
  useEffect(() => {
    const changed = previousStatus.current !== status;
    previousStatus.current = status;
    if (status !== 'conflict' || !changed) return;
    setShowConflict(true);
    const timer = window.setTimeout(() => setShowConflict(false), 5000);
    return () => window.clearTimeout(timer);
  }, [status]);
  const tab = path === '/settings/account' ? 'account' : (path === '/settings/server' || path === '/settings/status') && user.isAdmin ? 'server' : 'planner';
  const tabs = [
    { id: 'planner', href: '/settings', label: A.tabPlanner },
    { id: 'account', href: '/settings/account', label: A.tabAccount },
    ...(user.isAdmin ? [{ id: 'server', href: '/settings/server', label: A.tabServer }] : []),
  ];
  return (
    <div className="settings-frame">
      <div className="title-row">
        <SettingsSearch />
        <div>
          <h1>{T.settingsTitle}</h1>
          <p className="sub">{tab === 'planner' ? T.settingsDraft.about : `${user.name} · ${user.email}`}</p>
          <span className="settings-save" role="status" aria-live="polite">{draftStatus.dirty || status === 'saved' ? '' : status === 'conflict' && !showConflict ? '' : T.save[status]}</span>
        </div>
      </div>
      <nav className="tabs settings-tabs" aria-label={T.settingsTitle}>
        {tabs.map((x) => <a key={x.id} href={x.href} onClick={onLinkClick} aria-current={tab === x.id ? 'page' : undefined}>{x.label}</a>)}
      </nav>
      {tab === 'account' ? <AccountSettings /> : tab === 'server' ? <ServerSettings focusStatus={path === '/settings/status'} /> : <PlannerSettings />}
    </div>
  );
}

function PlannerSettings() {
  const path = usePath();
  useEffect(() => {
    const reveal = () => {
      if (location.pathname === '/settings' && !location.hash) return;
      const id = location.hash.slice(1) || 'group-' + plannerGroup(location.pathname);
      if (location.pathname === '/settings' && location.hash) history.replaceState(history.state, '', '/settings/' + settingsGroupForSection(id) + location.hash);
      const row = document.getElementById(id);
      row?.scrollIntoView({ block: 'start' });
      if (location.hash) row?.focus({ preventScroll: true });
    };
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [path]);
  const T = useT(), W = T.settingsUi;
  const { settings, update } = useSettings();
  const { value: day } = useDoc('day:' + today(), emptyDay);
  const plannedHours = day ? activeColumn(day).blocks.filter(b => b.kind !== 'personal').reduce((sum, b) => sum + Math.max(0, b.end - b.start), 0) / 60 : 0;
  const { source, mail } = useAccount();
  const theme = getThemePref(), motion = getMotionPref();
  const hours = Array.from({ length: 25 }, (_, h) => h);
  function switchLang(to: Lang) {
    const from = getLang();
    if (from === to) return;
    setLang(to);
    window.dispatchEvent(new Event('settings-preview'));
    update((s) => translateDefaults(s, from, to));
  }
  const onCount = FEATURES.filter((f) => featureOn(settings, f)).length;
  const reminder = settings.reminders?.before ?? null;
  const groups = [
    { id: 'group-general', label: T.plannerGroups.general },
    { id: 'group-day', label: T.plannerGroups.day },
    { id: 'group-focus', label: T.plannerGroups.focus },
    { id: 'group-calendars', label: T.plannerGroups.calendars },
    { id: 'group-data', label: T.plannerGroups.data },
  ];

  return (
    <div className="settings-layout">
      <SettingsIndex label={T.sectionNav} groups={groups} planner />
      <div className="settings" tabIndex={0}>
        <SettingsGroup id="group-general" title={T.plannerGroups.general}>
          <ActionRow id="s-task-settings" {...settingMetadata()['s-task-settings']} href="/tasks#s-task-reminder" />
          <SettingRow id="s-lang" {...settingMetadata()['s-lang']}>
            <Segmented role="group" aria-labelledby="s-lang">
              <button type="button" lang="en" aria-pressed={getLang() === 'en'} onClick={() => switchLang('en')}>English</button>
              <button type="button" lang="tr" aria-pressed={getLang() === 'tr'} onClick={() => switchLang('tr')}>Türkçe</button>
            </Segmented>
          </SettingRow>
          <section className="set-rows" aria-labelledby="s-theme">
            <h3 id="s-theme" className="sr-only">{T.appearance}</h3>
            <SettingRow id="s-colour" {...settingMetadata()['s-colour']}>
                  <Segmented role="group" aria-labelledby="s-colour">
                {(['light', 'dark', 'system'] as ThemePref[]).map(p => <button key={p} type="button" aria-pressed={theme === p} onClick={() => { setThemePref(p); window.dispatchEvent(new Event('settings-preview')); }}>{p === 'light' ? T.themeLight : p === 'dark' ? T.themeDark : T.themeSystem}</button>)}
              </Segmented>
            </SettingRow>
            <SettingRow id="s-motion" {...settingMetadata()['s-motion']}>
              <Segmented role="group" aria-labelledby="s-motion">
                {(['system', 'full', 'reduce'] as MotionPref[]).map(p => <button key={p} type="button" aria-pressed={motion === p} onClick={() => { setMotionPref(p); window.dispatchEvent(new Event('settings-preview')); }}>{p === 'full' ? T.motionFull : p === 'reduce' ? T.motionReduce : T.themeSystem}</button>)}
              </Segmented>
            </SettingRow>
            <SwitchRow id="s-capture" {...settingMetadata()['s-capture']} checked={settings.phoneQuickCapture !== false} onChange={v => update(s => ({ ...s, phoneQuickCapture: v }))} />
          </section>
          <SettingDisclosure id="s-features" {...settingMetadata()['s-features']} about={W.featuresAbout} summary={W.featuresOn(onCount, FEATURES.length)}>
            {(['core', 'study', 'work', 'life'] as const).map((group) => {
              const words = T.featureGroups[group];
              return <section key={group} className="set-feature-group" aria-labelledby={`feature-group-${group}`}>
                <header>
                  <div><h4 id={`feature-group-${group}`}>{words.title}</h4><p>{words.about}</p></div>
                  {group !== 'core' && <button type="button" className="btn sm"
                    disabled={PERSONA_PRESETS[group].every((f) => featureOn(settings, f))}
                    onClick={() => update((s) => ({ ...s, features: applyPreset(s.features, group) }))}>{T.featureGroups[group].preset}</button>}
                </header>
                <div className="set-subs">{FEATURE_GROUPS[group].map((f) => (
                  <label key={f} className="set-sub" data-feature={f}>
                    <span><b id={`feature-${f}`}>{T.featureNames[f][0]}</b><small id={`feature-${f}-about`}>{T.featureNames[f][1]}</small></span>
                    <Switch aria-labelledby={`feature-${f}`} aria-describedby={`feature-${f}-about`} checked={featureOn(settings, f)}
                      onChange={(e) => update((s) => ({ ...s, features: { ...s.features, [f]: e.target.checked } }))} />
                  </label>
                ))}</div>
              </section>;
            })}
          </SettingDisclosure>
          <SettingRow id="s-start-screen" {...settingMetadata()['s-start-screen']}>
            <Segmented role="group" aria-labelledby="s-start-screen">
              {(['home', 'day'] as const).map(v => <button key={v} type="button" aria-pressed={(settings.startScreen ?? 'home') === v} onClick={() => update(s => ({ ...s, startScreen: v }))}>{v === 'home' ? T.nav.home : T.nav.today}</button>)}
            </Segmented>
          </SettingRow>
          <SettingRow id="s-date-format" {...settingMetadata()['s-date-format']}><select className="input" aria-labelledby="s-date-format" aria-describedby="s-date-format-about" value={settings.dateFormat ?? 'language'} onChange={e => update(s => ({...s,dateFormat:e.target.value as typeof s.dateFormat}))}>{(['language','dmy','mdy','iso'] as const).map((f,i) => <option key={f} value={f}>{[T.researchSettings.language,'27.11.2026','11/27/2026','2026-11-27'][i]}</option>)}</select></SettingRow>
<SettingRow id="s-time-format" {...settingMetadata()['s-time-format']}>
            <Segmented role="group" aria-labelledby="s-time-format">
              {(['24h', '12h'] as const).map(f => <button key={f} type="button" aria-pressed={(settings.timeFormat ?? '24h') === f} onClick={() => update(s => ({ ...s, timeFormat: f }))}>{f === '24h' ? T.timeFormat24 : T.timeFormat12}</button>)}
            </Segmented>
          </SettingRow>
<SwitchRow id="s-zone-warning" {...settingMetadata()['s-zone-warning']} checked={settings.warnTimeZoneChange !== false} onChange={v => update(s => ({...s,warnTimeZoneChange:v}))}/>
<SwitchRow id="s-spellcheck" {...settingMetadata()['s-spellcheck']} checked={settings.spellcheckNotes !== false} onChange={v => update(s => ({...s,spellcheckNotes:v}))}/>

        </SettingsGroup>

        <SettingsGroup id="group-day" title={T.plannerGroups.day}>
          <SettingRow id="s-workload" {...settingMetadata()['s-workload']} summary={settings.dailyWorkloadHours ? W.workloadPreview(Math.round(plannedHours * 10) / 10, settings.dailyWorkloadHours) : undefined}>
            <select className="input" aria-labelledby="s-workload" value={settings.dailyWorkloadHours ?? 0} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value) && value >= 0 && value <= 24) update(s => ({...s,dailyWorkloadHours:value})); }}>
              {[...new Set([0,4,5,6,7,8,9,10,12,settings.dailyWorkloadHours ?? 0])].sort((a,b) => a-b).map(n => <option key={n} value={n}>{n === 0 ? W.off : `${n} ${T.serverStatus.hours}`}</option>)}
            </select>
          </SettingRow>
          <SettingRow id="s-workload-reserve" {...settingMetadata()['s-workload-reserve']}>
            <select className="input" aria-labelledby="s-workload-reserve"
              value={interruptionReserves.includes(settings.interruptionReserve ?? 0) ? settings.interruptionReserve ?? 0 : 0}
              onChange={e => update(s => ({ ...s, interruptionReserve: Number(e.target.value) }))}>
              {interruptionReserves.map(percent => <option key={percent} value={percent}>{T.forecast.percent(percent)}</option>)}
            </select>
          </SettingRow>
<SettingRow id="s-block-length" {...settingMetadata()['s-block-length']}>
            <select className="input" aria-labelledby="s-block-length" value={settings.defaultBlockMinutes ?? 30} onChange={e => update(s => ({ ...s, defaultBlockMinutes: Number(e.target.value) as 15 | 30 | 45 | 60 | 90 }))}>
              {[15, 30, 45, 60, 90].map(n => <option key={n} value={n}>{n} {T.serverStatus.minutes}</option>)}
            </select>
          </SettingRow>
          <SettingRow id="s-appointment-buffer" {...settingMetadata()['s-appointment-buffer']}>
            <select className="input" aria-labelledby="s-appointment-buffer" value={settings.appointmentBuffer ?? 0} onChange={e => update(s => ({ ...s, appointmentBuffer: Number(e.target.value) }))}>
              {[0, 5, 10, 15].map(n => <option key={n} value={n}>{n === 0 ? W.off : `${n} ${T.serverStatus.minutes}`}</option>)}
            </select>
          </SettingRow>
          <SettingRow id="s-week-start" {...settingMetadata()['s-week-start']}>
            <Segmented role="group" aria-labelledby="s-week-start">
              {([1, 0, 6] as const).map(day => <button key={day} type="button" aria-pressed={(settings.weekStart ?? 1) === day} onClick={() => update(s => ({ ...s, weekStart: day }))}>{new Intl.DateTimeFormat(T.locale, { weekday: 'long' }).format(new Date(2026, 10, 22 + day))}</button>)}
            </Segmented>
          </SettingRow>
          <SettingRow id="s-work-days" {...settingMetadata()['s-work-days']}>
            <div className="segmented set-days" role="group" aria-labelledby="s-work-days">
              {Array.from({ length: 7 }, (_, i) => ((settings.weekStart ?? 1) + i) % 7).map(day => {
                const on = workDaysOf(settings).includes(day);
                return <button key={day} type="button" aria-pressed={on} data-day={day}
                  onClick={() => update(s => { const cur = workDaysOf(s), { notify, ...rest } = s; const next = on ? cur.filter(x => x !== day) : [...cur, day].sort((a, b) => a - b); return { ...rest, ...(notify ? { notify: { ...notify, weekends: undefined } } : {}), workDays: next }; })}>
                  {new Intl.DateTimeFormat(T.locale, { weekday: 'short' }).format(new Date(2026, 10, 22 + day))}
                </button>;
              })}
            </div>
          </SettingRow>
          <SettingRow id="s-review-day" {...settingMetadata()['s-review-day']}>
            <select className="input" aria-labelledby="s-review-day" value={reviewDayOf(settings)} onChange={e => update(s => ({ ...s, reviewDay: Number(e.target.value) }))}>
              {Array.from({ length: 7 }, (_, i) => ((settings.weekStart ?? 1) + i) % 7).map(day => <option key={day} value={day}>{new Intl.DateTimeFormat(T.locale, { weekday: 'long' }).format(new Date(2026, 10, 22 + day))}</option>)}
            </select>
          </SettingRow>
          {mail && <SwitchRow id="s-weekly-mail" {...settingMetadata()['s-weekly-mail']} checked={!!settings.weeklyMail} onChange={weeklyMail => update(s => ({ ...s, weeklyMail }))} />}
          <SettingRow id="s-hours" title={settingMetadata()['s-hours'].title} about={`${W.hoursAbout} · ${W.hoursSummary(settings.wholeDay ? 24 : settings.endHour - settings.startHour)}`} className="set-hours">
            <span className="set-range">
              <select id="s-start" className="input num time" aria-label={T.startsAt} value={settings.startHour}
                onChange={(e) => update((s) => ({ ...s, startHour: Number(e.target.value), endHour: Math.max(s.endHour, Number(e.target.value) + 1) }))}>
                {hours.slice(0, 24).map((h) => <option key={h} value={h}>{clock(h * 60)}</option>)}
              </select>
              <span aria-hidden="true">–</span>
              <select id="s-end" className="input num time" aria-label={T.endsAt} value={settings.wholeDay ? "whole" : settings.endHour} onChange={(e) => update((s) => e.target.value === "whole" ? ({ ...s, wholeDay: true }) : ({ ...s, wholeDay: false, endHour: Number(e.target.value) }))}>
                {hours.filter((h) => h > settings.startHour).map((h) => <option key={h} value={h}>{clock(h * 60)}</option>)}
                <option value="whole">{T.dayOff.end}</option>
              </select>
            </span>
          </SettingRow>
          <SettingRow id="s-daystart-title" {...settingMetadata()['s-daystart-title']}>
            <select id="s-daystart" className="input num" aria-labelledby="s-daystart-title" value={settings.dayStart ?? 0}
              onChange={(e) => { const m = Number(e.target.value); update((s) => { const { dayStart: _, ...rest } = s; return m ? { ...rest, dayStart: m } : rest; }); }}>
              {[0, 1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h * 60}>{clock(h * 60)}</option>)}
            </select>
          </SettingRow>
          <WeeklySchedule />

          <SettingRow id="s-carry" {...settingMetadata()['s-carry']}>
            <Segmented role="group" aria-labelledby="s-carry">
              <button type="button" aria-pressed={(settings.carryTasks ?? 'ask') === 'ask'} onClick={() => update((s) => ({ ...s, carryTasks: 'ask' }))}>{T.carryAsk}</button>
              <button type="button" aria-pressed={settings.carryTasks === 'auto'} onClick={() => update((s) => ({ ...s, carryTasks: 'auto' }))}>{T.carryAuto}</button>
            </Segmented>
          </SettingRow>
          <SwitchRow id="s-unified" {...settingMetadata()['s-unified']} checked={!!settings.unifiedTasks} onChange={v => update(s => ({ ...s, unifiedTasks: v }))} />
        </SettingsGroup>

        <SettingsGroup id="group-focus" title={T.plannerGroups.focus}>
          <ActionRow id="s-focus-durations" {...settingMetadata()['s-focus-durations']} href="/focus#s-focus" />
          <SettingRow id="s-remind" {...settingMetadata()['s-remind']}>
            <select className="input" aria-labelledby="s-remind" value={reminder == null ? '' : String(reminder)} onChange={(e) => {
              const v = e.target.value === '' ? null : Number(e.target.value);
              update((s) => ({ ...s, reminders: { autoFocus: s.reminders?.autoFocus ?? false, before: v } }));
            }}>
              {([null, 0, 5, 10, 15, 30] as (number | null)[]).map((v) => <option key={String(v)} value={v == null ? '' : v}>{v == null ? T.remindOff : v === 0 ? T.remindAt : T.remindBefore(v)}</option>)}
            </select>
          </SettingRow>
          <SettingRow id="s-quiet" {...settingMetadata()['s-quiet']} className="quiet" inline
            body={settings.quietHours?.enabled && (
              <span className="set-range">
                <TimeSelect aria-label={`${T.quietHours}: ${T.startsAt}`}
                  value={settings.quietHours?.from ?? '22:00'} onChange={v => update(s => ({ ...s, quietHours: { enabled: false, to: '07:00', ...s.quietHours, from: v } }))} />
                <span aria-hidden="true">–</span>
                <TimeSelect aria-label={`${T.quietHours}: ${T.endsAt}`}
                  value={settings.quietHours?.to ?? '07:00'} onChange={v => update(s => ({ ...s, quietHours: { enabled: false, from: '22:00', ...s.quietHours, to: v } }))} />
              </span>
            )}>
            <Switch aria-labelledby="s-quiet" checked={settings.quietHours?.enabled ?? false} onChange={e => update(s => ({ ...s, quietHours: { from: '22:00', to: '07:00', ...s.quietHours, enabled: e.target.checked } }))} />
          </SettingRow>
          <SettingRow id="s-quiet-closed" {...settingMetadata()['s-quiet-closed']} inline>
            <Switch aria-labelledby="s-quiet-closed" checked={!!settings.quietAfterShutdown} onChange={e => update(s => ({ ...s, quietAfterShutdown: e.target.checked || undefined }))} />
          </SettingRow>
          <NotificationSettings />
        </SettingsGroup>

        <SettingsGroup id="group-calendars" title={T.plannerGroups.calendars}>
          <Calendars />
        </SettingsGroup>

        <SettingsGroup id="group-data" title={T.plannerGroups.data}>
          <ActionRow id="s-reset-settings" {...settingMetadata()['s-reset-settings']} onClick={() => { void confirmAction(T.settingsSuggestions.reset, T.settingsSuggestions.resetConfirm, T.settingsDraft.reset, T.cancel).then(accepted => { if (accepted) update(s => resetPreferences(s)); }); }} />
          <DataRows />
          <section className="set-rows" aria-labelledby="s-tour">
            <h3 id="s-tour" className="sr-only">{T.tourSettings}</h3>
            <SettingRow id="s-getting-started" {...settingMetadata()['s-getting-started']}><MenuButton label={T.gettingStartedMenu} title={T.gettingStarted} items={[
              { key: 'tour', label: T.showTour, onSelect: () => { update(s => ({ ...s, setupDone: true, tourDone: false })); navigate(`/day/${today()}`); } },
              { key: 'setup', label: T.reviewSetup, onSelect: () => update(s => ({ ...s, setupDone: false, tourDone: false, setupAgain: true })) },
            ]} /></SettingRow>
            <ActionRow id="s-keys" {...settingMetadata()['s-keys']} onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }))} />
          </section>
          <ActionRow id="s-about" {...settingMetadata()['s-about']} href={source} external />
        </SettingsGroup>
      </div>
    </div>
  );
}

/** Repeating blocks: how many, an import, and the list to adjust days or stop one. */
function WeeklySchedule() {
  const T = useT(), W = T.settingsUi;
  const { settings, update } = useSettings();
  const [importing, setImporting] = useState(false);
  const list = [...(settings.schedule ?? [])].sort((a, b) => a.start - b.start);
  const importer = <ScheduleImport open={importing} onClose={() => setImporting(false)} onAdd={(add) => {
    update((s) => ({ ...s, schedule: [...(s.schedule ?? []), ...add] }));
    offerUndo(T.schedImport.added(add.length), () => update((s) => ({ ...s, schedule: (s.schedule ?? []).filter((x) => !add.some((a) => a.id === x.id)) })));
  }} />;
  const importButton = <button type="button" className="btn" aria-label={T.schedImport.open} title={T.schedImport.open} onClick={() => setImporting(true)}>{W.importTimetable}</button>;
  if (!list.length) return <SettingRow id="s-sched" {...settingMetadata()['s-sched']} summary={T.settingSummary.repeats(0)}>{importButton}{importer}</SettingRow>;
  return (
    <SettingDisclosure id="s-sched" {...settingMetadata()['s-sched']} summary={T.settingSummary.repeats(list.length)} actions={<>{importButton}{importer}</>}>
      <p className="set-note">{W.scheduleHint}</p>
      <div className="set-list">
        {list.map((r) => {
          const setRep = (patch: Partial<Repeat>) => update((s) => ({ ...s, schedule: (s.schedule ?? []).map((x) => (x.id === r.id ? { ...x, ...patch } : x)) }));
          return (
            <div className="set-item repeat-item" key={r.id}>
              <input className="input" aria-label={T.whatFor} value={r.label} placeholder={T.untitledBlock} onChange={(e) => setRep({ label: e.target.value })} />
              <span className="muted num">{clock(r.start)}–{clock(r.end)} · {r.subject ? `${r.subject} · ` : ''}{T.kinds[r.kind].name}{(r.every ?? 1) > 1 ? ` · ${T.everyOtherWeek}` : ''}</span>
              <DayChips days={r.days} onChange={(days) => (days.length ? setRep({ days }) : undefined)} label={T.repeatWeekly} />
              <button type="button" className="btn ghost icon" aria-label={T.scheduleRemove(r.label || T.untitledBlock)}
                onClick={() => {
                  const at = (settings.schedule ?? []).findIndex((x) => x.id === r.id);
                  update((s) => ({ ...s, schedule: (s.schedule ?? []).filter((x) => x.id !== r.id) }));
                  offerUndo(T.deleted(r.label || T.untitledBlock), () => update((s) => ({ ...s, schedule: insertAt(s.schedule ?? [], at, r) })));
                }}><IconX /></button>
            </div>
          );
        })}
      </div>
    </SettingDisclosure>
  );
}

/** Download and import, one row each; the restore preview and the task import open below their row. */
function DataRows() {
  const T = useT(), W = T.settingsUi;
  const [preview, setPreview] = useState<{ data: unknown; count: number; dates: string[]; kinds: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [imported, setImported] = useState<string | null>(null);
  const [tasks, setTasks] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const exporter = useExportDownload();

  async function read(f: File) {
    setImported(null); setPreview(null); setError(false);
    try {
      const data = JSON.parse(await f.text());
      const docs = data?.docs;
      if (!Array.isArray(docs) || !docs.every((d) => d && typeof d.key === 'string' && /^(day:\d{4}-\d{2}-\d{2}|week:\d{4}-W\d{2}|month:\d{4}-\d{2}|quarter:\d{4}-Q[1-4]|year:\d{4}|settings|inbox|boards)$/.test(d.key) && d.value && typeof d.value === 'object')) throw new Error();
      setPreview({ data, count: docs.length, dates: docs.filter((d) => d.key.startsWith('day:')).map((d) => d.key.slice(4)).sort(), kinds: [...new Set<string>(docs.map((d) => d.key.split(':')[0]))] });
    } catch { setError(true); }
  }
  async function restore() {
    if (!preview || busy) return;
    setBusy(true);
    try {
      const res = await api.import(preview.data);
      setImported(T.imported(res.count)); setPreview(null);
      setTimeout(() => location.reload(), 900);
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  const body = (tasks || preview || error || imported) && <>
    {tasks && <TaskImport onClose={() => setTasks(false)} />}
    {preview && <div className="set-form" data-testid="restore-preview" aria-busy={busy}>
      <h4>{T.restorePreview}</h4>
      <p>{T.restoreCount(preview.count)} · {T.restoreDates}: {preview.dates.length ? `${preview.dates[0]} – ${preview.dates[preview.dates.length - 1]}` : T.restoreNoDays}</p>
      <p>{T.restoreKinds}: {preview.kinds.map((k) => T.restoreKindNames[k]).join(', ') || T.restoreNoDays}</p>
      <p className="notice">{T.restoreWarning}</p>
      <div className="row-actions">
        <button type="button" className="btn primary" disabled={busy} onClick={() => void restore()}>{T.restoreConfirm}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => { setPreview(null); setError(false); }}>{T.cancel}</button>
      </div>
    </div>}
    {error && <p className="err-line" role="alert">{T.restoreError}</p>}
    {imported && <p className="set-note" role="status">{imported}</p>}
  </>;
  return (
    <section className="set-rows" aria-labelledby="s-data">
      <h3 id="s-data" className="sr-only">{T.yourData}</h3>
      <SettingRow id="s-download" {...settingMetadata()['s-download']} inline body={exporter.error && <p className="err-line" role="alert">{T.publication.error}</p>}>
        <MenuButton label={W.downloadMenu} title={W.downloadTitle} disabled={exporter.busy} items={[
          { key: 'json', label: W.downloadBackup, hint: W.downloadHints.json, href: '/api/export', download: true },
          ...(['markdown', 'blocks', 'metrics'] as const).map((f) => ({ key: f, label: { markdown: W.downloadMarkdown, blocks: W.downloadBlocks, metrics: W.downloadMetrics }[f], hint: W.downloadHints[f], onSelect: () => void exporter.download(f) })),
        ]} />
      </SettingRow>
      <FocusSessionsExport />
      <SettingRow id="s-import" {...settingMetadata()['s-import']} inline body={body}>
        <MenuButton label={W.importMenu} title={W.importTitle} disabled={busy} items={[
          { key: 'tasks', label: W.importApps, hint: W.importAppsHint, onSelect: () => setTasks(true) },
          { key: 'backup', label: W.importRestore, hint: W.importRestoreHint, onSelect: () => file.current?.click() },
        ]} />
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} />
      </SettingRow>
    </section>
  );
}

/** Calendars to plan around: read-only feeds, checked before they are kept. */
function Calendars() {
  const T = useT(), W = T.settingsUi;
  const { settings, update } = useSettings();
  const cals = settings.calendars ?? [];
  const { source } = useAccount();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ busy?: string; error?: string; added?: number; refreshed?: number; check?: CalendarCheck; feedId?: string } | null>(null);
  const [feeds, setFeeds] = useState<Record<string, CalendarFeedState>>({});
  const failing = useCalendarErrors();
  const ids = cals.map(c => c.id).join(',');
  const keep = (list: CalendarFeedState[]) => setFeeds(old => ({ ...old, ...Object.fromEntries(list.map(f => [f.id, f])) }));
  useEffect(() => { if (ids) api.calendarFeeds().then(r => keep(r.feeds)).catch(() => {}); }, [ids]);
  const when = (ms: number) => {
    const d = new Date(ms);
    return d.toDateString() === new Date().toDateString() ? clockOf(d) : `${d.toLocaleDateString(T.locale, { day: 'numeric', month: 'short' })} ${clockOf(d)}`;
  };
  const check = async (address: string, action: 'add' | 'preview', feedId?: string) => {
    setState({ busy: action, feedId });
    try {
      const result = await checkCalendar(address);
      if (action === 'preview') { setState({ check: result, feedId }); return; }
      const id = uid();
      update((s) => ({ ...s, calendars: [...(s.calendars ?? []), { id, name: name.trim() || hostOf(address), url: address }] }));
      refreshCalendars();
      setName(''); setUrl(''); setState({ added: result.upcoming, check: result, feedId: id }); setOpen(false);
      setTimeout(() => api.calendarFeeds().then(x => keep(x.feeds)).catch(() => {}), 600);
    } catch (e) {
      const code = e instanceof ApiError ? e.code.replace(/^cal-/, '') : 'unreachable';
      setState({ error: T.calErrors[code] ?? T.calErrors.unreachable });
    }
  };
  const refresh = async (id: string) => {
    setState({ busy: id });
    try {
      const result = await api.refreshCalendarFeeds(id);
      keep(result.feeds ?? []);
      refreshCalendars();
      if (result.errors.length) setState({ error: result.errors.map(e => (cals.find(c => c.id === e.id)?.name ?? '') + ': ' + (T.calErrors[e.error] ?? T.calErrors.unreachable)).join('; ') });
      else setState({ refreshed: result.updatedAt });
    } catch { setState({ error: T.calErrors.unreachable }); }
  };
  const guide = `${source.replace(/\/$/, '')}/blob/main/docs/self-hosting.md#calendar-subscription-and-readable-exports`;
  const list = <>
    {!!cals.length && <div className="set-list">
      {cals.map((c) => {
        const f = feeds[c.id];
        return (
          <div className="set-item feed-item" key={c.id}>
            <IconCalendar />
            <div><b>{c.name}</b><small>{failing.has(c.id) ? T.calFailing : hostOf(c.url)} · {f?.fetchedAt ? W.calRefreshed(when(f.fetchedAt)) : W.calNotRefreshed}</small></div>
            <span className="row-actions">
              <button type="button" className="btn ghost" disabled={!!state?.busy} aria-label={T.calPreviewFeed(c.name)}
                onClick={() => void check(c.url, 'preview', c.id)}>{state?.busy === 'preview' && state.feedId === c.id ? T.calChecking : T.calPreview}</button>
              <button type="button" className="btn" disabled={!!state?.busy} aria-label={W.calRefresh(c.name)} onClick={() => void refresh(c.id)}>{T.refreshNow}</button>
              <button type="button" className="btn ghost icon" disabled={!!state?.busy} aria-label={T.calRemove(c.name)}
                onClick={() => {
                  if (state?.feedId === c.id) setState(null);
                  const at = cals.findIndex((x) => x.id === c.id);
                  update((s) => ({ ...s, calendars: (s.calendars ?? []).filter((x) => x.id !== c.id) }));
                  refreshCalendars();
                  offerUndo(T.deleted(c.name), () => { update((s) => ({ ...s, calendars: insertAt(s.calendars ?? [], at, c) })); refreshCalendars(); });
                }}><IconX /></button>
            </span>
            {state?.feedId === c.id && state.check && <FeedPreview result={state.check} />}
          </div>
        );
      })}
    </div>}
    {state?.error && <p className="err-line" role="alert">{state.error}</p>}
    {state?.added != null && <p className="set-note" role="status">{T.calAdded(state.added)}</p>}
    {state?.refreshed != null && <p className="set-note" role="status">{T.lastUpdated}: {when(state.refreshed)}</p>}
  </>;
  return (
    <SettingDisclosure id="s-cal" title={settingMetadata()['s-cal'].title} about={<>{W.calAbout} <a href={guide} target="_blank" rel="noopener noreferrer">{T.serverStatus.remedy}</a></>}
      summary={T.settingSummary.feeds(cals.length)} action={W.calAddTitle} open={open} onOpenChange={setOpen} list={list}>
      <form className="set-fields" onSubmit={(e) => { e.preventDefault(); if (url.trim() && !state?.busy) void check(url.trim(), 'add'); }}>
        <div className="field">
          <label htmlFor="cal-name">{T.calName}</label>
          <input id="cal-name" className="input" maxLength={40} placeholder={T.calNamePh} value={name} readOnly={!!state?.busy} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field grow">
          <label htmlFor="cal-url">{T.calUrl}</label>
          <input id="cal-url" className="input" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            value={url} readOnly={!!state?.busy} onChange={(e) => { setUrl(e.target.value); setState(null); }} />
        </div>
        <button type="button" className="btn" disabled={!url.trim() || !!state?.busy} onClick={() => void check(url.trim(), 'preview')}>
          {state?.busy === 'preview' && !state.feedId ? T.calChecking : T.calPreview}
        </button>
        <button type="submit" className="btn primary" disabled={!url.trim() || !!state?.busy}>{state?.busy === 'add' ? T.calChecking : T.calAdd}</button>
      </form>
      {state?.check && !state.feedId && <FeedPreview result={state.check} />}
    </SettingDisclosure>
  );
}

function FeedPreview({ result }: { result: CalendarCheck }) {
  const T = useT();
  const formatter = new Intl.DateTimeFormat(T.locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return (
    <div className="set-feed-preview" aria-live="polite">
      <p className="set-note">{T.calPreviewCount(result.upcoming)}</p>
      {result.preview?.length === 0 && <p className="set-note">{T.calPreviewEmpty}</p>}
      {!!result.preview?.length && <ul>
        {result.preview.map((event, i) => (
          <li key={i}>
            <time dateTime={event.date}>{formatter.format(new Date(event.date))}{event.minute != null && ` · ${clock(event.minute)}`}</time>
            <span>{event.treatment === 'unknown' ? T.calPreviewUnknown(event.zone)
              : event.treatment === 'named' ? T.calPreviewNamed(event.zone) : T.calPreviewTreatment[event.treatment]}</span>
          </li>
        ))}
      </ul>}
    </div>
  );
}

const hostOf = (u: string) => { try { return new URL(u.replace(/^webcals?:/i, 'https:')).hostname; } catch { return ''; } };

/** Which linked calendars failed to load today (to say so beside them). */
function useCalendarErrors() {
  const d = today();
  const data = useCalendar(d, d);
  return new Set((data?.errors ?? []).map((e) => e.id));
}


/** Reset preferences through an allowlist so new content fields are preserved by default. */
function resetPreferences(s: ReturnType<typeof defaultSettings>) {
  const next = { ...s }, defaults = defaultSettings(s.lang);
  const keys = ['smartTaskSyntax', 'newTaskPosition', 'dateFormat', 'dailyWorkloadHours', 'interruptionReserve', 'warnTimeZoneChange', 'spellcheckNotes', 'quietHours', 'quietAfterShutdown', 'defaultBlockMinutes', 'appointmentBuffer', 'startScreen', 'weekStart', 'reviewDay', 'timeFormat', 'workDays', 'phoneQuickCapture', 'weeklyMail', 'features', 'startHour', 'endHour', 'wholeDay', 'defaultTaskReminder', 'reminders', 'notify', 'unifiedTasks', 'carryTasks', 'dayStart'] as const;
  for (const key of keys) { delete next[key]; Object.assign(next, key in defaults ? { [key]: defaults[key] } : {}); }
  return next;
}
