; The notifications sparse package (src/providers/notifications/package.rs)
; lives in the app data folder. The exe's embedded manifest links it to that
; package, and Windows refuses to start the exe ("Unable to install") whenever
; the package is broken: its manifest is gone (uninstalling with "delete app
; data" wipes the folder but leaves the package registered) or no longer
; matches the registered version.

; Drops the package if its manifest is gone; the app registers it again when
; notifications are turned back on.
!macro DI_REMOVE_BROKEN_PACKAGE
  Push $0
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = Get-AppxPackage -Name DynamicIsland; if ($$p -and (-not $$p.InstallLocation -or -not (Test-Path (Join-Path $$p.InstallLocation 'AppxManifest.xml')))) { $$p | Remove-AppxPackage }"`
  Pop $0
  Pop $0
!macroend

; Registers the installed version over the package, pointing at the install
; folder. The app is closed here, so Windows applies it right away (from the
; running app it would be deferred, and the app couldn't start until it
; landed). If that fails, drops the package so the app still starts.
!macro DI_UPDATE_PACKAGE
  Push $0
  System::Call 'Kernel32::SetEnvironmentVariable(t "DI_INSTDIR", t "$INSTDIR")i'
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$p = Get-AppxPackage -Name DynamicIsland; if ($$p) { try { $$m = Join-Path $$p.InstallLocation 'AppxManifest.xml'; [xml]$$x = Get-Content -LiteralPath $$m -Raw -ErrorAction Stop; $$x.Package.Identity.Version = '${VERSIONWITHBUILD}'; $$x.Package.Applications.Application.Executable = '${MAINBINARYNAME}.exe'; $$x.Save($$m); Add-AppxPackage -Register $$m -ExternalLocation $$env:DI_INSTDIR -ForceUpdateFromAnyVersion -ErrorAction Stop } catch { $$p | Remove-AppxPackage } }"`
  Pop $0
  Pop $0
!macroend

; Repairs installations already broken by an earlier uninstall.
!macro NSIS_HOOK_PREINSTALL
  !insertmacro DI_REMOVE_BROKEN_PACKAGE
!macroend

; Also repairs installations broken by the in-app re-registration of older
; versions (registered version stuck behind the manifest's).
!macro NSIS_HOOK_POSTINSTALL
  !insertmacro DI_UPDATE_PACKAGE
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro DI_REMOVE_BROKEN_PACKAGE
!macroend
