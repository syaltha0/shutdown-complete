// Stopping on purpose. In a container the server is process 1, which ignores SIGTERM unless it is handled: every
// `docker stop` then waited its ten seconds and killed the process, in the middle of whatever it was writing.
const GRACE_MS = 5_000; // below Docker's ten seconds

/**
 * On SIGTERM or SIGINT: take no new connections, let the running requests finish (up to `graceMs`), close the
 * database (which folds its write-ahead log back into the file) and exit. A second signal exits at once.
 */
export function stopOnSignal({ server, close, log = console.log, exit = process.exit, graceMs = GRACE_MS }) {
  let stopping = false;
  const stop = (signal) => {
    if (stopping) return exit(1);
    stopping = true;
    log(`${signal}: finishing the open requests, then stopping.`);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      let code = 0;
      try { close(); } catch (e) { code = 1; log(`Closing the database failed: ${e.message}`); }
      exit(code);
    };
    server.close(end);
    server.closeIdleConnections?.();
    setTimeout(() => { server.closeAllConnections?.(); end(); }, graceMs).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return stop;
}

/** Why the server could not listen, in words the person who started it can act on. */
export function listenProblem(error, { port, host }) {
  if (error.code === 'EADDRINUSE') return `Port ${port} is already in use. Stop the other program, or set PORT to a free one.`;
  if (error.code === 'EACCES') return `Not allowed to listen on port ${port}. Use a port above 1024 and put a reverse proxy in front.`;
  if (error.code === 'EADDRNOTAVAIL' || error.code === 'ENOTFOUND') return `This machine has no address "${host}". Check HOST.`;
  return `Could not start listening: ${error.message}`;
}
