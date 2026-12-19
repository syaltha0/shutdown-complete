import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import { useSettings } from '../App';
import { confirmAction } from '../components/ConfirmDialog';
import { SettingRow } from '../components/SettingRow';
import { SettingsIndex } from '../components/SettingsIndex';
import { dict, getLang, useT } from '../lib/i18n';
import { reducedMotion } from '../lib/theme';
import { onLinkClick } from '../lib/router';
import { AppearanceSettings } from './settings/AppearanceSettings';
import { DayWeekSettings } from './settings/DayWeekSettings';
import { FeatureSettings } from './settings/FeatureSettings';
import { NavigationSettings } from './settings/NavigationSettings';
import { PageViewSettings } from './settings/PageViewSettings';
import { SettingsDraftFrame, SettingsFrame } from './settings/SettingsFrame';
import { TaskViewSettings } from './settings/TaskViewSettings';

export function Personalize() {
  return <SettingsDraftFrame previewAppearance><PersonalizeContent /></SettingsDraftFrame>;
}

function PersonalizeContent() {
  const { settings } = useSettings();
  const layout = useRef<HTMLDivElement>(null);
  const T = dict(settings.lang ?? getLang()), P = T.personalize;
  const sections = [
    { id: 'appearance', label: P.appearance, Component: AppearanceSettings },
    { id: 'navigation', label: P.navigation, Component: NavigationSettings },
    { id: 'home', label: T.nav.home, Component: OverviewSettings },
    { id: 'day-week', label: P.dayWeek, Component: DayWeekSettings },
    { id: 'tasks', label: P.tasks, Component: TaskViewSettings },
    { id: 'pages', label: P.pages, Component: PageViewSettings, subsections: true },
    { id: 'features', label: P.features, Component: FeatureSettings },
  ].map(section => ({ ...section, id: 'personalize-' + section.id }));

  useLayoutEffect(() => {
    const editor = layout.current;
    const index = editor?.querySelector('.settings-index');
    if (!editor || !index) return;
    const updateOffset = () => editor.style.setProperty('--personalize-index-height', `${index.getBoundingClientRect().height}px`);
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(index);
    return () => observer.disconnect();
  }, []);

  // arriving from settings search (or a link) with a row in the address: bring it into view and mark it briefly,
  // here too, because this page mounts after the search has already tried
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    const row = target.closest<HTMLElement>('.set-row');
    row?.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
    if (!row) return;
    row.classList.add('settings-search-highlight');
    const t = window.setTimeout(() => row.classList.remove('settings-search-highlight'), 1500);
    return () => window.clearTimeout(t);
  }, []);

  return <SettingsFrame tab="personalize">
    <div ref={layout} className="settings-layout personalize-layout" onClick={event => {
      const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('.settings-index a');
      if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      // The index scrolls within the editor, including while preferences are unsaved.
      history.replaceState(history.state, '', link.hash);
      const heading = document.getElementById(link.hash.slice(1));
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'instant' : 'smooth' });
    }}>
      <SettingsIndex label={T.sectionNav} groups={sections} />
      <div className="settings" tabIndex={0}>
        {sections.map(({ id, label, Component, subsections }) => subsections
          ? <section key={id} aria-labelledby={id}><h2 className="settings-group" id={id} tabIndex={-1}>{label}</h2><Component /></section>
          : <Fragment key={id}><h2 className="settings-group" id={id} tabIndex={-1}>{label}</h2><div className="settings-list"><Component /></div></Fragment>)}
      </div>
    </div>
  </SettingsFrame>;
}

function OverviewSettings() {
  const T = useT(), P = T.personalize;
  const { settings, update } = useSettings();
  // The overview editor owns the layout schema.
  const hasLayout = 'home' in settings && settings.home != null;
  async function reset() {
    if (!await confirmAction(P.resetHome, P.resetHomeConfirm, T.settingsDraft.reset, T.cancel)) return;
    update(s => {
      const next: typeof s & { home?: unknown } = { ...s };
      delete next.home;
      return next;
    });
  }
  return <>
    <SettingRow id="s-overview-layout" title={P.homeLayout} about={P.homeAbout}>
      <a className="btn sm" href="/?customize=1" onClick={onLinkClick}>{P.customizeHome}</a>
    </SettingRow>
    {hasLayout && <SettingRow id="s-overview-reset" title={P.resetHome} about={P.resetHomeAbout}>
      <button className="btn ghost sm" type="button" onClick={() => void reset()}>{T.settingsDraft.reset}</button>
    </SettingRow>}
  </>;
}
