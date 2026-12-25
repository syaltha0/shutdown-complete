import { useRef } from 'react';
import { useSettings } from '../../App';
import { IconDown, IconGrip, IconUp } from '../../components/Icons';
import { Segmented } from '../../components/Segmented';
import { SettingDisclosure, SettingRow, Switch } from '../../components/SettingRow';
import { usePhone } from '../../components/MiniTimerPrefs';
import { useT } from '../../lib/i18n';
import { fixedRailItem, navItemEnabled, phoneSlots, railMode, railOrder, RAIL_ITEMS } from '../../lib/model';
import { settingMetadata } from '../../lib/settingMetadata';

export function NavigationSettings() {
  const T = useT(), P = T.personalize;
  const { settings, update } = useSettings();
  const phone = usePhone();
  const dragged = useRef<string | null>(null);
  const order = railOrder(settings);
  const rail = order.filter(id => navItemEnabled(settings, id));
  const hidden = Array.isArray(settings.nav?.hidden) ? settings.nav.hidden : [];
  const slots = phoneSlots(settings);
  const choices = [...RAIL_ITEMS.filter(id => id !== 'home'), 'agenda', 'capture'].filter(id => navItemEnabled(settings, id));
  const labels: Record<string, string> = {
    ...T.nav, day: T.nav.today, search: T.historySearch.title, agenda: T.calendarViews.agenda, capture: T.quickCapture.add,
  };

  function move(id: string, target: string | undefined) {
    if (!target || id === target) return;
    update(s => {
      const order = railOrder(s);
      const index = order.indexOf(target);
      order.splice(order.indexOf(id), 1);
      order.splice(index, 0, id);
      return { ...s, nav: { ...s.nav, order } };
    });
  }

  function choose(index: number, id: string) {
    update(s => {
      const phone = phoneSlots(s);
      const other = phone.indexOf(id);
      if (other !== -1) phone[other] = phone[index];
      phone[index] = id;
      return { ...s, nav: { ...s.nav, phone } };
    });
  }

  return <>
    <SettingRow id="s-start-screen" {...settingMetadata()['s-start-screen']}>
      <Segmented role="group" aria-labelledby="s-start-screen">
        {(['home', 'day'] as const).map(v => <button key={v} type="button" aria-pressed={(settings.startScreen ?? 'home') === v} onClick={() => update(s => ({ ...s, startScreen: v }))}>{v === 'home' ? T.nav.home : T.nav.today}</button>)}
      </Segmented>
    </SettingRow>
    <SettingRow id="s-rail-mode" {...settingMetadata()['s-rail-mode']}>
      <Segmented role="group" aria-labelledby="s-rail-mode">
        {(['icons', 'hover', 'open'] as const).map(mode => <button key={mode} type="button" aria-pressed={railMode(settings) === mode}
          onClick={() => update(s => ({ ...s, nav: { ...s.nav, rail: mode, labels: undefined } }))}>{P.railModes[mode]}</button>)}
      </Segmented>
    </SettingRow>
    <SettingDisclosure id="s-rail" {...settingMetadata()['s-rail']}>
      <ul className="personalize-rail">
        {rail.map((id, index) => <li key={id} data-rail-item={id}
          onDragOver={event => { if (dragged.current) event.preventDefault(); }}
          onDrop={event => { event.preventDefault(); if (dragged.current) move(dragged.current, id); dragged.current = null; }}>
          <span className="personalize-grip" aria-hidden="true" draggable
            onDragStart={event => { dragged.current = id; event.dataTransfer.setData('text/plain', id); event.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => { dragged.current = null; }}>
            <IconGrip />
          </span>
          <span className="personalize-rail-name">{labels[id]}</span>
          <button className="btn ghost icon" type="button" aria-label={P.up(labels[id])}
            aria-disabled={index === 0} onClick={() => move(id, rail[index - 1])}><IconUp /></button>
          <button className="btn ghost icon" type="button" aria-label={P.down(labels[id])}
            aria-disabled={index === rail.length - 1} onClick={() => move(id, rail[index + 1])}><IconDown /></button>
          <span className="personalize-visibility">
            {fixedRailItem(id) ? <span className="muted">{P.alwaysShown}</span> : <Switch aria-label={P.show(labels[id])}
              checked={!hidden.includes(id)} onChange={event => {
                const visible = event.currentTarget.checked;
                update(s => {
                  const current = Array.isArray(s.nav?.hidden) ? s.nav.hidden : [];
                  return { ...s, nav: { ...s.nav, hidden: visible ? current.filter(item => item !== id) : [...current, id] } };
                });
              }} />}
          </span>
        </li>)}
      </ul>
    </SettingDisclosure>
    {phone && <SettingDisclosure id="s-phone-tabs" {...settingMetadata()['s-phone-tabs']}>
      <Segmented role="group" aria-label={P.barStyle}>
        {[false, true].map(capsule => <button type="button" key={String(capsule)} aria-pressed={!!settings.nav?.capsule === capsule}
          onClick={() => update(s => ({ ...s, nav: { ...s.nav, capsule } }))}>{capsule ? P.barCapsule : P.barFlat}</button>)}
      </Segmented>
      <div className="personalize-phone">
        {slots.map((id, index) => <label className="field" key={index}>
          <span>{P.phoneSlot(index + 1)}</span>
          <select className="input" value={id} onChange={event => choose(index, event.target.value)}>
            {choices.map(choice => <option key={choice} value={choice}>{labels[choice]}</option>)}
          </select>
        </label>)}
      </div>
    </SettingDisclosure>}
  </>;
}
