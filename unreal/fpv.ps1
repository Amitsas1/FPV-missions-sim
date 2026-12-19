<#
  Build, test and screenshot the Unreal project from a terminal.

    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 build   # compile the editor target
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 test    # run the FPV.* automation tests, no window
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 shot    # start the game, save FpvShot.png under Saved\Screenshots, quit
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 editor  # open the project in the Unreal editor

  Finds Unreal 5.9 through the Epic launcher's registry entry.
#>
param([Parameter(Mandatory = $true)][ValidateSet('build', 'test', 'shot', 'editor')][string]$Action)

$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'FPVMissions\FPVMissions.uproject'
$engine = (Get-ItemProperty 'HKCU:\Software\Epic Games\Unreal Engine\Builds' -ErrorAction SilentlyContinue).'5.9'
if (-not $engine) { $engine = 'C:\Program Files\Epic Games\UE_5.9' }
$build = Join-Path $engine 'Engine\Build\BatchFiles\Build.bat'
$editor = Join-Path $engine 'Engine\Binaries\Win64\UnrealEditor.exe'
$editorCmd = Join-Path $engine 'Engine\Binaries\Win64\UnrealEditor-Cmd.exe'
if (-not (Test-Path $build)) { throw "Unreal 5.9 not found at $engine" }

switch ($Action) {
  'build' {
    & $build FPVMissionsEditor Win64 Development "-Project=$project" -WaitMutex -NoHotReload
    exit $LASTEXITCODE
  }
  'test' {
    & $editorCmd $project '-ExecCmds=Automation RunTests FPV; Quit' -unattended -nullrhi -nopause -nosplash -stdout -FullStdOutLogOutput
    exit $LASTEXITCODE
  }
  'shot' {
    # Unreal puts it in a per-platform folder (Saved\Screenshots\WindowsEditor\ when run from the editor build)
    $shots = Join-Path $PSScriptRoot 'FPVMissions\Saved\Screenshots'
    Get-ChildItem $shots -Recurse -Filter FpvShot.png -ErrorAction SilentlyContinue | Remove-Item -Force
    $p = Start-Process $editor -ArgumentList "`"$project`" -game -windowed -ResX=1600 -ResY=900 -FpvShot -nosplash -log" -PassThru
    if (-not $p.WaitForExit(570000)) { $p.Kill(); throw 'The game did not quit within 9.5 minutes' }
    $shot = Get-ChildItem $shots -Recurse -Filter FpvShot.png -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($shot) { "Saved $($shot.FullName)" } else { throw 'No screenshot was saved' }
  }
  'editor' {
    Start-Process $editor -ArgumentList "`"$project`""
  }
}
