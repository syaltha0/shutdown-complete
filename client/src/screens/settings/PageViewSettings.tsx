import { useSettings } from '../../App';
import { Segmented } from '../../components/Segmented';
import { SettingRow, SwitchRow } from '../../components/SettingRow';
import { readFocusMode } from '../../lib/focus';
import { useT } from '../../lib/i18n';
import { featureOn, MONTH_LAYOUTS, PROJECT_SORTS, QUARTER_WEEKS, readLegacyChoice, readLegacyView, setPageView, type PageViews } from '../../lib/model';
import { pageViewMetadata } from '../../lib/settingMetadata';
import { SORTS } from '../../lib/tasks';

type RowId = keyof ReturnType<typeof pageViewMetadata>;

export function PageViewSettings() {
  const { settings, update } = useSettings();
  const T = useT(), P = T.personalize.pageViews;
  const rows = pageViewMetadata(P);
  const views = settings.views;
  const change = <Page extends keyof PageViews>(page: Page, value: NonNullable<PageViews[Page]>) =>
    update(s => setPageView(s, page, value));
  const toggle = (id: RowId, checked: boolean, onChange: (checked: boolean) => void) =>
    <SwitchRow key={id} id={id} {...rows[id]} checked={checked} onChange={onChange} />;
  const choose = <Choice extends string>(id: RowId, value: string, options: readonly Choice[], label: (choice: Choice) => string, onChange: (choice: Choice) => void) =>
    <SettingRow key={id} id={id} {...rows[id]}>
      <Segmented role="group" aria-labelledby={id}
        style={id === 's-view-tasks-sort' ? { gridAutoColumns: 'minmax(min-content, 1fr)' } : undefined}>
        {options.map(choice => <button type="button" key={choice} aria-pressed={value === choice}
          style={id === 's-view-tasks-sort' ? { paddingInline: 3, height: 'auto' } : undefined}
          onClick={() => onChange(choice)}>{label(choice)}</button>)}
      </Segmented>
    </SettingRow>;

  const groups = [
    { id: 'day', title: P.day, options: [
      toggle('s-view-day-notes', views?.day?.notes !== false, notes => change('day', { notes })),
      toggle('s-view-day-metrics', views?.day?.metrics !== false, metrics => change('day', { metrics })),
    ] },
    { id: 'week', title: T.nav.week, options: [
      toggle('s-view-week-notes', views?.week?.notes !== false, notes => change('week', { notes })),
      toggle('s-view-week-goals', views?.week?.seasonGoals !== false, seasonGoals => change('week', { seasonGoals })),
    ] },
    { id: 'month', title: T.nav.month, options: [
      choose('s-view-month-layout', views?.month?.layout ?? 'side', MONTH_LAYOUTS, key => T.monthLayout[key], layout => change('month', { layout })),
      toggle('s-view-month-notes', views?.month?.notes !== false, notes => change('month', { notes })),
    ] },
    { id: 'quarter', title: T.nav.quarter, options: [
      choose('s-view-quarter-weeks', views?.quarter?.weeks ?? 'goals', QUARTER_WEEKS, key => T.quarterMap.views[key], weeks => change('quarter', { weeks })),
    ] },
    { id: 'tasks', title: T.nav.inbox, options: [
      choose('s-view-tasks-start', views?.tasks?.collection ?? 'all', ['all', 'inbox', 'today'] as const, key => key === 'inbox' ? T.tkInbox : T.tkViews[key], collection => change('tasks', { collection })),
      choose('s-view-tasks-sort', views?.tasks?.sort ?? readLegacyChoice('sc-tasks-sort', SORTS) ?? 'due', SORTS, key => P.taskSortLabels[key], sort => change('tasks', { sort })),
      toggle('s-view-tasks-done', views?.tasks?.showCompleted ?? false, showCompleted => change('tasks', { showCompleted })),
    ] },
    { id: 'focus', title: T.nav.focus, options: [
      choose('s-view-focus-mode', readFocusMode(settings), ['fixed', 'flowtime'] as const, key => key === 'fixed' ? T.focusModeFixed : T.focusModeFlowtime, mode => change('focus', { mode })),
      toggle('s-view-focus-history', views?.focus?.history !== false, history => change('focus', { history })),
    ] },
    { id: 'habits', title: T.nav.habits, options: [
      choose('s-view-habits-layout', views?.habits?.layout ?? (readLegacyView('sc-habits-layout') === 'list' ? 'list' : 'grid'), ['grid', 'list'] as const, key => T.habitLayout[key], layout => change('habits', { layout })),
      choose('s-view-habits-period', views?.habits?.period ?? 'recent', ['recent', 'month'] as const, key => key === 'recent' ? T.habitRecent : T.habitMonthView, period => change('habits', { period })),
    ] },
    ...(featureOn(settings, 'boards') ? [{ id: 'projects', title: T.nav.boards, options: [
      choose('s-view-projects-sort', views?.projects?.sort ?? readLegacyChoice('sc-projects-sort', PROJECT_SORTS) ?? 'recent', PROJECT_SORTS, key => T.kbSorts[key], sort => change('projects', { sort })),
    ] }] : []),
  ];
  return groups.map(({ id, title, options }) => <section key={id} aria-labelledby={`page-view-${id}`}>
    <h3 id={`page-view-${id}`} style={{ fontSize: '1.0625rem', fontWeight: 500, marginBlock: '20px 8px' }}>{title}</h3>
    <div className="settings-list">{options}</div>
  </section>);
}
