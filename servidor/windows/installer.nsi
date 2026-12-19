; Ferretería MonteMart · SERVIDOR DE LA TIENDA (Windows 10/11, 64 bits).
; Instala el sistema completo en esta computadora para trabajar sin internet:
;  - PostgreSQL (solo escucha dentro de la computadora) + PostgREST + el servidor de la tienda,
;    como servicio de Windows que arranca solo con la computadora.
;  - La aplicación queda disponible en http://localhost:8080 y para las demás
;    computadoras de la tienda en http://<esta computadora>:8080
; Los datos quedan en C:\ProgramData\MonteMart Servidor (solo sistema y administradores).
; Desinstalar NO borra los datos.
; Compilar: ver build-windows.sh
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel admin
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"

!define APPNAME "Servidor de la tienda MonteMart"
!define SHORT "Ferretería MonteMart (tienda)"
!define URL "http://localhost:8080/"
!define PANEL "http://localhost:8080/servidor/"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MonteMartServidor"
!define DATA "$APPDATA\MonteMart Servidor"

Name "${APPNAME}"
OutFile "MonteMartServidor-Setup.exe"
InstallDir "$PROGRAMFILES64\MonteMart Servidor"
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=3082 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileDescription" "Instalador del ${APPNAME}"
VIAddVersionKey /LANG=3082 "CompanyName" "Ferretería MonteMart"
VIAddVersionKey /LANG=3082 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "LegalCopyright" "© Ferretería MonteMart"

Var Browser

!define MUI_ICON "icono.ico"
!define MUI_UNICON "icono.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Este asistente instalará el sistema completo de la ferretería en esta computadora para poder trabajar SIN INTERNET.$\r$\n$\r$\nUse una computadora que quede encendida mientras se trabaja. Las demás computadoras de la tienda (mismo router) se conectan a esta.$\r$\n$\r$\nAl terminar se abrirá la página para vincularlo con la nube (necesita internet solo esa vez)."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION OpenPanel
!define MUI_FINISHPAGE_RUN_TEXT "Abrir la página del servidor para vincularlo"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

!macro FindApp exe sub
  ${If} $Browser == ""
    ReadRegStr $Browser HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${exe}" ""
  ${EndIf}
  ${If} $Browser == ""
    ReadRegStr $Browser HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${exe}" ""
  ${EndIf}
  ${If} $Browser == ""
  ${AndIf} ${FileExists} "$PROGRAMFILES32\${sub}\${exe}"
    StrCpy $Browser "$PROGRAMFILES32\${sub}\${exe}"
  ${EndIf}
  ${If} $Browser == ""
  ${AndIf} ${FileExists} "$PROGRAMFILES64\${sub}\${exe}"
    StrCpy $Browser "$PROGRAMFILES64\${sub}\${exe}"
  ${EndIf}
  ${If} $Browser != ""
  ${AndIfNot} ${FileExists} "$Browser"
    StrCpy $Browser ""
  ${EndIf}
!macroend

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "El servidor de la tienda necesita Windows de 64 bits." /SD IDOK
    Abort
  ${EndIf}
  SetRegView 64
  StrCpy $Browser ""
  !insertmacro FindApp "msedge.exe" "Microsoft\Edge\Application"
  !insertmacro FindApp "chrome.exe" "Google\Chrome\Application"
FunctionEnd

Function OpenPanel
  ${If} $Browser != ""
    Exec '"$Browser" --app="${PANEL}"'
  ${Else}
    ExecShell "open" "${PANEL}"
  ${EndIf}
FunctionEnd

Section "Servidor" SecMain
  SetShellVarContext all
  ; Actualización: detiene el servicio anterior antes de reemplazar archivos.
  ${If} ${FileExists} "$INSTDIR\montemart-servidor.exe"
    DetailPrint "Deteniendo el servidor anterior…"
    nsExec::ExecToLog '"$INSTDIR\montemart-servidor.exe" desinstalar'
    Sleep 2000
  ${EndIf}

  SetOutPath "$INSTDIR"
  File "stage\montemart-servidor.exe"
  File "stage\postgrest.exe"
  File "icono.ico"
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

  ; Firewall: permite que las demás computadoras de la tienda se conecten al servidor.
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor"'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="MonteMart Servidor" dir=in action=allow protocol=TCP localport=8080 program="$INSTDIR\montemart-servidor.exe" profile=any'

  ; Servicio de Windows (arranca con la computadora y se reinicia solo si falla).
  DetailPrint "Instalando e iniciando el servicio…"
  nsExec::ExecToLog '"$INSTDIR\montemart-servidor.exe" instalar'
  Pop $0
  ${If} $0 != 0
    MessageBox MB_ICONEXCLAMATION "No se pudo iniciar el servicio del servidor (código $0).$\r$\nRevise ${DATA}\registros\servidor.log" /SD IDOK
  ${EndIf}

  ; Actualización automática: cada 15 minutos revisa si hay versión nueva publicada
  ; (la instala de noche, o enseguida si se pidió desde la página del servidor).
  nsExec::ExecToLog 'schtasks /Create /F /TN "MonteMartServidorActualizar" /SC MINUTE /MO 15 /RU SYSTEM /RL HIGHEST /TR "\"$INSTDIR\montemart-servidor.exe\" actualizar"'

  ; Accesos directos (para todos los usuarios de esta computadora).
  ${If} $Browser != ""
    CreateShortCut "$DESKTOP\${SHORT}.lnk" "$Browser" '--app="${URL}"' "$INSTDIR\icono.ico" 0 SW_SHOWMAXIMIZED "" "Abrir el sistema (servidor de la tienda, funciona sin internet)"
    CreateShortCut "$SMPROGRAMS\${SHORT}.lnk" "$Browser" '--app="${URL}"' "$INSTDIR\icono.ico" 0 SW_SHOWMAXIMIZED "" "Abrir el sistema (servidor de la tienda)"
    CreateShortCut "$SMPROGRAMS\Servidor de la tienda (estado).lnk" "$Browser" '--app="${PANEL}"' "$INSTDIR\icono.ico" 0 SW_SHOWNORMAL "" "Estado y vinculación del servidor de la tienda"
  ${Else}
    WriteINIStr "$DESKTOP\${SHORT}.url" "InternetShortcut" "URL" "${URL}"
    WriteINIStr "$SMPROGRAMS\Servidor de la tienda (estado).url" "InternetShortcut" "URL" "${PANEL}"
  ${EndIf}
  ; Restaurar un respaldo (pide permiso de administrador y confirmación escrita).
  CreateShortCut "$SMPROGRAMS\Servidor de la tienda (restaurar respaldo).lnk" "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -WindowStyle Hidden -Command $\"Start-Process -Verb RunAs -FilePath '$INSTDIR\montemart-servidor.exe' -ArgumentList 'restaurar','-pausa'$\"" "$INSTDIR\icono.ico" 0 SW_SHOWMINIMIZED "" "Restaurar un respaldo del servidor de la tienda"

  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  SetRegView 64
  WriteRegStr HKLM "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${REGKEY}" "Publisher" "Ferretería MonteMart"
  WriteRegStr HKLM "${REGKEY}" "DisplayIcon" "$INSTDIR\icono.ico"
  WriteRegStr HKLM "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKLM "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${REGKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::ExecToLog 'schtasks /Delete /F /TN "MonteMartServidorActualizar"'
  nsExec::ExecToLog '"$INSTDIR\montemart-servidor.exe" desinstalar'
  Sleep 2000
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="MonteMart Servidor"'
  Delete "$DESKTOP\${SHORT}.lnk"
  Delete "$DESKTOP\${SHORT}.url"
  Delete "$SMPROGRAMS\${SHORT}.lnk"
  Delete "$SMPROGRAMS\Servidor de la tienda (estado).lnk"
  Delete "$SMPROGRAMS\Servidor de la tienda (estado).url"
  Delete "$SMPROGRAMS\Servidor de la tienda (restaurar respaldo).lnk"
  ; Solo se borra la carpeta del programa si es la esperada. Los DATOS (ProgramData) se conservan.
  StrCpy $1 "$INSTDIR" "" -18
  ${If} $1 == "MonteMart Servidor"
    RMDir /r "$INSTDIR"
  ${EndIf}
  SetRegView 64
  DeleteRegKey HKLM "${REGKEY}"
  MessageBox MB_ICONINFORMATION "Se quitó el programa. Los datos de la tienda se conservan en:$\r$\n${DATA}" /SD IDOK
SectionEnd
