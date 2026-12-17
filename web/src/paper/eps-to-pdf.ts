// EPS → PDF für die Lizenz-Logos der AALE-Vorlage (logo.eps, Logos_Lizenz/*.eps). pdfLaTeX bindet kein EPS ein; außerhalb des
// Browsers wandelt epstopdf mit Ghostscript, das es im Browser nicht gibt (und dessen Lizenz, AGPL, nicht passt).
// Die Logos sind reine Vektorgrafik aus Adobe Illustrator in zwei Spielarten:
// - Illustrator CS6 („AGM“-Prozeduren, logo.eps): mo li cv cp f ef @ clp eclp np cmyk ct scale translate gsave grestore …
// - Illustrator 8 (Logos_Lizenz/*.eps von Creative Commons): m l c v y (auch groß), f F b B s S h W n D q Q Xa XA k K g G …
// Beide bestehen aus Pfaden, Füllungen, Linien, Farben (CMYK) und Beschneidungen; Text ist in Pfade umgewandelt. Diese Datei
// übersetzt genau das in einen PDF-Inhaltsstrom. Unbekannte Befehle werden übergangen; kommt in einer Datei Text oder ein Bild
// vor, meldet convert() das (dann bitte das Logo als PDF in den Paper-Ordner legen).

export interface EpsResult { pdf: Uint8Array; warnings: string[] }

/** Textteil einer EPS-Datei; „DOS EPS“ (Kopf C5 D0 D3 C6 mit TIFF-Vorschau) wird ausgepackt. */
export function epsText(data: Uint8Array): string {
  let bytes = data;
  if (data[0] === 0xc5 && data[1] === 0xd0 && data[2] === 0xd3 && data[3] === 0xc6) {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength), start = v.getUint32(4, true), len = v.getUint32(8, true);
    bytes = data.subarray(start, start + len);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s.replace(/\r\n?/g, '\n');
}

type Tok = number | string | number[];

/** Zerlegt PostScript in Zahlen, Namen und Zahlenfelder; Prozeduren {…}, Zeichenketten (…) und <…> werden übersprungen. */
function* tokens(src: string): Generator<Tok> {
  const re = /%[^\n]*|\s+|\{|\}|\(|\[|\]|<<|>>|<[^>]*>|\/?[^\s{}()[\]<>%/]+/g;
  let m: RegExpExecArray | null, depth = 0, arr: number[] | null = null;
  while ((m = re.exec(src))) {
    const t = m[0];
    if (t[0] === '%' || /^\s/.test(t)) continue;
    if (t === '(') { // Zeichenkette mit Klammerebenen und \-Escapes überspringen
      let level = 1, i = re.lastIndex;
      for (; i < src.length && level; i++) { const c = src[i]; if (c === '\\') i++; else if (c === '(') level++; else if (c === ')') level--; }
      re.lastIndex = i;
      continue;
    }
    if (t === '{') { depth++; continue; }
    if (t === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth) continue;
    if (t === '[') { arr = []; continue; }
    if (t === ']') { if (arr) yield arr; arr = null; continue; }
    const n = Number(t);
    if (arr) { if (!Number.isNaN(n)) arr.push(n); continue; }
    yield Number.isNaN(n) || t === '' ? t : n;
  }
}

const fmt = (n: number) => (Math.abs(n) < 1e-9 ? '0' : String(Math.round(n * 1e5) / 1e5));

/** Inhaltsstrom aus dem Zeichenteil */
function translate(body: string, warnings: Set<string>): string {
  const out: string[] = [], st: number[] = [];
  let evenOdd = false, compound = 0, paint = '';
  // Malbefehle; AGM „f“ (fill) und AI „f“ (schließen und füllen) sind in PDF dasselbe
  const PAINT: Record<string, (eo: boolean) => string> = {
    f: eo => (eo ? 'f*' : 'f'), F: eo => (eo ? 'f*' : 'f'), '@': () => 'S', S: () => 'S', s: () => 's',
    b: eo => (eo ? 'b*' : 'b'), B: eo => (eo ? 'B*' : 'B'),
  };
  const nums = (k: number) => st.splice(st.length - k, k).map(fmt).join(' ');
  const PATH: Record<string, [number, string]> = { mo: [2, 'm'], li: [2, 'l'], cv: [6, 'c'], m: [2, 'm'], l: [2, 'l'], L: [2, 'l'], c: [6, 'c'], C: [6, 'c'], v: [4, 'v'], V: [4, 'v'], y: [4, 'y'], Y: [4, 'y'] };
  for (const t of tokens(body)) {
    if (typeof t === 'number') { st.push(t); continue; }
    if (Array.isArray(t)) { // [a b c d e f] ct
      st.length = 0;
      (st as unknown as Tok[]).push(t);
      continue;
    }
    const top = st[st.length - 1] as unknown;
    if (t in PATH && st.length >= PATH[t][0]) { out.push(`${nums(PATH[t][0])} ${PATH[t][1]}`); continue; }
    // Illustrator 8, zusammengesetzter Pfad *u … *U: die Teilpfade tragen je einen Malbefehl, gemalt wird erst bei *U alles
    // zusammen (sonst deckte z. B. die weiße Fläche die Löcher der Buchstaben zu)
    if (compound && PAINT[t]) { if ('fbs'.includes(t)) out.push('h'); paint = t; continue; }
    if (t === '*u') { compound++; continue; }
    if (t === '*U') { if (compound && !--compound && paint) { out.push(PAINT[paint](evenOdd)); paint = ''; } continue; }
    if (PAINT[t]) { out.push(PAINT[t](evenOdd)); continue; }
    switch (t) {
      case 'cp': case 'h': case 'H': out.push('h'); break;
      case 'ef': out.push('f*'); break;
      case 'clp': out.push('W n'); break;
      case 'eclp': out.push('W* n'); break;
      case 'W': out.push('W'); break;
      case 'n': case 'N': out.push('n'); break;
      case 'np': break;
      case 'D': if (st.length) evenOdd = st.pop() === 1; break;
      case 'gsave': case 'q': out.push('q'); break;
      case 'grestore': case 'Q': out.push('Q'); break;
      case 'cmyk': if (st.length >= 4) { const c = nums(4); out.push(`${c} k ${c} K`); } break;
      case 'k': case 'K': if (st.length >= 4) out.push(`${nums(4)} ${t}`); break;
      case 'Xa': case 'XA': if (st.length >= 7) { const v = st.splice(st.length - 7, 7); out.push(`${v.slice(0, 4).map(fmt).join(' ')} ${t === 'Xa' ? 'k' : 'K'}`); } break;
      case 'g': case 'G': if (st.length) out.push(`${nums(1)} ${t}`); break;
      case 'lw': case 'w': if (st.length) out.push(`${nums(1)} w`); break;
      case 'lc': case 'J': if (st.length) out.push(`${nums(1)} J`); break;
      case 'lj': case 'j': if (st.length) out.push(`${nums(1)} j`); break;
      case 'ml': case 'M': if (st.length) out.push(`${nums(1)} M`); break;
      case 'dsh': case 'd': {
        const phase = st.pop(), a = st.pop() as unknown;
        out.push(`[${Array.isArray(a) ? a.map(fmt).join(' ') : ''}] ${fmt(typeof phase === 'number' ? phase : 0)} d`);
        break;
      }
      case 'ct': case 'concat': if (Array.isArray(top) && top.length === 6) { st.pop(); out.push(`${(top as number[]).map(fmt).join(' ')} cm`); } break;
      case 'scale': if (st.length >= 2) { const [x, y] = st.splice(st.length - 2, 2); out.push(`${fmt(x)} 0 0 ${fmt(y)} 0 0 cm`); } break;
      case 'translate': if (st.length >= 2) { const [x, y] = st.splice(st.length - 2, 2); out.push(`1 0 0 1 ${fmt(x)} ${fmt(y)} cm`); } break;
      case 'show': case 'ashow': case 'widthshow': case 'xshow': case 'TJ': case 'Tj': case 'Tx': case 'TX': warnings.add('Text im EPS wird nicht übernommen'); st.length = 0; break;
      case 'image': case 'colorimage': case 'imagemask': case 'XI': warnings.add('Bild im EPS wird nicht übernommen'); st.length = 0; break;
      default: st.length = 0; // unbekannter Befehl (Ebenen, Gruppen, Metadaten): Zahlen davor verwerfen
    }
  }
  // q/Q ausgleichen, falls der Ausschnitt mitten in einer Ebene endet
  let level = 0;
  for (const o of out) level += o === 'q' ? 1 : o === 'Q' ? -1 : 0;
  while (level-- > 0) out.push('Q');
  return out.join('\n');
}

/** Teil mit der Zeichnung: Illustrator 8 zwischen %AI5_BeginLayer und %AI5_EndLayer, sonst %%EndPageSetup bzw. %%EndSetup bis %%PageTrailer */
function drawing(text: string): string {
  const ai = text.lastIndexOf('\n%%EndSetup');
  const layer = text.indexOf('%AI5_BeginLayer', ai >= 0 ? ai : 0);
  if (layer >= 0 && ai >= 0) { const end = text.indexOf('%AI5_EndLayer', layer); return text.slice(layer, end >= 0 ? end : undefined); }
  const start = Math.max(text.lastIndexOf('%%EndPageSetup'), text.lastIndexOf('\n%%EndSetup'));
  const end = text.indexOf('%%PageTrailer', start);
  // XMP-Metadaten (currentfile … SubFileDecode) bis zur Endmarke auslassen
  return text.slice(start, end >= 0 ? end : undefined).replace(/currentfile 0 \(%\s*&&end XMP packet marker&&\)[\s\S]*?%\s*&&end XMP packet marker&&/g, '');
}

function box(text: string): [number, number, number, number] {
  const m = text.match(/%%HiResBoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/) ?? text.match(/%%BoundingBox:\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/);
  if (!m) throw new Error('Keine BoundingBox im EPS');
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

/** Ein kleines PDF mit einer Seite in Größe der BoundingBox */
export function pdfFromContent(content: string, w: number, h: number): Uint8Array {
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(w)} ${fmt(h)}] /Resources << >> /Contents 4 0 R >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n%âãÏÓ\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(pdf, c => c.charCodeAt(0) & 0xff);
}

/** EPS (Illustrator) → PDF; wirft, wenn nichts Zeichenbares darin ist. */
export function epsToPdf(data: Uint8Array): EpsResult {
  const text = epsText(data);
  if (!text.startsWith('%!PS')) throw new Error('Keine EPS-Datei');
  const [x0, y0, x1, y1] = box(text), warnings = new Set<string>();
  const body = translate(drawing(text), warnings);
  if (!/^(f\*?|b\*?|B\*?|S|s)$/m.test(body)) throw new Error('Im EPS wurde keine Zeichnung erkannt');
  return { pdf: pdfFromContent(`1 0 0 1 ${fmt(-x0)} ${fmt(-y0)} cm\n${body}`, x1 - x0, y1 - y0), warnings: [...warnings] };
}
