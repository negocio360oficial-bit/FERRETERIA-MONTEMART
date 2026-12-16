#!/usr/bin/env bash
# Compila el instalador de Windows y el aviso de versión para la actualización automática
# de quienes tienen la versión anterior. Requiere makensis (apt-get install nsis).
# Uso: bash desktop/build.sh 2.0.0   → copia el resultado a descargas/
set -euo pipefail
cd "$(dirname "$0")"
VERSION=${1:?Indique la versión, p. ej. 2.0.0}
makensis -V2 -DVERSION="$VERSION" installer.nsi
SUM=$(sha256sum FerreteriaMonteMart-Setup.exe | cut -d' ' -f1)
mv FerreteriaMonteMart-Setup.exe ../descargas/
printf '{\n  "version": "%s",\n  "file": "FerreteriaMonteMart-Setup.exe",\n  "sha256": "%s"\n}\n' "$VERSION" "$SUM" > ../descargas/escritorio.json
echo "Instalador $VERSION listo: descargas/FerreteriaMonteMart-Setup.exe ($(du -h ../descargas/FerreteriaMonteMart-Setup.exe | cut -f1))"
