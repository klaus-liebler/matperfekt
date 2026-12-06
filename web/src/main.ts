// Einstieg: ?openAndShow=<Pfad einer Tutorial-Datei> zeigt nur das Tutorial (tutorial/standalone.ts),
// sonst die ganze MatPerfekt-Oberfläche (app.ts). Beide werden erst bei Bedarf geladen.
const tutorial = new URLSearchParams(location.search).get('openAndShow');
if (tutorial) void import('./tutorial/standalone').then(m => m.startTutorial(tutorial));
else void import('./app');
