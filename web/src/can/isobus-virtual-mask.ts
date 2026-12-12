// Masken der virtuellen Feldspritze für das Virtual Terminal: Übersicht, Abschnitte, Alarm. Alles ausgedacht.
import { encodePool, NO_OBJECT, T, vtBytes, vtObject, type VtChild, type VtObject } from '../hw/diag/vt-pool';

/** Objektnummern, auf die die Spritze reagiert oder die sie ändert */
export const ID = {
  set: 0, overview: 1000, sections: 1001, alarm: 1002,
  keyMaster: 5000, keyMore: 5001, keyLess: 5002, keySections: 5003, keyBack: 5004, keyAck: 5005, keyTest: 5006,
  /** … + 0 bis 5 */ button: 6000, light: 24000,
  rate: 21000, actual: 21001, level: 21002, master: 21003, auto: 21004, nozzle: 21005, beep: 21006, dial: 21007, field: 22000, hint: 3000,
} as const;
const WHITE = 1, BLACK = 0, GREEN = 2, GREY = 8, LIGHT = 7, YELLOW = 14, RED = 12, NAVY = 15;
export const COLOUR_ON = GREEN, COLOUR_OFF = GREY;

export function sprayerMasks(sections: number): Uint8Array {
  const all: VtObject[] = [];
  let next = 10_000;
  const add = (type: number, f: Record<string, number>, rest = {}, id = next++) => { all.push(vtObject(id, type, f, rest)); return id; };
  const bytes = (s: string) => vtBytes(s)!;
  const font = (colour: number, size: number, style = 0) => add(T.font, { colour, size, type: 0, style });
  const small = font(BLACK, 3), normal = font(BLACK, 5), white = font(WHITE, 3, 1), whiteBig = font(WHITE, 6, 1);
  const thin = add(T.lineAttributes, { colour: BLACK, width: 1, art: 0xffff }), dashed = add(T.lineAttributes, { colour: GREY, width: 2, art: 0xf0f0 });
  const fill = (colour: number) => add(T.fillAttributes, { kind: 2, colour, pattern: NO_OBJECT });
  const navy = fill(NAVY), yellow = fill(YELLOW);
  const text = (s: string, width: number, height: number, f: number, justify = 0, bg = WHITE, options = 1) => add(T.outputString, { width, height, bg, font: f, options, variable: NO_OBJECT, justify }, { bytes: bytes(s) });
  const box = (width: number, height: number, f: number, line = thin) => add(T.rectangle, { line, width, height, suppress: 0, fill: f });
  const number = (variable: number, width: number, height: number, f: number, scale: number, decimals: number, justify = 2 | 1 << 2) => add(T.outputNumber, { width, height, bg: WHITE, font: f, options: 1, variable, value: 0, offset: 0, scale, decimals, format: 0, justify });
  const choice = (variable: number, items: number[], width: number, height: number) => add(T.outputList, { width, height, variable, value: 0 }, { items });
  const at = (id: number, x: number, y: number): VtChild => ({ id, x, y });

  for (const [id, value] of [[ID.rate, 0], [ID.actual, 0], [ID.level, 0], [ID.master, 0], [ID.auto, 0], [ID.nozzle, 0], [ID.beep, 1], [ID.dial, 0]]) add(T.numberVariable, { value }, {}, id);
  add(T.stringVariable, {}, { bytes: bytes('Schlag 1'.padEnd(16)) }, ID.field);
  for (let i = 0; i < sections; i++) { add(T.fillAttributes, { kind: 2, colour: GREY, pattern: NO_OBJECT }, {}, ID.light + i); }

  // Kleines Bild mit 16 Farben: ein Tropfen, 12 × 12 Bildpunkte
  const drop = ['.....11.....', '.....11.....', '....1111....', '....1991....', '...199991...', '...199991...', '..19999991..', '..19999991..', '..19979991..', '..19999991..', '...199991...', '....1111....'];
  const pixel = (c: string) => c === '.' ? 0 : c === '1' ? 1 : c === '9' ? 9 : 7;
  const picture = (width: number) => add(T.picture, { width, actualWidth: 12, actualHeight: 12, format: 1, options: 1, transparent: 0 }, { bytes: Uint8Array.from(drop.flatMap(r => Array.from({ length: 6 }, (_, i) => pixel(r[2 * i]) << 4 | pixel(r[2 * i + 1])))) });
  const title = (s: string) => [at(box(480, 40, navy), 0, 0), at(text(s, 420, 40, white, 1 << 2, NAVY), 12, 0)];

  // Übersicht
  const bar = add(T.linearBar, { width: 60, height: 200, colour: 9, targetColour: RED, options: 1 | 2 | 4 | 32, ticks: 5, min: 0, max: 3000, variable: ID.level, value: 0, targetVariable: NO_OBJECT, target: 300 });
  const gauge = add(T.meter, { width: 160, needle: RED, border: GREY, arc: BLACK, options: 1 | 2 | 4 | 8, ticks: 6, start: 158, end: 112, min: 0, max: 500, variable: ID.dial, value: 0 });
  const rate = add(T.inputNumber, { width: 130, height: 32, bg: WHITE, font: normal, options: 0, variable: ID.rate, value: 0, min: 0, max: 5_000_000, offset: 0, scale: 0.0001, decimals: 1, format: 0, justify: 2 | 1 << 2, enabled: 1 });
  const states = (a: string, b: string, w: number) => [text(a, w, 24, normal), text(b, w, 24, normal)];
  const boom = Array.from({ length: sections }, (_, i) => at(box(Math.floor(440 / sections) - 4, 36, ID.light + i), 20 + i * Math.floor(440 / sections), 400));
  add(T.dataMask, { bg: WHITE, softKeys: 4000 }, { children: [...title('Feldspritze 24 m (virtuell)'), at(picture(32), 440, 4),
    at(text('Sollmenge', 150, 24, normal), 20, 60), at(rate, 180, 56), at(text('l/ha', 70, 24, normal), 318, 60),
    at(text('Istmenge', 150, 24, normal), 20, 104), at(number(ID.actual, 130, 32, normal, 0.0001, 1), 180, 100), at(text('l/ha', 70, 24, normal), 318, 104),
    at(gauge, 20, 160), at(text('l/ha', 160, 16, small, 1), 20, 290),
    at(text('Hauptschalter', 212, 24, normal), 190, 170), at(choice(ID.master, states('aus', 'an', 170), 170, 24), 190, 200),
    at(text('Teilbreiten', 180, 24, normal), 190, 240), at(choice(ID.auto, states('Hand', 'Automatik', 170), 170, 24), 190, 270),
    at(bar, 400, 130), at(number(ID.level, 80, 16, small, 1, 0, 1), 390, 340), at(text('Liter', 80, 16, small, 1), 390, 358),
    at(add(T.line, { line: dashed, width: 440, height: 0, direction: 0 }), 20, 385), ...boom] }, ID.overview);

  // Abschnitte: je Abschnitt ein Knopf, darunter die übrigen Eingaben
  const buttons = Array.from({ length: sections }, (_, i) => {
    const label = text(String(i + 1), 60, 24, normal, 1), lamp = box(60, 12, ID.light + i);
    add(T.button, { width: 68, height: 72, bg: LIGHT, border: BLACK, key: 20 + i, options: 0 }, { children: [at(label, 0, 8), at(lamp, 0, 46)] }, ID.button + i);
    return at(ID.button + i, 12 + i * 76, 100);
  });
  const nozzles = ['ISO 02 gelb', 'ISO 03 blau', 'ISO 04 rot'].map(s => text(s, 190, 24, normal));
  add(T.dataMask, { bg: WHITE, softKeys: 4001 }, { children: [...title('Teilbreiten und Einstellungen'), at(text('Antippen schaltet um (von Hand)', 440, 24, small), 12, 62), ...buttons,
    at(text('Düse', 120, 24, normal), 12, 210), at(add(T.inputList, { width: 210, height: 32, variable: ID.nozzle, value: 0, enabled: 1 }, { items: nozzles }), 180, 208),
    at(text('Schlag', 120, 24, normal), 12, 260), at(add(T.inputString, { width: 264, height: 32, bg: WHITE, font: normal, input: NO_OBJECT, options: 0, variable: ID.field, justify: 1 << 2, enabled: 1 }), 180, 256),
    at(text('Signalton', 160, 24, normal), 12, 310), at(add(T.inputBoolean, { bg: WHITE, width: 32, font: normal, variable: ID.beep, value: 0, enabled: 1 }), 180, 306),
    at(ID.hint, 12, 370)] }, ID.sections);
  add(T.container, { width: 440, height: 60, hidden: 1 }, { children: [at(box(440, 60, yellow), 0, 0), at(text('Hauptschalter ist aus: Es wird nicht gespritzt.', 430, 60, small, 1 | 1 << 2, YELLOW, 3), 5, 0)] }, ID.hint);

  // Alarm mit Makro: Beim Erscheinen wird die Schrift des Textes groß
  const flash = add(T.font, { colour: WHITE, size: 3, type: 0, style: 1 | 32 });
  add(T.macro, {}, { commands: [Uint8Array.of(0xaa, flash & 255, flash >> 8, WHITE, 5, 0, 1 | 32, 0xff)] }, 200);
  add(T.alarmMask, { bg: RED, softKeys: 4002, priority: 1, signal: 1 }, { children: [at(text('Behälter fast leer', 480, 40, whiteBig, 1, RED), 0, 140), at(text('Nachfüllen und quittieren', 480, 30, flash, 1, RED), 0, 220)], macros: [{ event: 3, macro: 200 }] }, ID.alarm);

  const tiny = font(BLACK, 2, 1), key = (id: number, code: number, a: string, b = '') => { add(T.key, { bg: LIGHT, key: code }, { children: [at(text(a, 60, 12, tiny, 1, LIGHT), 0, 15), at(text(b, 60, 12, tiny, 1, LIGHT), 0, 33)] }, id); return id; };
  const keys = [key(ID.keyMaster, 1, 'Haupt', 'ein/aus'), key(ID.keyMore, 2, 'Menge', '+10'), key(ID.keyLess, 3, 'Menge', '-10'), NO_OBJECT, key(ID.keySections, 4, 'Teil-', 'breiten')];
  add(T.softKeyMask, { bg: GREY }, { items: keys }, 4000);
  add(T.softKeyMask, { bg: GREY }, { items: [key(ID.keyBack, 5, 'zurück'), key(ID.keyTest, 7, 'Alarm', 'testen')] }, 4001);
  add(T.softKeyMask, { bg: GREY }, { items: [key(ID.keyAck, 6, 'quit-', 'tieren')] }, 4002);
  // Working Set zuerst; sein Kinderbild ist das Symbol des Geräts
  return encodePool([vtObject(ID.set, T.workingSet, { bg: WHITE, selectable: 1, activeMask: ID.overview }, { children: [at(picture(60), 0, 0)], languages: ['de'] }), ...all]);
}
