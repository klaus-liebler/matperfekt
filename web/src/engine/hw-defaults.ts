// Standard-Stoppzeiten: 10 s für ein neues Modell, 30 s sobald Hardware-Blöcke darin sind (Zeit zum Drehen, Drücken, Zuschauen).
import type { Diagram } from './model';
import { allBlocks } from './submodel';
import { isIo } from './io';
import { isFiab } from './fiab';

export const DEFAULT_STOP = 10;
export const HW_STOP = 30;
/** Enthält das Modell (auch in Submodellen) einen Hardware-Block? */
export const hasIo = (d: Diagram) => allBlocks(d).some(({ block }) => isIo(block.type) || isFiab(block.type));
