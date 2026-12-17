# Bereitstellung auf einem Linux-Server

Ziel: **`https://<host>/matperfekt/`** – öffentlich, ohne Zugangspasswort, als `location` im vorhandenen TLS-Server-Block von nginx.

MatPerfekt ist rein statisch (Vite + .NET-WebAssembly, keine Serverlogik, Pfade relativ), daher genügt nginx:

| | |
|---|---|
| Dateien | `/var/www/matperfekt` (vorige Fassung: `/var/www/matperfekt.vorher`) |
| nginx | `<NGINX_APPS_D>/matperfekt.conf` (Standard `/etc/nginx/apps.d`; wird von `server.sh` geschrieben, der TLS-Server-Block bindet den Ordner per `include <ordner>/*.conf;` ein) |
| Kompression | vorkomprimierte `.br` per `brotli_static`, wenn nginx das Modul hat (prüft `server.sh`), sonst `.gz` per `gzip_static`; .NET bringt beide mit, die Vite-Dateien packt `web/scripts/compress.mjs` |
| Cache | `assets/` (Hash im Dateinamen) und `dotnet/<Kennung>/` (neuer Ordner je .NET-Fassung, `web/scripts/copy-dotnet.mjs`): `public, max-age=31536000, immutable`. `index.html`, `sw.js` und alles andere: `no-cache` (Abgleich per ETag). Nach dem Ausrollen holt der Browser nur die neue `index.html` und die geänderten Dateien |
| Offline | Service Worker `sw.js` (erzeugt von `web/scripts/sw.mjs`): legt beim ersten Besuch alle Dateien der Fassung in den Browser-Cache (App, Monaco, .NET-Versionsordner, ≈ 12 MB mit brotli), danach startet MatPerfekt ohne Netz. WebUSB und Ordnerzugriff laufen nicht über ihn |

Ziel wie bei allen Systemen: einmalig `deploy/server/konfiguration.lokal.env` anlegen (Vorlage `konfiguration.lokal.env.beispiel`,
steht in `.gitignore`):

```
SERVER="admin@host"              # oder ein Name aus .ssh\config
NGINX_APPS_D="/etc/nginx/apps.d" # nur nötig, wenn der Ordner anders heißt
HOST="host.example.org"          # optional, für die Erfolgsmeldung
```

```powershell
.\deploy\server\deploy.ps1                 # lokalen Stand bauen (.NET + Vite) und ausrollen
.\deploy\server\deploy.ps1 -OhneDotnet     # .NET-Laufzeit nicht neu bauen, nur die Web-App
.\deploy\server\deploy.ps1 -OhneBauen      # web\dist so ausrollen, wie es gerade liegt
.\deploy\server\deploy.ps1 -NurPaket       # nur matperfekt.tar.gz bauen
.\deploy\server\deploy.ps1 -Zurueck        # vorige Fassung wieder aktivieren
.\deploy\server\deploy.ps1 -Server admin@test.example.org   # einmalig ein anderes Ziel
```

Kein GitHub nötig: gebaut wird, was lokal im Verzeichnis liegt. Voraussetzungen: Node 22, .NET 10 SDK mit
`dotnet workload install wasm-tools`, `klaus-liebler/npm-packages` als Nachbarordner von `matperfekt`.

Das Skript fragt einmal nach dem sudo-Passwort.

WebUSB (Hardware-Anbindung) funktioniert nur über HTTPS – auf dem Server gegeben.

## Wie eine neue Fassung ankommt

1. `deploy.ps1` legt die neue Fassung ab. Neue Dateinamen (Hash in `assets/`, neue `dotnet/<Kennung>/`) stehen neben
   den alten, nichts wird überschrieben, was ein offener Tab noch braucht.
2. Ein Browser mit MatPerfekt im Cache fragt beim nächsten Öffnen (und in offenen Tabs stündlich sowie beim Zurückkehren
   in den Tab) nach `sw.js`. Ist sie anders, lädt der neue Service Worker die neue Fassung im Hintergrund vollständig.
3. Erst dann erscheint unten rechts **„Neue Version verfügbar – Neu laden“**. Wer klickt, sieht kurz „Neue Version wird
   geladen …“ und arbeitet in der neuen Fassung weiter; der Cache der alten wird gelöscht. Wer nicht klickt, behält die
   alte Fassung bis zum Schließen aller MatPerfekt-Tabs.
4. Ohne Service Worker (erster Besuch, privates Fenster) gilt einfach die `no-cache`-Regel: `index.html` kommt frisch.

Gemessen am Release-Build: erster Besuch 0,1 MB (brotli, 3 Dateien) bis zur Startseite; die C#-Laufzeit (≈ 7 MB,
mit Roslyn für Skripte und Ausdrücke ≈ 11 MB) erst beim ersten Simulieren oder Skript, Monaco (≈ 0,7 MB) erst beim ersten
Code-Editor. Der Service Worker lädt im Hintergrund den Rest für den Offline-Betrieb. Jeder weitere Besuch: keine Anfrage außer der
Frage nach `sw.js`.

## LaTeX-Editor: TeX-Laufzeit und Paketproxy

**Kurz: Auf dem Server läuft kein LaTeX, und beim Deploy ist nichts von Hand zu tun.** Übersetzt wird im Browser. Der
Server liefert nur statische Dateien der Engine mit aus (WebAssembly, Formatdatei, Schriften, das Paketbündel für die
AALE-Vorlage), genauso wie die .NET-Laufzeit. `deploy.ps1` holt sie vor dem Build (`npm run fetch:tex`, beim ersten Mal
≈ 250 MB Download, danach aus dem Cache), packt sie mit ins Paket und bricht ab, wenn sie im Paket fehlen. Optional ist
nur der Paketproxy (unten), damit Dokumente Pakete außerhalb des Bündels nachladen können; ohne ihn geht alles, was die
Vorlage braucht.

Der LaTeX-Editor (App „LaTeX“) übersetzt im Browser mit pdfLaTeX aus TeX Live 2026 (Siglum, WebAssembly). Die Laufzeit holt
`npm run fetch:tex` (ruft `deploy.ps1` vor dem Build auf) einmal nach `web/.cache/tex/` (≈ 220 MB Archiv, Prüfsummen in
`web/scripts/tex-runtime.json`) und legt das Nötige nach `web/public/tex/<Kennung>/` (≈ 90 MB: Formate, Schriften, Bündel
und die TeX-Live-Pakete, die das Vorlagenprofil braucht, unter `api/texlive/`). Sie liegt danach unter `/matperfekt/tex/` auf
dem Server, unveränderlich je Kennung (ein Jahr Cache). Der Service Worker lädt sie nicht vorab; der Browser holt sie beim
ersten Übersetzen (≈ 60 MB) und Siglum legt sie selbst ab (Cache API, OPFS, IndexedDB), danach geht es offline.

Pakete außerhalb des Bündels fragt Siglum unter `tex/<Kennung>/api/texlive/<paket>` nach. Ohne weiteres antwortet nginx
dafür mit 404 (das Dokument meldet dann die fehlende `.sty`). Mit einem Paketproxy auf dem Server (Klaus, 16.12.2026:
fehlende Pakete vom eigenen Server) leitet nginx fehlende Dateien dorthin weiter: in `konfiguration.lokal.env`
`TEX_PROXY="<port>"` eintragen, `deploy.ps1` gibt das als `--tex-proxy` an `server.sh`. Als Proxy passt der Paketproxy aus
dem Siglum-Repository (`bun packages/ctan-proxy.ts`, MIT; erwartet `/api/texlive/<paket>?tlYear=…`, `/api/ctan-pkg/…`,
`/api/fetch/…`; Port über `CTAN_PROXY_PORT`, Vorgabe 8081). Bun lauscht dabei auf allen Adressen: den Port von außen
sperren (nginx spricht ihn über `127.0.0.1` an). Das Einrichten dieses Dienstes übernimmt `server.sh` nicht; ungetestet,
weil ich den Server nicht erreiche.
