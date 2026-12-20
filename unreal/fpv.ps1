<#
  Build, test and screenshot the Unreal project from a terminal.

    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 build   # compile the editor target
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 test    # run the FPV.* automation tests, no window
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 shot    # start the game, save FpvShot.png under Saved\Screenshots, quit
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 demo    # fly the scripted test flight, save FpvShot_fpv.png and FpvShot_chase.png, quit
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 core    # build and run the plain C++ core tests (CMake + Visual Studio)
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 editor  # open the project in the Unreal editor

  Finds Unreal 5.9 through the Epic launcher's registry entry.
#>
param([Parameter(Mandatory = $true)][ValidateSet('build', 'test', 'shot', 'demo', 'core', 'editor')][string]$Action)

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
  'demo' {
    $shots = Join-Path $PSScriptRoot 'FPVMissions\Saved\Screenshots'
    Get-ChildItem $shots -Recurse -Filter 'FpvShot_*.png' -ErrorAction SilentlyContinue | Remove-Item -Force
    $p = Start-Process $editor -ArgumentList "`"$project`" -game -windowed -ResX=1600 -ResY=900 -FpvDemo -nosplash -log" -PassThru
    if (-not $p.WaitForExit(570000)) { $p.Kill(); throw 'The game did not quit within 9.5 minutes' }
    $found = Get-ChildItem $shots -Recurse -Filter 'FpvShot_*.png' -ErrorAction SilentlyContinue
    if ($found) { $found | ForEach-Object { "Saved $($_.FullName)" } } else { throw 'No screenshot was saved' }
    $log = Join-Path $PSScriptRoot 'FPVMissions\Saved\Logs\FPVMissions.log'
    if (Test-Path $log) { Select-String -Path $log -Pattern 'LogFpv' | ForEach-Object { $_.Line } }
  }
  'core' {
    $src = Join-Path $PSScriptRoot 'core-tests'
    $out = Join-Path $PSScriptRoot 'FPVMissions\Intermediate\CoreTests'
    $cmake = Get-Command cmake -ErrorAction SilentlyContinue
    if (-not $cmake) {
      $vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -property installationPath
      $cmake = Join-Path $vs 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe'
    }
    & $cmake -S $src -B $out
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & $cmake --build $out --config Release
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & (Join-Path $out 'Release\core_tests.exe') (Join-Path $src 'traces')
    exit $LASTEXITCODE
  }
  'editor' {
    Start-Process $editor -ArgumentList "`"$project`""
  }
}
