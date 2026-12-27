; Ferretería MonteMart para Windows, versión 4: programa liviano (ARQUITECTURA §12).
; Solo instala el programa que abre el sistema en su propia ventana (Edge con un perfil propio,
; donde la app guarda la copia para trabajar sin internet). Sin base de datos ni servicio.
;
; Si la computadora tiene el SERVIDOR DE LA TIENDA (versión 3), antes de tocar nada:
;   1. cierra las ventanas del sistema (para que nadie venda mientras tanto);
;   2. comprueba que el servidor haya enviado TODO a la nube (espera hasta 10 minutos);
;      si no puede, se detiene y la computadora sigue exactamente como estaba;
;   3. avisa a la nube que ese servidor se retira, y entonces quita el servicio y sus programas.
; Los datos del servidor (C:\ProgramData\MonteMart Servidor: base y respaldos) NO se borran.
; Instalación silenciosa: /S.  Compilar: ver build-programa.sh
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel admin
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"

!define APPNAME "Ferretería MonteMart"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FerreteriaMonteMart"
!define OLDREGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MonteMartServidor"
!define DATA "$APPDATA\MonteMart Servidor"

Name "${APPNAME}"
OutFile "FerreteriaMonteMart-Programa.exe"
InstallDir "$PROGRAMFILES64\Ferreteria MonteMart"
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=3082 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileDescription" "Instalador de ${APPNAME}"
VIAddVersionKey /LANG=3082 "CompanyName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "LegalCopyright" "© ${APPNAME}"

Var HayServidor

!define MUI_ICON "icono.ico"
!define MUI_UNICON "icono.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Este asistente instalará ${APPNAME} en esta computadora.$\r$\n$\r$\nEs el programa nuevo, liviano: abre el sistema en su propia ventana y, si la dueña lo activa en Configuración, sigue trabajando aunque se vaya el internet.$\r$\n$\r$\nSi esta computadora tenía el «servidor de la tienda», primero se comprueba que todo lo suyo ya esté en la nube (con internet tarda unos segundos). Se cerrarán las ventanas del sistema.$\r$\n$\r$\nPresione Siguiente para continuar."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION AbrirPrograma
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${APPNAME} ahora"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Function .onInit
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "FerreteriaMonteMartInstalador") p .r1 ?e'
  Pop $R0
  ${If} $R0 == 183
    MessageBox MB_ICONEXCLAMATION "El instalador de ${APPNAME} ya se está ejecutando. Espere a que termine." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "${APPNAME} necesita Windows de 64 bits." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext all
  ReadRegStr $0 HKLM "Software\FerreteriaMonteMart" "InstallDir"
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\*.*"
    StrCpy $INSTDIR $0
  ${ElseIf} ${FileExists} "$PROGRAMFILES64\MonteMart Servidor\montemart-servidor.exe"
    StrCpy $INSTDIR "$PROGRAMFILES64\MonteMart Servidor"
  ${EndIf}
  StrCpy $HayServidor "0"
  ${If} ${FileExists} "$INSTDIR\montemart-servidor.exe"
  ${OrIf} ${FileExists} "${DATA}\servidor.json"
    StrCpy $HayServidor "1"
  ${EndIf}
FunctionEnd

; El programa se abre sin permisos de administrador (a través del Explorador de Windows).
Function AbrirPrograma
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\montemart.exe"'
FunctionEnd

; Cierra las ventanas del sistema: el lanzador y las ventanas de Edge/Chrome que muestran el
; servidor de la tienda (127.0.0.1:8080) o el sistema en línea en modo aplicación.
Function CerrarVentanas
  DetailPrint "Cerrando las ventanas del sistema…"
  nsExec::ExecToLog 'taskkill /F /IM montemart.exe'
  nsExec::ExecToLog 'taskkill /F /IM FerreteriaMonteMart.exe'
  nsExec::ExecToLog `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe' or Name='chrome.exe'\" | Where-Object { $$_.CommandLine -match '--app=http://(127\.0\.0\.1|localhost):8080|--app=https://negocio360oficial-bit\.github\.io/FERRETERIA-MONTEMART' } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"`
FunctionEnd

; Retira el servidor de la tienda (versión 3) si ya envió todo. Si no, se detiene sin cambiar nada.
Function RetirarServidor
  ${If} $HayServidor != "1"
    Return
  ${EndIf}
  ; Si lo ejecuta la actualización automática del servidor (versión 3), su actualizador espera
  ; ver el servidor nuevo y si no, vuelve a instalar el anterior: se detiene antes de empezar.
  ; (Si este instalador se detiene más abajo, el servidor sigue tal cual y lo reintenta solo.)
  nsExec::ExecToLog 'taskkill /F /IM actualizador.exe'
  SetOutPath "$PLUGINSDIR"
  File /oname=montemart-nuevo.exe "stage\montemart.exe"
  DetailPrint "Comprobando que el servidor de la tienda haya enviado todo a la nube (hasta 10 minutos)…"
  nsExec::ExecToLog '"$PLUGINSDIR\montemart-nuevo.exe" -retirar-servidor -datos "${DATA}"'
  Pop $0
  ${If} $0 == 2
    MessageBox MB_ICONEXCLAMATION "El servidor de la tienda de esta computadora todavía tiene ventas u otros cambios sin enviar a la nube.$\r$\n$\r$\nNO se cambió nada: siga trabajando como siempre. Conecte la computadora a internet, espere unos minutos y vuelva a ejecutar este instalador.$\r$\n$\r$\nDetalles: ${DATA}\registros\retiro.log" /SD IDOK
    Call ReabrirAnterior
    Abort
  ${ElseIf} $0 == 4
    MessageBox MB_ICONEXCLAMATION "Todo estaba enviado, pero no se pudo avisar a la nube (¿se fue el internet?).$\r$\n$\r$\nNO se cambió nada. Revise el internet y vuelva a ejecutar este instalador." /SD IDOK
    Call ReabrirAnterior
    Abort
  ${ElseIf} $0 != 0
    MessageBox MB_ICONSTOP "No se pudo comprobar qué le falta enviar al servidor de la tienda (código $0).$\r$\n$\r$\nNO se cambió nada. Reinicie la computadora y vuelva a ejecutar este instalador; si sigue igual, llame a soporte.$\r$\n$\r$\nDetalles: ${DATA}\registros\retiro.log" /SD IDOK
    Call ReabrirAnterior
    Abort
  ${EndIf}

  ; Todo está en la nube: se quita el servidor (sus DATOS se conservan).
  DetailPrint "Quitando el servidor de la tienda (los datos se conservan en ${DATA})…"
  nsExec::ExecToLog 'schtasks /Delete /F /TN "MonteMartServidorActualizar"'
  Delete "${DATA}\actualizaciones\actualizador.exe"
  Delete "${DATA}\actualizaciones\anterior.exe"
  Delete "${DATA}\actualizaciones\instalado.exe"
  ${If} ${FileExists} "$INSTDIR\montemart-servidor.exe"
    nsExec::ExecToLog '"$INSTDIR\montemart-servidor.exe" desinstalar'
  ${EndIf}
  nsExec::ExecToLog 'sc.exe stop MonteMartServidor'
  nsExec::ExecToLog 'sc.exe delete MonteMartServidor'
  ${If} ${FileExists} "$INSTDIR\pgsql\bin\pg_ctl.exe"
  ${AndIf} ${FileExists} "${DATA}\basedatos\postmaster.pid"
    nsExec::ExecToLog '"$INSTDIR\pgsql\bin\pg_ctl.exe" -D "${DATA}\basedatos" -m fast -w -t 60 stop'
  ${EndIf}
  ; Lo que siga abierto desde la carpeta del programa se cierra a la fuerza.
  nsExec::ExecToLog `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "$$d='$INSTDIR\'; Get-Process | Where-Object { $$_.Path -and $$_.Path.StartsWith($$d, [StringComparison]::OrdinalIgnoreCase) } | Stop-Process -Force -ErrorAction SilentlyContinue"`
  Sleep 2000
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor (búsqueda)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Cajas"'
  ; Programas del servidor (no datos).
  Delete "$INSTDIR\montemart-servidor.exe"
  Delete "$INSTDIR\postgrest.exe"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\vc_redist.x64.exe"
  Delete "$INSTDIR\rol.txt"
  RMDir /r "$INSTDIR\pgsql"
  RMDir /r "$INSTDIR\app"
  Delete "$SMPROGRAMS\${APPNAME} (estado de esta computadora).lnk"
  Delete "$SMPROGRAMS\${APPNAME} (estado de la computadora principal).lnk"
  Delete "$SMPROGRAMS\${APPNAME} (restaurar respaldo).lnk"
  DeleteRegKey HKLM "${OLDREGKEY}"
  DeleteRegValue HKLM "Software\FerreteriaMonteMart" "Rol"
FunctionEnd

; Si no se pudo seguir, se vuelve a abrir el sistema de siempre.
Function ReabrirAnterior
  ${If} ${FileExists} "$INSTDIR\montemart.exe"
    Exec '"$WINDIR\explorer.exe" "$INSTDIR\montemart.exe"'
  ${EndIf}
FunctionEnd

; Accesos y registros de programas aún más viejos (versiones 1 y 2, por usuario).
Function QuitarAnteriores
  SetShellVarContext current
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  ReadRegStr $0 HKCU "Software\FerreteriaMonteMart" "InstallDir"
  ${If} $0 != ""
    StrCpy $1 "$0" "" -20
    ${If} $1 == "Ferreteria MonteMart"
    ${AndIf} $0 != $INSTDIR
      RMDir /r "$0"
    ${EndIf}
  ${EndIf}
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\FerreteriaMonteMart"
  DeleteRegKey HKCU "Software\FerreteriaMonteMart"
  SetShellVarContext all
  Delete "$DESKTOP\Ferretería MonteMart (tienda).lnk"
  Delete "$DESKTOP\Ferretería MonteMart (tienda).url"
  Delete "$SMPROGRAMS\Ferretería MonteMart (tienda).lnk"
  Delete "$SMPROGRAMS\Servidor de la tienda (estado).lnk"
  Delete "$SMPROGRAMS\Servidor de la tienda (estado).url"
  Delete "$SMPROGRAMS\Servidor de la tienda (restaurar respaldo).lnk"
FunctionEnd

Section "Programa" SecMain
  SetShellVarContext all
  Call CerrarVentanas
  Call RetirarServidor
  Call QuitarAnteriores
  SetShellVarContext all

  SetOutPath "$INSTDIR"
  File "stage\montemart.exe"
  File "icono.ico"

  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\montemart.exe" "" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Abrir el sistema de ${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\montemart.exe" "" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Abrir el sistema de ${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME} - Restaurar respaldo.lnk" "$INSTDIR\montemart.exe" "-restaurar" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Restaurar un respaldo de la copia de esta computadora"
  CreateShortCut "$SMSTARTUP\${APPNAME}.lnk" "$INSTDIR\montemart.exe" "" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Abrir el sistema de ${APPNAME} al encender"

  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  SetRegView 64
  WriteRegStr HKLM "Software\FerreteriaMonteMart" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\FerreteriaMonteMart" "Version" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayIcon" "$INSTDIR\icono.ico"
  WriteRegStr HKLM "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKLM "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${REGKEY}" "NoRepair" 1
SectionEnd

; Desinstalar quita el programa. La copia para trabajar sin internet vive en el perfil del
; navegador de cada usuario (%LOCALAPPDATA%\MonteMart\Navegador) y NO se borra, ni los
; respaldos («Respaldos MonteMart» en otra unidad del disco).
Section "Uninstall"
  SetShellVarContext all
  nsExec::ExecToLog 'taskkill /F /IM montemart.exe'
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$SMSTARTUP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME} - Restaurar respaldo.lnk"
  StrCpy $1 "$INSTDIR" "" -20
  StrCpy $2 "$INSTDIR" "" -18
  ${If} $1 == "Ferreteria MonteMart"
  ${OrIf} $2 == "MonteMart Servidor"
    Delete "$INSTDIR\montemart.exe"
    Delete "$INSTDIR\icono.ico"
    Delete "$INSTDIR\Desinstalar.exe"
    RMDir "$INSTDIR"
  ${EndIf}
  SetRegView 64
  DeleteRegKey HKLM "${REGKEY}"
  DeleteRegKey HKLM "Software\FerreteriaMonteMart"
  MessageBox MB_ICONINFORMATION "Se quitó el programa. Si esta computadora trabajaba sin internet, su copia se conserva; antes de desinstalar en forma definitiva, compruebe en Configuración que no le quede nada por enviar." /SD IDOK
SectionEnd
