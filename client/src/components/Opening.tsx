import { useLayoutEffect, useRef } from 'react';
import { useT } from '../lib/i18n';
import { Mark } from './Icons';

const motions = (el: Element | null | undefined) => el?.getAnimations?.({ subtree: true }) ?? [];
/** When the mark in index.html began to move: read before React replaces it, so the tick goes on instead of starting over. */
let begun = motions(document.querySelector('#root > .opening'))[0]?.startTime ?? null;

/** The planner is being fetched: the mark ticks itself off, and the words come only when it takes a while. */
export function Opening() {
  const T = useT();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    begun ??= document.timeline.currentTime;
    for (const m of motions(ref.current)) m.startTime = begun;
  }, []);
  return (
    <div className="loading-screen opening" role="status" aria-busy="true" ref={ref}>
      <Mark />
      <p>{T.loading}</p>
    </div>
  );
}
