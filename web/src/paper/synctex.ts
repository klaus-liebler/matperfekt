// SyncTeX (unkomprimiert, pdflatex --synctex=-1; Siglum liefert es mit): Sprung Quelle ⇄ PDF wie in Overleaf.
// Nur was der Editor braucht: Zeile der Hauptdatei → Seite und Höhe, Punkt im PDF → Zeile. Koordinaten in bp (1/72 in)
// von der linken oberen Seitenecke, wie pdf.js sie mit Seitenhöhe minus y liefert. Format: SyncTeX-Doku (synctex_parser).

export interface SyncRecord { page: number; line: number; x: number; y: number; w: number; h: number; d: number; box: boolean }
export interface SyncTex { records: SyncRecord[] }

const SP_TO_BP = 72 / 72.27 / 65536;

/** Liest die Datensätze der Hauptdatei (Eingabe, deren Name auf main endet; ohne main: Eingabe 1) */
export function parseSyncTex(text: string, main?: string): SyncTex {
  const inputs = new Map<number, string>();
  let unit = 1, mag = 1, xOff = 0, yOff = 0, page = 0;
  const records: SyncRecord[] = [];
  let mainTag: number | undefined;
  const isMain = (tag: number) => {
    if (mainTag === undefined) {
      const name = main?.replace(/\\/g, '/').split('/').pop();
      for (const [t, p] of inputs) if (name ? p.replace(/\\/g, '/').replace(/^.*\//, '') === name : t === 1) { mainTag = t; break; }
    }
    return tag === mainTag;
  };
  for (const l of text.split(/\r?\n/)) {
    const c = l[0];
    if (c === 'I' && l.startsWith('Input:')) { const m = /^Input:(\d+):(.*)$/.exec(l); if (m) { inputs.set(+m[1], m[2]); mainTag = undefined; } continue; }
    if (l.startsWith('Unit:')) { unit = +l.slice(5) || 1; continue; }
    if (l.startsWith('Magnification:')) { mag = (+l.slice(14) || 1000) / 1000; continue; }
    if (l.startsWith('X Offset:')) { xOff = +l.slice(9) || 0; continue; }
    if (l.startsWith('Y Offset:')) { yOff = +l.slice(9) || 0; continue; }
    if (c === '{') { page = +l.slice(1); continue; }
    if (c === '}') continue;
    if (!'[(hxkg$v'.includes(c) || !c) continue;
    const m = /^.(\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/.exec(l);
    if (!m || !isMain(+m[1]) || !page) continue;
    const k = unit * mag * SP_TO_BP;
    records.push({ page, line: +m[2], x: (+m[3] + xOff) * k, y: (+m[4] + yOff) * k, w: m[5] && (c === '[' || c === '(' || c === 'h' || c === 'v') ? +m[5] * k : 0,
      h: m[6] ? +m[6] * k : 0, d: m[7] ? +m[7] * k : 0, box: c === '[' || c === '(' });
  }
  return { records };
}

/** Zeile (ab 1) → Stelle im PDF: erster Datensatz der Zeile, sonst der nächsten Zeile darunter (Leerzeilen). Zeichen,
 *  Abstände und Kerne zuerst: Zeilenboxen tragen die Zeile, in der der Absatz endet. */
export function forwardSync(s: SyncTex, line: number): { page: number; x: number; y: number } | undefined {
  return pick(s.records.filter(r => !r.box), line) ?? pick(s.records, line);
}
function pick(records: SyncRecord[], line: number): { page: number; x: number; y: number } | undefined {
  let best: SyncRecord | undefined;
  for (const r of records) {
    if (r.line < line) continue;
    if (!best || r.line < best.line || (r.line === best.line && (r.page < best.page || (r.page === best.page && r.y < best.y)))) best = r;
  }
  if (!best) return undefined;
  // Zeile oben an der Zeile: Höhe der Schrift abziehen
  return { page: best.page, x: best.x, y: best.y - (best.h || 10) };
}

/** Punkt im PDF (Seite ab 1, bp von links oben) → Zeile der Hauptdatei: innerste Box um den Punkt, darin der
 *  nächste Datensatz links von x (sonst rechts davon); ohne Box der nächste Datensatz auf der Seite */
export function inverseSync(s: SyncTex, page: number, x: number, y: number): number | undefined {
  const onPage = s.records.filter(r => r.page === page);
  if (!onPage.length) return undefined;
  const inBox = onPage.filter(r => r.box && r.w > 0 && x >= r.x && x <= r.x + r.w && y >= r.y - r.h - 1 && y <= r.y + r.d + 1);
  // kleinste umgebende (Zeilen-)Box
  const box = inBox.sort((a, b) => a.w * (a.h + a.d) - b.w * (b.h + b.d))[0];
  if (box) {
    const row = onPage.filter(r => !r.box && Math.abs(r.y - box.y) < 0.5);
    const left = row.filter(r => r.x <= x).sort((a, b) => b.x - a.x)[0], right = row.filter(r => r.x > x).sort((a, b) => a.x - b.x)[0];
    return (left ?? right ?? box).line;
  }
  let best: SyncRecord | undefined, dist = Infinity;
  for (const r of onPage) {
    const dy = Math.max(0, r.y - r.h - y, y - r.y - r.d), dx = Math.max(0, r.x - x, x - r.x - r.w), dd = dy * 4 + dx;
    if (dd < dist) { dist = dd; best = r; }
  }
  return best?.line;
}
