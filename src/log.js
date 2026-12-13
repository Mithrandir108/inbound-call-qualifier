// One JSON line per event. This is the monitoring feed: KPIs are computed from it (milestone 7).
export function createLogger({ sink = (line) => process.stdout.write(line + '\n'), clock = () => Date.now() } = {}) {
  const events = [];
  const log = (type, fields = {}) => {
    const e = { ts: new Date(clock()).toISOString(), type, ...fields };
    events.push(e);
    sink(JSON.stringify(e));
    return e;
  };
  log.events = events;
  return log;
}
export const silentLogger = () => createLogger({ sink: () => {} });
