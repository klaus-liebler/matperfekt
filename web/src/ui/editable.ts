// Wert eines Eingabefelds, das der Benutzer gerade bearbeiten kann: Wie live() stellt es den Wert aus dem Modell wieder
// her, wenn das Feld nicht dazu passt (abgelehnte Eingabe, Rückgängig) – aber nicht, solange das Feld den Fokus hat.
// Sonst setzt ein Neuzeichnen mitten im Tippen (etwa wenn ein Simulationsergebnis eintrifft) das Feld zurück, und die
// Eingabe geht verloren, weil danach kein change mehr kommt.
import { noChange } from 'lit';
import { Directive, directive, PartType, type PartInfo, type ElementPart } from 'lit/directive.js';

class Editable extends Directive {
  constructor(part: PartInfo) {
    super(part);
    if (part.type !== PartType.PROPERTY) throw new Error('editable() nur für .value=${…}');
  }
  render(value: string) { return value; }
  override update(part: ElementPart, [value]: [string]) {
    const el = part.element as HTMLInputElement | HTMLTextAreaElement;
    if (el.value === value) return noChange;
    if (el.matches(':focus')) return noChange;
    return value;
  }
}
/** Wie live(), lässt aber ein fokussiertes Feld in Ruhe. */
export const editable = directive(Editable);
