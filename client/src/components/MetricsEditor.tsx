import { useSettings } from '../App';
import { useT } from '../lib/i18n';
import { uid } from '../lib/model';
import { IconPlus, IconX } from './Icons';
import { insertAt, offerUndo } from '../lib/undo';
import { type MetricDef } from '../lib/model';
const METRIC_SUGGESTIONS = ['sleep', 'energy', 'mood', 'water', 'steps'] as const;

export function MetricsEditor() {
const T=useT(); const {settings,update}=useSettings(); const setMetric = (id: string, patch: Partial<MetricDef>) => update(s => ({...s, metrics:s.metrics.map(m => m.id === id ? {...m,...patch} : m)}));
return (<section className="settings screen-editor" aria-labelledby="s-metrics"><h2 id="s-metrics" tabIndex={-1}>{T.dailyMetrics}</h2>          <div className="set-panel">
            {settings.metrics.length === 0 && <div className="empty">{T.noMetricsAddBelow}</div>}
            {settings.metrics.map((m) => (
              <div className="def-row" key={m.id}>
                <div className="field"><label htmlFor={`n-${m.id}`}>{T.nameCol}</label>
                  <input id={`n-${m.id}`} className="input" value={m.name} onChange={(e) => setMetric(m.id, { name: e.target.value })} /></div>
                <div className="field"><label htmlFor={`k-${m.id}`}>{T.kind}</label>
                  <select id={`k-${m.id}`} className="input" value={m.kind}
                    onChange={(e) => setMetric(m.id, e.target.value === 'check' ? { kind: 'check', unit: '', target: null } : { kind: 'number' })}>
                    <option value="number">{T.aNumber}</option><option value="check">{T.yesNo}</option>
                  </select></div>
                <div className="field"><label htmlFor={`u-${m.id}`}>{T.unitCol}</label>
                  <input id={`u-${m.id}`} className="input" value={m.unit} disabled={m.kind === 'check'} placeholder={m.kind === 'check' ? '—' : T.unitPh}
                    onChange={(e) => setMetric(m.id, { unit: e.target.value })} /></div>
                <div className="field"><label htmlFor={`t-${m.id}`}>{T.dailyTarget}</label>
                  <input id={`t-${m.id}`} className="input num" type="number" min={0} step="any" disabled={m.kind === 'check'} placeholder="—"
                    value={m.target ?? ''} onChange={(e) => setMetric(m.id, { target: e.target.value === '' ? null : Number(e.target.value) })} /></div>
                <div className="metric-editor-actions">{[-1, 1].map(offset => <button key={offset} className="btn" type="button" aria-label={`${m.name} / ${offset < 0 ? T.habitUp : T.habitDown}`} disabled={settings.metrics.indexOf(m) + offset < 0 || settings.metrics.indexOf(m) + offset >= settings.metrics.length} onClick={() => update(s => {
                  const metrics = [...s.metrics], at = metrics.findIndex(x => x.id === m.id), to = at + offset;
                  if (to >= 0 && to < metrics.length) [metrics[at], metrics[to]] = [metrics[to], metrics[at]];
                  return {...s, metrics};
                })}>{offset < 0 ? T.habitUp : T.habitDown}</button>)}
                <button type="button" className="btn ghost icon" aria-label={T.remove(m.name)}
                  onClick={() => {
                    const at = settings.metrics.findIndex((x) => x.id === m.id);
                    update((s) => ({ ...s, metrics: s.metrics.filter((x) => x.id !== m.id) }));
                    offerUndo(T.deleted(m.name || T.metricWord), () => update((s) => ({ ...s, metrics: insertAt(s.metrics, at, m) })));
                  }}><IconX /></button></div>
              </div>
            ))}
            <div className="metric-add-row">
              {/* common daily measures, one tap each; a suggestion already in the list is not offered again */}
              {(() => {
                const have = new Set(settings.metrics.map(m => m.name.trim().toLocaleLowerCase()));
                const offer = METRIC_SUGGESTIONS.filter(k => !have.has(T.metricSuggestions[k].name.toLocaleLowerCase()));
                return offer.length > 0 && <div className="metric-suggest" role="group" aria-label={T.metricSuggestTitle}>
                  <span className="muted">{T.metricSuggestTitle}</span>
                  {offer.map(k => { const s = T.metricSuggestions[k]; return <button key={k} type="button" className="btn sm ghost"
                    onClick={() => update(st => ({ ...st, metrics: [...st.metrics, { id: uid(), name: s.name, kind: 'number', unit: s.unit, target: s.target }] }))}>
                    <IconPlus />{s.name}</button>; })}
                </div>;
              })()}
              <button type="button" className="btn" onClick={() => update((s) => ({ ...s, metrics: [...s.metrics, { id: uid(), name: T.newMetric, kind: 'number', unit: '', target: null }] }))}>
                <IconPlus />{T.addMetric}
              </button>
            </div>
          </div>
</section>);
}
