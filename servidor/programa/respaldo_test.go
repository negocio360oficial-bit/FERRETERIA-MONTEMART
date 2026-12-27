package main

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func perfilDePrueba(t *testing.T, contenido string) string {
	t.Helper()
	perfil := filepath.Join(t.TempDir(), "Navegador")
	db := filepath.Join(carpetaDatosNavegador(perfil), "https_x_0.indexeddb.leveldb")
	if err := os.MkdirAll(db, 0o700); err != nil {
		t.Fatal(err)
	}
	for n, c := range map[string]string{"000003.log": contenido, "CURRENT": "MANIFEST-000001\n", "LOCK": ""} {
		if err := os.WriteFile(filepath.Join(db, n), []byte(c), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return perfil
}

func leer(t *testing.T, perfil string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(carpetaDatosNavegador(perfil), "https_x_0.indexeddb.leveldb", "000003.log"))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestRespaldoYRestauracion(t *testing.T) {
	perfil := perfilDePrueba(t, "ventas del lunes")
	destino := filepath.Join(t.TempDir(), "Respaldos MonteMart")
	lunes := time.Date(2026, 12, 28, 18, 30, 0, 0, time.Local)
	f, err := respaldar(perfil, destino, lunes)
	if err != nil || filepath.Base(f) != "MonteMart-2026-12-28_18-30-00.zip" {
		t.Fatalf("respaldo: %q %v", f, err)
	}
	if d, ok := fechaRespaldo(f); !ok || !d.Equal(lunes) {
		t.Fatalf("fecha del respaldo: %v %v", d, ok)
	}
	z, _ := zip.OpenReader(f)
	for _, e := range z.File {
		if filepath.Base(e.Name) == "LOCK" {
			t.Fatal("el archivo de bloqueo no debe ir en el respaldo")
		}
	}
	z.Close()

	// Se siguió trabajando; luego se restaura el respaldo del lunes.
	if err := os.WriteFile(filepath.Join(carpetaDatosNavegador(perfil), "https_x_0.indexeddb.leveldb", "000003.log"), []byte("ventas del martes"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := restaurar(f, perfil, lunes.Add(24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := leer(t, perfil); got != "ventas del lunes" {
		t.Fatalf("restaurado: %q", got)
	}
	// Lo que había queda aparte, por si hay que volver atrás.
	antes, _ := filepath.Glob(filepath.Join(perfil, "Default", "IndexedDB.antes-*"))
	if len(antes) != 1 {
		t.Fatalf("copia anterior: %v", antes)
	}
	if b, _ := os.ReadFile(filepath.Join(antes[0], "https_x_0.indexeddb.leveldb", "000003.log")); string(b) != "ventas del martes" {
		t.Fatalf("copia anterior: %q", b)
	}
}

func TestSeGuardanLosUltimos30(t *testing.T) {
	perfil := perfilDePrueba(t, "x")
	destino := t.TempDir()
	inicio := time.Date(2026, 1, 1, 8, 0, 0, 0, time.Local)
	// Un respaldo cortado por un apagón no estorba.
	if err := os.WriteFile(filepath.Join(destino, "MonteMart-2025-12-31_23-59-59.zip.tmp"), []byte("cortado"), 0o600); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 35; i++ {
		if _, err := respaldar(perfil, destino, inicio.Add(time.Duration(i)*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	l := respaldosEn(destino)
	if len(l) != 30 || filepath.Base(l[0]) != "MonteMart-2026-01-02_18-00-00.zip" || filepath.Base(l[29]) != "MonteMart-2026-01-01_13-00-00.zip" {
		t.Fatalf("quedaron %d: %s … %s", len(l), filepath.Base(l[0]), filepath.Base(l[len(l)-1]))
	}
	if tmp, _ := filepath.Glob(filepath.Join(destino, "*.tmp")); len(tmp) != 0 {
		t.Fatalf("quedaron restos: %v", tmp)
	}
}

func TestSinCopiaNoSeRespalda(t *testing.T) {
	f, err := respaldar(filepath.Join(t.TempDir(), "Navegador"), t.TempDir(), time.Now())
	if f != "" || err != nil {
		t.Fatalf("%q %v", f, err)
	}
}

func TestNoRestauraArchivosAjenosNiDañados(t *testing.T) {
	perfil := perfilDePrueba(t, "datos buenos")
	dir := t.TempDir()
	malo := filepath.Join(dir, "MonteMart-malo.zip")
	w, _ := os.Create(malo)
	z := zip.NewWriter(w)
	e, _ := z.Create("IndexedDB/../../fuera.txt")
	e.Write([]byte("no"))
	z.Close()
	w.Close()
	if err := restaurar(malo, perfil, time.Now()); err == nil {
		t.Fatal("restauró un archivo que sale de la carpeta")
	}
	dañado := filepath.Join(dir, "MonteMart-dañado.zip")
	os.WriteFile(dañado, []byte("PK no es un zip"), 0o600)
	if err := restaurar(dañado, perfil, time.Now()); err == nil {
		t.Fatal("restauró un archivo dañado")
	}
	if got := leer(t, perfil); got != "datos buenos" {
		t.Fatalf("la copia cambió: %q", got)
	}
}

func TestCarpetaDeRespaldosElegida(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(envCarpeta, dir)
	t.Setenv(envRespaldos, "")
	os.WriteFile(filepath.Join(dir, archivoCarpeta), []byte("  E:\\Mis respaldos \r\n"), 0o600)
	if got := carpetaRespaldos(); got != `E:\Mis respaldos` {
		t.Fatalf("carpeta: %q", got)
	}
}

func TestEsperaQueElNavegadorSuelteElPerfil(t *testing.T) {
	perfil := t.TempDir()
	if !esperarCierre(perfil, time.Second) {
		t.Fatal("sin lockfile el navegador está cerrado")
	}
	// Un lockfile que se puede borrar es un resto de un cierre brusco (con el navegador
	// abierto, Windows no deja borrarlo).
	os.WriteFile(filepath.Join(perfil, "lockfile"), nil, 0o600)
	if navegadorAbierto(perfil) {
		t.Fatal("lockfile suelto tomado como navegador abierto")
	}
}
