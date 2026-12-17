import { useT } from '../lib/i18n';

export function Grades() {
  const { title, empty } = useT().grades;
  return <>
    <div className="title-row"><h1>{title}</h1></div>
    <p className="empty">{empty}</p>
  </>;
}
