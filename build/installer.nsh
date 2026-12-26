; Runs before anything is installed. If this version or a newer one is already here,
; nothing is reinstalled: JARVIS opens, looks online for a newer version and says what he found.
; An older one is updated in place. Keys, settings and memory live elsewhere and are not touched.
!include WordFunc.nsh
!macro customInit
  ${IfNot} ${Silent}
  ${AndIfNot} ${isUpdated}
    ReadRegStr $R5 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${If} $R5 != ""
    ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${VersionCompare} "$R5" "${VERSION}" $R6
      ${If} $R6 != 2
        Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --from-installer'
        Quit
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; JARVIS normally waits in the tray, so close him without asking first.
; His files are always written completely or not at all, so nothing can be lost.
!macro customCheckAppRunning
  ${If} ${isUpdated}
    Sleep 1200
  ${EndIf}
  nsExec::Exec `"$CmdPath" /C taskkill /F /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
  Pop $0
  Sleep 700
!macroend
