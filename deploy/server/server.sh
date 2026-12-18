#!/usr/bin/env bash
# Auf dem Server mit sudo: MatPerfekt aus /tmp/matperfekt.tar.gz nach /var/www/matperfekt, nginx-Einbindung ohne Passwort.
# Muster: fraktionperfekt/deploy/grevensgral. Vorige Fassung bleibt in /var/www/matperfekt.vorher (Rückweg: --zurueck).
set -euo pipefail
# Aufruf (von deploy.ps1): server.sh [--zurueck] [--apps-d <ordner>] [--host <hostname>]
ZIEL=/var/www/matperfekt
APPS_D=/etc/nginx/apps.d          # Ordner, den der TLS-Server-Block per include <ordner>/*.conf einbindet (NGINX_APPS_D)
PAKET=/tmp/matperfekt.tar.gz
HOST_NAME=""
TEX_PROXY=""                       # Port eines TeX-Paketproxys auf diesem Server (LaTeX-Editor, Pakete außerhalb des Bündels)
ZURUECK=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --zurueck) ZURUECK=1 ;;
        --apps-d) APPS_D="${2:?--apps-d braucht einen Ordner}"; shift ;;
        --host) HOST_NAME="${2:?--host braucht einen Namen}"; shift ;;
        --tex-proxy) TEX_PROXY="${2:?--tex-proxy braucht einen Port}"; [[ "$TEX_PROXY" =~ ^[0-9]+$ ]] || { echo "--tex-proxy: Port erwartet" >&2; exit 1; }; shift ;;
        *) echo "Unbekannte Option: $1" >&2; exit 1 ;;
    esac
    shift
done
[[ -d "$APPS_D" ]] || { echo "nginx-Ordner $APPS_D fehlt – NGINX_APPS_D in deploy/server/konfiguration.lokal.env setzen" >&2; exit 1; }
ADRESSE="${HOST_NAME:+https://$HOST_NAME}/matperfekt/"

nginx_neu_laden() {
    if nginx -t; then
        systemctl reload nginx
    else
        echo "nginx -t fehlgeschlagen – Einbindung wird entfernt" >&2
        rm -f "$APPS_D/matperfekt.conf"; nginx -t && systemctl reload nginx; exit 1
    fi
}

if [[ -n "$ZURUECK" ]]; then
    [[ -d "$ZIEL.vorher" ]] || { echo "Keine vorige Fassung in $ZIEL.vorher" >&2; exit 1; }
    rm -rf "$ZIEL.defekt"; mv "$ZIEL" "$ZIEL.defekt"; mv "$ZIEL.vorher" "$ZIEL"
    echo "Vorige Fassung wieder aktiv (die zurückgenommene liegt in $ZIEL.defekt): $ADRESSE"; exit 0
fi

neu=$(mktemp -d)
tar -xzf "$PAKET" -C "$neu"
compgen -G "$neu/dotnet/*/_framework/dotnet.js" > /dev/null && [[ -f "$neu/index.html" ]] || { echo "Paket unvollständig (index.html oder dotnet/<Kennung>/_framework/dotnet.js fehlt)" >&2; rm -rf "$neu"; exit 1; }
rm -rf "$ZIEL.vorher"
[[ -d "$ZIEL" ]] && mv "$ZIEL" "$ZIEL.vorher"
mv "$neu" "$ZIEL"
chown -R root:root "$ZIEL"; find "$ZIEL" -type d -exec chmod 755 {} +; find "$ZIEL" -type f -exec chmod 644 {} +
rm -f "$PAKET"

# WebAssembly braucht den MIME-Typ application/wasm (sonst kein Streaming-Compile, Warnung im Browser)
grep -qE '^\s*application/wasm\s+wasm;' /etc/nginx/mime.types || echo "Hinweis: application/wasm fehlt in /etc/nginx/mime.types" >&2
# ES-Module (.mjs, z. B. der pdf.js-Worker) müssen als JavaScript kommen: Ubuntus mime.types kennt .mjs nicht,
# dann wäre es application/octet-stream, und mit nosniff verweigert der Browser den dynamischen Import.
if ! grep -qE '^\s*application/javascript\s.*\bmjs\b' /etc/nginx/mime.types; then
    sed -i -E 's/^(\s*application\/javascript\s+js)\s*;/\1 mjs;/' /etc/nginx/mime.types
    grep -qE '^\s*application/javascript\s.*\bmjs\b' /etc/nginx/mime.types || echo "Hinweis: .mjs fehlt in /etc/nginx/mime.types" >&2
fi

# brotli nur, wenn nginx das Modul hat (ngx_brotli); sonst bleiben die .gz-Dateien (gzip_static)
BROTLI=""
if nginx -V 2>&1 | grep -qi brotli || ls /etc/nginx/modules-enabled 2>/dev/null | grep -qi brotli; then
    BROTLI="brotli_static on;"
else
    echo "Hinweis: nginx ohne brotli-Modul, ausgeliefert wird gzip" >&2
fi

# Cache: index.html und sw.js immer abgleichen (ETag → 304), damit eine neue Fassung sofort ankommt.
# assets/ (Vite, Hash im Namen) und dotnet/<Kennung>/ (neuer Ordner je Fassung) ändern sich nie: ein Jahr, immutable.
# LaTeX-Editor: TeX-Laufzeit unter tex/<Kennung>/ (Siglum, unveränderlich je Kennung). Pakete, die nicht im Bündel liegen,
# fragt Siglum unter tex/<Kennung>/api/… nach: mit --tex-proxy gehen fehlende an den Paketproxy auf diesem Server, sonst 404.
TEX_FEHLT=""
TEX_NAMED=""
if [[ -n "$TEX_PROXY" ]]; then
    TEX_FEHLT="error_page 404 = @matperfekt_tex;"
    TEX_NAMED="location @matperfekt_tex {
    rewrite ^/matperfekt/tex/[^/]+/(api/.*)\$ /\$1 break;
    proxy_pass http://127.0.0.1:$TEX_PROXY;
    proxy_set_header Host localhost;
    add_header Cache-Control \"public, max-age=86400\" always;
}"
fi

# add_header gilt in einer inneren location nur, wenn dort keine eigenen stehen: deshalb wiederholt.
cat > "$APPS_D/matperfekt.conf" <<NGINX
# MatPerfekt – statische Web-App (Vite + .NET-WebAssembly), öffentlich, ohne Zugangspasswort (matperfekt/deploy/server)
location = /matperfekt { return 301 /matperfekt/; }
location ^~ /matperfekt/ {
    alias /var/www/matperfekt/;
    index index.html;
    # Vorkomprimierte Dateien direkt ausliefern (.br, sonst .gz), anderes per gzip
    $BROTLI
    gzip_static on;
    gzip on;
    gzip_types text/css application/javascript application/json application/wasm;
    add_header Cache-Control "no-cache" always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-Robots-Tag "noindex, nofollow" always;
    location ^~ /matperfekt/assets/ {
        alias /var/www/matperfekt/assets/;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        add_header X-Robots-Tag "noindex, nofollow" always;
    }
    location ^~ /matperfekt/tex/ {
        alias /var/www/matperfekt/tex/;
        gzip_types application/wasm application/javascript;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        add_header X-Robots-Tag "noindex, nofollow" always;
        $TEX_FEHLT
    }
    location ^~ /matperfekt/dotnet/ {
        alias /var/www/matperfekt/dotnet/;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Content-Type-Options nosniff always;
        add_header X-Robots-Tag "noindex, nofollow" always;
    }
}
$TEX_NAMED
NGINX

nginx_neu_laden
echo "Fertig: $ADRESSE"
