#!/usr/bin/env bash
# Arma el instalador del programa liviano de Windows (versión 4, ARQUITECTURA §12): solo el
# programa que abre el sistema; sin PostgreSQL, PostgREST ni servicio. Requiere Go y makensis.
# Resultado: descargas/FerreteriaMonteMart-Programa.exe y descargas/programa.json.
# El instalador anterior (versión 3, FerreteriaMonteMart-Setup.exe, servidor.json y
# escritorio.json) NO se toca: los servidores de la tienda que aún existan lo siguen leyendo
# para su actualización automática, y no deben instalar la versión 4 solos (el paso al
# programa nuevo se hace a mano, con el instalador nuevo, que primero revisa lo pendiente).
# Uso: bash servidor/windows/build-programa.sh <version>
set -euo pipefail
cd "$(dirname "$0")"
VERSION=${1:?Indique la versión, p. ej. 4.0.0}
ROOT=$(cd ../.. && pwd)
STAGE=stage
rm -rf "$STAGE" && mkdir -p "$STAGE"
(cd .. && CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -X main.version=$VERSION -H=windowsgui" -o windows/$STAGE/montemart.exe ./programa)
makensis -V2 -DVERSION="$VERSION" programa.nsi
mkdir -p "$ROOT/descargas"
mv FerreteriaMonteMart-Programa.exe "$ROOT/descargas/"
SHA=$(sha256sum "$ROOT/descargas/FerreteriaMonteMart-Programa.exe" | cut -d' ' -f1)
printf '{"version":"%s","archivo":"FerreteriaMonteMart-Programa.exe","sha256":"%s"}\n' "$VERSION" "$SHA" > "$ROOT/descargas/programa.json"
rm -rf "$STAGE"
ls -la "$ROOT/descargas"
