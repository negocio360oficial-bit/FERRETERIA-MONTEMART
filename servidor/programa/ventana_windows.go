package main

import (
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unicode/utf16"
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
// Devuelve con qué esperar a que se cierre (para el respaldo al cerrar).
func abrirVentana(url, perfil string) (func(), error) {
	if b := navegador(); b != "" {
		c := exec.Command(b, "--app="+url, "--user-data-dir="+perfil, "--no-first-run",
			"--no-default-browser-check", "--start-maximized")
		if err := c.Start(); err != nil {
			return nil, err
		}
		return func() { _ = c.Wait() }, nil
	}
	return nil, exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}

// iniciarServicio arranca el servidor de la tienda (versión 3) si está detenido.
func iniciarServicio() error {
	return exec.Command("sc.exe", "start", "MonteMartServidor").Run()
}

var (
	user32           = syscall.NewLazyDLL("user32.dll")
	pMessageBox      = user32.NewProc("MessageBoxW")
	comdlg32         = syscall.NewLazyDLL("comdlg32.dll")
	pGetOpenFileName = comdlg32.NewProc("GetOpenFileNameW")
	kernel32         = syscall.NewLazyDLL("kernel32.dll")
	pGetDriveType    = kernel32.NewProc("GetDriveTypeW")
)

// otrasUnidades: discos fijos (D:\, E:\…) distintos del de Windows, para guardar los respaldos.
func otrasUnidades() []string {
	sistema := strings.ToUpper(filepath.VolumeName(os.Getenv("SystemRoot")))
	if sistema == "" {
		sistema = "C:"
	}
	mask, err := windows.GetLogicalDrives()
	if err != nil {
		return nil
	}
	var l []string
	for i := 0; i < 26; i++ {
		if mask&(1<<uint(i)) == 0 {
			continue
		}
		u := string(rune('A'+i)) + ":"
		if u == sistema || u == "A:" || u == "B:" {
			continue
		}
		p, _ := syscall.UTF16PtrFromString(u + `\`)
		if t, _, _ := pGetDriveType.Call(uintptr(unsafe.Pointer(p))); t == 3 { // DRIVE_FIXED
			l = append(l, u+`\`)
		}
	}
	return l
}

// preguntar muestra Sí/No; devuelve true con «Sí».
func preguntar(titulo, texto string) bool {
	t, _ := syscall.UTF16PtrFromString(titulo)
	m, _ := syscall.UTF16PtrFromString(texto)
	r, _, _ := pMessageBox.Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), uintptr(0x4|0x20|0x40000)) // MB_YESNO | MB_ICONQUESTION | MB_TOPMOST
	return r == 6 // IDYES
}

type openFileName struct {
	lStructSize       uint32
	hwndOwner         uintptr
	hInstance         uintptr
	lpstrFilter       *uint16
	lpstrCustomFilter *uint16
	nMaxCustFilter    uint32
	nFilterIndex      uint32
	lpstrFile         *uint16
	nMaxFile          uint32
	lpstrFileTitle    *uint16
	nMaxFileTitle     uint32
	lpstrInitialDir   *uint16
	lpstrTitle        *uint16
	flags             uint32
	nFileOffset       uint16
	nFileExtension    uint16
	lpstrDefExt       *uint16
	lCustData         uintptr
	lpfnHook          uintptr
	lpTemplateName    *uint16
	pvReserved        uintptr
	dwReserved        uint32
	flagsEx           uint32
}

// elegirArchivo abre la ventana de Windows para elegir un respaldo (.zip).
func elegirArchivo(titulo, dir string) string {
	buf := make([]uint16, 1024)
	filtro := utf16.Encode([]rune("Respaldos de MonteMart (*.zip)\x00" + prefijoRespaldo + "*.zip\x00\x00"))
	t, _ := syscall.UTF16PtrFromString(titulo)
	d, _ := syscall.UTF16PtrFromString(dir)
	o := openFileName{lpstrFilter: &filtro[0], lpstrFile: &buf[0], nMaxFile: uint32(len(buf)), lpstrInitialDir: d, lpstrTitle: t,
		flags: 0x00001000 | 0x00000800 | 0x00080000 | 0x00000008} // OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_EXPLORER | OFN_NOCHANGEDIR
	o.lStructSize = uint32(unsafe.Sizeof(o))
	if r, _, _ := pGetOpenFileName.Call(uintptr(unsafe.Pointer(&o))); r == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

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
