import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';
import { useSettings } from '../App';
/** Browser spelling preference for prose, without changing task titles or names. */
export function ProseArea({ grow, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { grow?: boolean }) {
  const { settings } = useSettings();
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area || !grow || CSS.supports('field-sizing', 'content')) return;
    const fit = () => {
      area.style.height = '0px';
      area.style.height = `${area.scrollHeight}px`;
    };
    fit();
    let width = area.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === area.clientWidth) return;
      width = area.clientWidth;
      fit();
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [grow, props.value]);
  return <textarea ref={ref} {...props} spellCheck={settings.spellcheckNotes !== false} />;
}
