export interface BlockInstance { id: string; type: string; x: number; y: number; params: Record<string, number> }
export interface Line { from: { block: string; port: number }; to: { block: string; port: number } }
export interface Model { blocks: BlockInstance[]; lines: Line[]; stopTime: number; step: number }
