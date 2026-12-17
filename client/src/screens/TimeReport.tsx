import { useT } from '../lib/i18n';

export function TimeReport() {
  const { title, empty } = useT().timeReport;
  return <>
    <div className="title-row"><h1>{title}</h1></div>
    <p className="empty">{empty}</p>
  </>;
}
