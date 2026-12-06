// Nur das Tutorial, ohne MatPerfekt-Oberfläche: index.html?openAndShow=tutorials/regelungstechnik.json (#versuch wählt den Versuch).
import { loadTutorial } from './tutorial';
import { TutorialApp } from './tutorial-app';

export async function startTutorial(path: string) {
  document.querySelector('app-shell')?.remove();
  document.body.style.margin = '0';
  try {
    const t = await loadTutorial(path);
    const app = new TutorialApp(t);
    document.body.append(app.el);
    app.show();
    (window as unknown as { tutorial: TutorialApp }).tutorial = app; // für die Browser-Tests
  } catch (e) {
    const p = document.createElement('p');
    p.style.cssText = 'font: 16px system-ui, sans-serif; margin: 2em; color: #b3261e';
    p.textContent = `Das Tutorial ließ sich nicht öffnen: ${(e as Error).message}`;
    document.body.append(p);
  }
}
