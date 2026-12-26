/** A click anywhere in a date field opens its calendar, not only one on the small icon. Tab and the keyboard still just type in it. */
export function installDatePicker() {
  document.addEventListener('click', (event) => {
    // a finger opens the phone's own picker already; a click made by a label or a key has no pointer
    if ((event as PointerEvent).pointerType !== 'mouse') return;
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !['date', 'month', 'week', 'datetime-local'].includes(input.type) || input.disabled || input.readOnly) return;
    try { input.showPicker(); } catch { /* a browser without it keeps its icon */ }
  });
}
