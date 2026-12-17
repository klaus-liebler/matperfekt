// BibTeX-Stile für die Auswahl „Literaturstil“ (Reiter Formatierung). bundled: liegt in den Bündeln von Siglum; sonst liegt die
// .bst unverändert unter tex/<Kennung>/bst/ (scripts/fetch-tex.mjs, Pakete mit "bst" in tex-runtime.json) und kommt beim
// Übersetzen dazu, wenn \bibliographystyle sie nennt (tex-engine.ts). natbib: der Stil braucht \usepackage{natbib}.

export interface BibStyle { id: string; detail: string; group: string; bundled: boolean; natbib?: boolean }

const de = 'Deutsch (germbib)', din = 'DIN 1505 (din1505, dinat)', std = 'Standard (englisch)', ieee = 'IEEE';
export const BIB_STYLES: BibStyle[] = [
  { id: 'gerunsrt', group: de, bundled: false, detail: 'Nummern in Zitierreihenfolge [1], deutsche Wörter („und“, „Hrsg.“)' },
  { id: 'gerplain', group: de, bundled: false, detail: 'Nummern, alphabetisch nach Autor' },
  { id: 'geralpha', group: de, bundled: false, detail: 'Kürzel aus Autor und Jahr [Lun20]' },
  { id: 'gerabbrv', group: de, bundled: false, detail: 'wie gerplain, Vornamen abgekürzt' },
  { id: 'unsrtdin', group: din, bundled: false, detail: 'DIN 1505, Nummern in Zitierreihenfolge' },
  { id: 'plaindin', group: din, bundled: false, detail: 'DIN 1505, Nummern, alphabetisch' },
  { id: 'alphadin', group: din, bundled: false, detail: 'DIN 1505, Kürzel [Lun20]' },
  { id: 'abbrvdin', group: din, bundled: false, detail: 'DIN 1505, Vornamen abgekürzt' },
  { id: 'natdin', group: din, bundled: false, natbib: true, detail: 'DIN 1505, Autor-Jahr (lädt natbib)' },
  { id: 'dinat', group: din, bundled: false, natbib: true, detail: 'DIN 1505, Autor-Jahr (lädt natbib)' },
  { id: 'IEEEtran', group: ieee, bundled: false, detail: 'IEEE-Stil, Nummern in Zitierreihenfolge' },
  { id: 'ieeetr', group: ieee, bundled: true, detail: 'älterer IEEE-Stil, Nummern in Zitierreihenfolge' },
  { id: 'unsrt', group: std, bundled: true, detail: 'Nummern in Zitierreihenfolge' },
  { id: 'plain', group: std, bundled: true, detail: 'Nummern, alphabetisch nach Autor' },
  { id: 'alpha', group: std, bundled: true, detail: 'Kürzel [Lun20]' },
  { id: 'abbrv', group: std, bundled: true, detail: 'wie plain, Vornamen abgekürzt' },
  { id: 'apalike', group: std, bundled: true, detail: 'APA-ähnlich, Autor-Jahr' },
  { id: 'unsrtnat', group: std, bundled: true, natbib: true, detail: 'wie unsrt (lädt natbib)' },
  { id: 'plainnat', group: std, bundled: true, natbib: true, detail: 'wie plain, Autor-Jahr möglich (lädt natbib)' },
];

/** Stil, den \bibliographystyle im Text nennt (letzter, ohne Kommentare) */
export function bibStyleOf(text: string): string | undefined {
  const m = [...text.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\bibliographystyle\{([^}]*)\}/g)];
  return m.length ? m[m.length - 1][1].trim() : undefined;
}

/**
 * Stil setzen: vorhandenes \bibliographystyle ersetzen, sonst vor \bibliography{…} einfügen. Für natbib-Stile
 * \usepackage{natbib} vor \begin{document} ergänzen. undefined: das Dokument hat kein \bibliography (Literatur von Hand).
 */
export function setBibStyle(text: string, id: string): string | undefined {
  const st = BIB_STYLES.find(s => s.id === id);
  let out: string;
  if (/\\bibliographystyle\{[^}]*\}/.test(text)) out = text.replace(/\\bibliographystyle\{[^}]*\}/g, () => `\\bibliographystyle{${id}}`);
  else if (/\\bibliography\{/.test(text)) out = text.replace(/\\bibliography\{/, () => `\\bibliographystyle{${id}}\n\\bibliography{`);
  else return undefined;
  if (st?.natbib && !/\\usepackage(\[[^\]]*\])?\{[^}]*\bnatbib\b/.test(out) && out.includes('\\begin{document}'))
    out = out.replace('\\begin{document}', () => '\\usepackage{natbib} % für den Literaturstil (MatPerfekt)\n\\begin{document}');
  return out;
}

/** Stile, die nicht im Bündel liegen und beim Übersetzen dazukommen müssen */
export const extraBibStyle = (text: string): string | undefined => {
  const id = bibStyleOf(text);
  return BIB_STYLES.some(s => s.id === id && !s.bundled) ? id : undefined;
};
