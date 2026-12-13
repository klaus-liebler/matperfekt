// Beispielschaltpläne für „Neu ▸ Schaltplan“. test/schematic.test.ts erzeugt daraus die Netzlisten und rechnet sie.
import { emptySchematic, schematicText, type Schematic } from './model';

const sch = (s: Omit<Schematic, 'format' | 'version'>): Schematic => ({ ...emptySchematic(), ...s });

/** RC-Tiefpass: τ = 1 ms, f_g = 159 Hz */
export const RC_SCHEMATIC = sch({
  parts: [
    { kind: 'V', name: 'V1', value: 'PULSE(0 1 0 1u 1u 10m 20m) AC 1', x: 96, y: 96 },
    { kind: 'R', name: 'R1', value: '1k', x: 208, y: 96, rot: 90 },
    { kind: 'C', name: 'C1', value: '1u', x: 256, y: 96 },
  ],
  wires: [{ a: [96, 96], b: [160, 96] }, { a: [208, 96], b: [256, 96] }],
  flags: [{ x: 96, y: 160, name: '0' }, { x: 256, y: 144, name: '0' }, { x: 256, y: 96, name: 'out' }],
  notes: [{ x: 96, y: 208, text: '.tran 5m' }, { x: 96, y: 240, text: '.ac dec 20 1 100k' }, { x: 96, y: 40, text: 'RC-Tiefpass: τ = R·C = 1 ms', comment: true }],
});

/** Neuer Schaltplan: nur eine Analyse; Bauteile kommen aus dem Ribbon */
export const NEW_SCHEMATIC = sch({ parts: [], wires: [], flags: [], notes: [{ x: 96, y: 256, text: '.tran 10m' }] });

/** Einweggleichrichter mit Glättung */
export const RECTIFIER_SCHEMATIC = sch({
  parts: [
    { kind: 'V', name: 'V1', value: 'SINE(0 10 50)', x: 96, y: 96 },
    { kind: 'D', name: 'D1', value: 'D1N4148', x: 160, y: 96, rot: 270 },
    { kind: 'C', name: 'C1', value: '100u', x: 256, y: 96 },
    { kind: 'R', name: 'R1', value: '1k', x: 320, y: 96 },
  ],
  wires: [{ a: [96, 96], b: [160, 96] }, { a: [208, 96], b: [320, 96] }],
  flags: [{ x: 96, y: 160, name: '0' }, { x: 256, y: 144, name: '0' }, { x: 320, y: 144, name: '0' }, { x: 256, y: 96, name: 'out' }],
  notes: [
    { x: 96, y: 208, text: '.tran 0 100m 0 50u' },
    { x: 96, y: 240, text: '.model D1N4148 D(IS=2.52n RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100)' },
    { x: 96, y: 40, text: 'Einweggleichrichter mit Glättungskondensator', comment: true },
  ],
});

export const SCHEMATIC_EXAMPLES: { name: string; text: string }[] = [
  { name: 'RC-Tiefpass (Schaltplan)', text: schematicText(RC_SCHEMATIC) },
  { name: 'Einweggleichrichter (Schaltplan)', text: schematicText(RECTIFIER_SCHEMATIC) },
];
