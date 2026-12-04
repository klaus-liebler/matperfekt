#!/usr/bin/env bash
# Auf dem Server mit sudo: MatPerfekt aus /tmp/matperfekt.tar.gz nach /var/www/matperfekt, nginx-Einbindung ohne Passwort.
# Muster: fraktionperfekt/deploy/grevensgral. Vorige Fassung bleibt in /var/www/matperfekt.vorher (Rückweg: --zurueck).
set -euo pipefail
ZIEL=/var/www/matperfekt
APPS_D=/etc/nginx/liebler.d
PAKET=/tmp/matperfekt.tar.gz
ADRESSE=https://liebler.iui.hs-osnabrueck.de/matperfekt/

nginx_neu_laden() {
    if nginx -t; then
        systemctl reload nginx
    else
        echo "nginx -t fehlgeschlagen – Einbindung wird entfernt" >&2
        rm -f "$APPS_D/matperfekt.conf"; nginx -t && systemctl reload nginx; exit 1
    fi
}

if [[ "${1:-}" == "--zurueck" ]]; then
    [[ -d "$ZIEL.vorher" ]] || { echo "Keine vorige Fassung in $ZIEL.vorher" >&2; exit 1; }
    rm -rf "$ZIEL.defekt"; mv "$ZIEL" "$ZIEL.defekt"; mv "$ZIEL.vorher" "$ZIEL"
    echo "Vorige Fassung wieder aktiv (die zurückgenommene liegt in $ZIEL.defekt): $ADRESSE"; exit 0
fi

neu=$(mktemp -d)
tar -xzf "$PAKET" -C "$neu"
[[ -f "$neu/index.html" && -f "$neu/dotnet/_framework/dotnet.js" ]] || { echo "Paket unvollständig (index.html oder dotnet/_framework/dotnet.js fehlt)" >&2; rm -rf "$neu"; exit 1; }
rm -rf "$ZIEL.vorher"
[[ -d "$ZIEL" ]] && mv "$ZIEL" "$ZIEL.vorher"
mv "$neu" "$ZIEL"
chown -R root:root "$ZIEL"; find "$ZIEL" -type d -exec chmod 755 {} +; find "$ZIEL" -type f -exec chmod 644 {} +
rm -f "$PAKET"

# WebAssembly braucht den MIME-Typ application/wasm (sonst kein Streaming-Compile, Warnung im Browser)
grep -qE '^\s*application/wasm\s+wasm;' /etc/nginx/mime.types || echo "Hinweis: application/wasm fehlt in /etc/nginx/mime.types" >&2

cat > "$APPS_D/matperfekt.conf" <<'NGINX'
# MatPerfekt – statische Web-App (Vite + .NET-WebAssembly), öffentlich, ohne Zugangspasswort (matperfekt/deploy/liebler)
location = /matperfekt { return 301 /matperfekt/; }
location ^~ /matperfekt/ {
    alias /var/www/matperfekt/;
    index index.html;
    # Vorkomprimierte .gz-Dateien der .NET-Laufzeit (~30 MB → ~11 MB) direkt ausliefern
    gzip_static on;
    gzip on;
    gzip_types text/css application/javascript application/json application/wasm;
    # Immer mit dem Server abgleichen (ETag → 304), damit nach dem Ausrollen keine alten Dateien hängen bleiben
    add_header Cache-Control "no-cache" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Robots-Tag "noindex, nofollow" always;
}
NGINX

nginx_neu_laden
echo "Fertig: $ADRESSE"
