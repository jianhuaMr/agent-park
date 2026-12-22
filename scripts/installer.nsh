; Extra steps of the Windows installer (electron-builder nsis.include).
;
; Uninstall: Agent Park takes its own hook entries out of Claude Code's settings.json (precise
; mode) and its login item out of the registry. An upgrade runs the old uninstaller with
; --updated: then both stay, the new version goes on using them.
; Kept on purpose: the data folder (%APPDATA%\Agent Park: settings, names, outfits, backups).

!macro customUnInstall
  ${ifNot} ${isUpdated}
    ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      nsExec::Exec /TIMEOUT=20000 `"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --remove-hooks`
      Pop $0
      Sleep 500
    ${endIf}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
  ${endIf}
!macroend
