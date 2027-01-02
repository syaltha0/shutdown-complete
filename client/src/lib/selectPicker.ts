// Browsers with base-select already provide the styled picker, including keyboard navigation.
// Elsewhere keep the real select for forms, screen readers and keyboard-only interaction.
export function installSelectPicker() {
  if (CSS.supports('appearance', 'base-select') || !HTMLElement.prototype.showPopover) return;
  document.addEventListener('mousedown', event => {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement) || event.button || select.matches(':disabled') ||
        select.multiple || select.size > 1 || !select.options.length) return;
    event.preventDefault();
    select.focus({ preventScroll: true });
    const list = document.createElement('div');
    list.className = 'select-picker';
    list.popover = 'manual';
    list.onmousedown = e => e.preventDefault();
    list.role = 'listbox';
    list.tabIndex = -1;
    list.ariaLabel = select.ariaLabel || select.labels?.[0]?.innerText || select.selectedOptions[0]?.label || '';
    const options = Array.from(select.options);
    const rows = options.map((option, i) => {
      const row = document.createElement('div');
      row.role = 'option';
      row.id = 'picker-option-' + i;
      row.textContent = option.label;
      row.ariaDisabled = String(option.matches(':disabled'));
      row.ariaSelected = String(option.selected);
      row.hidden = option.hidden;
      row.onclick = () => choose(i);
      // the pointer and the keyboard share one highlight; a row that only scrolled under the pointer does not take it
      row.onmousemove = () => { if (i !== active && row.ariaDisabled !== 'true') highlight(i, false); };
      list.append(row);
      return row;
    });
    const choose = (i: number) => {
      if (!options[i] || options[i].matches(':disabled') || options[i].index < 0) return;
      list.hidePopover();
      select.focus({ preventScroll: true });
      if (select.selectedIndex === options[i].index) return;
      select.selectedIndex = options[i].index;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    let active = select.selectedIndex;
    function highlight(i: number, scroll = true) {
      rows[active]?.classList.remove('active');
      active = i;
      if (!rows[i]) return;
      rows[i].classList.add('active');
      list.setAttribute('aria-activedescendant', rows[i].id);
      if (scroll) rows[i].scrollIntoView({ block: 'nearest' });
    }
    list.onkeydown = e => {
      if (e.key === 'Tab') { list.hidePopover(); select.focus(); return; }
      e.stopPropagation();
      e.preventDefault();
      if (e.key === 'Escape') { list.hidePopover(); select.focus(); return; }
      if (e.key === 'Enter' || e.key === ' ') return choose(active);
      const step = e.key === 'ArrowUp' || e.key === 'End' ? -1 : 1;
      let i = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : active + step;
      if (!['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      while (rows[i] && (rows[i].hidden || rows[i].ariaDisabled === 'true')) i += step;
      if (rows[i]) highlight(i);
    };
    const rect = select.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const up = below < 260 && above > below;
    list.style.minWidth = Math.min(rect.width, innerWidth - 16) + 'px';
    list.style.maxHeight = Math.min(320, Math.max(48, up ? above : below)) + 'px';
    list.style[up ? 'bottom' : 'top'] = (up ? innerHeight - rect.top + 4 : rect.bottom + 4) + 'px';
    (select.closest('dialog, [popover]') ?? document.body).append(list);
    const close = (e: Event) => { if ((!(e.target instanceof Node) || !list.contains(e.target)) && list.isConnected) list.hidePopover(); };
    list.onbeforetoggle = e => {
      if ((e as ToggleEvent).newState === 'closed') {
        document.removeEventListener('pointerdown', close, true);
        document.removeEventListener('focusin', close, true);
        window.removeEventListener('resize', close);
        document.removeEventListener('scroll', close, true);
        queueMicrotask(() => list.remove());
      }
    };
    list.showPopover();
    list.style.left = Math.max(8, Math.min(rect.left, innerWidth - list.offsetWidth - 8)) + 'px';
    list.focus({ preventScroll: true });
    highlight(active);
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('focusin', close, true);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
  });
}
