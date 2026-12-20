<#
  Build, test and screenshot the Unreal project from a terminal.

    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 build   # compile the editor target
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 test    # run the FPV.* automation tests, no window
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 shot    # start the game, save FpvShot.png under Saved\Screenshots, quit
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 demo    # fly the scripted test flight, save FpvShot_*.png (controls, ground, fpv, chase, crash), quit
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 art     # build the art in Blender (unreal\art) and import it under Content\Art
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 village # build the village (Blender + Poly Haven + the editor) into Content\Art\Maps\Village
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 tour    # fly the camera through the village's viewpoints, save FpvTour_*.png, quit
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 core    # build and run the plain C++ core tests (CMake + Visual Studio)
    powershell -ExecutionPolicy Bypass -File unreal\fpv.ps1 editor  # open the project in the Unreal editor

  Finds Unreal 5.9 through the Epic launcher's registry entry, and Blender (art) on the PATH
  or where its installer puts it.
#>
param([Parameter(Mandatory = $true)][ValidateSet('build', 'test', 'shot', 'demo', 'art', 'village', 'tour', 'collide', 'core', 'editor')][string]$Action)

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
    $p = Start-Process $editor -ArgumentList "`"$project`" /Engine/Maps/Templates/Template_Default -game -windowed -ResX=1600 -ResY=900 -FpvDemo -nosplash -log" -PassThru
    if (-not $p.WaitForExit(570000)) { $p.Kill(); throw 'The game did not quit within 9.5 minutes' }
    $found = Get-ChildItem $shots -Recurse -Filter 'FpvShot_*.png' -ErrorAction SilentlyContinue
    if ($found) { $found | ForEach-Object { "Saved $($_.FullName)" } } else { throw 'No screenshot was saved' }
    $log = Join-Path $PSScriptRoot 'FPVMissions\Saved\Logs\FPVMissions.log'
    if (Test-Path $log) { Select-String -Path $log -Pattern 'LogFpv' | ForEach-Object { $_.Line } }
  }
  'art' {
    # generated, not hand-made: Blender scripts build the models, Unreal's importer brings them in.
    # Both write warnings to stderr, which Windows PowerShell would otherwise stop on: go by exit codes
    $ErrorActionPreference = 'Continue'
    $blender = (Get-Command blender -ErrorAction SilentlyContinue).Source
    if (-not $blender) {
      $blender = Get-ChildItem "$env:ProgramFiles\Blender Foundation" -Recurse -Filter blender.exe -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $blender) { throw 'Blender not found: winget install BlenderFoundation.Blender' }
    $out = Join-Path $PSScriptRoot 'FPVMissions\Saved\Art'
    New-Item -ItemType Directory -Force $out | Out-Null
    & $blender -b --factory-startup -P (Join-Path $PSScriptRoot 'art\drone\build_drone.py') -- $out
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $env:FPV_ART_DIR = $out
    & $editorCmd $project -run=pythonscript "-script=$(Join-Path $PSScriptRoot 'art\import_art.py')" -unattended -nosplash -nullrhi -stdout
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    if (-not (Test-Path (Join-Path $PSScriptRoot 'FPVMissions\Content\Art\Drone\Body\SM_DroneBody.uasset'))) { throw 'The import made no drone body' }
  }
  'village' {
    # Generated, not hand-made: layout.py (in Blender's Python) shapes the land and places everything,
    # kit.py models the houses, walls, cypresses, poles, cables and the far land, fetch.py downloads the
    # scanned Poly Haven surfaces and models (CC0), and level.py builds the level in the editor.
    $ErrorActionPreference = 'Continue'
    $blender = (Get-Command blender -ErrorAction SilentlyContinue).Source
    if (-not $blender) {
      $blender = Get-ChildItem "$env:ProgramFiles\Blender Foundation" -Recurse -Filter blender.exe -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
    }
    if (-not $blender) { throw 'Blender not found: winget install BlenderFoundation.Blender' }
    $art = Join-Path $PSScriptRoot 'art\village'
    $out = Join-Path $PSScriptRoot 'FPVMissions\Saved\Village'
    $ph = Join-Path $PSScriptRoot 'FPVMissions\Saved\PolyHaven'
    New-Item -ItemType Directory -Force $out, $ph | Out-Null
    & $blender -b --factory-startup --python-exit-code 1 -P (Join-Path $art 'kit.py') -- $out
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    if (-not (Test-Path (Join-Path $out 'far.glb'))) { throw 'kit.py made no far.glb' }
    & $blender -b --factory-startup --python-exit-code 1 -P (Join-Path $art 'fetch.py') -- $ph
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & $blender -b --factory-startup --python-exit-code 1 -P (Join-Path $art 'join_models.py') -- $ph
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    $env:FPV_VILLAGE_DIR = $out
    $env:FPV_POLYHAVEN_DIR = $ph
    # the full editor (landscapes need it), off screen; level.py closes it when done
    $log = Join-Path $PSScriptRoot 'FPVMissions\Saved\Logs\FPVMissions.log'
    $p = Start-Process $editor -ArgumentList "`"$project`" /Engine/Maps/Templates/Template_Default `"-ExecutePythonScript=$(Join-Path $art 'level.py')`" -unattended -nosplash -RenderOffScreen -log" -PassThru
    if (-not $p.WaitForExit(3600000)) { $p.Kill(); throw 'The editor did not finish within an hour' }
    if (Test-Path $log) { Select-String -Path $log -Pattern 'FPVVILLAGE|Error:' | Select-Object -Last 80 | ForEach-Object { $_.Line } }
    if (-not (Test-Path (Join-Path $PSScriptRoot 'FPVMissions\Content\Art\Maps\Village.umap'))) { throw 'No village level was saved' }
    if (-not (Select-String -Path $log -Pattern 'FPVVILLAGE done' -Quiet)) { throw 'level.py did not finish' }
  }
  'tour' {
    $shots = Join-Path $PSScriptRoot 'FPVMissions\Saved\Screenshots'
    Get-ChildItem $shots -Recurse -Filter 'FpvTour_*.png' -ErrorAction SilentlyContinue | Remove-Item -Force
    $p = Start-Process $editor -ArgumentList "`"$project`" /Game/Art/Maps/Village -game -windowed -ResX=1920 -ResY=1080 -FpvTour -nosplash -log" -PassThru
    if (-not $p.WaitForExit(900000)) { $p.Kill(); throw 'The tour did not finish within 15 minutes' }
    $found = Get-ChildItem $shots -Recurse -Filter 'FpvTour_*.png' -ErrorAction SilentlyContinue
    if ($found) { $found | ForEach-Object { "Saved $($_.FullName)" } } else { throw 'No screenshot was saved' }
    $log = Join-Path $PSScriptRoot 'FPVMissions\Saved\Logs\FPVMissions.log'
    if (Test-Path $log) { Select-String -Path $log -Pattern 'LogFpv' | ForEach-Object { $_.Line } }
  }
  'collide' {
    # the drone against the village: contacts with houses, the church and terrace walls, and flights into them
    $p = Start-Process $editor -ArgumentList "`"$project`" /Game/Art/Maps/Village -game -windowed -ResX=1280 -ResY=720 -FpvCollide -nosplash -log" -PassThru
    if (-not $p.WaitForExit(900000)) { $p.Kill(); throw 'The collision test did not finish within 15 minutes' }
    $log = Join-Path $PSScriptRoot 'FPVMissions\Saved\Logs\FPVMissions.log'
    if (Test-Path $log) { Select-String -Path $log -Pattern 'Collide|collision test' | ForEach-Object { $_.Line } }
    if (-not (Select-String -Path $log -Pattern 'Village collision test PASSED' -Quiet)) { throw 'Village collision test did not pass' }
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
