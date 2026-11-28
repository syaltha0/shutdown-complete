import { useSettings } from '../App';
import { useT } from '../lib/i18n';
import { IconX } from './Icons';
import { insertAt, offerUndo } from '../lib/undo';
import { type DayTemplate } from '../lib/model';
import { DayChips } from '../screens/Templates';
export function TemplatesEditor() {
const T=useT(); const {settings,update}=useSettings(); 
return (<section className="settings screen-editor" aria-labelledby="s-tpl"><h2 id="s-tpl" tabIndex={-1}>{T.tplSettings}</h2>          <div className="set-panel">
            {(settings.templates ?? []).length === 0 && <div className="empty">{T.tplNone}</div>}
            {(settings.templates ?? []).map((t) => {
              const setTpl = (patch: Partial<DayTemplate>) => update((s) => ({ ...s, templates: (s.templates ?? []).map((x) => (x.id === t.id ? { ...x, ...patch } : x)) }));
              return (
                <div className="tpl-set" key={t.id}>
                  <div className="tpl-set-top">
                    <input className="input" aria-label={T.tplName} value={t.name} onChange={(e) => setTpl({ name: e.target.value })} />
                    <span className="muted num">{T.tplBlocks(t.blocks.length)}</span>
                    <button type="button" className="btn ghost icon" aria-label={T.tplDelete(t.name)}
                      onClick={() => {
                        const at = (settings.templates ?? []).findIndex((x) => x.id === t.id);
                        update((s) => ({ ...s, templates: (s.templates ?? []).filter((x) => x.id !== t.id) }));
                        offerUndo(T.deleted(t.name), () => update((s) => ({ ...s, templates: insertAt(s.templates ?? [], at, t) })));
                      }}><IconX /></button>
                  </div>
                  <DayChips days={t.days} onChange={(days) => setTpl({ days })} label={T.tplDays} />
                </div>
              );
            })}
          </div>
</section>);
}
