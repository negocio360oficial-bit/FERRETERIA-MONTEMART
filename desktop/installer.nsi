; Ferretería MonteMart · programa para Windows (versión 2).
; No trae navegador propio: crea accesos directos que abren el sistema oficial en
; Microsoft Edge (o Google Chrome) en modo aplicación: ventana propia, sin barra del
; navegador. Usa el mismo motor que ya funciona en la computadora, se actualiza solo con
; Windows/Edge y el sistema se actualiza solo desde internet. Funciona sin internet después
; de abrirse una vez con conexión (service worker del sistema).
; Compilar: makensis -DVERSION=2.0.0 installer.nsi   (ver build.sh)
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define APPNAME "Ferretería MonteMart"
!define URL "https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/?escritorio=1"
!define OLDEXE "FerreteriaMonteMart.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FerreteriaMonteMart"

Name "${APPNAME}"
OutFile "FerreteriaMonteMart-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Ferreteria MonteMart"
InstallDirRegKey HKCU "Software\FerreteriaMonteMart" "InstallDir"
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=3082 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileDescription" "Instalador de ${APPNAME}"
VIAddVersionKey /LANG=3082 "CompanyName" "${APPNAME}"
VIAddVersionKey /LANG=3082 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=3082 "LegalCopyright" "© ${APPNAME}"

Var Browser

!define MUI_ICON "icono.ico"
!define MUI_UNICON "icono.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Este asistente instalará ${APPNAME} en su computadora.$\r$\n$\r$\nEl sistema se abre en su propia ventana usando Microsoft Edge, que ya viene con Windows. No necesita permisos de administrador.$\r$\n$\r$\nPresione Siguiente para continuar."
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_FUNCTION OpenApp
!define MUI_FINISHPAGE_RUN_TEXT "Abrir ${APPNAME} ahora"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

; Busca Edge (o Chrome) por el registro de Windows y en las carpetas habituales.
!macro FindApp exe sub
  ${If} $Browser == ""
    ReadRegStr $Browser HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${exe}" ""
  ${EndIf}
  ${If} $Browser == ""
    ReadRegStr $Browser HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${exe}" ""
  ${EndIf}
  ${If} $Browser == ""
  ${AndIf} ${FileExists} "$PROGRAMFILES32\${sub}\${exe}"
    StrCpy $Browser "$PROGRAMFILES32\${sub}\${exe}"
  ${EndIf}
  ${If} $Browser == ""
  ${AndIf} ${FileExists} "$PROGRAMFILES64\${sub}\${exe}"
    StrCpy $Browser "$PROGRAMFILES64\${sub}\${exe}"
  ${EndIf}
  ${If} $Browser == ""
  ${AndIf} ${FileExists} "$LOCALAPPDATA\${sub}\${exe}"
    StrCpy $Browser "$LOCALAPPDATA\${sub}\${exe}"
  ${EndIf}
  ${If} $Browser != ""
  ${AndIfNot} ${FileExists} "$Browser"
    StrCpy $Browser ""
  ${EndIf}
!macroend

Function .onInit
  StrCpy $Browser ""
  !insertmacro FindApp "msedge.exe" "Microsoft\Edge\Application"
  !insertmacro FindApp "chrome.exe" "Google\Chrome\Application"
  ${If} $Browser == ""
    MessageBox MB_ICONSTOP "No se encontró Microsoft Edge ni Google Chrome en esta computadora.$\r$\nInstale uno de los dos y vuelva a ejecutar este instalador."
    Abort
  ${EndIf}
FunctionEnd

Function OpenApp
  Exec '"$Browser" --app="${URL}"'
FunctionEnd

; Actualización desde la versión anterior del programa: la ejecuta con /S (silencioso) y
; /RELANZAR para volver a abrir el sistema al terminar.
Function .onInstSuccess
  ${If} ${Silent}
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/RELANZAR" $1
    ${IfNot} ${Errors}
      Call OpenApp
    ${EndIf}
  ${EndIf}
FunctionEnd

Section "Programa" SecMain
  SetShellVarContext current
  ; Quita la versión anterior (programa con navegador propio) si está instalada o abierta.
  nsExec::Exec 'taskkill /F /IM "${OLDEXE}"'
  Sleep 1000
  StrCpy $1 "$INSTDIR" "" -20
  ${If} $1 == "Ferreteria MonteMart"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\${OLDEXE}"
  ${EndIf}
  SetOutPath "$INSTDIR"
  File "icono.ico"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$Browser" '--app="${URL}"' "$INSTDIR\icono.ico" 0 SW_SHOWMAXIMIZED "" "Abrir el sistema de ${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}.lnk" "$Browser" '--app="${URL}"' "$INSTDIR\icono.ico" 0 SW_SHOWMAXIMIZED "" "Abrir el sistema de ${APPNAME}"
  WriteRegStr HKCU "Software\FerreteriaMonteMart" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\FerreteriaMonteMart" "Browser" "$Browser"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "Publisher" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\icono.ico"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMPROGRAMS\${APPNAME}.lnk"
  StrCpy $1 "$INSTDIR" "" -20
  ${If} $1 == "Ferreteria MonteMart"
    RMDir /r "$INSTDIR"
  ${Else}
    Delete "$INSTDIR\icono.ico"
    Delete "$INSTDIR\Desinstalar.exe"
  ${EndIf}
  DeleteRegKey HKCU "${REGKEY}"
  DeleteRegKey HKCU "Software\FerreteriaMonteMart"
SectionEnd
