import type { TextareaHTMLAttributes } from 'react';
import { useSettings } from '../App';
/** Browser spelling preference for prose, without changing task titles or names. */
export function ProseArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { settings } = useSettings();
  return <textarea {...props} spellCheck={settings.spellcheckNotes !== false} />;
}
