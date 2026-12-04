# Bereitstellung auf liebler.iui.hs-osnabrueck.de

Ziel: **https://liebler.iui.hs-osnabrueck.de/matperfekt/** – öffentlich, ohne Zugangspasswort, auf demselben Server wie
FraktionPerfekt, VhsPerfekt, Podium und `/grevensgral/`. Muster: `fraktionperfekt/deploy/grevensgral`.

MatPerfekt ist rein statisch (Vite + .NET-WebAssembly, keine Serverlogik, Pfade relativ), daher genügt nginx:

| | |
|---|---|
| Dateien | `/var/www/matperfekt` (vorige Fassung: `/var/www/matperfekt.vorher`) |
| nginx | `/etc/nginx/liebler.d/matperfekt.conf` (wird von `server.sh` geschrieben, eingebunden von `liebler.conf`) |
| Kompression | `.gz`-Dateien der .NET-Laufzeit per `gzip_static`; `.br` wird nicht mit ausgeliefert |
| Cache | `Cache-Control: no-cache` (Abgleich per ETag), nach dem Ausrollen sofort aktuell |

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
