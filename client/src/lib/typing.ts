const TICKED = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'image', 'range', 'color']);
/** Whether keys pressed here belong to what is being written or chosen. A tick box keeps the focus once clicked, but takes no letters: Ctrl+Z and the single-key shortcuts go on working from it. */
export const typing = (el: EventTarget | null) => el instanceof HTMLElement
  && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el instanceof HTMLInputElement && !TICKED.has(el.type)));
