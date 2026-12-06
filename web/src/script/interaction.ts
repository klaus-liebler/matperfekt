// Interaktive Skripte im Skript-Editor (Interact aus Ui.cs): Bedienelemente und Messwerte neben den Diagrammen.
// Wie Experiment in tutorial/experiment.ts, aber mit dem Worker der Skripte (engine.ts) und ohne Live, Linienschreiber
// und Animationsflächen; die gibt es in Tutorials.
import type { ControlState, Readout } from '../tutorial/experiment';
import type { UiUpdate } from './host';

export class Interaction {
  controls: ControlState[] = [];
  readouts: Readout[] = [];
  /** Interact wurde aufgerufen: Änderungen rechnen neu */
  active = false;
  /** Live oder Animationsfläche: geht nur in Tutorials (Hinweis einmal je Lauf) */
  unsupported = '';
  private inFlight = false;
  private pending: { values: Record<string, unknown>; press: string[] } = { values: {}, press: [] };

  /** post: schickt eine Anfrage an den Worker (false: gerade nicht möglich, etwa während eines Laufs) */
  constructor(private post: (json: string) => boolean, private changed: () => void) {}

  /** Neuer Lauf: alles vergessen */
  reset() {
    Object.assign(this, { controls: [], readouts: [], active: false, unsupported: '', inFlight: false });
    this.pending = { values: {}, press: [] };
  }

  get visible() { return this.controls.some(c => c.kind !== 'handle') || this.readouts.length > 0; }

  apply(updates: UiUpdate[]) {
    for (const u of updates) {
      const name = u.name as string;
      switch (u.op) {
        case 'control': {
          const { op: _, ...rest } = u;
          const c = { ...rest, enabled: true } as unknown as ControlState, i = this.controls.findIndex(x => x.name === name);
          if (i >= 0) this.controls[i] = c; else this.controls.push(c);
          break;
        }
        case 'value': { const c = this.controls.find(x => x.name === name); if (c && 'value' in c) (c as { value: unknown }).value = u.value; break; }
        case 'enable': { const c = this.controls.find(x => x.name === name); if (c) c.enabled = !!u.on; break; }
        case 'interact': this.active = true; break;
        case 'redraw': this.readouts = []; break;
        case 'readout': {
          const r = { name, text: u.text as string, ok: u.ok as boolean | undefined }, i = this.readouts.findIndex(x => x.name === name);
          if (i >= 0) this.readouts[i] = r; else this.readouts.push(r);
          break;
        }
        case 'live': case 'strip': case 'scene': this.unsupported ||= u.op === 'live' ? 'Live' : u.op === 'strip' ? 'Strip' : 'Scene'; break;
      }
    }
    this.changed();
  }

  /** Wert eines Bedienelements (Griffe: [x, y]) */
  set(name: string, value: unknown) {
    const c = this.controls.find(x => x.name === name);
    if (c && 'value' in c) (c as { value: unknown }).value = value;
    this.pending.values[name] = value;
    this.flush();
  }

  press(name: string) { this.pending.press.push(name); this.flush(); }

  /** Antwort des Workers auf eine Anfrage */
  answered() { this.inFlight = false; this.flush(); }

  /** Nach einem Lauf: Werte, die währenddessen kamen, nachschicken */
  flush() {
    if (this.inFlight || !this.active) return;
    const p = this.pending, values = Object.keys(p.values).length > 0;
    if (!values && !p.press.length) return;
    const msg = p.press.length ? { values: p.values, press: p.press[0] } : { values: p.values };
    if (!this.post(JSON.stringify(msg))) return;
    if (p.press.length) p.press.shift();
    p.values = {};
    this.inFlight = true;
  }
}
