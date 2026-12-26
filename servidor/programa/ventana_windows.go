package main

import (
	"golang.org/x/sys/windows/registry"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

// navegador: Edge (viene con Windows) o Chrome, que abren el sistema en modo aplicación:
// ventana propia, sin barra de direcciones.
func navegador() string {
	for _, exe := range []string{"msedge.exe", "chrome.exe"} {
		for _, root := range []registry.Key{registry.CURRENT_USER, registry.LOCAL_MACHINE} {
			k, err := registry.OpenKey(root, `Software\Microsoft\Windows\CurrentVersion\App Paths\`+exe, registry.QUERY_VALUE)
			if err == nil {
				p, _, err := k.GetStringValue("")
				k.Close()
				if err == nil && existe(p) {
					return p
				}
			}
		}
	}
	for _, p := range []string{
		filepath.Join(os.Getenv("ProgramFiles(x86)"), `Microsoft\Edge\Application\msedge.exe`),
		filepath.Join(os.Getenv("ProgramFiles"), `Microsoft\Edge\Application\msedge.exe`),
		filepath.Join(os.Getenv("ProgramFiles"), `Google\Chrome\Application\chrome.exe`),
		filepath.Join(os.Getenv("ProgramFiles(x86)"), `Google\Chrome\Application\chrome.exe`),
		filepath.Join(os.Getenv("LOCALAPPDATA"), `Google\Chrome\Application\chrome.exe`),
	} {
		if existe(p) {
			return p
		}
	}
	return ""
}

func existe(p string) bool { st, err := os.Stat(p); return err == nil && !st.IsDir() }

// abrirVentana abre el sistema en modo aplicación con el perfil propio del programa
// (perfil = carpeta del navegador del programa: ahí vive la copia local).
func abrirVentana(url, perfil string) error {
	if b := navegador(); b != "" {
		return exec.Command(b, "--app="+url, "--user-data-dir="+perfil, "--no-first-run",
			"--no-default-browser-check", "--start-maximized").Start()
	}
	return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

// iniciarServicio arranca el servidor de la tienda (versión 3) si está detenido.
func iniciarServicio() error {
	return exec.Command("sc.exe", "start", "MonteMartServidor").Run()
}

var (
	user32      = syscall.NewLazyDLL("user32.dll")
	pMessageBox = user32.NewProc("MessageBoxW")
)

// mensaje muestra un aviso; con reintentar devuelve true si la persona pulsa «Reintentar».
func mensaje(titulo, texto string, reintentar bool) bool {
	t, _ := syscall.UTF16PtrFromString(titulo)
	m, _ := syscall.UTF16PtrFromString(texto)
	flags := uintptr(0x10 | 0x40000) // MB_ICONERROR | MB_TOPMOST
	if reintentar {
		flags |= 0x5 // MB_RETRYCANCEL
	}
	r, _, _ := pMessageBox.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), flags)
	return r == 4 // IDRETRY
}
