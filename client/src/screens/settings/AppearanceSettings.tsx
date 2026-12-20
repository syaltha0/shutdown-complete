import { useLayoutEffect, useRef, useState } from 'react';
import { useSettings } from '../../App';
import { getLang, loadLang, setLang, useT, type Lang } from '../../lib/i18n';
import { settingMetadata } from '../../lib/settingMetadata';
import { SettingRow } from '../../components/SettingRow';
import { getMotionPref, getThemePref, setMotionPref, setThemePref, type MotionPref, type ThemePref } from '../../lib/theme';
import { translateDefaults } from '../../lib/model';
import { Segmented } from '../../components/Segmented';

const ACCENTS = ['blue', 'teal', 'violet', 'amber', 'rose', 'graphite'] as const;

export function AppearanceSettings() {
  const T = useT(), P = T.personalize;
  const { settings, update } = useSettings();
  const theme = getThemePref(), motion = getMotionPref();
  const accent = settings.accent ?? 'blue';
  const languageRequest = useRef(0);
  const [languageError, setLanguageError] = useState(false);
  useLayoutEffect(() => () => { languageRequest.current++; }, []);
  async function switchLang(to: Lang) {
    const request = ++languageRequest.current;
    setLanguageError(false);
    if (getLang() === to) return;
    try { await loadLang(to); }
    catch { if (request === languageRequest.current) setLanguageError(true); return; }
    if (request !== languageRequest.current) return;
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
      {languageError && <span role="alert">{T.save.error}</span>}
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
      {/* a radio group: one tab stop, arrow keys move the choice */}
      <div className="accent-picks" role="radiogroup" aria-labelledby="s-accent" onKeyDown={e => {
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = ACCENTS[(ACCENTS.indexOf(accent) + step + ACCENTS.length) % ACCENTS.length];
        update(s => ({ ...s, accent: next }));
        e.currentTarget.querySelector<HTMLElement>(`[data-swatch="${next}"]`)?.focus();
      }}>
        {ACCENTS.map(a => <button key={a} type="button" role="radio" tabIndex={accent === a ? 0 : -1}
          className="accent-pick" data-swatch={a} aria-checked={accent === a} aria-label={P.accents[a]} title={P.accents[a]}
          onClick={() => update(s => ({ ...s, accent: a }))}><i aria-hidden="true" /></button>)}
      </div>
    </SettingRow>
    {(settings.textSize && settings.textSize !== 'default' || settings.density === 'compact' || accent !== 'blue') && <SettingRow id="s-appearance-reset" title={P.resetAppearance} about={P.resetAppearanceAbout}>
      <button className="btn ghost sm" type="button" onClick={() => update(s => ({ ...s, textSize: undefined, density: undefined, accent: undefined }))}>{T.settingsDraft.reset}</button>
    </SettingRow>}
  </>;
}
