// Favoriten: gespeicherte Befehle als Schaltflächen im Menü Start.
import { choiceDialog, promptDialog } from '@klaus-liebler/ui-shell/shell/dialogs.ts';
import { project } from '../project/project';
import { output } from '../workspaces/output-panel';
import { scripts } from './engine';

const KEY = 'matperfekt.favorites';
export interface Favorite { name: string; command: string }
export const favorites = {
  list: JSON.parse(localStorage.getItem(KEY) ?? '[]') as Favorite[],

  set(list: Favorite[]) {
    favorites.list = list;
    localStorage.setItem(KEY, JSON.stringify(list));
    project.changed(); // Menü neu zeichnen
  },
  run(f: Favorite) { output.show('out'); void scripts.command(f.command); },

  async add() {
    const command = await promptDialog({ title: 'Neuer Favorit', label: 'Befehl', value: output.lastCommand(), confirm: 'Weiter', validate: v => (v.trim() ? null : 'Befehl fehlt') });
    if (!command) return;
    const name = await promptDialog({ title: 'Neuer Favorit', message: command, label: 'Name der Schaltfläche', value: command.slice(0, 20), confirm: 'Anlegen',
      validate: v => (!v.trim() ? 'Name fehlt' : favorites.list.some(f => f.name === v.trim()) ? 'Diesen Favoriten gibt es schon' : null) });
    if (name) favorites.set([...favorites.list, { name: name.trim(), command: command.trim() }]);
  },

  async remove() {
    const id = await choiceDialog({ title: 'Welchen Favoriten entfernen?', choices: favorites.list.map((f, i) => ({ id: String(i), label: f.name })) });
    if (id) favorites.set(favorites.list.filter((_, i) => i !== +id));
  },
};
