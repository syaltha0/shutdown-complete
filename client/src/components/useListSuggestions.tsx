import { useId, useState, type KeyboardEvent, type RefObject } from 'react';
import { useT } from '../lib/i18n';
import type { TaskList } from '../lib/model';
import { listCompletions } from '../lib/taskQuickAdd';

type Editor = HTMLInputElement | HTMLTextAreaElement;

/** A choice requires a tap or an arrow key. Typing Enter alone still saves the task. */
export function useListSuggestions(
  field: RefObject<Editor | null>, text: string, setText: (value: string) => void, lists: TaskList[], enabled: boolean,
) {
  const T = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const choices = enabled && open ? listCompletions(text, lists) : [];
  const active = choices[index];
  const close = () => { setOpen(false); setIndex(-1); };
  const pick = (value: string) => {
    close();
    setText(value);
    field.current?.focus();
  };
  const inputProps = {
    'aria-autocomplete': enabled ? 'list' as const : undefined,
    'aria-controls': choices.length ? id : undefined,
    'aria-activedescendant': active ? id + '-' + index : undefined,
    // The inline choices must not move a nearby action between pointer-down and click.
    onBlur: () => setIndex(-1),
    onInput: () => {
      const el = field.current;
      setOpen(!!el && el.selectionStart === el.value.length);
      setIndex(-1);
    },
    onSelect: () => {
      const el = field.current;
      if (el && el.selectionStart !== el.value.length) close();
    },
  };
  function handleKey(event: KeyboardEvent<Editor>) {
    if (!choices.length || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return false;
    if (event.key === 'Escape') close();
    else if (event.key === 'Enter' && active) pick(active.text);
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setIndex(index < 0 ? (delta > 0 ? 0 : choices.length - 1) : (index + delta + choices.length) % choices.length);
    } else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  const menu = choices.length ? (
    <ul className="capture-lists" id={id} role="listbox" aria-label={T.tkLists}>
      {choices.map((choice, i) => (
        <li key={choice.id} role="option" id={id + '-' + i} aria-selected={index === i}
          onPointerDown={e => e.preventDefault()} onClick={() => pick(choice.text)}>
          <span aria-hidden="true">#</span>{choice.name}
        </li>
      ))}
    </ul>
  ) : null;
  return { inputProps, handleKey, menu, prefix: choices[0]?.prefix };
}
