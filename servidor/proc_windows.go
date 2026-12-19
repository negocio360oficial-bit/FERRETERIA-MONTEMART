//go:build windows

package main

import (
	"os/exec"
	"syscall"
)

// ocultarVentana evita que los programas auxiliares abran una consola.
func ocultarVentana(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000} // CREATE_NO_WINDOW
}
