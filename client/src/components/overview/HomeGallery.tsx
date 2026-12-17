import type { RefObject } from 'react';
import { useT } from '../../lib/i18n';
import { allHomeIds, type HomeCardId, type HomeV1 } from '../../lib/homeLayout';
import type { Settings } from '../../lib/model';
import { OverlayDialog } from '../OverlayDialog';
import { homeRegistry } from './registry';

export function HomeGallery({ open, layout, settings, onClose, onShow, triggerRef }: {
  open: boolean; layout: HomeV1; settings: Settings; onClose: () => void; onShow: (id: HomeCardId) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const T = useT(), W = T.homeEdit;
  return <OverlayDialog title={W.addCards} className="home-gallery" open={open} onClose={onClose} triggerRef={triggerRef} focusTitle>
    <ul className="home-gallery-list">
      {allHomeIds.map(id => {
        const def = homeRegistry[id];
        const entry = layout.cards.find(card => card.id === id);
        const reason = !def.available(settings) ? W.disabledFeature(def.title(T)) : entry && !entry.hidden ? W.shown
          : !entry && layout.cards.length >= 32 ? W.full : null;
        return <li key={id} data-gallery-card={id}>
          <div>
            <h3>{def.title(T)}</h3>
            <p>{def.description(T)}</p>
            <small>{def.sizes.map(size => W.sizes[size]).join(' · ')}</small>
          </div>
          {reason ? <span className="muted">{reason}</span>
            : <button type="button" className="btn sm" onClick={() => onShow(id)}>{entry ? W.show : W.add}</button>}
        </li>;
      })}
    </ul>
  </OverlayDialog>;
}
