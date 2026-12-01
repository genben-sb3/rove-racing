# Rove Racing - one-click setup / start for Windows.
#   Setup-RoveRacing.bat       -> find Unreal, (prepare the car), compile, create content, start the game
#   Play-RoveRacing.bat        -> just start the game
#   Editor-RoveRacing.bat      -> open the project in the Unreal Editor
# Everything is logged to RoveRacing\Saved\RoveSetup.log - send that file to Claude if something fails.
param([string]$Mode = "setup")

$ErrorActionPreference = "Continue"  # native tools write warnings to stderr; we check exit codes ourselves
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjDir = Join-Path $Root "RoveRacing"
$UProject = Join-Path $ProjDir "RoveRacing.uproject"
$SavedDir = Join-Path $ProjDir "Saved"
New-Item -ItemType Directory -Force -Path $SavedDir | Out-Null
$Log = Join-Path $SavedDir "RoveSetup.log"
if ($Mode -eq "setup") { "" | Set-Content -Path $Log -Encoding UTF8 }

function Say([string]$text, [string]$color = "White") {
    Write-Host $text -ForegroundColor $color
    Add-Content -Path $Log -Encoding UTF8 -Value $text
}
function Fail([string]$text) {
    Say ""
    Say "FEHLER: $text" "Red"
    Say "Bitte schick Claude die Datei: $Log" "Yellow"
    Read-Host "Enter druecken zum Beenden"
    exit 1
}

# ------------------------------------------------------------------ 1. find Unreal Engine 5.6 / 5.7
function Find-Unreal {
    $candidates = @()
    $dat = "C:\ProgramData\Epic\UnrealEngineLauncher\LauncherInstalled.dat"
    if (Test-Path $dat) {
        try {
            $j = Get-Content $dat -Raw | ConvertFrom-Json
            foreach ($i in $j.InstallationList) {
                if ($i.AppName -match "^UE_(5\.\d+)$") { $candidates += [pscustomobject]@{ Ver = [version]$Matches[1]; Path = $i.InstallLocation } }
            }
        } catch { }
    }
    foreach ($base in @("C:\Program Files\Epic Games", "D:\Program Files\Epic Games", "D:\Epic Games", "E:\Epic Games")) {
        if (Test-Path $base) {
            Get-ChildItem $base -Directory -Filter "UE_5.*" | ForEach-Object {
                if ($_.Name -match "^UE_(5\.\d+)$") { $candidates += [pscustomobject]@{ Ver = [version]$Matches[1]; Path = $_.FullName } }
            }
        }
    }
    $ok = $candidates | Where-Object { $_.Ver -ge [version]"5.6" -and (Test-Path (Join-Path $_.Path "Engine\Binaries\Win64\UnrealEditor.exe")) } | Sort-Object Ver -Descending
    if ($ok) { return $ok[0] }
    return $null
}

Say "=== Rove Racing Setup ===" "Cyan"
$UE = Find-Unreal
if (-not $UE) {
    Say "Unreal Engine 5.6/5.7 wurde nicht automatisch gefunden." "Yellow"
    $p = Read-Host "Pfad zum Unreal-Ordner eingeben (z.B. C:\Program Files\Epic Games\UE_5.7)"
    if (-not (Test-Path (Join-Path $p "Engine\Binaries\Win64\UnrealEditor.exe"))) { Fail "Unter '$p' gibt es kein Engine\Binaries\Win64\UnrealEditor.exe" }
    $UE = [pscustomobject]@{ Ver = [version]"5.6"; Path = $p }
}
$UEPath = $UE.Path
$Editor = Join-Path $UEPath "Engine\Binaries\Win64\UnrealEditor.exe"
$EditorCmd = Join-Path $UEPath "Engine\Binaries\Win64\UnrealEditor-Cmd.exe"
Say "Unreal Engine $($UE.Ver) gefunden: $UEPath" "Green"

if ($Mode -eq "play") {
    Say "Starte Rove Racing ..." "Cyan"
    Start-Process -FilePath $Editor -ArgumentList "`"$UProject`" -game -windowed -ResX=1600 -ResY=900"
    exit 0
}
if ($Mode -eq "editor") {
    Start-Process -FilePath $Editor -ArgumentList "`"$UProject`""
    exit 0
}

# keep the project on the detected engine version (no "switch version" dialog)
$up = Get-Content $UProject -Raw
$up = $up -replace '"EngineAssociation":\s*"[^"]*"', ('"EngineAssociation": "' + "$($UE.Ver.Major).$($UE.Ver.Minor)" + '"')
Set-Content -Path $UProject -Value $up -NoNewline

# ------------------------------------------------------------------ 2. car model (optional)
$ExportDir = Join-Path $ProjDir "ThirdParty\rove_car_export"
$PrepScript = $null
foreach ($c in @((Join-Path $Root "..\tools\blender\rove_prepare_car.py"), (Join-Path $Root "tools\blender\rove_prepare_car.py"))) { if (Test-Path $c) { $PrepScript = (Resolve-Path $c).Path } }

if (Test-Path (Join-Path $ExportDir "SM_Body.fbx")) {
    Say "Automodell ist schon vorbereitet." "Green"
} else {
    # the downloaded model: unpacked folder or the zip, in ThirdParty or Downloads
    $searchDirs = @((Join-Path $ProjDir "ThirdParty"), (Join-Path $env:USERPROFILE "Downloads"), (Join-Path $env:USERPROFILE "Desktop"))
    $blend = $null
    foreach ($d in $searchDirs) {
        if (-not $blend -and (Test-Path $d)) {
            $f = Get-ChildItem $d -Recurse -Filter "Blender.blend" -ErrorAction SilentlyContinue | Where-Object { $_.DirectoryName -match "Monopost" } | Select-Object -First 1
            if ($f) { $blend = $f.FullName }
        }
    }
    if (-not $blend) {
        foreach ($d in $searchDirs) {
            if (-not $blend -and (Test-Path $d)) {
                $zip = Get-ChildItem $d -Filter "F1-2022-Monopost*.zip" -ErrorAction SilentlyContinue | Select-Object -First 1
                if ($zip) {
                    Say "Entpacke Blender.blend aus $($zip.Name) (nur diese Datei) ..."
                    Add-Type -AssemblyName System.IO.Compression.FileSystem
                    $z = [System.IO.Compression.ZipFile]::OpenRead($zip.FullName)
                    $entry = $z.Entries | Where-Object { $_.FullName -like "*Blender.blend" } | Select-Object -First 1
                    if ($entry) {
                        $dest = Join-Path $ProjDir "ThirdParty\F1-2022-Monopost-3D-Model"
                        New-Item -ItemType Directory -Force -Path $dest | Out-Null
                        $blend = Join-Path $dest "Blender.blend"
                        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $blend, $true)
                    }
                    $z.Dispose()
                }
            }
        }
    }
    $blender = Get-ChildItem "C:\Program Files\Blender Foundation" -Recurse -Filter "blender.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($blend -and $blender -and $PrepScript) {
        Say "Bereite das Automodell mit Blender vor (dauert ein paar Minuten) ..." "Cyan"
        New-Item -ItemType Directory -Force -Path $ExportDir | Out-Null
        & $blender.FullName -b $blend --python $PrepScript -- --out $ExportDir 2>&1 | ForEach-Object { "$_" } | Add-Content -Path $Log -Encoding UTF8
        if (-not (Test-Path (Join-Path $ExportDir "SM_Body.fbx"))) { Say "Automodell konnte nicht vorbereitet werden - es geht mit dem Platzhalter-Auto weiter." "Yellow" }
        else { Say "Automodell fertig." "Green" }
    } else {
        Say "Kein Automodell gefunden -> Platzhalter-Auto (das echte Modell kannst du spaeter nachruesten, siehe ANLEITUNG.txt)." "Yellow"
    }
}

# ------------------------------------------------------------------ 3a. Visual Studio C++ toolchain present?
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (Test-Path $vswhere) {
    $vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property displayName
    $vsAll = & $vswhere -all -products * -property displayName
    Add-Content -Path $Log -Encoding UTF8 -Value ("Visual Studio gefunden: " + ($vsAll -join ", "))
    if (-not $vs) {
        Say "Visual Studio ist installiert, aber ohne C++-Compiler." "Yellow"
        Say "So behebst du das:" "Yellow"
        Say "  1. 'Visual Studio Installer' im Startmenue oeffnen"
        Say "  2. Bei deinem Visual Studio auf 'Aendern' klicken"
        Say "  3. Arbeitsauslastung 'Spieleentwicklung mit C++' anhaken"
        Say "     (rechts muessen 'MSVC ... Buildtools' und ein 'Windows 11 SDK' angehakt sein)"
        Say "  4. 'Aendern' klicken, warten, dann dieses Setup nochmal starten"
        Fail "Kein C++-Compiler (MSVC) gefunden."
    }
    Say "Visual Studio C++ gefunden: $vs" "Green"
} else {
    Say "Visual Studio Installer nicht gefunden - ich versuche es trotzdem." "Yellow"
}

# ------------------------------------------------------------------ 3. compile the C++ project
Say ""
Say "Kompiliere das Projekt (beim ersten Mal 3-10 Minuten) ..." "Cyan"
$build = Join-Path $UEPath "Engine\Build\BatchFiles\Build.bat"
& $build RoveRacingEditor Win64 Development "-Project=$UProject" -WaitMutex -NoHotReload 2>&1 | ForEach-Object { "$_" } | Add-Content -Path $Log -Encoding UTF8
if ($LASTEXITCODE -ne 0) {
    Select-String -Path $Log -Pattern "error|Error:|fatal" | Select-Object -First 8 | ForEach-Object { Write-Host ("   " + $_.Line) -ForegroundColor Red }
    Fail "Das Kompilieren ist fehlgeschlagen."
}
Say "Kompilieren erfolgreich." "Green"

# ------------------------------------------------------------------ 4. materials, car import, level
Say ""
Say "Lege Materialien, Auto und Strecke an ..." "Cyan"
$py = Join-Path $ProjDir "Scripts\setup_project.py"
& $EditorCmd $UProject "-ExecutePythonScript=$py" -unattended -nosplash -stdout -FullStdOutLogOutput 2>&1 | ForEach-Object { "$_" } | Add-Content -Path $Log -Encoding UTF8
$okLine = Select-String -Path $Log -Pattern "\[Rove\] setup finished" -SimpleMatch:$false
if (-not $okLine) { Fail "Das Einrichten im Editor hat nicht geklappt." }
Say "Inhalte angelegt." "Green"
Select-String -Path $Log -Pattern "\[Rove\]" | ForEach-Object { Write-Host ("   " + $_.Line.Substring([Math]::Max(0, $_.Line.IndexOf("[Rove]")))) -ForegroundColor DarkGray }

# ------------------------------------------------------------------ 5. start
Say ""
Say "Fertig! Ab jetzt reicht ein Doppelklick auf Play-RoveRacing.bat." "Green"
Say "Hinweis: Der erste Start dauert laenger, Unreal kompiliert dann einmalig die Shader."
Read-Host "Enter druecken, um das Spiel zu starten"
Start-Process -FilePath $Editor -ArgumentList "`"$UProject`" -game -windowed -ResX=1600 -ResY=900"
