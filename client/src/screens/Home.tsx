import { useRef } from 'react';
import { useWholeRows } from './useWholeRows';
import { featureOn } from "../lib/model";
import { defaultHome, resolveHome } from "../lib/homeLayout";
import { longDate } from "../lib/dates";
import { useOverviewData } from "../components/overview/data";
import "./Year.css";
import { ReviewPrompt } from "../components/ReviewPrompt";
import { CardShell } from "../components/overview/CardShell";
import { homeRegistry, visibleHomeCard } from "../components/overview/registry";

const stock = defaultHome();

export function Home() {
  const data = useOverviewData();
  const { settings } = data;
  const { layout } = resolveHome(settings.home);
  const cards = (layout ?? stock).cards.filter(card => visibleHomeCard(card, settings));
  const grid = useRef<HTMLDivElement>(null);
  useWholeRows(grid, '.b-open-row, .b-open-done li, .b-open-done > span', '.b-today-content');
  return (
    <>
      <div className="title-row">
        <div><h1>{data.T.homeTitle}</h1><p className="sub">{longDate(data.t)}</p></div>
        <ReviewPrompt />
      </div>
      <div
        ref={grid}
        className={`home overview bento ${layout ? 'home-personal' : 'home-default'}${featureOn(settings, "habits") ? "" : " no-habits"}${data.ready ? "" : " is-loading"}`}
        aria-busy={data.ready ? undefined : true}
      >
        {cards.map(card => {
          const def = homeRegistry[card.id];
          const content = data.ready ? <def.Render key={card.id} {...data} options={def.normalizeOptions(card.options)} /> : null;
          if (!layout) return content ?? <section key={card.id} className={`panel ${def.className}`} />;
          return <CardShell key={card.id} card={card} title={def.title(data.T)} scrollLabel={def.title(data.T)}>{content}</CardShell>;
        })}
      </div>
    </>
  );
}
