// Rechtwinklige Signalleitungen: Wegsuche (A*) auf einem 10-px-Raster um die Blöcke herum.
// Knicke, Kreuzungen und das Überdecken fremder Leitungen kosten extra. Abzweige derselben Quelle teilen sich den Weg.
// Alle Koordinaten (Ports, Blöcke, Leitungen) liegen auf dem Raster. Eine Leitung beginnt und endet in Richtung des Ports
// (ungedrehte Blöcke: waagerecht nach rechts), gedrehte Blöcke haben Ports auch oben, unten und links.
export const GRID = 10;
export type Pt = readonly [number, number];
export interface Rect { x: number; y: number; w: number; h: number }
export interface Wire {
  /** Leitungen mit derselben Quelle führen dasselbe Signal */
  net: string;
  from: Pt; to: Pt;
  /** Von Hand verlegt: abwechselnd x der senkrechten und y der waagerechten Stücke zwischen den Enden */
  route?: number[];
  /** Richtung aus dem Port heraus (Ausgang, Vorgabe [1, 0]) und aus dem Eingang heraus (Vorgabe [-1, 0]) */
  fromDir?: Pt; toDir?: Pt;
}

/** Beginnt die Leitung nach rechts und endet von links (ungedrehte Blöcke)? Nur dann gilt ein von Hand verlegter Verlauf */
export const plainWire = (w: Wire) => (!w.fromDir || (w.fromDir[0] === 1 && w.fromDir[1] === 0)) && (!w.toDir || (w.toDir[0] === -1 && w.toDir[1] === 0));

const CELL = 10, OWN = 8, NEAR = 4, BEND = 60, CROSS = 120, TOUCH = 400, OVERLAP = 600, LABEL = 60, BLOCK = 3000;
// Belegung je Rasterpunkt: Kante nach rechts/unten, eigenes oder fremdes Signal
const R_OWN = 1, D_OWN = 2, R_OTHER = 4, D_OTHER = 8;

/** Entfernt doppelte Punkte und Punkte mitten auf einer Geraden. */
export function simplify(pts: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const a = out[out.length - 1], b = out[out.length - 2];
    if (a && a[0] === p[0] && a[1] === p[1]) continue;
    if (a && b && ((a[0] === b[0] && a[0] === p[0]) || (a[1] === b[1] && a[1] === p[1]))) out.pop();
    out.push(p);
  }
  return out;
}

/** Verlauf einer von Hand verlegten Leitung; undefined, wenn er zwischen den Enden nicht mehr möglich ist. */
export function manualPath(wire: Wire): Pt[] | undefined {
  const { from, to, route } = wire;
  if (!route?.length || !plainWire(wire)) return;
  const r = [...route], last = r.length - 1;
  r[0] = Math.max(r[0], from[0] + GRID);
  r[last] = Math.min(r[last], to[0] - GRID);
  if (r[0] < from[0] + GRID) return;
  const pts: Pt[] = [from];
  let x = from[0], y = from[1];
  r.forEach((v, i) => { if (i % 2) y = v; else x = v; pts.push([x, y]); });
  return simplify([...pts, [x, to[1]], to]);
}

/** Umkehrung von manualPath: die festen Werte eines Verlaufs. */
export const routeOf = (path: readonly Pt[]) => path.slice(1, -2).map((p, i) => (i % 2 ? p[1] : p[0]));

/** Verschiebt das Stück k eines Verlaufs (senkrechte nach x = v, waagerechte nach y = v). Stücke am Port bekommen einen Knick. */
export function moveSegment(path: readonly Pt[], k: number, v: number): number[] {
  const r = routeOf(path), n = path.length - 1;
  v = Math.round(v / GRID) * GRID;
  if (k > 0 && k < n - 1) { r[k - 1] = v; return r; }
  if (k === 0) r.unshift(path[0][0] + GRID, v);
  if (k === n - 1) r.push(...(n === 1 ? [] : [v]), path[n][0] - GRID);
  return r;
}

/** Zerlegt einen Verlauf in Rasterkanten: f(x, y, waagerecht) mit dem linken/oberen Ende. */
function edges(path: readonly Pt[], f: (x: number, y: number, horizontal: boolean) => void) {
  for (let i = 1; i < path.length; i++) {
    const [x1, y1] = path[i - 1], [x2, y2] = path[i];
    for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x += GRID) f(x, y1, true);
    for (let y = Math.min(y1, y2); y < Math.max(y1, y2); y += GRID) f(x2, y, false);
  }
}

/** Abzweigpunkte: wo sich Leitungen desselben Signals in mindestens drei Richtungen treffen. */
export function junctions(wires: readonly Wire[], paths: readonly (readonly Pt[])[]): Pt[] {
  const dirs = new Map<string, number>();
  const add = (net: string, x: number, y: number, bit: number) => { const k = `${x},${y},${net}`; dirs.set(k, (dirs.get(k) ?? 0) | bit); };
  paths.forEach((p, i) => edges(p, (x, y, h) => {
    add(wires[i].net, x, y, h ? 1 : 2);
    if (h) add(wires[i].net, x + GRID, y, 4); else add(wires[i].net, x, y + GRID, 8);
  }));
  return [...dirs].filter(([, d]) => [1, 2, 4, 8].filter(b => d & b).length > 2).map(([k]) => k.split(',').slice(0, 2).map(Number) as unknown as Pt);
}

/** Verlegt alle Leitungen. keep: Verläufe, die so bleiben sollen (etwa beim Ziehen eines anderen Blocks). */
export function routeAll(wires: readonly Wire[], blocks: readonly Rect[], keep: readonly (Pt[] | undefined)[] = []): Pt[][] {
  const paths: (Pt[] | undefined)[] = wires.map((w, i) => keep[i] ?? manualPath(w));
  const auto = wires.map((_, i) => i).filter(i => !paths[i]);
  if (!auto.length) return paths as Pt[][];

  const all: Pt[] = [...wires.flatMap(w => [w.from, w.to]), ...paths.flatMap(p => p ?? []), ...blocks.flatMap(b => [[b.x, b.y], [b.x + b.w, b.y + b.h]] as Pt[])];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of all) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 8 * GRID;
  x0 -= pad; y0 -= pad;
  const cols = Math.ceil((x1 + pad - x0) / GRID) + 1, rows = Math.ceil((y1 + pad - y0) / GRID) + 1, size = cols * rows;
  const at = (x: number, y: number) => Math.round((y - y0) / GRID) * cols + Math.round((x - x0) / GRID);

  const ground = new Uint16Array(size);
  for (const b of blocks)
    for (let y = b.y - GRID; y <= b.y + b.h + GRID; y += GRID)
      for (let x = b.x - GRID; x <= b.x + b.w + GRID; x += GRID) {
        const i = at(x, y), inX = x > b.x - GRID && x < b.x + b.w + GRID, inY = y > b.y - GRID && y < b.y + b.h + GRID;
        const c = inX && inY ? BLOCK : inX && y > b.y ? LABEL : NEAR;
        ground[i] = Math.max(ground[i], c);
      }

  const occ = new Uint8Array(size), dist = new Float64Array(size * 2), prev = new Int32Array(size * 2);
  const search = (k: number): Pt[] => {
    const { from, to, net } = wires[k], fd = wires[k].fromDir ?? [1, 0], td = wires[k].toDir ?? [-1, 0];
    if (plainWire(wires[k]) && from[1] === to[1] && to[0] > from[0] && to[0] - from[0] <= 2 * GRID) return [from, to];
    // gerade gegenüber (etwa Ausgang unten über einem Eingang oben): direkt
    if (fd[0] === -td[0] && fd[1] === -td[1] && (to[0] - from[0]) * fd[1] === (to[1] - from[1]) * fd[0] && (to[0] - from[0]) * fd[0] + (to[1] - from[1]) * fd[1] > 0
      && Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]) <= 2 * GRID) return [from, to];
    occ.fill(0);
    paths.forEach((p, i) => {
      if (!p || i === k) return;
      const own = wires[i].net === net;
      edges(p, (x, y, h) => { occ[at(x, y)] |= own ? (h ? R_OWN : D_OWN) : h ? R_OTHER : D_OTHER; });
    });
    const horizontal = (i: number, bit: number) => (occ[i] | occ[i - 1]) & bit, vertical = (i: number, bit: number) => (occ[i] | (occ[i - cols] ?? 0)) & bit;
    const start = at(from[0] + fd[0] * GRID, from[1] + fd[1] * GRID), goal = at(to[0] + td[0] * GRID, to[1] + td[1] * GRID);
    const goalState = goal * 2 + (td[0] ? 0 : 1);
    const gx = goal % cols, gy = (goal - gx) / cols;
    const estimate = (i: number) => { const x = i % cols; return OWN * (Math.abs(x - gx) + Math.abs((i - x) / cols - gy)); };

    // Zustand = Rasterpunkt · 2 + Richtung (0 waagerecht, 1 senkrecht)
    dist.fill(Infinity); prev.fill(-1);
    const heap: number[] = [], states = size * 2;
    const push = (s: number, d: number, p: number) => {
      if (d >= dist[s]) return;
      dist[s] = d; prev[s] = p;
      let i = heap.length;
      const key = (d + estimate(s >> 1)) * states + s;
      while (i > 0) { const up = (i - 1) >> 1; if (heap[up] <= key) break; heap[i] = heap[up]; i = up; }
      heap[i] = key;
    };
    const pop = () => {
      const top = heap[0], key = heap.pop()!;
      for (let i = 0, n = heap.length; n;) {
        let c = 2 * i + 1;
        if (c + 1 < n && heap[c + 1] < heap[c]) c++;
        if (c >= n || heap[c] >= key) { heap[i] = key; break; }
        heap[i] = heap[c]; i = c;
      }
      return top;
    };
    push(start * 2 + (fd[0] ? 0 : 1), 0, -1);
    while (heap.length) {
      const key = pop(), s = key % states, i = s >> 1, dir = s & 1, d = dist[s];
      if ((key - s) / states > d + estimate(i)) continue; // veraltet
      if (s === goalState) break;
      push(s ^ 1, d + BEND + (horizontal(i, R_OTHER) || vertical(i, D_OTHER) ? TOUCH : 0), s);
      const x = i % cols, step = dir ? cols : 1;
      for (const sign of [-1, 1]) {
        const j = i + sign * step;
        if (j < 0 || j >= size || (!dir && (sign < 0 ? x === 0 : x === cols - 1))) continue;
        const edge = occ[Math.min(i, j)], own = edge & (dir ? D_OWN : R_OWN);
        let c = own ? OWN : CELL + ground[j];
        if (edge & (dir ? D_OTHER : R_OTHER)) c += OVERLAP;
        if (dir ? horizontal(j, R_OTHER) : vertical(j, D_OTHER)) c += CROSS;
        // nicht auf das eigene Signal zurücklaufen: das sähe wie ein Abzweig aus
        if (!own && (horizontal(j, R_OWN) || vertical(j, D_OWN))) c += TOUCH;
        push(j * 2 + dir, d + c, s);
      }
    }
    const pts: Pt[] = [to];
    for (let s = goalState; s >= 0; s = prev[s]) { const i = s >> 1, x = i % cols; pts.push([x0 + x * GRID, y0 + ((i - x) / cols) * GRID]); }
    return simplify([...pts, from].reverse());
  };

  const length = (i: number) => Math.abs(wires[i].from[0] - wires[i].to[0]) + Math.abs(wires[i].from[1] - wires[i].to[1]);
  auto.sort((a, b) => length(a) - length(b));
  // Zweiter Durchgang: jede Leitung noch einmal, jetzt mit Kenntnis aller anderen
  for (let pass = 0; pass < 2; pass++) for (const i of auto) paths[i] = search(i);
  return paths as Pt[][];
}
