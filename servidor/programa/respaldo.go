package main

// Respaldo automático al cerrar el programa (ARQUITECTURA §12.5).
//
// La copia para trabajar sin internet vive en el perfil del navegador del programa
// (Navegador\Default\IndexedDB). Al cerrar la ventana, y cuando el navegador ya soltó sus
// archivos, se guarda un .zip de esa carpeta en «Respaldos MonteMart» de otra unidad del
// disco (D:, E:…); se conservan los últimos 30. Restaurar pone de vuelta esa carpeta: al
// abrir, la app compara con la nube (motor.ts, revisarRespaldo) y envía lo que la nube no
// tenga, o rehace la copia desde la nube si el respaldo es más viejo.

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	carpetaRespaldosNombre = "Respaldos MonteMart"
	prefijoRespaldo        = "MonteMart-"
	formatoRespaldo        = "2006-01-02_15-04-05"
	respaldosGuardados     = 30
	envRespaldos           = "MONTEMART_RESPALDOS" // pruebas, o para elegir la carpeta
	archivoCarpeta         = "carpeta-respaldos.txt"
)

// carpetaDatosNavegador: lo que se respalda dentro del perfil (la base de la copia local y
// las ventas pendientes del modo de emergencia).
func carpetaDatosNavegador(perfil string) string {
	return filepath.Join(perfil, "Default", "IndexedDB")
}

// carpetaRespaldos: la elegida (variable o archivo carpeta-respaldos.txt junto a los datos del
// programa) o «Respaldos MonteMart» en la primera unidad fija que no sea la de Windows. Si la
// computadora tiene un solo disco, en Documentos.
func carpetaRespaldos() string {
	if d := strings.TrimSpace(os.Getenv(envRespaldos)); d != "" {
		return d
	}
	if b, err := os.ReadFile(filepath.Join(carpetaPrograma(), archivoCarpeta)); err == nil {
		if d := strings.TrimSpace(string(b)); d != "" {
			return d
		}
	}
	for _, u := range otrasUnidades() {
		d := filepath.Join(u, carpetaRespaldosNombre)
		if os.MkdirAll(d, 0o700) == nil && escribible(d) {
			return d
		}
	}
	casa, _ := os.UserHomeDir()
	return filepath.Join(casa, "Documents", carpetaRespaldosNombre)
}

func escribible(dir string) bool {
	f, err := os.CreateTemp(dir, ".prueba-*")
	if err != nil {
		return false
	}
	f.Close()
	os.Remove(f.Name())
	return true
}

// respaldar guarda el .zip y deja solo los últimos 30. Sin copia local no hace nada.
func respaldar(perfil, destino string, ahora time.Time) (string, error) {
	origen := carpetaDatosNavegador(perfil)
	if st, err := os.Stat(origen); err != nil || !st.IsDir() {
		return "", nil
	}
	if err := os.MkdirAll(destino, 0o700); err != nil {
		return "", err
	}
	// Restos de un respaldo cortado (se apagó la computadora mientras se guardaba).
	if viejos, _ := filepath.Glob(filepath.Join(destino, prefijoRespaldo+"*.zip.tmp")); len(viejos) > 0 {
		for _, v := range viejos {
			os.Remove(v)
		}
	}
	final := filepath.Join(destino, prefijoRespaldo+ahora.Format(formatoRespaldo)+".zip")
	tmp := final + ".tmp"
	if err := comprimir(origen, tmp, ahora); err != nil {
		os.Remove(tmp)
		return "", err
	}
	if err := os.Rename(tmp, final); err != nil {
		os.Remove(tmp)
		return "", err
	}
	podar(destino, respaldosGuardados)
	return final, nil
}

func comprimir(origen, archivo string, ahora time.Time) error {
	f, err := os.OpenFile(archivo, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	z := zip.NewWriter(f)
	nota, _ := z.Create("LEAME.txt")
	fmt.Fprintf(nota, "Respaldo de Ferretería MonteMart (copia para trabajar sin internet)\r\nGuardado: %s\r\nComputadora: %s\r\n"+
		"Para restaurarlo: menú Inicio, «Ferretería MonteMart - Restaurar respaldo».\r\n", ahora.Format("02/01/2006 15:04:05"), nombreEquipo())
	err = filepath.WalkDir(origen, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(origen, p)
		if rel == "." {
			return nil
		}
		nombre := "IndexedDB/" + filepath.ToSlash(rel)
		if d.IsDir() {
			_, err := z.Create(nombre + "/")
			return err
		}
		if d.Name() == "LOCK" {
			return nil // archivo de bloqueo de la base: no hace falta
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		h, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		h.Name, h.Method = nombre, zip.Deflate
		w, err := z.CreateHeader(h)
		if err != nil {
			return err
		}
		r, err := os.Open(p)
		if err != nil {
			return err
		}
		defer r.Close()
		_, err = io.Copy(w, r)
		return err
	})
	if err == nil {
		err = z.Close()
	} else {
		z.Close()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = probarZip(archivo)
	}
	return err
}

func nombreEquipo() string { n, _ := os.Hostname(); return n }

// probarZip: el respaldo se lee completo antes de darlo por bueno.
func probarZip(archivo string) error {
	z, err := zip.OpenReader(archivo)
	if err != nil {
		return err
	}
	defer z.Close()
	for _, f := range z.File {
		r, err := f.Open()
		if err != nil {
			return err
		}
		_, err = io.Copy(io.Discard, r)
		r.Close()
		if err != nil {
			return fmt.Errorf("respaldo dañado (%s): %w", f.Name, err)
		}
	}
	return nil
}

// respaldosEn: los respaldos de la carpeta, del más nuevo al más viejo.
func respaldosEn(dir string) []string {
	l, _ := filepath.Glob(filepath.Join(dir, prefijoRespaldo+"*.zip"))
	sort.Sort(sort.Reverse(sort.StringSlice(l))) // el nombre lleva la fecha: orden = antigüedad
	return l
}

func podar(dir string, quedan int) {
	for i, f := range respaldosEn(dir) {
		if i >= quedan {
			os.Remove(f)
		}
	}
}

// fechaRespaldo lee la fecha del nombre del archivo.
func fechaRespaldo(archivo string) (time.Time, bool) {
	b := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(archivo), prefijoRespaldo), ".zip")
	t, err := time.ParseInLocation(formatoRespaldo, b, time.Local)
	return t, err == nil
}

// restaurar pone el respaldo en el perfil del programa (con el programa cerrado). Lo que había
// queda aparte (IndexedDB.antes-FECHA, se guardan las últimas 3) por si hay que volver atrás.
func restaurar(archivo, perfil string, ahora time.Time) error {
	if err := probarZip(archivo); err != nil {
		return err
	}
	z, err := zip.OpenReader(archivo)
	if err != nil {
		return err
	}
	defer z.Close()
	hay := false
	for _, f := range z.File {
		n := filepath.ToSlash(f.Name)
		if n == "LEAME.txt" {
			continue
		}
		if !strings.HasPrefix(n, "IndexedDB/") || strings.Contains(n, "..") || strings.HasPrefix(n, "/") || strings.Contains(n, ":") {
			return errors.New("el archivo no es un respaldo de MonteMart")
		}
		hay = hay || !f.FileInfo().IsDir()
	}
	if !hay {
		return errors.New("el respaldo está vacío")
	}
	base := filepath.Join(perfil, "Default")
	if err := os.MkdirAll(base, 0o700); err != nil {
		return err
	}
	nueva := filepath.Join(base, "IndexedDB.restaurando")
	os.RemoveAll(nueva)
	for _, f := range z.File {
		n := filepath.ToSlash(f.Name)
		if n == "LEAME.txt" {
			continue
		}
		dst := filepath.Join(nueva, filepath.FromSlash(strings.TrimPrefix(n, "IndexedDB/")))
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(dst, 0o700); err != nil {
				return err
			}
			continue
		}
		if err := extraer(f, dst); err != nil {
			os.RemoveAll(nueva)
			return err
		}
	}
	actual := carpetaDatosNavegador(perfil)
	if _, err := os.Stat(actual); err == nil {
		if err := os.Rename(actual, filepath.Join(base, "IndexedDB.antes-"+ahora.Format(formatoRespaldo))); err != nil {
			os.RemoveAll(nueva)
			return fmt.Errorf("el programa parece estar abierto (%w)", err)
		}
	}
	if err := os.Rename(nueva, actual); err != nil {
		return err
	}
	antes, _ := filepath.Glob(filepath.Join(base, "IndexedDB.antes-*"))
	sort.Sort(sort.Reverse(sort.StringSlice(antes)))
	for i, a := range antes {
		if i >= 3 {
			os.RemoveAll(a)
		}
	}
	return nil
}

func extraer(f *zip.File, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return err
	}
	r, err := f.Open()
	if err != nil {
		return err
	}
	defer r.Close()
	w, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := io.Copy(w, r); err != nil {
		w.Close()
		return err
	}
	return w.Close()
}

// navegadorAbierto: el navegador del programa tiene su perfil en uso (archivo «lockfile» que
// Edge/Chrome mantienen abierto mientras corren y borran al cerrar).
func navegadorAbierto(perfil string) bool {
	p := filepath.Join(perfil, "lockfile")
	if _, err := os.Stat(p); err != nil {
		return false
	}
	return os.Remove(p) != nil // si se pudo borrar, era un resto de un cierre brusco
}

// esperarCierre espera a que el navegador suelte el perfil.
func esperarCierre(perfil string, max time.Duration) bool {
	fin := time.Now().Add(max)
	for {
		if !navegadorAbierto(perfil) {
			return true
		}
		if time.Now().After(fin) {
			return false
		}
		time.Sleep(500 * time.Millisecond)
	}
}

func anotar(linea string) {
	f, err := os.OpenFile(filepath.Join(carpetaPrograma(), "respaldos.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "%s %s\r\n", time.Now().Format("2006-01-02 15:04:05"), linea)
}

// respaldarAlCerrar: lo que hace el programa cuando se cierra su ventana.
func respaldarAlCerrar(perfil string) {
	// Si la ventana se abrió en un navegador que ya estaba abierto (se tocó el ícono dos veces),
	// el perfil sigue en uso: respalda el programa que lo abrió primero, al cerrarse.
	if !esperarCierre(perfil, 15*time.Second) {
		anotar("sin respaldo: el navegador del programa sigue abierto")
		return
	}
	destino := carpetaRespaldos()
	f, err := respaldar(perfil, destino, time.Now())
	switch {
	case err != nil:
		anotar("ERROR al respaldar en " + destino + ": " + err.Error())
	case f == "":
		anotar("sin respaldo: esta computadora no tiene copia guardada")
	default:
		anotar("respaldo guardado: " + f)
	}
}

// restaurarRespaldo: acceso «Restaurar respaldo» del menú Inicio.
func restaurarRespaldo(archivo string) {
	perfil := filepath.Join(carpetaPrograma(), "Navegador")
	if navegadorAbierto(perfil) {
		mensaje(titulo, "Cierre la ventana de Ferretería MonteMart y vuelva a intentarlo.", false)
		return
	}
	dir := carpetaRespaldos()
	if archivo == "" {
		archivo = elegirArchivo("Elija el respaldo que quiere restaurar", dir)
		if archivo == "" {
			return
		}
	}
	cuando := filepath.Base(archivo)
	if t, ok := fechaRespaldo(archivo); ok {
		cuando = t.Format("02/01/2006 a las 15:04")
	}
	if !preguntar(titulo, "Se va a restaurar la copia de esta computadora guardada el "+cuando+".\n\n"+
		"Al abrir el programa con internet, se envía a la nube lo que le falte y se pone al día solo. "+
		"Lo que se hizo en esta computadora después de esa fecha y no llegó a la nube se pierde.\n\n¿Restaurar?") {
		return
	}
	if err := restaurar(archivo, perfil, time.Now()); err != nil {
		anotar("ERROR al restaurar " + archivo + ": " + err.Error())
		mensaje(titulo, "No se pudo restaurar: "+err.Error(), false)
		return
	}
	anotar("respaldo restaurado: " + archivo)
	if preguntar(titulo, "Listo, se restauró el respaldo.\n\n¿Abrir Ferretería MonteMart ahora?") {
		abrir()
	}
}
