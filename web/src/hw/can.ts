// CAN-Adapter im Browser (CANable & Co.): gemeinsame Schnittstelle für slcan (Web Serial) und gs_usb/candleLight (WebUSB).
// Die Adapter schieben nur rohe Botschaften; DBC lesen, packen und entpacken macht der C#-Kern (Shared/DbcCore.cs).

/** Eine Botschaft: Zeit in s (Empfang: seit dem Öffnen), Kennung, 29 Bit?, Daten (klassisch bis 8 Byte; Datenmodell bis 64) */
export interface CanFrame { t: number; id: number; ext: boolean; data: Uint8Array; rtr?: boolean; /** Selbst gesendet (Echo des Adapters): fürs Trace-Fenster, nicht zurück in die Simulation */ tx?: boolean }

export interface CanAdapter {
  /** z. B. „CANable 2.0 (gs_usb)“ */
  readonly name: string;
  readonly kind: 'slcan' | 'gs_usb' | 'virtual';
  readonly open: boolean;
  /** Bitrate in bit/s; listenOnly: keine Bestätigung auf dem Bus (nur mithören) */
  start(bitrate: number, listenOnly?: boolean): Promise<void>;
  send(f: Omit<CanFrame, 't'>): Promise<void>;
  /** Empfangene Botschaften, dazu die eigenen mit tx (Echo, bei slcan nachgebildet) */
  onFrame?: (f: CanFrame) => void;
  /** Fehler oder Verbindung verloren */
  onError?: (message: string) => void;
  close(): Promise<void>;
}

/** Übliche Bitraten von slcan (S0…S8) */
export const SLCAN_BITRATES = [10000, 20000, 50000, 100000, 125000, 250000, 500000, 800000, 1000000];

/** Wie candump: „123#DEADBEEF“, erweitert 8 Hex-Ziffern, RTR „123#R“ */
export function frameText(f: Omit<CanFrame, 't'>): string {
  const id = f.ext ? f.id.toString(16).toUpperCase().padStart(8, '0') : f.id.toString(16).toUpperCase().padStart(3, '0');
  return `${id}#${f.rtr ? 'R' : [...f.data].map(b => b.toString(16).toUpperCase().padStart(2, '0')).join('')}`;
}

/** Zeile im Format von candump -l: „(12.345678) can0 123#DEADBEEF“; liest CanLog.Load im Skript */
export const candumpLine = (f: CanFrame, iface = 'can0') => `(${f.t.toFixed(6)}) ${iface} ${frameText(f)}`;

/** Für den Simulationskern (CanBus.Pack in Simulation/CanBlocks.cs): je Botschaft t, Kennung, 1 bei 29 Bit, Länge, Bytes */
export function packFrames(frames: CanFrame[]): number[] {
  const r: number[] = [];
  for (const f of frames) r.push(f.t, f.id, f.ext ? 1 : 0, f.data.length, ...f.data);
  return r;
}
export function unpackFrames(p: ArrayLike<number>): CanFrame[] {
  const r: CanFrame[] = [];
  for (let i = 0; i + 3 < p.length;) {
    const n = Math.max(0, Math.min(64, p[i + 3]));
    if (i + 4 + n > p.length) break;
    r.push({ t: p[i], id: p[i + 1] >>> 0, ext: p[i + 2] !== 0, data: Uint8Array.from({ length: n }, (_, j) => p[i + 4 + j]) });
    i += 4 + n;
  }
  return r;
}

/** Der verbundene Adapter (einer für die ganze App), wie das Gerät in monitor-app */
let current: CanAdapter | undefined;
const listeners = new Set<() => void>();
const frameListeners = new Set<(f: CanFrame) => void>();
export const canAdapter = () => (current?.open ? current : undefined);
/** Neuer Adapter (oder keiner): Seine Botschaften gehen an alle, die sich mit onCanFrame angemeldet haben */
export function setCanAdapter(a: CanAdapter | undefined) {
  if (current && current !== a) current.onFrame = undefined;
  current = a;
  if (a) a.onFrame = f => frameListeners.forEach(l => l(f));
  listeners.forEach(l => l());
}
export function onCanAdapterChange(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
/** Empfangene Botschaften (Echtzeitlauf, Trace-Fenster); Rückgabe meldet ab */
export function onCanFrame(l: (f: CanFrame) => void) { frameListeners.add(l); return () => { frameListeners.delete(l); }; }
