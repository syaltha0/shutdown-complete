import { useSettings } from '../../App';
import { useT } from '../../lib/i18n';
import { settingMetadata } from '../../lib/settingMetadata';
import { SettingRow } from '../../components/SettingRow';
import { clock } from '../../lib/dates';
import { Segmented } from '../../components/Segmented';

export function DayWeekSettings() {
  const T = useT(), W = T.settingsUi;
  const { settings, update } = useSettings();
  const hours = Array.from({ length: 25 }, (_, h) => h);
  return <>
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
    <SettingRow id="s-week-start" {...settingMetadata()['s-week-start']}>
      <Segmented role="group" aria-labelledby="s-week-start">
        {([1, 0, 6] as const).map(day => <button key={day} type="button" aria-pressed={(settings.weekStart ?? 1) === day} onClick={() => update(s => ({ ...s, weekStart: day }))}>{new Intl.DateTimeFormat(T.locale, { weekday: 'long' }).format(new Date(2026, 10, 22 + day))}</button>)}
      </Segmented>
    </SettingRow>
    <SettingRow id="s-date-format" {...settingMetadata()['s-date-format']}><select className="input" aria-labelledby="s-date-format" aria-describedby="s-date-format-about" value={settings.dateFormat ?? 'language'} onChange={e => update(s => ({...s,dateFormat:e.target.value as typeof s.dateFormat}))}>{(['language','dmy','mdy','iso'] as const).map((f,i) => <option key={f} value={f}>{[T.researchSettings.language,'27.11.2026','11/27/2026','2026-11-27'][i]}</option>)}</select></SettingRow>
    <SettingRow id="s-time-format" {...settingMetadata()['s-time-format']}>
      <Segmented role="group" aria-labelledby="s-time-format">
        {(['24h', '12h'] as const).map(f => <button key={f} type="button" aria-pressed={(settings.timeFormat ?? '24h') === f} onClick={() => update(s => ({ ...s, timeFormat: f }))}>{f === '24h' ? T.timeFormat24 : T.timeFormat12}</button>)}
      </Segmented>
    </SettingRow>
    <SettingRow id="s-block-length" {...settingMetadata()['s-block-length']}>
      <select className="input" aria-labelledby="s-block-length" value={settings.defaultBlockMinutes ?? 30} onChange={e => update(s => ({ ...s, defaultBlockMinutes: Number(e.target.value) as 15 | 30 | 45 | 60 | 90 }))}>
        {[15, 30, 45, 60, 90].map(n => <option key={n} value={n}>{n} {T.serverStatus.minutes}</option>)}
      </select>
    </SettingRow>
  </>;
}
