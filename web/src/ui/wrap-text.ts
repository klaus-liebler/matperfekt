// Beschriftungen umbrechen (Animationsfläche, Blocknamen im Diagramm): Zeilenumbrüche (\n) gelten immer, sonst an
// Leerzeichen. Passt ein Wort allein nicht, wird es getrennt: zuerst an weichen Trennstellen (­, z. B.
// "Frequenz­umrichter"), nach - / _ und an Binnenmajuskeln (SollWert), sonst nach einer einfachen Silbenregel.

const SOFT = '­';
const VOWEL = /[aeiouäöüyAEIOUÄÖÜY]/;

/** Mögliche Trennstellen in einem Wort: Index, ab dem der Rest beginnt, und ob am Zeilenende ein Trennstrich steht */
function breaks(word: string): { at: number; dash: boolean }[] {
  const out: { at: number; dash: boolean }[] = [], plain = word.replaceAll(SOFT, '');
  // weiche Trennstellen in Positionen des Worts ohne sie umrechnen
  let k = 0;
  for (const ch of word) { if (ch === SOFT) out.push({ at: k, dash: true }); else k++; }
  if (out.length) return out;
  for (let i = 1; i < plain.length; i++) {
    const a = plain[i - 1], b = plain[i];
    if ('-/_'.includes(a)) out.push({ at: i, dash: false });
    else if (/\p{Ll}/u.test(a) && /\p{Lu}/u.test(b)) out.push({ at: i, dash: false });
  }
  if (out.length) return out;
  return syllables(plain);
}

/** Silbenregel: vor dem letzten Konsonanten vor einem Vokal trennen (Ven-ti-la-tor), ch, ck, sch, qu nicht zerreißen */
function syllables(plain: string): { at: number; dash: boolean }[] {
  const out: { at: number; dash: boolean }[] = [];
  // Silbenregel: vor dem letzten Konsonanten vor einem Vokal trennen (Ven-ti-la-tor), ch, ck, sch, qu nicht zerreißen
  for (let i = 2; i <= plain.length - 3; i++) {
    const a = plain[i - 1], b = plain[i], c = plain[i + 1];
    if (!/\p{L}/u.test(a) || !/\p{L}/u.test(b) || VOWEL.test(b) || !VOWEL.test(c)) continue;
    if ((a === 'c' && 'hk'.includes(b)) || (a === 'q' && b === 'u') || (b === 'h' && 'cs'.includes(a))) continue;
    if (a === 's' && b === 'c') continue;
    if (!VOWEL.test(plain.slice(0, i))) continue; // keine Silbe ohne Vokal davor
    out.push({ at: i, dash: true });
  }
  return out;
}

/** Zerlegt ein zu langes Wort in Stücke, die möglichst in maxWidth passen */
function splitWord(word: string, maxWidth: number, measure: (t: string) => number): string[] {
  const plain = word.replaceAll(SOFT, '');
  if (measure(plain) <= maxWidth) return [plain];
  const cuts = breaks(word);
  const parts: string[] = [];
  let start = 0;
  while (measure(plain.slice(start)) > maxWidth) {
    // längstes Stück, das samt Trennstrich passt
    let best: { at: number; dash: boolean } | undefined;
    const fits = (c: { at: number; dash: boolean }) => c.at > start && c.at < plain.length && measure(plain.slice(start, c.at) + (c.dash ? '-' : '')) <= maxWidth;
    for (const c of cuts) if (fits(c)) best = c;
    // Kein Trennzeichen passt (langes Teilwort zwischen _): nach Silben; geht auch das nicht, bleibt der Rest stehen
    if (!best) for (const c of syllables(plain)) if (fits(c)) best = c;
    if (!best) break;
    parts.push(plain.slice(start, best.at) + (best.dash ? '-' : ''));
    start = best.at;
  }
  parts.push(plain.slice(start));
  return parts;
}

/** Zeilen einer Beschriftung für die Breite maxWidth; measure misst einen Text in derselben Einheit */
export function wrapText(text: string, maxWidth: number, measure: (t: string) => number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const start = lines.length;
    for (const word of paragraph.split(/[ \t]+/).filter(Boolean)) {
      for (const piece of splitWord(word, maxWidth, measure)) {
        const last = lines.length > start ? lines[lines.length - 1] : undefined;
        // Ein abgetrenntes Stück bekommt immer eine eigene Zeile, sonst wie gewohnt an Leerzeichen auffüllen
        if (last !== undefined && !last.endsWith('-') && measure(`${last} ${piece}`) <= maxWidth && piece === word.replaceAll(SOFT, '')) lines[lines.length - 1] = `${last} ${piece}`;
        else lines.push(piece);
      }
    }
    if (lines.length === start) lines.push('');
  }
  return lines;
}
