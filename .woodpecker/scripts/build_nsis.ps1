$ErrorActionPreference = 'Stop'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
$env:DEBUG = 'electron-builder'

$buildTarget = if ($env:BUILD_TARGET) { $env:BUILD_TARGET.ToLowerInvariant() } else { "all" }
$linuxFormatsRaw = if ($env:LINUX_FORMATS) { $env:LINUX_FORMATS.ToLowerInvariant() } else { "tar.gz,deb,appimage,rpm" }
$linuxFormats = $linuxFormatsRaw -split "," | ForEach-Object { $_.Trim() } | Where-Object { $_ }

$buildWin = ($buildTarget -eq "all" -or $buildTarget -eq "win")
$buildLinux = ($buildTarget -eq "all" -or $buildTarget -eq "linux")

if ($buildWin) {
  $prepackaged = Get-ChildItem -Path "Gaming/frontend/out" -Directory -Filter "*-win32-x64" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $prepackaged) {
    throw "No prepackaged app folder found under Gaming/frontend/out. Contents: $(Get-ChildItem -Path 'Gaming/frontend/out' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)"
  }
  Write-Host "Using prepackaged folder: $($prepackaged.FullName)"

  # Explicitly synchronize the full backend distribution into the prepackaged resources directory
  $backendDist = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../../Gaming/backend/dist/MissionControlBackend"))
  $targetBackend = Join-Path $prepackaged.FullName "resources/MissionControlBackend"
  if (Test-Path $backendDist) {
    Write-Host "Synchronizing full backend distribution to $targetBackend..."
    New-Item -ItemType Directory -Force -Path $targetBackend | Out-Null
    robocopy $backendDist $targetBackend /E /NFL /NDL /NJH /nc /ns /np | Out-Null
    if ($LASTEXITCODE -ge 8) {
      Write-Warning "robocopy backend to prepackaged returned exit code $LASTEXITCODE"
    }
  }
}

Push-Location Gaming/frontend
try {
  if ($buildWin) {
    Write-Host "[BUILD] Packaging Windows installers (NSIS, MSI, ZIP)..." -ForegroundColor Cyan
    npx electron-builder --prepackaged "$($prepackaged.FullName)" --win nsis msi zip --publish never
  }

  if ($buildLinux) {
    $linuxUnpacked = "out/dist/linux-unpacked"
    if ($env:SKIP_LINUX_DIR -eq "1" -and (Test-Path $linuxUnpacked)) {
      Write-Host "[BUILD] Reusing existing $linuxUnpacked (SKIP_LINUX_DIR=1)..." -ForegroundColor Yellow
    } else {
      Write-Host "[BUILD] Preparing Linux unpacked directory..." -ForegroundColor Yellow
      npx electron-builder --linux dir --publish never
    }

    if ($linuxFormats -contains "tar.gz") {
      Write-Host "[BUILD] Packaging Linux tarball (.tar.gz)..." -ForegroundColor Yellow
      python ../scripts/pack_tar_gz.py
    }
    if ($linuxFormats -contains "deb") {
      Write-Host "[BUILD] Packaging Linux Debian package (.deb)..." -ForegroundColor Cyan
      python ../scripts/pack_deb.py
    }
    if ($linuxFormats -contains "appimage") {
      Write-Host "[BUILD] Packaging Universal Linux package (.AppImage)..." -ForegroundColor Cyan
      python ../scripts/pack_appimage.py
    }
    if ($linuxFormats -contains "rpm") {
      Write-Host "[BUILD] Packaging Linux RPM package (.rpm)..." -ForegroundColor Cyan
      python ../scripts/pack_rpm.py
    }
  }
} finally {
  Pop-Location
}


