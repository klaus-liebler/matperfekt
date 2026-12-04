import type { ParamValue } from './block';
export interface BlockInstance { id: string; type: string; x: number; y: number; params: Record<string, ParamValue> }
export interface Line { from: { block: string; port: number }; to: { block: string; port: number } }
export interface Model { blocks: BlockInstance[]; lines: Line[]; stopTime: number; step: number }
