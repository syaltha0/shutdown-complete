import { useId } from 'react';
import { createRoot } from 'react-dom/client';
import { OverlayDialog } from './OverlayDialog';

export function ConfirmDialog({ title, text, confirmText, cancelText, onClose, danger = false, className = '' }: { title: string; text?: string; confirmText: string; cancelText: string; onClose: (accepted: boolean) => void; danger?: boolean; className?: string }) {
  const messageId = useId();
  const cancel = () => onClose(false);
  return <OverlayDialog className={`confirm-dialog ${className}`} title={title} onClose={cancel}
    describedBy={text ? messageId : undefined} backdrop="stay" footer={<>
      <button type="button" className="btn" data-overlay-focus onClick={cancel}>{cancelText}</button>
      <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} onClick={() => onClose(true)}>{confirmText}</button>
    </>}>
    {text && <p id={messageId}>{text}</p>}
  </OverlayDialog>;
}

export function confirmAction(title: string, text: string, confirmText: string, cancelText: string, danger = false): Promise<boolean> {
 return new Promise(resolve => { const host = document.createElement('div'); document.body.append(host); const root = createRoot(host); root.render(<ConfirmDialog title={title} text={text} confirmText={confirmText} cancelText={cancelText} danger={danger} onClose={accepted => { root.unmount(); host.remove(); resolve(accepted); }} />); });
}
