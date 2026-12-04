// Arbeitsbereich "Meldungen": alle Meldungen von C#-Compiler, Simulation und Hardware.
import { LitElement, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { WorkspaceApp } from '@klaus-liebler/ui-shell/shell/workspace-app.ts';
import { setAppStatus } from '@klaus-liebler/ui-shell/shell/status-bar.ts';
import { setAppRibbon } from '@klaus-liebler/ui-shell/shell/ribbon.ts';
import { clearLog, logEntries, subscribeLog } from '../log';

@customElement('log-app')
export class LogApp extends LitElement implements WorkspaceApp {
  @state() private n = 0;
  protected createRenderRoot() { return this; }
  connectedCallback() { super.connectedCallback(); subscribeLog(() => (this.n = logEntries().length)); }
  onShow() {}
  onHide() {}

  protected willUpdate() {
    const e = logEntries();
    const errors = e.filter(x => x.level === 'error').length;
    setAppStatus(this, { text: `${e.length} Meldungen`, kind: errors ? 'warning' : 'idle', extra: errors ? html`<span class="sb-warn">${errors} Fehler</span>` : null });
    setAppRibbon(this, [{ id: 'log', label: 'Meldungen', groups: [
      { label: 'Meldungen', commands: [{ id: 'clear', label: 'Leeren', icon: 'clear', disabled: !e.length, run: clearLog }] },
    ] }]);
  }

  render() {
    void this.n;
    return html`<table class="log-table"><thead><tr><th>Zeit</th><th>Quelle</th><th>Meldung</th></tr></thead><tbody>
      ${[...logEntries()].reverse().map(e => html`<tr class=${e.level}><td>${e.time.toLocaleTimeString('de-DE')}</td><td>${e.source}</td><td>${e.text}</td></tr>`)}
    </tbody></table>`;
  }
}
