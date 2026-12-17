import { useSettings } from '../../App';
import { useT } from '../../lib/i18n';
import { settingMetadata } from '../../lib/settingMetadata';
import { SettingDisclosure, Switch } from '../../components/SettingRow';
import { FEATURES, FEATURE_GROUPS, PERSONA_PRESETS, applyPreset, featureOn } from '../../lib/model';

export function FeatureSettings() {
  const T = useT(), W = T.settingsUi;
  const { settings, update } = useSettings();
  const onCount = FEATURES.filter(f => featureOn(settings, f)).length;
  return <>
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
  </>;
}
