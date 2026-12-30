// Textstatistik und Gliederung eines LaTeX-Dokuments (Klaus, 17.12.2026; Vorbild: „Word Count“ und „File outline“ in
// Overleaf, nur die Bedienung, kein Code). Gezählt wird ohne Befehle, Kommentare, Formeln, Zitate und Verweise, getrennt
// nach Haupttext, Überschriften und Unterschriften. Die Seitenzahl kommt aus dem letzten PDF, sonst ist sie geschätzt.
import { glyphOf } from './glyphs';
import { parse, serialize } from './latex-io';
import type { PmNode } from './schema';

export interface TextCount { words: number; letters: number }
export interface TextStats {
  main: TextCount; headings: TextCount; captions: TextCount; footnotes: TextCount;
  paragraphs: number; sections: number; figures: number; tables: number;
  mathInline: number; mathDisplay: number; cites: number;
  /** Seiten: genau (aus dem letzten PDF) oder geschätzt */
  pages: number; pagesExact: boolean;
}
export interface OutlineItem { level: number; title: string; label: string; block: number; line: number; star: boolean }

/** Wörter (Folgen aus Buchstaben/Ziffern, auch mit Bindestrich oder Apostroph) und Buchstaben eines reinen Textes */
export function countPlain(s: string): TextCount {
  const words = s.match(/[\p{L}\p{N}]+(?:[-'’.][\p{L}\p{N}]+)*/gu) ?? [];
  return { words: words.length, letters: (s.match(/\p{L}/gu) ?? []).length };
}

/** LaTeX-Quelltext → lesbarer Text: Kommentare, Formeln, Verweise und Befehlsnamen fallen weg, Inhalt in {…} bleibt */
export function plainOfTex(tex: string): string {
  return tex
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\$\$[\s\S]*?\$\$|\$(?:\\.|[^$\\])*\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]/g, ' ')
    .replace(/\\(?:begin|end)\{[^{}]*\}(?:\{[^{}]*\})?/g, ' ')
    .replace(/\\(?:cite[a-z]*|[a-z]*ref|label|includegraphics|url|href|input|include|bibliography(?:style)?|usepackage|documentclass|vspace\*?|hspace\*?|newcommand|renewcommand)\*?(?:\[[^\]]*\])*\{[^{}]*\}/gi, ' ')
    .replace(/\\(?:toprule|midrule|bottomrule|hline|centering|noindent|newpage|clearpage|maketitle|item)\b/g, ' ')
    .replace(/\\\\(\[[^\]]*\])?/g, ' ')
    .replace(/\\([%&$#_{}~])/g, '$1')
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}~&]/g, ' ');
}

/** Text der Inline-Knoten (ohne Formeln, Zitate, Verweise); Fußnoten getrennt */
function inlineText(nodes: PmNode[] | undefined, foot: string[]): string {
  let s = '';
  for (const n of nodes ?? []) {
    if (n.type === 'text') s += n.text ?? '';
    else if (n.type === 'footnote') { foot.push(plainOfTex(n.attrs?.tex ?? '')); s += ' '; }
    else if (n.type === 'raw_inline' && glyphOf(n.attrs?.tex ?? '')) s += glyphOf(n.attrs!.tex);
    else if (n.type === 'raw_inline') s += ' ' + plainOfTex(n.attrs?.tex ?? '') + ' ';
    else s += ' ';
  }
  return s;
}
const add = (a: TextCount, b: TextCount) => { a.words += b.words; a.letters += b.letters; };
const zero = (): TextCount => ({ words: 0, letters: 0 });

/** Argument eines Befehls in der Präambel/Titelei (z. B. \title{…}) */
function argOf(src: string, cmd: string): string | undefined { return argAt(src, cmd)?.arg; }
/** Wie argOf, dazu Anfang und Ende des ganzen Befehls (zum Herausschneiden) */
function argAt(src: string, cmd: string): { arg: string; from: number; to: number } | undefined {
  const m = new RegExp(`\\\\${cmd}\\s*(\\[[^\\]]*\\])?\\{`).exec(src);
  if (!m) return undefined;
  let k = m.index + m[0].length - 1, depth = 0;
  const start = k + 1;
  for (; k < src.length; k++) {
    if (src[k] === '\\') { k++; continue; }
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return { arg: src.slice(start, k), from: m.index, to: k + 1 };
  }
  return undefined;
}

/** Statistik; pdfPages: Seitenzahl des PDF, wenn es zum Text passt */
export function textStats(tex: string, pdfPages?: number): TextStats {
  const doc = parse(tex), foot: string[] = [];
  const st: TextStats = { main: zero(), headings: zero(), captions: zero(), footnotes: zero(), paragraphs: 0, sections: 0, figures: 0, tables: 0,
    mathInline: 0, mathDisplay: 0, cites: 0, pages: 0, pagesExact: false };
  const inl = (nodes?: PmNode[]) => {
    for (const n of nodes ?? []) {
      if (n.type === 'math_inline') st.mathInline++;
      else if (n.type === 'cite') st.cites += (n.attrs?.keys ?? '').split(',').filter((k: string) => k.trim()).length;
    }
    return inlineText(nodes, foot);
  };
  const walk = (n: PmNode) => {
    switch (n.type) {
      case 'frontmatter': {
        const src = n.attrs?.src ?? '';
        for (const c of ['title', 'subtitle']) { const a = argOf(src, c); if (a) add(st.headings, countPlain(plainOfTex(a))); }
        break;
      }
      case 'heading': st.sections++; add(st.headings, countPlain(inl(n.content))); break;
      case 'paragraph': case 'abstract': case 'keywords': {
        const t = inl(n.content);
        if (t.trim()) { st.paragraphs++; add(st.main, countPlain(t)); }
        break;
      }
      case 'list': case 'item': for (const c of n.content ?? []) walk(c); break;
      case 'math': st.mathDisplay++; break;
      case 'figure': st.figures++; add(st.captions, countPlain(plainOfTex(n.attrs?.caption ?? ''))); break;
      case 'table': {
        st.tables++;
        if (n.attrs?.caption) add(st.captions, countPlain(plainOfTex(n.attrs.caption)));
        for (const r of n.content ?? []) for (const c of r.content ?? []) add(st.main, countPlain(inl(c.content)));
        if (n.attrs?.note) add(st.main, countPlain(plainOfTex(n.attrs.note)));
        break;
      }
      case 'raw': {
        const t: string = n.attrs?.text ?? '';
        if (/^\s*\\begin\{(table|figure)\*?\}/.test(t)) {
          if (/^\s*\\begin\{table/.test(t)) st.tables++; else st.figures++;
          const cap = argAt(t, 'caption');
          if (cap) add(st.captions, countPlain(plainOfTex(cap.arg)));
          add(st.main, countPlain(plainOfTex(cap ? t.slice(0, cap.from) + ' ' + t.slice(cap.to) : t)));
        } else if (/^\s*\\begin\{(equation|align|gather|multline|eqnarray)\*?\}/.test(t)) st.mathDisplay++;
        else if (/^\s*\\(bibliography|end\{document\}|begin\{thebibliography\})/.test(t)) { /* Literatur und Schluss zählen nicht */ }
        else {
          // Quelltext-Absatz (z. B. mit Kommentar): Fußnoten, Formeln und Zitate wie im Absatz zählen
          let rest = t.replace(/(^|[^\\])%.*$/gm, '$1');
          // jede Runde schneidet eine Fußnote heraus, die Schleife endet also sicher
          for (let f; (f = argAt(rest, 'footnote'));) { foot.push(plainOfTex(f.arg)); rest = rest.slice(0, f.from) + ' ' + rest.slice(f.to); }
          st.mathInline += (rest.match(/\$(?:\\.|[^$\\])+\$|\\\(/g) ?? []).length;
          for (const m of rest.matchAll(/\\cite[a-z]*\*?(?:\[[^\]]*\])*\{([^{}]*)\}/g)) st.cites += m[1].split(',').filter(k => k.trim()).length;
          const c = countPlain(plainOfTex(rest));
          if (c.words) { add(st.main, c); if (!/^\s*\\/.test(rest)) st.paragraphs++; }
        }
        break;
      }
    }
  };
  for (const n of doc.content ?? []) walk(n);
  for (const f of foot) add(st.footnotes, countPlain(f));
  if (pdfPages) { st.pages = pdfPages; st.pagesExact = true; }
  else {
    // Schätzung für einspaltigen Satz mit 170 mm Breite, 10 pt: ≈ 520 Wörter je volle Seite, Titelei ≈ ⅓ Seite,
    // Bild ≈ ⅓, Tabelle ≈ ¼, abgesetzte Formel ≈ 1/15 Seite
    const words = st.main.words + st.headings.words + st.captions.words + st.footnotes.words;
    st.pages = Math.max(1, Math.round((0.35 + words / 520 + st.figures / 3 + st.tables / 4 + st.mathDisplay / 15 + st.sections / 40) * 10) / 10);
  }
  return st;
}

/** Gliederung: Abschnitte mit Ebene, Titel (als Text), Label, Block-Index und Zeile im Quelltext */
export function outline(tex: string): OutlineItem[] {
  const doc = parse(tex), lines = serialize(doc).lines, out: OutlineItem[] = [];
  (doc.content ?? []).forEach((n, k) => {
    if (n.type === 'heading') out.push({ level: n.attrs?.level ?? 1, title: inlineText(n.content, []).replace(/\s+/g, ' ').trim() || '(ohne Titel)', label: n.attrs?.label ?? '', block: k, line: lines[k] ?? 1, star: !!n.attrs?.star });
    // Abschnitte in LaTeX-Blöcken (z. B. \section mit eigenem Befehl im Titel) wenigstens nach Zeile
    else if (n.type === 'raw') {
      const m = /^\s*\\(section|subsection|subsubsection)(\*?)\{([^\n]*)\}/.exec(n.attrs?.text ?? '');
      if (m) out.push({ level: { section: 1, subsection: 2, subsubsection: 3 }[m[1]]!, title: plainOfTex(m[3]).replace(/\s+/g, ' ').trim(), label: '', block: k, line: lines[k] ?? 1, star: !!m[2] });
    }
  });
  return out;
}

/** Abschnitt, in dem Block k steht (Index in der Gliederung oder -1) */
export function sectionAt(items: OutlineItem[], block: number): number {
  let cur = -1;
  items.forEach((it, i) => { if (it.block <= block) cur = i; });
  return cur;
}
