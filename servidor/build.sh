#!/usr/bin/env bash
# Compila el servidor de la tienda (Linux para pruebas y Windows para el instalador).
# Copia las migraciones de supabase/migrations dentro del programa.
# Uso: bash servidor/build.sh [version]
set -euo pipefail
cd "$(dirname "$0")"
VERSION=${1:-desarrollo}
rm -rf sql/migraciones && mkdir -p sql/migraciones dist
cp ../supabase/migrations/*.sql sql/migraciones/
LDF="-s -w -X main.version=$VERSION"
CGO_ENABLED=0 go build -trimpath -ldflags "$LDF" -o dist/montemart-servidor .
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$LDF" -o dist/montemart-servidor.exe .
# El programa que abre la ventana del sistema (sin consola en Windows).
CGO_ENABLED=0 go build -trimpath -ldflags "$LDF" -o dist/montemart-lanzador ./lanzador
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "$LDF -H=windowsgui" -o dist/montemart.exe ./lanzador
ls -la dist
