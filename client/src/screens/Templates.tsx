import { TemplatesEditor } from '../components/TemplatesEditor';
import { useT } from '../lib/i18n';

export function Templates() {
  const T = useT();
  return <div className="tpl-page">
    <div className="title-row"><div><h1 id="s-tpl">{T.tplTitle}</h1><p className="sub">{T.tplSettingsAbout}</p></div></div>
    <TemplatesEditor />
  </div>;
}
