import { useSettings } from '../App';
import { FirstUse } from '../components/FirstUse';
import { dayTemplates, TemplateSample } from '../components/firstUseSamples';
import { TemplatesEditor } from '../components/TemplatesEditor';
import { clock, today } from '../lib/dates';
import { useT } from '../lib/i18n';
import { uid } from '../lib/model';
import { onLinkClick } from '../lib/router';

export function Templates() {
  const T = useT(), W = T.firstUse.templates, { settings, update } = useSettings();
  return <div className="tpl-page">
    <div className="title-row"><div><h1 id="s-tpl">{T.tplTitle}</h1>{!!settings.templates?.length && <p className="sub">{T.tplSettingsAbout}</p>}</div></div>
    {settings.templates?.length ? <TemplatesEditor /> : <FirstUse title={W.title} text={W.text}
      starters={dayTemplates(W.days).map((day) => ({
        label: day.name, detail: day.blocks.map((b) => `${clock(b.start)} ${b.label}`).join(' · '),
        onPick: () => update((s) => ({ ...s, templates: [...(s.templates ?? []), { ...day, id: uid() }] })),
      }))}
      actions={<a className="btn" href={`/day/${today()}`} onClick={onLinkClick}>{W.plan}</a>}
      sample={<TemplateSample />} />}
  </div>;
}
