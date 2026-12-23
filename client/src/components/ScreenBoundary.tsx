import { Component, type ReactNode } from 'react';
import { useT } from '../lib/i18n';
import { onLinkClick } from '../lib/router';

/** One screen that fails (a bug, a document it cannot read, a file that did not load) says so in its own place: the menu, the timer and the unsaved edits stay. */
export class ScreenBoundary extends Component<{ path: string; children: ReactNode }, { error: Error | null; path: string }> {
  state = { error: null as Error | null, path: this.props.path };
  static getDerivedStateFromError(error: unknown) { return { error: error instanceof Error ? error : new Error(String(error)) }; }
  /** another page is another chance */
  static getDerivedStateFromProps(props: { path: string }, state: { path: string }) { return props.path === state.path ? null : { error: null, path: props.path }; }
  render() { return this.state.error ? <ScreenFailed error={this.state.error} path={this.state.path} /> : this.props.children; }
}

function ScreenFailed({ error, path }: { error: Error; path: string }) {
  const T = useT(), F = T.screenFailed;
  // a screen file that did not arrive is a connection matter, not a fault
  const missing = /dynamically imported module|module script|preload/i.test(error.message);
  return <section className="screen-failed" role="alert">
    <h1>{missing ? F.missing : F.title}</h1>
    <p>{missing ? F.missingAbout : F.about}</p>
    <div className="screen-failed-actions">
      <button type="button" className="btn primary" onClick={() => location.reload()}>{F.reload}</button>
      {path !== '/' && <a className="btn" href="/" onClick={onLinkClick}>{F.home}</a>}
      <a className="btn ghost" href="/api/export" download>{F.download}</a>
    </div>
    {!missing && <details><summary>{F.details}</summary><pre>{path}{'\n'}{error.message}</pre></details>}
  </section>;
}
