#!/usr/bin/env bash
# Referenzen aus ngspice für den Schaltungsvergleich (SpiceVergleichTests.cs): je Netzliste unter schaltungen/
# die Kurven als ASCII-Rawdatei und die .meas-Werte als name=wert. ngspice kann kein .step: diese Netzlisten fehlen.
# Aufruf im Ordner tests/spice-vergleich: ./ngspice-referenz.sh   (braucht ngspice im PATH, z. B. apt install ngspice)
set -euo pipefail
cd "$(dirname "$0")"
out=referenz/ngspice
mkdir -p "$out"
version=$(ngspice --version 2>/dev/null | grep -o 'ngspice-[0-9.]*' | head -1 || true)
echo "$version" > "$out/VERSION"
for cir in schaltungen/*.cir; do
  name=$(basename "$cir" .cir)
  if grep -qi '^\.step' "$cir"; then echo "$name: übersprungen (.step)"; continue; fi
  # Kurven (mit Rawdatei schreibt ngspice im Batchmodus keine .meas-Werte, darum zwei Läufe)
  SPICE_ASCIIRAWFILE=1 ngspice -b -r "$out/$name.raw" "$cir" </dev/null > /dev/null 2>&1 || { echo "$name: ngspice-Fehler"; continue; }
  { ngspice -b "$cir" </dev/null 2>/dev/null || true; } | sed -nE 's/^([a-z0-9_]+)[[:space:]]+=[[:space:]]+([-+0-9.eE]+).*/\1=\2/p' > "$out/$name.meas"
  [ -s "$out/$name.meas" ] || rm -f "$out/$name.meas"
  echo "$name: ok"
done
