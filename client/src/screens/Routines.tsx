import { useT } from '../lib/i18n';

export function Routines() {
  const { title, empty } = useT().routines;
  return <>
    <div className="title-row"><h1>{title}</h1></div>
    <p className="empty">{empty}</p>
  </>;
}
