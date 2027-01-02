import { SkRows } from '../components/Skeleton';
import { longDate, monthTitle, weekNumber } from '../lib/dates';
import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../App';
import { useT } from '../lib/i18n';
import { useHistorySearch, type SearchResult } from '../lib/historySearch';
import { featureOn } from '../lib/model';
import { onLinkClick } from '../lib/router';
import { Highlight } from '../components/SearchResult';
import {
  IconBills, IconBoard, IconCalendar, IconDay, IconGrades, IconHourglass, IconInbox, IconNotes,
  IconOk, IconQuarter, IconRight, IconRoutines, IconSearch, IconTasks, IconTemplate, IconTimeReport, IconX,
} from '../components/Icons';
import './search.css';

const icons = {
  '': IconSearch, 'day-note': IconDay, note: IconNotes, block: IconTimeReport, task: IconTasks,
  goal: IconQuarter, inbox: IconInbox, list: IconTemplate, card: IconBoard, countdown: IconHourglass,
  exam: IconCalendar, grades: IconGrades, routines: IconRoutines, bills: IconBills,
};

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
  const input = useRef<HTMLInputElement>(null);
  const { results, loading, error } = useHistorySearch(query);
  const active = kind && enabled(kind) ? kind : '';
  const searching = query.trim().length >= 2;
  const filterBar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = filterBar.current;
    const selected = bar?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (bar && selected && bar.scrollWidth > bar.clientWidth) {
      bar.scrollLeft += selected.getBoundingClientRect().left - bar.getBoundingClientRect().left - 8;
    }
  }, [active, searching]);
  const hits = results.filter(r => enabled(r.kind));
  const counts = new Map<Filter, number>();
  const groups = new Map<string, SearchResult[]>();
  for (const hit of hits) {
    counts.set(hit.kind, (counts.get(hit.kind) ?? 0) + 1);
    if (active && hit.kind !== active) continue;
    const date = hit.date ?? '';
    const group = groups.get(date);
    if (group) group.push(hit);
    else groups.set(date, [hit]);
  }
  const count = active ? counts.get(active) ?? 0 : hits.length;

  function changeQuery(value: string) {
    setQuery(value);
    const url = new URL(location.href);
    if (value) url.searchParams.set('q', value);
    else url.searchParams.delete('q');
    history.replaceState(history.state, '', url);
  }

  function selectKind(value: Filter | '') {
    setKind(value);
    if (!searching) input.current?.focus();
  }

  return (
    <section className={`history-search${searching ? ' has-query' : ''}`}>
      <div className="title-row">
        <div><h1>{T.title}</h1><p className="sub">{T.sub}</p></div>
      </div>
      <div className="history-field" role="search">
        <IconSearch />
        <input ref={input} type="search" aria-label={T.placeholder} placeholder={T.placeholder}
          autoComplete="off" value={query} onChange={e => changeQuery(e.target.value)} />
        {query && <button type="button" className="btn ghost icon" aria-label={T.clear} title={T.clear}
          onClick={() => { changeQuery(''); input.current?.focus(); }}><IconX /></button>}
      </div>
      <div className="history-content">
        <div className="history-scope">
          <div className="history-caption">
            <span>{T.scope}</span>
            {!searching && <span className="history-empty">{T.hint}</span>}
          </div>
          <div ref={filterBar} className="history-filters" role="group" aria-label={T.scope}>
            {(['', ...filters] as const).map(k => {
              const Icon = icons[k];
              const selected = active === k;
              return <button type="button" key={k} aria-pressed={selected} onClick={() => selectKind(k)}>
                <Icon />{k ? T.kinds[k] : T.all}
                {searching && k && counts.has(k)
                  ? <span className="num" aria-hidden="true">{counts.get(k)}</span>
                  : selected && <IconOk />}
              </button>;
            })}
          </div>
        </div>
        {searching && <div className="history-matches" aria-busy={loading}>
          <p className="history-caption" role="status">{loading ? T.loading : !error && T.count(count)}</p>
          {error ? <p className="history-message" role="alert">{T.error}</p> : !loading && !count ? (
            <div className="history-message">
              <IconSearch />
              <p>{active && hits.length ? T.noMatch(T.kinds[active]) : T.none}</p>
              {active && hits.length > 0 && <button type="button" className="btn" onClick={() => setKind('')}>{T.more}</button>}
            </div>
          ) : loading && !groups.size ? <SkRows n={5} two end /> : [...groups].map(([date, group]) => (
            <section key={date} className="history-group">
              <h2>{date ? groupTitle(date) : T.undated}</h2>
              {group.map((r, i) => {
                const Icon = icons[r.kind];
                const snippet = r.snippet.startsWith(r.title + ' · ') ? r.snippet.slice(r.title.length + 3) : r.snippet;
                return <a className="history-link" key={r.key + r.href + i} href={r.href} onClick={onLinkClick}>
                  <Icon />
                  <span className="history-result">
                    <strong><Highlight text={r.title} query={query} /></strong>
                    {snippet && snippet !== r.title && <span><Highlight text={snippet} query={query} /></span>}
                  </span>
                  <small>{T.kinds[r.kind]}</small>
                  <IconRight />
                </a>;
              })}
            </section>
          ))}
        </div>}
      </div>
    </section>
  );
}
