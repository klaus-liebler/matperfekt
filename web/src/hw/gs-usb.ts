// CAN-Adapter mit candleLight-Firmware (gs_usb, wie der Linux-Treiber) über WebUSB: CANable 1.0 (STM32F042) und
// CANable 2.0 (STM32G431) mit candleLight, 1d50:606f. Einstellungen über Vendor-Requests an Interface 0, Botschaften als
// 20-Byte-Struktur gs_host_frame über die Bulk-Endpunkte:
//   echo_id u32 | can_id u32 (Bit 31: 29 Bit, Bit 30: RTR, Bit 29: Fehler) | dlc u8 | Kanal u8 | flags u8 | reserviert u8 | data[8]
// Empfangene Botschaften haben echo_id 0xFFFFFFFF; gesendete kommen mit ihrer echo_id zurück (Echo, tx).
// Unter Windows braucht candleLight WinUSB: Die Firmware meldet sich dafür selbst (Microsoft-OS-Deskriptoren).
import type { CanAdapter, CanFrame } from './can';

export const GS_USB_FILTERS = [{ vendorId: 0x1d50, productId: 0x606f }, { vendorId: 0x1209, productId: 0x2323 }];

const REQ = { HOST_FORMAT: 0, BITTIMING: 1, MODE: 2, BT_CONST: 4, DEVICE_CONFIG: 5 } as const;
const MODE_RESET = 0, MODE_START = 1, FLAG_LISTEN_ONLY = 1;
const EFF = 0x80000000, RTR = 0x40000000, ERR = 0x20000000;
const RX_ECHO = 0xffffffff;
export const GS_FRAME = 20;

/** Grenzen der Bitzeit (BT_CONST), wie struct gs_device_bt_const */
export interface BtConst { fclk: number; tseg1Min: number; tseg1Max: number; tseg2Min: number; tseg2Max: number; sjwMax: number; brpMin: number; brpMax: number; brpInc: number }
export interface BitTiming { prop: number; phase1: number; phase2: number; sjw: number; brp: number }

/** Bitzeit für eine Bitrate: kleinster Vorteiler, Abtastpunkt möglichst nah an 87,5 % (CiA 301) */
export function bitTiming(c: BtConst, bitrate: number): BitTiming {
  for (let brp = Math.max(1, c.brpMin); brp <= c.brpMax; brp += Math.max(1, c.brpInc)) {
    const tq = c.fclk / (brp * bitrate);
    if (Math.abs(tq - Math.round(tq)) > 1e-9) continue;
    const n = Math.round(tq);
    if (n < 1 + c.tseg1Min + c.tseg2Min || n > 1 + c.tseg1Max + c.tseg2Max) continue;
    const tseg2 = Math.min(c.tseg2Max, Math.max(c.tseg2Min, Math.round(n * 0.125))), tseg1 = n - 1 - tseg2;
    if (tseg1 < c.tseg1Min || tseg1 > c.tseg1Max) continue;
    return { prop: 1, phase1: tseg1 - 1, phase2: tseg2, sjw: Math.min(c.sjwMax, tseg2, 4), brp };
  }
  throw new Error(`Bitrate ${bitrate / 1000} kbit/s lässt sich mit ${c.fclk / 1e6} MHz Takt nicht genau einstellen`);
}

/** Name nach dem CAN-Takt: 48 MHz STM32F042 (CANable 1.0), 160/170 MHz STM32G431 (CANable 2.0) */
export function adapterName(fclk: number, product = '') {
  if (fclk === 48e6) return 'CANable 1.0 (candleLight)';
  if (fclk === 160e6 || fclk === 170e6) return 'CANable 2.0 (candleLight)';
  return `${product || 'CAN-Adapter'} (gs_usb)`;
}

export function encodeFrame(f: Omit<CanFrame, 't'>, echo: number): Uint8Array<ArrayBuffer> {
  if (f.data.length > 8 || f.fd) throw new Error('Nur klassisches CAN (bis 8 Byte)');
  const b = new Uint8Array(GS_FRAME), v = new DataView(b.buffer);
  v.setUint32(0, echo, true);
  v.setUint32(4, ((f.ext ? (f.id & 0x1fffffff) | EFF : f.id & 0x7ff) | (f.rtr ? RTR : 0)) >>> 0, true);
  b[8] = f.data.length;
  b.set(f.data, 12);
  return b;
}

/** Botschaft aus einer Struktur; Fehlerrahmen (Bit 29) als error */
export function decodeFrame(b: DataView, off = 0): { echo: number; error: boolean; frame: Omit<CanFrame, 't'> } {
  const echo = b.getUint32(off, true), raw = b.getUint32(off + 4, true), dlc = Math.min(8, b.getUint8(off + 8));
  const ext = (raw & EFF) !== 0, rtr = (raw & RTR) !== 0;
  return { echo, error: (raw & ERR) !== 0, frame: { id: ext ? raw & 0x1fffffff : raw & 0x7ff, ext, rtr: rtr || undefined, data: rtr ? new Uint8Array() : new Uint8Array(b.buffer.slice(b.byteOffset + off + 12, b.byteOffset + off + 12 + dlc)) } };
}

export class GsUsbAdapter implements CanAdapter {
  readonly kind = 'gs_usb' as const;
  onFrame?: (f: CanFrame) => void;
  onError?: (message: string) => void;
  open = false;
  name = 'CAN-Adapter (gs_usb)';
  bt?: BtConst;
  private epIn = 1;
  private epOut = 2;
  private t0 = 0;
  private echo = 0;

  private constructor(private dev: USBDevice, private now: () => number) {}

  /** Muss aus einem Klick-Handler kommen (Geräteauswahl des Browsers) */
  static async request(usb: USB = navigator.usb, now = () => performance.now()) {
    return GsUsbAdapter.connect(await usb.requestDevice({ filters: GS_USB_FILTERS }), now);
  }

  static async connect(dev: USBDevice, now = () => performance.now()) {
    const a = new GsUsbAdapter(dev, now);
    await dev.open();
    if (!dev.configuration) await dev.selectConfiguration(1);
    await dev.claimInterface(0);
    const alt = dev.configuration?.interfaces.find(i => i.interfaceNumber === 0)?.alternate;
    for (const e of alt?.endpoints ?? []) if (e.type === 'bulk') e.direction === 'in' ? (a.epIn = e.endpointNumber) : (a.epOut = e.endpointNumber);
    await a.out(REQ.HOST_FORMAT, new Uint32Array([0x0000beef]));
    const c = await a.in(REQ.BT_CONST, 40), u = (i: number) => c.getUint32(i * 4, true);
    a.bt = { fclk: u(1), tseg1Min: u(2), tseg1Max: u(3), tseg2Min: u(4), tseg2Max: u(5), sjwMax: u(6), brpMin: u(7), brpMax: u(8), brpInc: u(9) };
    a.name = adapterName(a.bt.fclk, dev.productName ?? undefined);
    a.open = true;
    return a;
  }

  private async out(req: number, data: Uint32Array<ArrayBuffer>) {
    const r = await this.dev.controlTransferOut({ requestType: 'vendor', recipient: 'interface', request: req, value: 0, index: 0 }, data);
    if (r.status !== 'ok') throw new Error(`CAN-Adapter: Anfrage ${req} abgelehnt`);
  }
  private async in(req: number, n: number) {
    const r = await this.dev.controlTransferIn({ requestType: 'vendor', recipient: 'interface', request: req, value: 0, index: 0 }, n);
    if (r.status !== 'ok' || !r.data || r.data.byteLength < n) throw new Error(`CAN-Adapter: Anfrage ${req} ohne Antwort`);
    return r.data;
  }

  async start(bitrate: number, listenOnly = false, dataBitrate = 0) {
    if (dataBitrate) throw new Error('CAN FD über candleLight (gs_usb) kann MatPerfekt noch nicht; den Adapter mit slcan verbinden oder FD ausschalten');
    const t = bitTiming(this.bt!, bitrate);
    await this.out(REQ.MODE, new Uint32Array([MODE_RESET, 0]));
    await this.out(REQ.BITTIMING, new Uint32Array([t.prop, t.phase1, t.phase2, t.sjw, t.brp]));
    await this.out(REQ.MODE, new Uint32Array([MODE_START, listenOnly ? FLAG_LISTEN_ONLY : 0]));
    this.t0 = this.now();
    void this.readLoop();
  }

  private async readLoop() {
    try {
      while (this.open) {
        const r = await this.dev.transferIn(this.epIn, 64);
        if (!r.data) continue;
        for (let off = 0; off + GS_FRAME <= r.data.byteLength; off += GS_FRAME) {
          const { echo, error, frame } = decodeFrame(r.data, off);
          if (error) continue;
          this.onFrame?.({ ...frame, t: (this.now() - this.t0) / 1000, tx: echo !== RX_ECHO || undefined });
        }
      }
    } catch (e) {
      if (this.open) { this.open = false; this.onError?.(`CAN-Adapter getrennt: ${(e as Error).message}`); }
    }
  }

  async send(f: Omit<CanFrame, 't'>) {
    this.echo = (this.echo + 1) % 0x1000;
    const r = await this.dev.transferOut(this.epOut, encodeFrame(f, this.echo));
    if (r.status !== 'ok') throw new Error('CAN-Adapter nimmt die Botschaft nicht an');
  }

  async close() {
    if (!this.open) return;
    this.open = false;
    await this.out(REQ.MODE, new Uint32Array([MODE_RESET, 0])).catch(() => {});
    await this.dev.releaseInterface(0).catch(() => {});
    await this.dev.close().catch(() => {});
  }
}
