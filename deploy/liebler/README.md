# Bereitstellung auf liebler.iui.hs-osnabrueck.de

Ziel: **https://liebler.iui.hs-osnabrueck.de/matperfekt/** – öffentlich, ohne Zugangspasswort, auf demselben Server wie
FraktionPerfekt, VhsPerfekt, Podium und `/grevensgral/`. Muster: `fraktionperfekt/deploy/grevensgral`.

MatPerfekt ist rein statisch (Vite + .NET-WebAssembly, keine Serverlogik, Pfade relativ), daher genügt nginx:

| | |
|---|---|
| Dateien | `/var/www/matperfekt` (vorige Fassung: `/var/www/matperfekt.vorher`) |
| nginx | `/etc/nginx/liebler.d/matperfekt.conf` (wird von `server.sh` geschrieben, eingebunden von `liebler.conf`) |
| Kompression | vorkomprimierte `.br` per `brotli_static`, wenn nginx das Modul hat (prüft `server.sh`), sonst `.gz` per `gzip_static`; .NET bringt beide mit, die Vite-Dateien packt `web/scripts/compress.mjs` |
| Cache | `assets/` (Hash im Dateinamen) und `dotnet/<Kennung>/` (neuer Ordner je .NET-Fassung, `web/scripts/copy-dotnet.mjs`): `public, max-age=31536000, immutable`. `index.html` und alles andere: `no-cache` (Abgleich per ETag). Nach dem Ausrollen holt der Browser nur die neue `index.html` und die geänderten Dateien |

```powershell
.\deploy\liebler\deploy.ps1                 # lokalen Stand bauen (.NET + Vite) und ausrollen
.\deploy\liebler\deploy.ps1 -OhneDotnet     # .NET-Laufzeit nicht neu bauen, nur die Web-App
.\deploy\liebler\deploy.ps1 -OhneBauen      # web\dist so ausrollen, wie es gerade liegt
.\deploy\liebler\deploy.ps1 -NurPaket       # nur matperfekt.tar.gz bauen
.\deploy\liebler\deploy.ps1 -Zurueck        # vorige Fassung wieder aktivieren
```

Kein GitHub nötig: gebaut wird, was lokal im Verzeichnis liegt. Voraussetzungen: Node 22, .NET 10 SDK mit
`dotnet workload install wasm-tools`, `klaus-liebler/npm-packages` als Nachbarordner von `matperfekt`.

`-Server` ist standardmäßig der SSH-Alias `liebler` (wie bei grevensgral). Das Skript fragt einmal nach dem sudo-Passwort.

WebUSB (Hardware-Anbindung) funktioniert nur über HTTPS – auf dem Server gegeben.
