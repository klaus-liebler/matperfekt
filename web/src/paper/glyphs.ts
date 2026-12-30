// Anführungszeichen als Befehl (babel/german: \glqq … \grqq{}): In „Bearbeiten“ steht das Zeichen, im Quelltext bleibt der Befehl.
export const GLYPHS: Record<string, string> = { glqq: '„', grqq: '“', glq: '‚', grq: '‘', flqq: '«', frqq: '»', flq: '‹', frq: '›' };

/** Zeichen zu einem Inline-LaTeX (\glqq, \grqq{}, {\glqq}); undefined, wenn es keines ist */
export function glyphOf(tex: string): string | undefined {
  const m = /^(?:\\([a-z]+)\s*(?:\{\})?|\{\\([a-z]+)\s*(?:\{\})?\})$/.exec(tex.trim()), name = m?.[1] ?? m?.[2];
  return name && Object.hasOwn(GLYPHS, name) ? GLYPHS[name] : undefined;
}
