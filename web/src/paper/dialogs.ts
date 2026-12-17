// Kleine Dialoge des LaTeX-Editors, die ui-shell nicht hat: mehrzeiliger Text (BibTeX einfügen) und Datei wählen.
// Aussehen wie die ui-shell-Dialoge (Klassen ui-dialog …).

/** Mehrzeiliges Textfeld; null: abgebrochen. validate: Grund, warum der Text nicht geht, oder null. */
export function textDialog(o: { title: string; message?: string[]; label: string; value?: string; placeholder?: string; confirm: string; validate?: (v: string) => string | null }): Promise<string | null> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'ui-dialog ui-dialog-wide';
    const form = document.createElement('form');
    form.method = 'dialog';
    const h = document.createElement('h2');
    h.textContent = o.title;
    form.append(h);
    for (const m of o.message ?? []) { const p = document.createElement('p'); p.textContent = m; form.append(p); }
    const label = document.createElement('label');
    label.className = 'ui-dialog-field';
    const span = document.createElement('span');
    span.textContent = o.label;
    const area = document.createElement('textarea');
    area.className = 'pp-dialog-text';
    area.rows = 12;
    area.spellcheck = false;
    area.value = o.value ?? '';
    if (o.placeholder) area.placeholder = o.placeholder;
    const problem = document.createElement('div');
    problem.className = 'ui-dialog-problem';
    label.append(span, area);
    const buttons = document.createElement('div');
    buttons.className = 'ui-dialog-buttons';
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Abbrechen' });
    const ok = Object.assign(document.createElement('button'), { type: 'button', textContent: o.confirm, className: 'ui-dialog-primary' });
    buttons.append(cancel, ok);
    form.append(label, problem, buttons);
    dialog.append(form);
    let result: string | null = null;
    const check = () => {
      const r = area.value.trim() ? o.validate?.(area.value) ?? null : 'leer';
      problem.textContent = area.value.trim() && r ? r : '';
      ok.disabled = !!r;
      return !r;
    };
    area.addEventListener('input', check);
    cancel.addEventListener('click', () => dialog.close());
    ok.addEventListener('click', () => { if (check()) { result = area.value; dialog.close(); } });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    check();
    area.focus();
  });
}

/** Datei(en) vom Rechner wählen; abgebrochen: leer */
export function pickLocalFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple });
    input.style.display = 'none';
    input.className = 'mp-file-pick';
    input.addEventListener('change', () => { resolve([...input.files ?? []]); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

export interface DialogField { id: string; label: string; value?: string; placeholder?: string; options?: { value: string; label: string }[]; visible?: (v: Record<string, string>) => boolean; hint?: string }

/** Mehrere Eingabefelder (Text oder Auswahl); null: abgebrochen. visible blendet Felder je nach Auswahl ein/aus. */
export function fieldsDialog(o: { title: string; message?: string[]; fields: DialogField[]; confirm: string; validate?: (v: Record<string, string>) => string | null; className?: string }): Promise<Record<string, string> | null> {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = `ui-dialog ${o.className ?? ''}`;
    const form = document.createElement('form');
    form.method = 'dialog';
    const h = document.createElement('h2');
    h.textContent = o.title;
    form.append(h);
    for (const m of o.message ?? []) { const p = document.createElement('p'); p.textContent = m; form.append(p); }
    const inputs = new Map<string, HTMLInputElement | HTMLSelectElement>(), rows = new Map<string, HTMLLabelElement>();
    for (const f of o.fields) {
      const label = document.createElement('label');
      label.className = 'ui-dialog-field';
      const span = document.createElement('span');
      span.textContent = f.label;
      let input: HTMLInputElement | HTMLSelectElement;
      if (f.options) {
        input = document.createElement('select');
        for (const opt of f.options) input.append(Object.assign(document.createElement('option'), { value: opt.value, textContent: opt.label }));
      } else {
        input = Object.assign(document.createElement('input'), { type: 'text', spellcheck: false });
        if (f.placeholder) input.placeholder = f.placeholder;
      }
      input.name = f.id;
      input.value = f.value ?? '';
      label.append(span, input);
      if (f.hint) { const s = document.createElement('small'); s.textContent = f.hint; label.append(s); }
      inputs.set(f.id, input);
      rows.set(f.id, label);
      form.append(label);
    }
    const problem = document.createElement('div');
    problem.className = 'ui-dialog-problem';
    const buttons = document.createElement('div');
    buttons.className = 'ui-dialog-buttons';
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Abbrechen' });
    const ok = Object.assign(document.createElement('button'), { type: 'submit', textContent: o.confirm, className: 'ui-dialog-primary' });
    buttons.append(cancel, ok);
    form.append(problem, buttons);
    dialog.append(form);
    const values = () => Object.fromEntries([...inputs].filter(([id]) => !rows.get(id)!.hidden).map(([id, i]) => [id, i.value.trim()]));
    let result: Record<string, string> | null = null;
    const check = () => {
      const all = Object.fromEntries([...inputs].map(([id, i]) => [id, i.value.trim()]));
      // hidden reicht nicht: .ui-dialog-field setzt display
      for (const f of o.fields) { const off = !!f.visible && !f.visible(all), row = rows.get(f.id)!; row.hidden = off; row.style.display = off ? 'none' : ''; }
      const r = o.validate?.(values()) ?? null;
      problem.textContent = r ?? '';
      ok.disabled = !!r;
      return !r;
    };
    form.addEventListener('input', check);
    form.addEventListener('change', check);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', e => { e.preventDefault(); if (check()) { result = values(); dialog.close(); } });
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.append(dialog);
    dialog.showModal();
    check();
    ([...inputs.values()].find(i => i instanceof HTMLInputElement) ?? inputs.values().next().value)?.focus();
  });
}
