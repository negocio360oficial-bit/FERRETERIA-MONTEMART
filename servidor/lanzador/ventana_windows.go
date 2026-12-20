package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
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

func abrirVentana(url string) error {
	if b := navegador(); b != "" {
		return exec.Command(b, "--app="+url, "--start-maximized").Start()
	}
	return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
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

// estadoServicio consulta el servicio del programa de la tienda sin pedir permisos de administrador.
// Devuelve "no_instalado", "detenido", "iniciando", "en_marcha", "deteniendo" o "desconocido",
// y un texto para soporte (ruta del programa, código de salida).
func estadoServicio() (string, string) {
	scm, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return "desconocido", "No se pudo consultar los servicios: " + err.Error()
	}
	defer windows.CloseServiceHandle(scm)
	nombre, _ := windows.UTF16PtrFromString("MonteMartServidor")
	h, err := windows.OpenService(scm, nombre, windows.SERVICE_QUERY_STATUS|windows.SERVICE_QUERY_CONFIG)
	if err != nil {
		if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
			return "no_instalado", "El servicio MonteMartServidor no está instalado."
		}
		return "desconocido", "No se pudo abrir el servicio: " + err.Error()
	}
	defer windows.CloseServiceHandle(h)
	var st windows.SERVICE_STATUS
	if err := windows.QueryServiceStatus(h, &st); err != nil {
		return "desconocido", "No se pudo leer el estado del servicio: " + err.Error()
	}
	det := fmt.Sprintf("Servicio MonteMartServidor: estado %d, código de salida %d/%d", st.CurrentState, st.Win32ExitCode, st.ServiceSpecificExitCode)
	var need uint32
	_ = windows.QueryServiceConfig(h, nil, 0, &need)
	if need > 0 {
		buf := make([]byte, need)
		cfg := (*windows.QUERY_SERVICE_CONFIG)(unsafe.Pointer(&buf[0]))
		if windows.QueryServiceConfig(h, cfg, need, &need) == nil {
			det += fmt.Sprintf("\nPrograma: %s\nInicio: %d", windows.UTF16PtrToString(cfg.BinaryPathName), cfg.StartType)
		}
	}
	switch st.CurrentState {
	case windows.SERVICE_STOPPED:
		return "detenido", det
	case windows.SERVICE_START_PENDING:
		return "iniciando", det
	case windows.SERVICE_RUNNING:
		return "en_marcha", det
	case windows.SERVICE_STOP_PENDING:
		return "deteniendo", det
	}
	return "desconocido", det
}
