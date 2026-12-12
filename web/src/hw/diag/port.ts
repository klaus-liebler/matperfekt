// Anschluss der Diagnoseschicht an einen Bus: ein Kanal des CAN-Hubs oder ein Teilnehmer am virtuellen Bus.
import type { CanFrame } from '../can';
import type { CanHub, VirtualCanBus, VirtualNode } from '../can-hub';

export interface Timer { set(fn: () => void, ms: number): unknown; clear(h: unknown): void }
export const realTimer: Timer = { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };

export interface DiagPort {
  send(f: Omit<CanFrame, 't'>): void | Promise<void>;
  subscribe(cb: (f: CanFrame) => void): () => void;
}

/** Kanal des Hubs; „nur mithören“ und „Senden gesperrt“ lehnt der Hub beim Senden ab */
export const channelPort = (hub: CanHub, ch: string): DiagPort => ({
  send: f => hub.send({ ...f, ch }),
  subscribe: cb => hub.subscribe(cb, { ch }),
});

/**
 * Mehrere eigene Teilnehmer an einem Kanal (Task Controller und Virtual Terminal): Der Adapter meldet Gesendetes nur als eigenes
 * Echo, darum reicht jeder Anschluss seine Botschaften auch an die anderen weiter. So sehen sie ihre Adressen und NAMEs.
 */
export function siblings(port: DiagPort): () => DiagPort {
  const all: Set<(f: CanFrame) => void>[] = [];
  return () => {
    const own = new Set<(f: CanFrame) => void>();
    all.push(own);
    return {
      send: async f => { await port.send(f); for (const s of all) if (s !== own) for (const cb of [...s]) cb({ ...f, tx: undefined, t: 0 }); },
      subscribe: cb => { own.add(cb); const off = port.subscribe(cb); return () => { own.delete(cb); off(); }; },
    };
  };
}

/** Eigener Teilnehmer am virtuellen Bus (virtuelle Steuergeräte); ohne Abonnenten ist er abgemeldet */
export function busPort(bus: VirtualCanBus): DiagPort {
  const subs = new Set<(f: CanFrame) => void>();
  const node: VirtualNode = { receive: f => { for (const s of [...subs]) s(f); } };
  let off: (() => void) | undefined;
  return {
    send: f => { const { tx: _tx, ch: _ch, ...rest } = f; bus.transmit(node, rest); },
    subscribe: cb => {
      subs.add(cb);
      off ??= bus.attach(node);
      return () => { subs.delete(cb); if (!subs.size) { off?.(); off = undefined; } };
    },
  };
}
