// Symbole der Werkzeugleisten in Diagrammen (Scope-Fenster, Skript-Bilder): 16 × 16, Strich in der Textfarbe.
// Breite Leiste: Symbol und Text; schmale Leiste (Container-Abfrage im CSS): nur das Symbol, der Tooltip nennt Name und Bedienung.
import { svg, type SVGTemplateResult } from 'lit';

const P: Record<string, SVGTemplateResult> = {
  Gerade: svg`<path d="M2 14L14 2"/><circle cx="2.5" cy="13.5" r="1.5" class="f"/><circle cx="13.5" cy="2.5" r="1.5" class="f"/>`,
  Waagrechte: svg`<path d="M1 8H15"/><path d="M1 4v8" class="t"/>`,
  Senkrechte: svg`<path d="M8 1V15"/><path d="M4 15h8" class="t"/>`,
  Grenzlinie: svg`<path d="M1 8H15" stroke="#0f766e" stroke-width="2"/><path d="M1 13c3 0 3-9 6-9s3 8 8 8" class="t"/>`,
  Warnlinie: svg`<path d="M1 8H15" stroke="#b45309" stroke-width="2"/><path d="M8 1l3 5H5z" stroke="#b45309"/>`,
  Alarmlinie: svg`<path d="M1 8H15" stroke="#dc2626" stroke-width="2"/><path d="M5 6a3 3 0 0 1 6 0zM8 1v2" stroke="#dc2626"/>`,
  Tangente: svg`<path d="M1 14C6 14 8 9 9 7S12 2 15 2" class="t"/><path d="M3 15L14 3" stroke-dasharray="2.5 1.5"/><circle cx="8.5" cy="8.5" r="1.6" class="f"/>`,
  Wendepunkt: svg`<path d="M1 14C6 14 6 2 15 2" class="t"/><path d="M1 8H15" stroke-dasharray="2 2" class="t"/><circle cx="8" cy="8" r="1.8" class="f"/>`,
  'Kurve ⇄': svg`<path d="M1 12C5 12 7 4 15 4" class="t"/><path d="M1 15C6 15 9 8 15 8" class="t"/><path d="M11 13h4m-2-2 2 2-2 2"/>`,
  Löschen: svg`<path d="M3 4h10M6 4V2h4v2M4.5 4l1 10h5l1-10"/>`,
  '↶': svg`<path d="M5 3L2 6l3 3"/><path d="M2 6h8a4 4 0 0 1 0 8H7"/>`,
  PNG: svg`<rect x="1.5" y="2.5" width="13" height="11" rx="1"/><path d="M2 12l4-4 3 3 2-2 3 3"/><circle cx="11" cy="5.5" r="1"/>`,
  SVG: svg`<path d="M3 13C5 5 11 11 13 3"/><rect x="1" y="11.5" width="3" height="3" class="f"/><rect x="12" y="1.5" width="3" height="3" class="f"/>`,
  Autoskalieren: svg`<path d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4"/><path d="M4 11l3-4 2 2 3-4" class="t"/>`,
  Achsen: svg`<path d="M3 1v12h12"/><path d="M1 3l2-2 2 2M13 11l2 2-2 2"/>`,
  Statistikbereich: svg`<path d="M3 2v12M13 2v12"/><path d="M6 12V8M8 12V5m2 7V9"/>`,
  Messen: svg`<path d="M5 1v14M11 1v14" stroke-dasharray="2 1.5"/><path d="M5 8h6m-4-2-2 2 2 2m2-4 2 2-2 2"/>`,
  Abdocken: svg`<rect x="1.5" y="5.5" width="9" height="9" rx="1"/><path d="M8 2h6v6M14 2L8 8"/>`,
  Dunkel: svg`<path d="M13 10A6 6 0 0 1 6 3a6 6 0 1 0 7 7z"/>`,
  // Farbpalette mit drei Farbtupfern: Plot-Stil
  Stil: svg`<path d="M8 1.5a6.5 6.5 0 1 0 0 13c1.2 0 1.6-.9 1.1-1.8-.5-.9 0-2 1.1-2h1.6a2.7 2.7 0 0 0 2.7-2.7C14.5 4.4 11.6 1.5 8 1.5z"/><circle class="f" cx="5" cy="7" r="1.1"/><circle class="f" cx="7.6" cy="4.6" r="1.1"/><circle class="f" cx="10.6" cy="5.6" r="1.1"/>`,
  Andocken: svg`<rect x="1.5" y="5.5" width="9" height="9" rx="1"/><path d="M14 8V2H8M8 8l6-6"/>`,
};

/** Symbol zum Knopf label (oder nichts, wenn es keins gibt) */
export function toolIcon(label: string) {
  const p = P[label];
  return p ? svg`<svg class="ti" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">${p}</svg>` : undefined;
}
