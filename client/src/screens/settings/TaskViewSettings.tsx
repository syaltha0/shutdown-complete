import { useSettings } from '../../App';
import { usePhone } from '../../components/MiniTimerPrefs';
import { useT } from '../../lib/i18n';
import { settingMetadata } from '../../lib/settingMetadata';
import { SettingRow, SwitchRow } from '../../components/SettingRow';
import { Segmented } from '../../components/Segmented';

export function TaskViewSettings() {
  const T = useT(), phone = usePhone();
  const { settings, update } = useSettings();
  return <>
    <SwitchRow id="s-unified" {...settingMetadata()['s-unified']} checked={!!settings.unifiedTasks} onChange={v => update(s => ({ ...s, unifiedTasks: v }))} />
    <SettingRow id="s-carry" {...settingMetadata()['s-carry']}>
      <Segmented role="group" aria-labelledby="s-carry">
        <button type="button" aria-pressed={(settings.carryTasks ?? 'ask') === 'ask'} onClick={() => update((s) => ({ ...s, carryTasks: 'ask' }))}>{T.carryAsk}</button>
        <button type="button" aria-pressed={settings.carryTasks === 'auto'} onClick={() => update((s) => ({ ...s, carryTasks: 'auto' }))}>{T.carryAuto}</button>
      </Segmented>
    </SettingRow>
    {phone && <SwitchRow id="s-capture" {...settingMetadata()['s-capture']} checked={settings.phoneQuickCapture !== false} onChange={v => update(s => ({ ...s, phoneQuickCapture: v }))} />}
  </>;
}
