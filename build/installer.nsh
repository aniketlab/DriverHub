; ==============================================================================
; Driver Hub - Custom NSIS Configuration
; ==============================================================================

; Enforce interactive license agreement checkbox
; User must explicitly tick the checkbox to enable the Next / Install button
!define MUI_LICENSEPAGE_CHECKBOX

; Notify Windows Shell & Explorer icon cache after install/upgrade so Taskbar & Desktop shortcuts update immediately
!macro customInstall
  System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$appExe", p 0)'
  ${If} ${FileExists} "$newStartMenuLink"
    System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$newStartMenuLink", p 0)'
  ${EndIf}
  ${If} ${FileExists} "$newDesktopLink"
    System::Call 'shell32::SHChangeNotify(i 0x00002000, i 0x0005, w "$newDesktopLink", p 0)'
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, p 0, p 0)'
  ${If} ${FileExists} "$SYSDIR\ie4uinit.exe"
    nsExec::ExecToLog '"$SYSDIR\ie4uinit.exe" -show'
    Pop $0
  ${EndIf}
!macroend
