; Personalizacion del instalador NSIS de ReparApp Premium
; Wizard clasico: Bienvenida -> Modo de instalacion -> Carpeta -> Instalar -> Finalizar
; Finalizar: ejecutar la aplicacion y/o ver el LEEME.

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bienvenido a la instalacion de $(^Name)"
  !define MUI_WELCOMEPAGE_TEXT "Este asistente le guiara paso a paso en la instalacion de $(^Name) en su equipo.$\r$\n$\r$\nPulse Siguiente para continuar."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_RUN_TEXT "Ejecutar ReparApp Premium ahora"

  !define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\LEEME.txt"
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Ver LEEME (guia de instalacion y uso)"
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED

  !insertmacro MUI_PAGE_FINISH
!macroend
