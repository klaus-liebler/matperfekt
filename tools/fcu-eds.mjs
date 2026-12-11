// Erzeugt examples/canopen/FactoryControlUnit.eds aus dem CoE-Objektverzeichnis der Factory Control Unit (FCU v3).
// Aufruf: node tools/fcu-eds.mjs <Pfad zu firmware_factory_control_unit/generated/register_map_ethercat.hpp>
//
// Die FCU hat noch keine eigene EDS: Laut ihrem Konzept (firmware_factory_control_unit/docs/canopen-konzept.md, Stand
// 11.12.2026) soll ein CanOpenGenerator sie später erzeugen. Bis dahin ist diese Datei eine Vorschau nach den Regeln des
// Konzepts: Anwendungsbereich 2000h–8FFFh mit denselben Indizes wie bei EtherCAT, Kommunikationsbereich 1000h–1FFFh
// eigen, Node-ID 20h, 500 kbit/s, PDOs als 8-Byte-Häppchen je Region (größere Regionen an Registergrenzen geteilt),
// die ersten vier je Richtung gültig, alle weiteren mit gesetztem Bit 31. Annahmen von MatPerfekt sind im Kopf markiert.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fs.readFileSync(process.argv[2], 'utf8');
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'canopen', 'FactoryControlUnit.eds');

const TYPES = { uint8: [0x05, 8], uint16: [0x06, 16], uint32: [0x07, 32], int16: [0x03, 16], int32: [0x04, 32], octet_string: [0x0a, 0], visible_string: [0x09, 0] };
const entries = {};
for (const m of src.matchAll(/entries_([0-9a-f]{4})\{\{([\s\S]*?)\}\};/g)) {
  entries[m[1]] = [...m[2].matchAll(/OdEntry\{([^}]*)\}/g)].map(e => {
    const g = k => (e[1].match(new RegExp(`\\.${k} = ([^,]+)`)) ?? [])[1];
    const access = g('access') ?? '';
    return { sub: +g('subindex'), type: g('data_type').replace('ec::dtype::', ''), bits: +g('bits'), name: g('name').replace(/"/g, ''),
      rw: access.includes('read_write'), tx: access.includes('txpdo'), rx: access.includes('rxpdo') };
  });
}
const app = [...src.matchAll(/OdObject\{\.index = 0x([0-9A-F]{4}), \.code = ec::object_(\w+), \.name = "([^"]*)", \.entries = entries_(\w+)\}/g)]
  .map(m => ({ index: parseInt(m[1], 16), name: m[3], entries: entries[m[4]] })).filter(o => o.index >= 0x2000 && o.index < 0x9000);
const vendor = +(src.match(/vendor_id = (0x[0-9A-Fa-f]+)/) ?? [])[1];
const product = +(src.match(/product_code = (0x[0-9A-Fa-f]+)/) ?? [])[1];
const revision = +(src.match(/revision = (0x[0-9A-Fa-f]+)/) ?? [])[1];
const deviceName = (src.match(/device_name\[\] = "([^"]*)"/) ?? [])[1];

const hex = (n, w = 4) => '0x' + (n >>> 0).toString(16).toUpperCase().padStart(w, '0');
const sections = [];
const objects = { mandatory: [], optional: [], manufacturer: [] };
const sec = (name, kv) => sections.push(`[${name}]\n` + Object.entries(kv).map(([k, v]) => `${k}=${v}`).join('\n'));
const list = idx => (idx === 0x1000 || idx === 0x1001 || idx === 0x1018 ? objects.mandatory : idx >= 0x2000 && idx < 0x6000 ? objects.manufacturer : objects.optional);

/** VAR-Objekt */
function v(idx, name, type, access, def, pdo = 0) {
  list(idx).push(idx);
  sec(hex(idx).slice(2), { ParameterName: name, ObjectType: '0x7', DataType: hex(type), AccessType: access, DefaultValue: def, PDOMapping: pdo });
}
/** ARRAY oder RECORD mit Untereinträgen [name, type, access, default, pdo] */
function rec(idx, name, objType, subs) {
  list(idx).push(idx);
  sec(hex(idx).slice(2), { ParameterName: name, ObjectType: objType, SubNumber: subs.length });
  subs.forEach(([n, type, access, def, pdo = 0], i) => sec(`${hex(idx).slice(2)}sub${i.toString(16).toUpperCase()}`,
    { ParameterName: n, ObjectType: '0x7', DataType: hex(type), AccessType: access, DefaultValue: def, PDOMapping: pdo }));
}

// ---- PDOs: Regionen in 8-Byte-Häppchen ----
function chunks(dir) {
  const res = [];
  for (const o of app) {
    const es = o.entries.filter(e => e.sub > 0 && (dir === 'tx' ? e.tx : e.rx));
    let cur = [], bytes = 0;
    for (const e of es) {
      if (bytes + e.bits / 8 > 8) { res.push({ obj: o, map: cur }); cur = []; bytes = 0; }
      cur.push(e); bytes += e.bits / 8;
    }
    if (cur.length) res.push({ obj: o, map: cur });
  }
  return res;
}
const tpdos = chunks('tx'), rpdos = chunks('rx');

// ---- Kommunikationsbereich ----
const U8 = 0x05, U16 = 0x06, U32 = 0x07, VS = 0x09;
v(0x1000, 'Device type', U32, 'ro', '0x00000000');
v(0x1001, 'Error register', U8, 'ro', '0x00', 1);
rec(0x1003, 'Pre-defined error field', '0x8', [['Number of errors', U8, 'rw', 0], ...Array.from({ length: 8 }, (_, i) => [`Standard error field ${i + 1}`, U32, 'ro', '0x00000000'])]);
v(0x1005, 'COB-ID SYNC', U32, 'rw', '0x00000080');
v(0x1006, 'Communication cycle period', U32, 'rw', 0);
v(0x1008, 'Device name', VS, 'const', deviceName);
v(0x1009, 'Hardware version', VS, 'const', '3');
v(0x100A, 'Software version', VS, 'const', '0.1.0');
rec(0x1010, 'Store parameters', '0x8', [['Highest sub-index supported', U8, 'ro', 1], ['Save all parameters', U32, 'rw', '0x00000001']]);
rec(0x1011, 'Restore default parameters', '0x8', [['Highest sub-index supported', U8, 'ro', 1], ['Restore all default parameters', U32, 'rw', '0x00000001']]);
v(0x1014, 'COB-ID EMCY', U32, 'rw', '$NODEID+0x80');
rec(0x1016, 'Consumer heartbeat time', '0x8', [['Highest sub-index supported', U8, 'ro', 4], ...[1, 2, 3, 4].map(i => [`Consumer heartbeat time ${i}`, U32, 'rw', '0x00000000'])]);
v(0x1017, 'Producer heartbeat time', U16, 'rw', 1000);
rec(0x1018, 'Identity', '0x9', [['Highest sub-index supported', U8, 'ro', 4], ['Vendor-ID', U32, 'ro', hex(vendor, 8)], ['Product code', U32, 'ro', hex(product, 8)],
  ['Revision number', U32, 'ro', hex(revision, 8)], ['Serial number', U32, 'ro', '0x00000000']]);
rec(0x1029, 'Error behavior', '0x8', [['Highest sub-index supported', U8, 'ro', 1], ['Communication error', U8, 'rw', 0]]);
rec(0x1200, 'SDO server parameter', '0x9', [['Highest sub-index supported', U8, 'ro', 2], ['COB-ID client to server', U32, 'ro', '$NODEID+0x600'], ['COB-ID server to client', U32, 'ro', '$NODEID+0x580']]);

const mapVal = (o, e) => hex((o.index << 16) | (e.sub << 8) | e.bits, 8);
rpdos.forEach((p, i) => {
  const cob = i < 4 ? `$NODEID+${hex(0x200 + 0x100 * i, 3)}` : '0x80000000';
  rec(0x1400 + i, `RPDO communication parameter ${i + 1}`, '0x9', [['Highest sub-index supported', U8, 'ro', 2], ['COB-ID used by RPDO', U32, 'rw', cob], ['Transmission type', U8, 'rw', 254]]);
  rec(0x1600 + i, `RPDO mapping parameter ${i + 1} (${p.obj.name})`, '0x9', [['Number of mapped objects', U8, 'rw', p.map.length], ...p.map.map((e, k) => [`Mapped object ${k + 1}`, U32, 'rw', mapVal(p.obj, e)])]);
});
tpdos.forEach((p, i) => {
  const cob = i < 4 ? `$NODEID+${hex(0x180 + 0x100 * i, 3)}` : '0x80000000';
  rec(0x1800 + i, `TPDO communication parameter ${i + 1}`, '0x9', [['Highest sub-index supported', U8, 'ro', 5], ['COB-ID used by TPDO', U32, 'rw', cob], ['Transmission type', U8, 'rw', 254],
    ['Inhibit time', U16, 'rw', 0], ['Reserved', U8, 'rw', 0], ['Event timer', U16, 'rw', 100]]);
  rec(0x1A00 + i, `TPDO mapping parameter ${i + 1} (${p.obj.name})`, '0x9', [['Number of mapped objects', U8, 'rw', p.map.length], ...p.map.map((e, k) => [`Mapped object ${k + 1}`, U32, 'rw', mapVal(p.obj, e)])]);
});

// ---- Anwendungsbereich (wie CoE) ----
for (const o of app) {
  // count_entry (Subindex 0) steht im C++ als Funktionsaufruf, die Untereinträge 1 … n lückenlos
  const subs = o.entries.filter(e => e.sub > 0).sort((a, b) => a.sub - b.sub);
  subs.forEach((e, k) => { if (e.sub !== k + 1) throw new Error(`${hex(o.index)}: Subindex ${e.sub} nicht lückenlos`); });
  rec(o.index, o.name, '0x9', [['Highest sub-index supported', U8, 'ro', subs.length],
    ...subs.map(e => [e.name, TYPES[e.type][0], e.rw ? 'rw' : 'ro', e.type === 'octet_string' ? '' : 0, e.tx || e.rx ? 1 : 0])]);
}

const head = `; EDS der Factory Control Unit (FCU v3), VORSCHAU von MatPerfekt
; Erzeugt mit tools/fcu-eds.mjs aus firmware_factory_control_unit/generated/register_map_ethercat.hpp (Stand 11.12.2026)
; und den Regeln aus firmware_factory_control_unit/docs/canopen-konzept.md. Die FCU erzeugt ihre EDS später selbst
; (CanOpenGenerator); dann gilt die. Annahmen von MatPerfekt, im FCU-Konzept noch offen:
;   1017h = 1000 ms, TPDO Übertragungsart 254 mit Ereignis-Timer 100 ms, RPDO Übertragungsart 254,
;   1003h mit 8 Einträgen, 1016h mit 4 Einträgen, die ersten vier PDOs je Richtung gültig (statt Schema-Attribut),
;   100Ah = Firmware 0.1.0, 1009h = Platinenrevision 3.
`;
const info = {
  FileName: 'FactoryControlUnit.eds', FileVersion: 1, FileRevision: 0, EDSVersion: '4.0', Description: 'Factory Control Unit (FCU v3), Vorschau',
  CreationTime: '12:00PM', CreationDate: '12-11-2026', CreatedBy: 'MatPerfekt tools/fcu-eds.mjs', ModificationTime: '12:00PM', ModificationDate: '12-11-2026', ModifiedBy: 'MatPerfekt',
};
const dev = {
  VendorName: 'FactoryInABox', VendorNumber: hex(vendor, 8), ProductName: deviceName, ProductNumber: hex(product, 8), RevisionNumber: hex(revision, 8), OrderCode: '',
  BaudRate_10: 0, BaudRate_20: 0, BaudRate_50: 0, BaudRate_125: 0, BaudRate_250: 0, BaudRate_500: 1, BaudRate_800: 0, BaudRate_1000: 0,
  SimpleBootUpMaster: 0, SimpleBootUpSlave: 1, Granularity: 8, DynamicChannelsSupported: 0, GroupMessaging: 0,
  NrOfRXPDO: rpdos.length, NrOfTXPDO: tpdos.length, LSS_Supported: 0,
};
const listSec = ids => [['SupportedObjects', ids.length], ...ids.map((id, i) => [i + 1, hex(id)])];
const text = [head + `[FileInfo]\n` + Object.entries(info).map(([k, val]) => `${k}=${val}`).join('\n'),
  `[DeviceInfo]\n` + Object.entries(dev).map(([k, val]) => `${k}=${val}`).join('\n'),
  `[DummyUsage]\nDummy0001=0\nDummy0002=0\nDummy0003=0\nDummy0004=0\nDummy0005=0\nDummy0006=0\nDummy0007=0`,
  `[Comments]\nLines=2\nLine1=Vorschau aus dem CoE-Objektverzeichnis der FCU; Anwendungsbereich mit denselben Indizes wie EtherCAT\nLine2=Node-ID 20h, 500 kbit/s (Konzept der FCU, Entscheidungen vom 11.12.2026)`,
  `[MandatoryObjects]\n` + listSec(objects.mandatory).map(([k, val]) => `${k}=${val}`).join('\n'),
  `[OptionalObjects]\n` + listSec(objects.optional.sort((a, b) => a - b)).map(([k, val]) => `${k}=${val}`).join('\n'),
  `[ManufacturerObjects]\n` + listSec(objects.manufacturer).map(([k, val]) => `${k}=${val}`).join('\n'),
  ...sections,
].join('\n\n') + '\n';
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, text);
console.log(`${out}: ${app.length} Anwendungsobjekte, ${tpdos.length} TPDOs, ${rpdos.length} RPDOs`);
