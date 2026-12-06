// Monaco wird erst geladen, wenn ein Code-Editor aufgeht (Startseite und Modelleditor kommen ohne aus).
import type * as Monaco from 'monaco-editor/editor/editor.api';
import { loading } from '../ui/loading';

export type { Monaco };
let loaded: typeof Monaco | undefined, pending: Promise<typeof Monaco> | undefined;

/** Monaco, falls schon geladen */
export const monacoNow = () => loaded;

/** Lädt Monaco einmal (mit Ladeanzeige); nach einem Fehler versucht der nächste Aufruf es neu. */
export function loadMonaco(): Promise<typeof Monaco> {
  return pending ??= loading('Editor wird geladen …', () => import('./monaco-setup'))
    .then(m => (loaded = m.monaco))
    .catch(e => { pending = undefined; throw e; });
}
