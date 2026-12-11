// Die Factory Control Unit (FCU v3) als virtueller CANopen-Knoten. Grundlage: das Konzept der FCU
// (factory_in_a_box/firmware_factory_control_unit/docs/canopen-konzept.md, Stand 11.12.2026) und ihre eigene EDS
// examples/canopen/FactoryControlUnit.eds (Kopie aus generated/ der FCU, CanOpenGenerator, Commit e9cd96d5). Node-ID 20h, 500 kbit/s, klassisches CAN.
// Simuliert werden nur Werte, deren Bedeutung feststeht: Firmware-Version, Zeitgeber-Takt und die CAN-Zähler der Region
// „CAN-Bus“ (6032h); alles andere behält seinen Wert, bis es über SDO oder RPDO geschrieben wird.
import fcuEds from '../../../../examples/canopen/FactoryControlUnit.eds?raw';
import type { VirtualCanBus } from '../../hw/can-hub';
import { parseEds, type ObjectDictionary } from './eds';
import { VirtualCanopenNode } from './node';
import type { Timer } from './sdo';

/** Standard-Node-ID der FCU (Konzept 3.1) */
export const FCU_NODE_ID = 0x20;
/** Bitrate der FCU in bit/s (Entscheidung vom 11.12.2026) */
export const FCU_BITRATE = 500_000;
export const FCU_EDS_TEXT: string = fcuEds;
export const FCU_EDS_PATH = 'canopen/FactoryControlUnit.eds';

/** Objektverzeichnis der FCU für eine Node-ID */
export const fcuDictionary = (nodeId = FCU_NODE_ID): ObjectDictionary => parseEds(FCU_EDS_TEXT, { fileName: 'FactoryControlUnit.eds', nodeId });

/** Ist das die EDS der FCU? (Hersteller 0, Produkt 00464355h „FCU“) */
export const isFcu = (od: ObjectDictionary) => od.info.vendorNumber === 0 && od.info.productNumber === 0x464355;

/** Firmware 0.1.0 (firmware-version.json der FCU, Stand 11.12.2026) */
const FW = [0, 1, 0];

export class FcuNode extends VirtualCanopenNode {
  private tickH?: unknown;
  private ticks = 0;
  private fcuTimer: Timer;

  constructor(bus: VirtualCanBus, opts: { nodeId?: number; timer?: Timer; od?: ObjectDictionary } = {}) {
    const nodeId = opts.nodeId ?? FCU_NODE_ID;
    super(bus, opts.od ?? fcuDictionary(nodeId), { nodeId, timer: opts.timer });
    this.fcuTimer = opts.timer ?? { set: (fn, ms) => setTimeout(fn, ms), clear: h => clearTimeout(h as ReturnType<typeof setTimeout>) };
    this.setValue(0x6000, 3, FW[0]); this.setValue(0x6000, 4, FW[1]); this.setValue(0x6000, 5, FW[2]);
  }

  override start() {
    super.start();
    if (!this.tickH) this.scheduleTick();
  }
  override stop() {
    if (this.tickH) this.fcuTimer.clear(this.tickH);
    this.tickH = undefined;
    super.stop();
  }

  private scheduleTick() {
    // 100 ms: TIMER_TICK zählt (16 Bit), CAN-Zähler wie im Register CAN-Bus
    this.tickH = this.fcuTimer.set(() => {
      this.ticks = (this.ticks + 1) & 0xffff;
      this.setValue(0x6000, 6, this.ticks);
      this.setValue(0x6032, 1, this.txCount >>> 0);
      this.setValue(0x6032, 2, this.rxCount >>> 0);
      this.scheduleTick();
    }, 100);
  }
}
