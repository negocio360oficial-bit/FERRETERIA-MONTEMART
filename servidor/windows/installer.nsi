; Ferretería MonteMart para Windows (10/11, 64 bits): UN SOLO PROGRAMA para todas las computadoras.
; El instalador NO pregunta nada: cada computadora guarda su propia copia completa del sistema
; para trabajar sin internet (PostgreSQL, que solo escucha dentro de la computadora, + PostgREST +
; el programa de la tienda como servicio de Windows que arranca solo). La primera vez que se abre,
; se entra con el usuario y contraseña de la dueña o un administrador y la computadora se suma sola
; a las demás de la tienda (si no hay internet, espera a que vuelva). Cada una vende con su propia
; numeración y todas se ponen al día entre sí por medio de la nube.
; El sistema se abre en su propia ventana con el acceso directo «Ferretería MonteMart».
; Los datos quedan en C:\ProgramData\MonteMart Servidor (solo sistema y administradores).
; Desinstalar NO borra los datos.
; Instalación silenciosa: /S. Solo para casos especiales, /ROL=caja instala únicamente la ventana
; que trabaja con otra computadora de la tienda por el router (sin copia propia).
; Compilar: ver build-windows.sh
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel admin
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"

!define APPNAME "Ferretería MonteMart"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FerreteriaMonteMart"
!define OLDREGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MonteMartServidor"
!define DATA "$APPDATA\MonteMart Servidor"

Name "${APPNAME}"
OutFile "FerreteriaMonteMart-Setup.exe"
InstallDir "$PROGRAMFILES64\Ferreteria MonteMart"
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=3082 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileDescription" "Instalador de ${APPNAME}"
VIAddVersionKey /LANG=3082 "CompanyName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "LegalCopyright" "© ${APPNAME}"

Var Rol
Var YaPrincipal

!define MUI_ICON "icono.ico"
!define MUI_UNICON "icono.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Este asistente instalará ${APPNAME} en esta computadora.$\r$\n$\r$\nNo hay que elegir nada: esta computadora guarda su propia copia del sistema y sigue vendiendo aunque se vaya el internet. Cuando vuelve, se pone al día sola con el sistema en línea y con las demás computadoras de la tienda.$\r$\n$\r$\nPresione Siguiente para continuar."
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
  ; Un solo instalador a la vez (por ejemplo si se hizo doble clic dos veces).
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
  ; Instalación anterior: la carpeta del antiguo «Servidor de la tienda» o la de este programa.
  ReadRegStr $0 HKLM "Software\FerreteriaMonteMart" "InstallDir"
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\*.*"
    StrCpy $INSTDIR $0
  ${ElseIf} ${FileExists} "$PROGRAMFILES64\MonteMart Servidor\montemart-servidor.exe"
    StrCpy $INSTDIR "$PROGRAMFILES64\MonteMart Servidor"
  ${EndIf}
  StrCpy $YaPrincipal "0"
  ${If} ${FileExists} "$INSTDIR\montemart-servidor.exe"
  ${OrIf} ${FileExists} "${DATA}\servidor.json"
    StrCpy $YaPrincipal "1"
  ${EndIf}
  ; Todas las computadoras guardan su copia, salvo que se pida /ROL=caja (y nunca se le
  ; quita la copia a una computadora que ya la tiene).
  ${GetParameters} $1
  ClearErrors
  ${GetOptions} $1 "/ROL=" $Rol
  ${If} $Rol != "caja"
  ${OrIf} $YaPrincipal == "1"
    StrCpy $Rol "principal"
  ${EndIf}
FunctionEnd

; El programa se abre sin permisos de administrador (a través del Explorador de Windows).
Function AbrirPrograma
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\montemart.exe"'
FunctionEnd

; Actualización desde el programa anterior (versión 1): lo ejecuta con /S /RELANZAR.
Function .onInstSuccess
  ${If} ${Silent}
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/RELANZAR" $1
    ${IfNot} ${Errors}
      Call AbrirPrograma
    ${EndIf}
  ${EndIf}
FunctionEnd

; Antes de reemplazar archivos hay que cerrar TODO lo que los usa; si no, Windows no deja
; escribirlos («Error al abrir el archivo para escritura»). Se detiene el servicio, la tarea de
; actualización, PostgreSQL (de forma ordenada), PostgREST y el programa que abre la ventana.
Function DetenerTodo
  DetailPrint "Cerrando el programa anterior…"
  nsExec::ExecToLog 'schtasks /End /TN "MonteMartServidorActualizar"'
  nsExec::ExecToLog 'schtasks /Change /TN "MonteMartServidorActualizar" /DISABLE'
  nsExec::ExecToLog 'taskkill /F /IM montemart.exe'
  nsExec::ExecToLog 'taskkill /F /IM FerreteriaMonteMart.exe'
  ; El servicio solo se DETIENE (no se borra): se actualiza en su lugar al terminar.
  DetailPrint "Deteniendo el programa de la tienda…"
  nsExec::ExecToLog `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "Stop-Service -Name MonteMartServidor -Force -ErrorAction SilentlyContinue"`
  ${If} ${FileExists} "$INSTDIR\pgsql\bin\pg_ctl.exe"
  ${AndIf} ${FileExists} "${DATA}\basedatos\postmaster.pid"
    DetailPrint "Deteniendo la base de datos de la tienda…"
    nsExec::ExecToLog '"$INSTDIR\pgsql\bin\pg_ctl.exe" -D "${DATA}\basedatos" -m fast -w -t 60 stop'
  ${EndIf}
  ; Lo que siga abierto desde la carpeta del programa se cierra a la fuerza (hasta 30 s).
  StrCpy $R9 0
  ${Do}
    nsExec::ExecToStack `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "$$d='$INSTDIR\'; $$p=Get-Process | Where-Object { $$_.Path -and $$_.Path.StartsWith($$d, [StringComparison]::OrdinalIgnoreCase) }; $$p | Stop-Process -Force -ErrorAction SilentlyContinue; @($$p).Count"`
    Pop $0
    Pop $1
    StrCpy $1 $1 1
    ${If} $1 == "0"
    ${OrIf} $0 != "0"
      ${Break}
    ${EndIf}
    IntOp $R9 $R9 + 1
    ${If} $R9 >= 15
      ${Break}
    ${EndIf}
    Sleep 2000
  ${Loop}
  Sleep 1000
FunctionEnd

; Quita los accesos directos y registros de los programas anteriores (versión 2 por usuario y
; el «Servidor de la tienda» por separado).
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
  nsExec::Exec 'taskkill /F /IM "FerreteriaMonteMart.exe"'
  SetShellVarContext all
  Delete "$DESKTOP\Ferretería MonteMart (tienda).lnk"
  Delete "$DESKTOP\Ferretería MonteMart (tienda).url"
  Delete "$SMPROGRAMS\Ferretería MonteMart (tienda).lnk"
  Delete "$SMPROGRAMS\Servidor de la tienda (estado).lnk"
  Delete "$SMPROGRAMS\Servidor de la tienda (estado).url"
  Delete "$SMPROGRAMS\Servidor de la tienda (restaurar respaldo).lnk"
  DeleteRegKey HKLM "${OLDREGKEY}"
FunctionEnd

Section "Programa" SecMain
  SetShellVarContext all
  Call DetenerTodo
  Call QuitarAnteriores
  SetShellVarContext all

  SetOutPath "$INSTDIR"
  File "stage\montemart.exe"
  File "icono.ico"
  FileOpen $0 "$INSTDIR\rol.txt" w
  FileWrite $0 "$Rol"
  FileClose $0

  ${If} $Rol == "principal"
    Call InstalarPrincipal
  ${Else}
    nsExec::ExecToLog 'schtasks /Delete /F /TN "MonteMartServidorActualizar"'
    ; Caja: deja recibir la respuesta de la principal cuando la busca en la red.
    nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Cajas"'
    nsExec::ExecToLog 'netsh advfirewall firewall add rule name="MonteMart Cajas" dir=in action=allow protocol=UDP program="$INSTDIR\montemart.exe" profile=any'
  ${EndIf}

  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\montemart.exe" "" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Abrir el sistema de ${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$INSTDIR\montemart.exe" "" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Abrir el sistema de ${APPNAME}"
  ; Se abre solo al encender la computadora (para todos los usuarios de Windows).
  CreateShortCut "$SMSTARTUP\${APPNAME}.lnk" "$INSTDIR\montemart.exe" "" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Abrir el sistema de ${APPNAME} al encender"

  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  SetRegView 64
  WriteRegStr HKLM "Software\FerreteriaMonteMart" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "Software\FerreteriaMonteMart" "Rol" "$Rol"
  WriteRegStr HKLM "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayIcon" "$INSTDIR\icono.ico"
  WriteRegStr HKLM "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKLM "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${REGKEY}" "NoRepair" 1
SectionEnd

Function InstalarPrincipal
  SetOutPath "$INSTDIR"
  File "stage\montemart-servidor.exe"
  File "stage\postgrest.exe"
  File "stage\*.dll"
  SetOutPath "$INSTDIR\pgsql"
  File /r "stage\pgsql\*.*"
  ; La aplicación se reemplaza completa (sin archivos de versiones anteriores).
  RMDir /r "$INSTDIR\app"
  SetOutPath "$INSTDIR\app"
  File /r "stage\app\*.*"

  ; Librerías de Visual C++ que necesita PostgreSQL (instalador oficial de Microsoft).
  SetOutPath "$PLUGINSDIR"
  File "stage\vc_redist.x64.exe"
  DetailPrint "Instalando librerías de Visual C++…"
  ExecWait '"$PLUGINSDIR\vc_redist.x64.exe" /install /quiet /norestart' $0
  DetailPrint "Visual C++: código $0"

  ; Carpeta de datos: solo el sistema, administradores y la cuenta del servicio (NETWORK SERVICE).
  ; Los registros también los puede leer cualquier usuario (para soporte).
  CreateDirectory "${DATA}"
  CreateDirectory "${DATA}\registros"
  nsExec::ExecToLog 'icacls "${DATA}" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-20:(OI)(CI)M'
  nsExec::ExecToLog 'icacls "${DATA}\registros" /grant *S-1-5-32-545:(OI)(CI)RX'
  ; Actualizaciones: los instaladores guardados los escribe solo el sistema (la
  ; tarea programada); el servicio solo puede leer (no puede cambiar lo que se ejecuta).
  CreateDirectory "${DATA}\actualizaciones"
  nsExec::ExecToLog 'icacls "${DATA}\actualizaciones" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-20:(OI)(CI)RX'
  ; Copia de este instalador: si una actualización futura no arranca, se vuelve a esta versión.
  ${If} "$EXEPATH" != "${DATA}\actualizaciones\instalado.exe"
    Delete "${DATA}\actualizaciones\instalado.exe"
    CopyFiles /SILENT "$EXEPATH" "${DATA}\actualizaciones\instalado.exe"
  ${EndIf}

  ; Firewall: las cajas de la tienda se conectan a esta computadora (TCP 8080) y la buscan (UDP 8089).
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="MonteMart Servidor" dir=in action=allow protocol=TCP localport=8080 program="$INSTDIR\montemart-servidor.exe" profile=any'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor (búsqueda)"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="MonteMart Servidor (búsqueda)" dir=in action=allow protocol=UDP localport=8089 program="$INSTDIR\montemart-servidor.exe" profile=any'

  ; Servicio de Windows (arranca con la computadora y se reinicia solo si falla).
  DetailPrint "Instalando e iniciando el servicio…"
  nsExec::ExecToLog '"$INSTDIR\montemart-servidor.exe" instalar'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "No se pudo iniciar el programa de la tienda (código $0).$\r$\nRevise ${DATA}\registros\servidor.log" /SD IDOK
  ${EndIf}

  ; Actualización automática: cada 15 minutos revisa si hay versión nueva publicada
  ; (la instala de noche, o enseguida si se pidió desde la página de estado).
  nsExec::ExecToLog 'schtasks /Create /F /TN "MonteMartServidorActualizar" /SC MINUTE /MO 15 /RU SYSTEM /RL HIGHEST /TR "\"$INSTDIR\montemart-servidor.exe\" actualizar"'

  ; Estado de esta computadora y restauración de respaldos (menú Inicio).
  Delete "$SMPROGRAMS\${APPNAME} (estado de la computadora principal).lnk"
  CreateShortCut "$SMPROGRAMS\${APPNAME} (estado de esta computadora).lnk" "$INSTDIR\montemart.exe" "-estado" "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Estado, respaldos y actualizaciones"
  CreateShortCut "$SMPROGRAMS\${APPNAME} (restaurar respaldo).lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -WindowStyle Hidden -Command $\"Start-Process -Verb RunAs -FilePath '$INSTDIR\montemart-servidor.exe' -ArgumentList 'restaurar','-pausa'$\"" "$INSTDIR\icono.ico" 0 SW_SHOWMINIMIZED "" "Restaurar un respaldo de esta computadora"
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  ${If} ${FileExists} "$INSTDIR\montemart-servidor.exe"
    nsExec::ExecToLog 'schtasks /Delete /F /TN "MonteMartServidorActualizar"'
    nsExec::ExecToLog '"$INSTDIR\montemart-servidor.exe" desinstalar'
    Sleep 2000
  ${EndIf}
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor (búsqueda)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Cajas"'
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  Delete "$SMSTARTUP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME} (estado de la computadora principal).lnk"
  Delete "$SMPROGRAMS\${APPNAME} (estado de esta computadora).lnk"
  Delete "$SMPROGRAMS\${APPNAME} (restaurar respaldo).lnk"
  ; Solo se borra la carpeta del programa si es una de las esperadas. Los DATOS (ProgramData) se conservan.
  StrCpy $1 "$INSTDIR" "" -20
  StrCpy $2 "$INSTDIR" "" -18
  ${If} $1 == "Ferreteria MonteMart"
  ${OrIf} $2 == "MonteMart Servidor"
    RMDir /r "$INSTDIR"
  ${EndIf}
  SetRegView 64
  DeleteRegKey HKLM "${REGKEY}"
  DeleteRegKey HKLM "Software\FerreteriaMonteMart"
  ${If} ${FileExists} "${DATA}\servidor.json"
    MessageBox MB_ICONINFORMATION "Se quitó el programa. Los datos de la tienda se conservan en:$\r$\n${DATA}" /SD IDOK
  ${EndIf}
SectionEnd
