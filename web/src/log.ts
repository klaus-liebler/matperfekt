// Meldungen der Anwendung (Kompilierfehler, Simulation, Hardware). Der Arbeitsbereich "Meldungen" zeigt sie,
// die Glocke in der Titelleiste zählt Warnungen und Fehler, bis er geöffnet wird.
export type LogLevel = 'info' | 'warn' | 'error';
export interface LogEntry { time: Date; level: LogLevel; source: string; text: string }

const entries: LogEntry[] = [];
const listeners = new Set<(added: LogEntry[]) => void>();

export function log(source: string, text: string, level: LogLevel = 'info') {
  const e = { time: new Date(), level, source, text };
  entries.push(e);
  if (entries.length > 2000) entries.splice(0, entries.length - 2000);
  for (const l of listeners) l([e]);
}
export const logEntries = (): readonly LogEntry[] => entries;
export const subscribeLog = (cb: (added: LogEntry[]) => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
export const clearLog = () => { entries.length = 0; for (const l of listeners) l([]); };
