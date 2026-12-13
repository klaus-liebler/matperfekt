// Wert einer Spannungs- oder Stromquelle zerlegen und zusammensetzen (Eigenschaften-Dialog): Gleichwert, SINE(…),
// PULSE(…) oder frei, dazu optional AC-Amplitude für .ac. Ohne DOM, testbar.

export type SourceKind = 'dc' | 'sine' | 'pulse' | 'free';

export interface SourceSpec {
  kind: SourceKind;
  /** dc: [Wert]; sine: [Offset, Amplitude, Frequenz, Verzögerung, Dämpfung, Phase]; pulse: [V1, V2, Td, Tr, Tf, Ton, Periode] */
  args: string[];
  /** Freier Text (kind = free) */
  text: string;
  /** AC-Amplitude für die Kleinsignalanalyse; leer = keine */
  ac: string;
}

export const SOURCE_FIELDS: Record<'dc' | 'sine' | 'pulse', { label: string; def: string }[]> = {
  dc: [{ label: 'Gleichwert', def: '1' }],
  sine: [{ label: 'Offset', def: '0' }, { label: 'Amplitude', def: '1' }, { label: 'Frequenz in Hz', def: '1k' }, { label: 'Verzögerung in s', def: '' }, { label: 'Dämpfung in 1/s', def: '' }, { label: 'Phase in °', def: '' }],
  pulse: [{ label: 'Anfangswert V1', def: '0' }, { label: 'Pulswert V2', def: '1' }, { label: 'Verzögerung Td', def: '0' }, { label: 'Anstiegszeit Tr', def: '1u' },
    { label: 'Abfallzeit Tf', def: '1u' }, { label: 'Pulsdauer Ton', def: '0.5m' }, { label: 'Periode', def: '1m' }],
};

export function parseSource(value: string): SourceSpec {
  let v = value.trim(), ac = '';
  const acm = /\s*\bAC\s+(\S+)(?:\s+\S+)?\s*$/i.exec(v);
  if (acm) { ac = acm[1]; v = v.slice(0, acm.index).trim(); }
  const fn = /^(SINE|SIN|PULSE)\s*\(([^)]*)\)$/i.exec(v);
  if (fn) {
    const args = fn[2].trim().split(/[\s,]+/).filter(Boolean);
    return { kind: fn[1].toUpperCase() === 'PULSE' ? 'pulse' : 'sine', args, text: v, ac };
  }
  const dc = /^(?:DC\s+)?(\S+)$/i.exec(v);
  if (dc && !/[()]/.test(dc[1])) return { kind: 'dc', args: [dc[1]], text: v, ac };
  if (!v && ac) return { kind: 'dc', args: ['0'], text: '', ac };
  return { kind: 'free', args: [], text: v, ac };
}

export function formatSource(s: SourceSpec): string {
  const trimArgs = (a: string[]) => { const r = a.map(x => x.trim()); while (r.length && !r[r.length - 1]) r.pop(); return r.map(x => x || '0'); };
  let main = '';
  if (s.kind === 'dc') main = s.args[0]?.trim() || '0';
  else if (s.kind === 'sine') main = `SINE(${trimArgs(s.args).join(' ')})`;
  else if (s.kind === 'pulse') main = `PULSE(${trimArgs(s.args).join(' ')})`;
  else main = s.text.trim();
  return [main, s.ac.trim() ? `AC ${s.ac.trim()}` : ''].filter(Boolean).join(' ');
}
