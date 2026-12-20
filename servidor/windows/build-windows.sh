#!/usr/bin/env bash
# Arma el instalador único de Ferretería MonteMart para Windows (computadora principal o caja).
# Requiere: Go, makensis (apt-get install nsis), unzip y el sitio compilado (npm run build).
# Descarga (una vez, a servidor/dist/cache) y verifica por SHA-256:
#   PostgreSQL 16.6 (binarios oficiales EDB), PostgREST 12.2.3, Visual C++ Redistributable (Microsoft).
# Resultado: descargas/FerreteriaMonteMart-Setup.exe, descargas/servidor.json (lo lee la actualización
# automática de la computadora principal) y descargas/escritorio.json (lo lee el programa de la versión 1).
# Uso: bash servidor/windows/build-windows.sh <version>
set -euo pipefail
cd "$(dirname "$0")"
VERSION=${1:?Indique la versión, p. ej. 1.0.0}
ROOT=$(cd ../.. && pwd)
CACHE=../dist/cache
STAGE=stage
mkdir -p "$CACHE"

fetch() { # archivo url sha256 (vacío = no verificar: el vc_redist de Microsoft cambia de versión)
  local f="$CACHE/$1"
  [ -s "$f" ] || curl -sSL --max-time 1800 -o "$f" "$2"
  if [ -n "$3" ]; then echo "$3  $f" | sha256sum -c --quiet - || { echo "Suma SHA-256 distinta: $1"; rm -f "$f"; exit 1; }; fi
}
fetch pg.zip "https://get.enterprisedb.com/postgresql/postgresql-16.6-1-windows-x64-binaries.zip" 6a1bfb6435b13d9563ae481445c70ac2a19846bd8a430b12903b408eec300f9b
fetch pgrst.zip "https://github.com/PostgREST/postgrest/releases/download/v12.2.3/postgrest-v12.2.3-windows-x64.zip" a850cd1cf5b208972f4db2803656c645436ad333882480685e052d45706c1966
fetch vc_redist.x64.exe "https://aka.ms/vs/17/release/vc_redist.x64.exe" ""
if command -v osslsigncode >/dev/null; then
  { osslsigncode verify -in "$CACHE/vc_redist.x64.exe" 2>/dev/null || true; } | grep -q "O=Microsoft Corporation/CN=Microsoft Corporation" || { echo "vc_redist sin firma de Microsoft"; exit 1; }
fi

rm -rf "$STAGE" && mkdir -p "$STAGE/pgsql" "$STAGE/app"
# Servidor (con las migraciones actuales dentro).
bash ../build.sh "$VERSION" >/dev/null
cp ../dist/montemart-servidor.exe ../dist/montemart.exe "$STAGE/"
unzip -q -j -o "$CACHE/pgrst.zip" '*/postgrest.exe' -d "$STAGE"
cp "$CACHE/vc_redist.x64.exe" "$STAGE/"

# PostgreSQL recortado: sin pgAdmin, documentación, encabezados ni símbolos.
TMP=$(mktemp -d)
unzip -q "$CACHE/pg.zip" 'pgsql/bin/*' 'pgsql/lib/*' 'pgsql/share/*' -d "$TMP"
mkdir -p "$STAGE/pgsql/bin" "$STAGE/pgsql/lib"
for e in postgres initdb pg_ctl psql pg_dump pg_restore pg_isready; do cp "$TMP/pgsql/bin/$e.exe" "$STAGE/pgsql/bin/"; done
find "$TMP/pgsql/bin" -maxdepth 1 -name '*.dll' ! -name 'wx*' -exec cp {} "$STAGE/pgsql/bin/" \;
find "$TMP/pgsql/lib" -maxdepth 1 -name '*.dll' -exec cp {} "$STAGE/pgsql/lib/" \;
cp -r "$TMP/pgsql/share" "$STAGE/pgsql/"
find "$STAGE/pgsql/share/locale" -mindepth 1 -maxdepth 1 ! -name 'es' -exec rm -rf {} +
# PostgREST para Windows necesita LIBPQ.dll y sus librerías: van junto a postgrest.exe
# (además, el servidor le agrega pgsql\bin al PATH).
for d in libpq.dll libssl-3-x64.dll libcrypto-3-x64.dll libintl-9.dll libiconv-2.dll libwinpthread-1.dll; do
  cp "$TMP/pgsql/bin/$d" "$STAGE/" || { echo "Falta $d en PostgreSQL"; exit 1; }
done
rm -rf "$TMP"

# Aplicación: el mismo sitio que publica GitHub Pages.
cp "$ROOT/index.html" "$ROOT/sw.js" "$ROOT/version.json" "$ROOT/favicon.svg" "$STAGE/app/"
cp -r "$ROOT/assets" "$ROOT/brand" "$STAGE/app/"

makensis -V2 -DVERSION="$VERSION" installer.nsi
mkdir -p "$ROOT/descargas"
mv FerreteriaMonteMart-Setup.exe "$ROOT/descargas/"
rm -f "$ROOT/descargas/MonteMartServidor-Setup.exe"
SHA=$(sha256sum "$ROOT/descargas/FerreteriaMonteMart-Setup.exe" | cut -d' ' -f1)
printf '{"version":"%s","archivo":"FerreteriaMonteMart-Setup.exe","sha256":"%s"}\n' "$VERSION" "$SHA" > "$ROOT/descargas/servidor.json"
printf '{\n  "version": "%s",\n  "file": "FerreteriaMonteMart-Setup.exe",\n  "sha256": "%s"\n}\n' "$VERSION" "$SHA" > "$ROOT/descargas/escritorio.json"
rm -rf "$STAGE"
ls -la "$ROOT/descargas"
