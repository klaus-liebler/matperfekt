// Protokoll eines LaTeX-Laufs auswerten: Fehler (Form „datei:zeile: Meldung“ von -file-line-error und „! Meldung … l.123“),
// Warnungen zu fehlenden Verweisen, Zitaten und Dateien, Seitenzahl.

export interface TexProblem { severity: 'error' | 'warning'; message: string; file?: string; line?: number }

export function parseTexLog(log: string): { problems: TexProblem[]; pages?: number } {
  const problems: TexProblem[] = [], seen = new Set<string>();
  const add = (p: TexProblem) => { const k = `${p.severity}|${p.file}|${p.line}|${p.message}`; if (!seen.has(k)) { seen.add(k); problems.push(p); } };
  const lines = log.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = /^(?:\.?\/)?([^\s:]+\.(?:tex|sty|cls|bib|bbl)):(\d+): (.*)$/.exec(l);
    if (m) {
      let msg = m[3];
      // Meldung über mehrere Zeilen (TeX bricht bei 79 Zeichen um)
      while (lines[i + 1] && !/^\s*$/.test(lines[i + 1]) && lines[i].length >= 79 && !/^l\.\d+/.test(lines[i + 1])) msg += lines[++i];
      add({ severity: 'error', message: msg.trim(), file: m[1].replace(/^\//, ''), line: Number(m[2]) });
      continue;
    }
    if (l.startsWith('! ')) {
      let line: number | undefined;
      for (let k = i + 1; k < Math.min(lines.length, i + 30); k++) { const lm = /^l\.(\d+)/.exec(lines[k]); if (lm) { line = Number(lm[1]); break; } }
      add({ severity: 'error', message: l.slice(2).trim(), line });
      continue;
    }
    m = /^(?:LaTeX|Package \w+) Warning: (.*)$/.exec(l);
    if (m) {
      let msg = m[1];
      while (lines[i + 1] && /^\(\w+\)\s+/.test(lines[i + 1])) msg += ' ' + lines[++i].replace(/^\(\w+\)\s+/, '');
      while (lines[i + 1] && !/^\s*$/.test(lines[i + 1]) && !/^[(<\\]/.test(lines[i + 1]) && msg.length < 400 && !/\.$/.test(msg)) msg += lines[++i];
      if (/Rerun to get|There were undefined references|Label\(s\) may have changed/.test(msg)) continue;
      const lm = /on input line (\d+)/.exec(msg);
      add({ severity: 'warning', message: msg.trim(), line: lm ? Number(lm[1]) : undefined });
    }
  }
  const pm = /Output written on .*?\((\d+) pages?/.exec(log.replace(/\n/g, ''));
  return { problems, pages: pm ? Number(pm[1]) : undefined };
}
