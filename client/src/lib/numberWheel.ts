/**
 * Scrolling the page with the pointer over a number field that has the focus would turn the number up or down, and the
 * planner saves what a field says at once. The field lets go of the focus first, so the wheel only scrolls.
 */
export function keepNumbersFromWheel() {
  document.addEventListener('wheel', (e) => {
    const at = document.activeElement;
    if (at instanceof HTMLInputElement && at.type === 'number' && e.target === at) at.blur();
  }, { passive: true, capture: true });
}
