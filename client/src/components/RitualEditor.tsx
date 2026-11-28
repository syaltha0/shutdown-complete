import { useSettings } from '../App';
import { useT } from '../lib/i18n';
import { uid } from '../lib/model';
import { IconPlus, IconX } from './Icons';
import { insertAt, offerUndo } from '../lib/undo';

export function RitualEditor() {
const T=useT(); const {settings,update}=useSettings(); 
return (<section className="settings screen-editor" aria-labelledby="s-ritual"><h2 id="s-ritual" tabIndex={-1}>{T.shutdownRitual}</h2><div className="set-panel">
            {settings.ritual.map((r, i) => (
              <div className="ritual-row" key={r.id}>
                <span className="idx">{i + 1}.</span>
                <input className="input" aria-label={T.stepN(i + 1)} value={r.text}
                  onChange={(e) => update((s) => ({ ...s, ritual: s.ritual.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)) }))} />
                {[-1, 1].map(delta => <button key={delta} type="button" className="btn ghost" aria-label={(delta < 0 ? T.moveUp : T.moveDown) + ': ' + T.stepN(i + 1)} disabled={i + delta < 0 || i + delta >= settings.ritual.length} onClick={() => update(s => { const ritual = [...s.ritual]; const at = ritual.findIndex(x => x.id === r.id); [ritual[at], ritual[at + delta]] = [ritual[at + delta], ritual[at]]; return { ...s, ritual }; })}>{delta < 0 ? T.moveUp : T.moveDown}</button>)}
                <button type="button" className="btn ghost icon" aria-label={T.removeStep(i + 1)}
                  onClick={() => {
                    update((s) => ({ ...s, ritual: s.ritual.filter((x) => x.id !== r.id) }));
                    offerUndo(T.deleted(r.text || T.stepN(i + 1)), () => update((s) => ({ ...s, ritual: insertAt(s.ritual, i, r) })));
                  }}><IconX /></button>
              </div>
            ))}
            <div>
              <button type="button" className="btn" onClick={() => update((s) => ({ ...s, ritual: [...s.ritual, { id: uid(), text: '' }] }))}>
                <IconPlus />{T.addStep}
              </button>
            </div>
          </div>
        </section>);
}
