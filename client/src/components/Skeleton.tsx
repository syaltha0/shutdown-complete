import type { CSSProperties, ReactNode } from 'react';
import type { HomeCardId } from '../lib/homeLayout';

/** Quiet shapes in the place of what is still loading. Each piece is hidden from screen readers; the screen says "loading"
 *  itself where it matters. They fade in after a moment, so a quick load never shows them (styles/skeleton.css). */

const WIDTHS = [72, 54, 83, 61, 47, 76, 58, 68];
const BARS = [46, 68, 58, 82, 40, 62, 74, 52, 88, 66, 36, 56, 78, 60];
const at = (i: number, style?: CSSProperties) => ({ '--sk-i': i, ...style }) as CSSProperties;

/** One bar. `i` is its place in the wave that runs down a card. */
export function Sk({ w, h, i = 0, className = '', style }: { w?: number | string; h?: number | string; i?: number; className?: string; style?: CSSProperties }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" style={at(i, { width: w, height: h, ...style })} />;
}

/** A word or figure in running text that is not known yet. */
export const SkText = ({ w = 48, i }: { w?: number | string; i?: number }) => <Sk w={w} i={i} className="sk-text" />;

/** Rows of a list: a tick box, words (and a second, shorter line), a figure at the end. */
export function SkRows({ n = 3, check, two, end, className = '' }: { n?: number; check?: boolean; two?: boolean; end?: boolean; className?: string }) {
  return <div className={`sk sk-rows ${className}`} aria-hidden="true">
    {Array.from({ length: n }, (_, i) => <div className="sk-row" key={i}>
      {check && <Sk className="sk-check" i={i} />}
      <span className="sk-words"><Sk w={`${WIDTHS[i % 8]}%`} h={12} i={i} />{two && <Sk w={`${WIDTHS[(i + 4) % 8] / 2}%`} h={10} i={i} />}</span>
      {end && <Sk w={40} h={12} i={i} />}
    </div>)}
  </div>;
}

/** Lines of writing. */
export const SkLines = ({ n = 3, className = '' }: { n?: number; className?: string }) =>
  <div className={`sk sk-lines ${className}`} aria-hidden="true">{Array.from({ length: n }, (_, i) => <Sk key={i} w={`${i === n - 1 ? 44 : 78 + (i * 9) % 17}%`} h={12} i={i} />)}</div>;

/** The bars of a chart, standing on its base line. */
export const SkBars = ({ n = 14, height, className = '' }: { n?: number; height?: number | string; className?: string }) =>
  <div className={`sk sk-bars ${className}`} aria-hidden="true" style={{ height }}>{Array.from({ length: n }, (_, i) => <Sk key={i} h={`${BARS[i % 14]}%`} i={i / 3} />)}</div>;

/** Small squares: days of a heat map or a calendar. */
export const SkCells = ({ cols = 7, rows = 2, className = '' }: { cols?: number; rows?: number; className?: string }) =>
  <div className={`sk sk-cells ${className}`} aria-hidden="true" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
    {Array.from({ length: cols * rows }, (_, i) => <Sk key={i} i={Math.floor(i / cols) + (i % cols) / 3} />)}</div>;

/** Figures side by side, each with its caption. */
export const SkStats = ({ n = 4, className = '' }: { n?: number; className?: string }) =>
  <div className={`sk sk-stats ${className}`} aria-hidden="true">{Array.from({ length: n }, (_, i) => <div key={i}>
    <Sk w={`${WIDTHS[i % 8]}%`} h={11} i={i} /><Sk w="38%" h={24} i={i} /><Sk w={`${WIDTHS[(i + 2) % 8] - 10}%`} h={10} i={i} />
  </div>)}</div>;

/** A whole card: its heading, then what it will hold. */
export const SkCard = ({ children, className = '', title = 120, style }: { children?: ReactNode; className?: string; title?: number; style?: CSSProperties }) =>
  <div className={`panel sk sk-card ${className}`} aria-hidden="true" style={style}><Sk w={title} h={14} className="sk-title" />{children}</div>;

/** What a card of the overview will hold. */
export function SkHome({ id }: { id: HomeCardId }) {
  const body = (() => {
    switch (id) {
      case 'hello': return <><Sk w="58%" h={24} /><Sk w="100%" h={4} i={1} /><SkLines n={2} /></>;
      case 'timeline': return <Sk w="100%" className="sk-fill sk-soft" i={1} />;
      case 'focus': return <div className="sk-ring-row"><Sk className="sk-ring" /><SkLines n={3} /></div>;
      case 'streak': return <><Sk w={64} h={24} /><SkCells cols={14} rows={1} /></>;
      case 'ahead': return <SkCells cols={7} rows={2} className="sk-fill sk-soft" />;
      case 'weeks': return <SkCells cols={12} rows={5} className="sk-fill" />;
      case 'recent': case 'metricChart': return <SkBars n={7} className="sk-fill" />;
      case 'nextDate': return <><Sk w={72} h={32} /><SkLines n={2} /></>;
      case 'note': return <SkLines n={4} />;
      case 'habits': return <SkRows n={3} check end />;
      case 'today': return <SkRows n={4} check />;
      default: return <SkRows n={3} end />;
    }
  })();
  return <div className="sk sk-home" aria-hidden="true"><Sk w={96} h={13} />{body}</div>;
}

type Cell = [span: number, rows: number, body: ReactNode];
const list = <SkRows n={4} check />, table = <SkRows n={7} end />;
const plan: Cell[] = [[4, 2, list], [4, 2, list], [4, 2, list], [8, 3, table], [4, 3, <SkLines n={4} />]];
/** The first look of each screen while its code is still on the way, by the first part of its address. */
const SCREENS: Record<string, Cell[]> = {
  '': [[7, 1, <SkLines n={3} />], [5, 1, <SkRows n={3} check />], [4, 2, list], [4, 2, <SkLines n={4} />], [4, 2, <SkCells rows={3} />], [6, 1, <SkBars n={7} height={90} />], [6, 1, <SkCells cols={12} rows={4} />]],
  day: [[5, 4, <SkRows n={7} check />], [7, 4, <SkRows n={8} two />]],
  week: [[12, 3, <SkCells cols={7} rows={5} className="sk-fill sk-soft" />], [4, 2, list], [4, 2, list], [4, 2, list]],
  month: [[8, 5, <SkCells cols={7} rows={5} className="sk-fill sk-soft" />], [4, 5, <SkRows n={9} check />]],
  quarter: plan,
  year: [[12, 2, <SkCells cols={30} rows={6} />], [5, 3, <SkBars n={12} height={180} />], [7, 3, <SkRows n={6} end />]],
  review: [[12, 1, <SkStats />], [8, 2, <SkBars n={7} height={150} />], [4, 2, <SkRows n={4} end />], [12, 1, <SkLines n={2} />]],
  focus: [[7, 4, <Sk className="sk-dial" />], [5, 2, <SkLines n={4} />], [5, 2, <SkRows n={3} end />]],
  tasks: [[3, 5, <SkRows n={9} />], [9, 5, <SkRows n={9} check two />]],
  habits: [[4, 2, list], [4, 2, list], [4, 2, list]],
  metrics: [[12, 1, <SkStats />], [6, 3, <SkBars n={28} height={200} />], [6, 3, table]],
  time: [[12, 1, <SkStats n={3} />], [6, 2, list], [6, 2, <SkRows n={4} end />], [6, 3, <SkBars n={7} height={180} />], [6, 3, table]],
  shutdown: [[12, 1, <SkStats />], [7, 4, <SkRows n={6} check />], [5, 2, list], [5, 2, <SkRows n={3} />]],
  boards: [[4, 1, <SkLines n={2} />], [4, 1, <SkLines n={2} />], [4, 1, <SkLines n={2} />]],
  settings: [[3, 4, <SkRows n={6} />], [9, 4, <SkRows n={7} two end />]],
  plan: [[12, 3, <SkRows n={6} check />]],
};
SCREENS.inbox = SCREENS.tasks;
SCREENS.personalize = SCREENS.settings;
const OTHER: Cell[] = [[12, 1, <SkStats n={3} />], [12, 4, <SkRows n={7} two end />]];

export function SkScreen({ path }: { path: string }) {
  return <div className="sk sk-screen" aria-hidden="true">
    <div className="sk-head"><Sk w={180} h={22} /><Sk w={240} h={12} i={1} /></div>
    {/^\/(project|team|board)\//.test(path) ? <SkBoard /> : <div className="sk-grid">{(SCREENS[path.split('/')[1] ?? ''] ?? OTHER).map(([span, rows, body], i) =>
      <SkCard key={i} style={{ '--sk-span': span, '--sk-rows': rows } as CSSProperties}>{body}</SkCard>)}</div>}
  </div>;
}

/** A project's board: its lists with their cards. */
export const SkBoard = () => <div className="sk sk-board" aria-hidden="true">{[4, 3, 2].map((cards, n) => <div className="sk-lane" key={n}>
  <Sk w="45%" h={13} i={n} />{Array.from({ length: cards }, (_, i) => <div className="sk-note" key={i}><SkLines n={2} /></div>)}
</div>)}</div>;

/** A sign-in form on its way. */
export const SkForm = () => <div className="sk sk-form" aria-hidden="true">
  <Sk w={150} h={22} />{[0, 1].map((i) => <div key={i}><Sk w={80} h={11} i={i + 1} /><Sk w="100%" h={40} i={i + 1} /></div>)}<Sk w="100%" h={40} i={3} />
</div>;
