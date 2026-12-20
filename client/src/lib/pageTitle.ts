// The tab title names the screen ("Tasks · Shutdown Complete", WCAG 2.4.2), except while a focus timer runs: then the
// timer writes its clock there (components/FocusTimer.tsx) and the screen's title comes back when it stops.
const APP = 'Shutdown Complete';
let base = APP;
let timerOwns = false;

export function setPageTitle(name?: string) {
  base = name ? `${name} · ${APP}` : APP;
  if (!timerOwns) document.title = base;
}

/** The focus timer takes the title while it runs and hands it back when it stops. */
export function timerTitle(owns: boolean) {
  timerOwns = owns;
  if (!owns) document.title = base;
}
