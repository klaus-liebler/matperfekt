// Das geöffnete Modell und die Simulationseinstellungen, geteilt zwischen den Ansichten.
import type { Model } from './engine/model';
import type { TextDoc } from './project/documents';

export function exampleModel(): Model {
  // Regelkreis: PI-Regler an PT1-Strecke
  return {
    stopTime: 10, step: 0.01,
    blocks: [
      { id: 'Step1', type: 'Step', x: 30, y: 60, params: { Zeit: 1, Endwert: 1 } },
      { id: 'Sum2', type: 'Sum', x: 190, y: 60, params: { Vorzeichen2: -1 } },
      { id: 'PID3', type: 'PID', x: 340, y: 60, params: { Kp: 2, Ki: 1 } },
      { id: 'PT14', type: 'PT1', x: 490, y: 60, params: { K: 1, T: 0.5 } },
      { id: 'Scope5', type: 'Scope', x: 660, y: 130, params: {} },
    ],
    lines: [
      { from: { block: 'Step1', port: 0 }, to: { block: 'Sum2', port: 0 } },
      { from: { block: 'Sum2', port: 0 }, to: { block: 'PID3', port: 0 } },
      { from: { block: 'PID3', port: 0 }, to: { block: 'PT14', port: 0 } },
      { from: { block: 'PT14', port: 0 }, to: { block: 'Sum2', port: 1 } },
      { from: { block: 'Step1', port: 0 }, to: { block: 'Scope5', port: 0 } },
      { from: { block: 'PT14', port: 0 }, to: { block: 'Scope5', port: 1 } },
    ],
  };
}

export const model: Model = exampleModel();

/** Zugriff auf den C#-Compiler (wird in app.ts verdrahtet). */
export const csharp = {
  /** Dokument, aus dem die C#-Blöcke der Bibliothek stammen */
  compiled: (): TextDoc | undefined => undefined,
  compile: async (_d: TextDoc): Promise<boolean> => false,
  /** Entfernt die C#-Blöcke aus der Bibliothek (Projekt geschlossen). */
  reset: (): void => {},
};
