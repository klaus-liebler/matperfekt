// Versuchsbereich (src/experiment/session.ts): gemeinsamer Zustand für Tutorial und Skript-Editor
import { describe, expect, it } from 'vitest';
import { ExperimentSession } from '../src/experiment/session';

function session() {
  const sent: Record<string, unknown>[] = [];
  let open = true;
  const s = new ExperimentSession(json => { if (!open) return false; sent.push(JSON.parse(json)); return true; });
  return { s, sent, close: () => { open = false; }, reopen: () => { open = true; } };
}

describe('ExperimentSession', () => {
  it('übernimmt Bedienelemente, Messwerte, Linienschreiber und Flächen', () => {
    const { s } = session();
    s.apply([
      { op: 'control', kind: 'slider', name: 'K', min: 0, max: 10, value: 1, unit: '', digits: 1, log: false },
      { op: 'readout', name: 'x', text: '1,0' },
      { op: 'strip', id: 1, title: 'W', window: 2, xlabel: 't', names: ['a'], colors: [], ylim: [null, null] },
      { op: 'strip-add', id: 1, t: 0, v: [1] }, { op: 'strip-add', id: 1, t: 3, v: [2] },
      { op: 'scene', id: 2, weight: 1, scene: { width: 10, height: 10, objects: [] } },
      { op: 'scene-reset', id: 2 }, { op: 'live' },
    ]);
    expect(s.controls).toHaveLength(1);
    expect(s.readouts[0].text).toBe('1,0');
    expect(s.strips.get(1)!.t).toEqual([3]); // älter als das Fenster fällt weg
    expect(s.items.map(i => i.kind)).toEqual(['strip', 'scene']);
    expect(s.sceneResets.get(2)).toBe(1);
    expect(s.live && s.visible).toBe(true);
  });

  it('Takt: mehrere Ansichten zählen die Zeit nur einmal, Werte gehen mit dem Takt', () => {
    const { s, sent } = session();
    s.apply([{ op: 'live' }]);
    s.tick(1000); s.tick(1000);     // erstes Bild: dt 0
    expect(sent).toHaveLength(0);
    s.tick(1050); s.tick(1050);     // zweite Ansicht im selben Bild: nichts dazu
    expect(sent).toEqual([{ values: {}, tick: 0.05 }]);
    s.set('K', 3);                  // unterwegs: wartet
    s.tick(1100);
    s.answered();
    expect(sent[1]).toEqual({ values: { K: 3 }, tick: 0.05 });
  });

  it('halt() hält Live an, ein Fehler auch', () => {
    const { s, sent } = session();
    s.apply([{ op: 'live' }]);
    s.tick(0); s.halt(); s.tick(100);
    expect(sent).toHaveLength(0);
    expect(s.halted).toBe(true);
    s.apply([{ op: 'live' }]);
    s.tick(200); s.answered('Fehler');
    expect(s.live).toBe(false);
    expect(s.error).toBe('Fehler');
  });

  it('ohne Verbindung (Lauf) bleiben Taster und Werte liegen und gehen danach', () => {
    const { s, sent, close, reopen } = session();
    s.apply([{ op: 'interact' }]);
    close();
    s.press('Stoß'); s.set('K', 2);
    expect(sent).toHaveLength(0);
    reopen(); s.flush();
    expect(sent[0]).toEqual({ values: { K: 2 }, press: 'Stoß' });
    s.answered();
    expect(sent).toHaveLength(1);
  });

  it('reset() vergisst alles', () => {
    const { s } = session();
    s.apply([{ op: 'live' }, { op: 'readout', name: 'x', text: '1' }]);
    s.setFigures([{ title: '', rows: 1, cols: 1, axes: [] }]);
    s.reset();
    expect([s.live, s.readouts.length, s.items.length, s.figures.length]).toEqual([false, 0, 0, 0]);
  });
});
