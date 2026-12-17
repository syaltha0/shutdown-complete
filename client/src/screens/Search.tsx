import { longDate, monthTitle, weekNumber } from '../lib/dates';
import { useEffect, useState } from 'react';
import { useSettings } from '../App';
import { useT } from '../lib/i18n';
import { useHistorySearch } from '../lib/historySearch';
import { featureOn } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { SearchResult } from '../components/SearchResult';
import './search.css';
export function Search() {
  const words = useT(), T = words.historySearch;
  const { settings } = useSettings();
  type Filter = keyof typeof T.kinds;
  const isFeature = (kind: Filter) => kind === 'grades' || kind === 'routines' || kind === 'bills';
  const enabled = (kind: Filter) => !isFeature(kind) || featureOn(settings, kind);
  const filters = (Object.keys(T.kinds) as Filter[]).filter(enabled);
  const groupTitle = (date: string) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return longDate(date);
    if (/^\d{4}-W\d{2}$/.test(date)) return `${words.weekN(weekNumber(date))}, ${date.slice(0, 4)}`;
    if (/^\d{4}-\d{2}$/.test(date)) return monthTitle(date);
    const quarter = /^(\d{4})-Q([1-4])$/.exec(date);
    return quarter ? words.quarterTitle(quarter[2], quarter[1]) : date;
  };
  const [query, setQuery] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const [kind, setKind] = useState<Filter | ''>('');
  useEffect(() => {
    const sync = () => { setQuery(new URLSearchParams(location.search).get('q') ?? ''); setKind(''); };
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const {results, loading, error} = useHistorySearch(query);
  const active = kind && enabled(kind) ? kind : '';
  const filtered = results.filter(r => enabled(r.kind) && (!active || r.kind === active));
  const groups = [...new Set(filtered.map(r => r.date || T.undated))];
  return <section className="history-search"><div className="title-row"><div><h1>{T.title}</h1><p className="sub">{query.trim().length >= 2 && !loading && !error ? T.count(filtered.length) : T.sub}</p></div></div>
    <input className="input" type="search" aria-label={T.placeholder} placeholder={T.placeholder} value={query} onChange={e => { const q=e.target.value; setQuery(q); history.replaceState(null,'','/search'+(q?'?q='+encodeURIComponent(q):'')); }} />
    <div className="history-filters" role="group" aria-label={T.title}><button className="btn ghost" aria-pressed={!active} onClick={()=>setKind('')}>{T.all}</button>{filters.map(k=><button className={isFeature(k) ? 'btn ghost history-feature-filter' : 'btn ghost'} key={k} aria-pressed={active===k} onClick={()=>setKind(k)}>{T.kinds[k]}</button>)}</div>
    {loading ? <p role="status">{T.loading}</p> : error ? <p role="alert">{T.error}</p> : !filtered.length ? <div className="history-empty"><svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" strokeWidth="1"><circle cx="20" cy="20" r="19"/><circle cx="18" cy="18" r="7"/><path d="m23 23 7 7"/></svg><p>{query.trim().length<2?T.hint:T.none}</p></div> : groups.map(date=><section key={date}><h2>{groupTitle(date)}</h2>{filtered.filter(r=>(r.date||T.undated)===date).map((r,i)=><a className="history-link" key={r.key+r.href+i} href={r.href} onClick={onLinkClick}><SearchResult result={r} query={query}/></a>)}</section>)}
  </section>;
}
