// Code-Abschnitte in Skripten: Zeilen mit "//%%" trennen sie (wie "%%" in MATLAB). Zeilennummern ab 1.
export interface Section { start: number; end: number }

const isBreak = (line: string) => /^\s*\/\/\s?%%/.test(line);

export function sectionsOf(lines: string[]): Section[] {
  const starts = lines.flatMap((l, i) => (isBreak(l) || i === 0 ? [i + 1] : []));
  return starts.map((start, i) => ({ start, end: (starts[i + 1] ?? lines.length + 1) - 1 }));
}

export const sectionAt = (sections: Section[], line: number) => sections.find(s => line >= s.start && line <= s.end) ?? sections[0];

/** Text des Abschnitts; Leerzeilen davor halten die Zeilennummern in Fehlermeldungen richtig. */
export const sectionText = (lines: string[], s: Section) => '\n'.repeat(s.start - 1) + lines.slice(s.start - 1, s.end).join('\n');
