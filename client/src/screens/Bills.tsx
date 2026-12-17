import { useT } from '../lib/i18n';

export function Bills() {
  const { title, empty } = useT().bills;
  return <>
    <div className="title-row"><h1>{title}</h1></div>
    <p className="empty">{empty}</p>
  </>;
}
