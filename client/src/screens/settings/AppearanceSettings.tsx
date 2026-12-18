import { useSettings } from '../../App';
import { getLang, setLang, useT, type Lang } from '../../lib/i18n';
import { settingMetadata } from '../../lib/settingMetadata';
import { SettingRow } from '../../components/SettingRow';
import { getMotionPref, getThemePref, setMotionPref, setThemePref, type MotionPref, type ThemePref } from '../../lib/theme';
import { translateDefaults } from '../../lib/model';
import { Segmented } from '../../components/Segmented';

export function AppearanceSettings() {
  const T = useT(), P = T.personalize;
  const { settings, update } = useSettings();
  const theme = getThemePref(), motion = getMotionPref();
  function switchLang(to: Lang) {
    const from = getLang();
    if (from === to) return;
    setLang(to);
    window.dispatchEvent(new Event('settings-preview'));
    update(s => translateDefaults(s, from, to));
  }
  return <>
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
    </section>
    <SettingRow id="s-text-size" {...settingMetadata()['s-text-size']}>
      <Segmented role="group" aria-labelledby="s-text-size">
        {(['small', 'default', 'large'] as const).map(textSize => <button key={textSize} type="button"
          aria-pressed={(settings.textSize ?? 'default') === textSize}
          onClick={() => update(s => ({ ...s, textSize }))}>{P.textSizes[textSize]}</button>)}
      </Segmented>
    </SettingRow>
    <SettingRow id="s-density" {...settingMetadata()['s-density']}>
      <Segmented role="group" aria-labelledby="s-density">
        {(['comfortable', 'compact'] as const).map(density => <button key={density} type="button"
          aria-pressed={(settings.density ?? 'comfortable') === density}
          onClick={() => update(s => ({ ...s, density }))}>{P.densities[density]}</button>)}
      </Segmented>
    </SettingRow>
    <SettingRow id="s-accent" {...settingMetadata()['s-accent']}>
      <div className="accent-picks" role="radiogroup" aria-labelledby="s-accent">
        {(['blue', 'teal', 'violet', 'amber', 'rose', 'graphite'] as const).map(accent => <button key={accent} type="button" role="radio"
          className="accent-pick" data-swatch={accent} aria-checked={(settings.accent ?? 'blue') === accent} aria-label={P.accents[accent]} title={P.accents[accent]}
          onClick={() => update(s => ({ ...s, accent }))}><i aria-hidden="true" /></button>)}
      </div>
    </SettingRow>
  </>;
}
