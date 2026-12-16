$ErrorActionPreference = 'Stop'
$resourceDir = Join-Path $PSScriptRoot '..\src-tauri\resources'
$resourceDir = [System.IO.Path]::GetFullPath($resourceDir)
New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null

Write-Host 'Consultando os builds LGPL do FFmpeg para Windows x64...'
$release = Invoke-RestMethod -Uri 'https://api.github.com/repos/FFmpeg-Builds/FFmpeg-Builds/releases/tags/latest' -Headers @{ 'User-Agent' = 'Gula-Cut-build' }
$asset = $release.assets | Where-Object { $_.name -match 'win64-lgpl.*\.zip$' -and $_.name -notmatch 'shared|dev' } | Select-Object -First 1
$checksumsAsset = $release.assets | Where-Object { $_.name -eq 'checksums.sha256' } | Select-Object -First 1
if (-not $asset) { throw 'Não foi encontrado um pacote FFmpeg win64 LGPL estático no release mais recente do FFmpeg-Builds.' }
if (-not $checksumsAsset) { throw 'O release não publicou checksums.sha256; não é seguro baixar o runtime sem validar sua integridade.' }

$tempBase = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP }
$tempRoot = Join-Path $tempBase 'gula-cut-ffmpeg'
New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null
$archivePath = Join-Path $tempRoot $asset.name
$checksumPath = Join-Path $tempRoot 'checksums.sha256'
$extractPath = Join-Path $tempRoot 'extract'

Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archivePath
Invoke-WebRequest -Uri $checksumsAsset.browser_download_url -OutFile $checksumPath
$checksumLine = Get-Content $checksumPath | Where-Object { $_ -match [regex]::Escape($asset.name) } | Select-Object -First 1
if (-not $checksumLine) {
    throw "Não foi possível localizar o SHA-256 de $($asset.name) no arquivo de checksums."
}
$checksumMatch = [regex]::Match($checksumLine, '^\s*([A-Fa-f0-9]{64})\s+\*?')
if (-not $checksumMatch.Success) {
    throw "A linha de checksum de $($asset.name) está em formato inválido."
}
$expectedHash = $checksumMatch.Groups[1].Value.ToLowerInvariant()
$actualHash = (Get-FileHash -Path $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $expectedHash) {
    throw "Falha na verificação SHA-256 do FFmpeg. Esperado: $expectedHash; recebido: $actualHash"
}
Write-Host "SHA-256 do pacote FFmpeg validado: $actualHash"

if (Test-Path $extractPath) { Remove-Item $extractPath -Recurse -Force }
Expand-Archive -Path $archivePath -DestinationPath $extractPath -Force

$ffmpeg = Get-ChildItem -Path $extractPath -Recurse -Filter 'ffmpeg.exe' | Where-Object { $_.FullName -match '[\\/]bin[\\/]ffmpeg\.exe$' } | Select-Object -First 1
$ffprobe = Get-ChildItem -Path $extractPath -Recurse -Filter 'ffprobe.exe' | Where-Object { $_.FullName -match '[\\/]bin[\\/]ffprobe\.exe$' } | Select-Object -First 1
if (-not $ffmpeg -or -not $ffprobe) { throw 'O pacote baixado não contém ffmpeg.exe e ffprobe.exe.' }
Copy-Item $ffmpeg.FullName (Join-Path $resourceDir 'ffmpeg.exe') -Force
Copy-Item $ffprobe.FullName (Join-Path $resourceDir 'ffprobe.exe') -Force

$notice = @"
Gula Cut - FFmpeg runtime notice

Release: $($release.tag_name)
Archive: $($asset.name)
SHA-256: $actualHash
Source archive: $($asset.browser_download_url)
Build project: https://github.com/FFmpeg-Builds/FFmpeg-Builds
FFmpeg project: https://ffmpeg.org/
License information: https://ffmpeg.org/legal.html

The selected package is an LGPL build. The FFmpeg executable is launched as a
separate process by Gula Cut and is not linked into the Gula Cut Rust executable.
Review the exact package license and corresponding FFmpeg source obligations before
redistributing the application. Keep this notice with distributed copies.
"@
Set-Content -Path (Join-Path $resourceDir 'FFMPEG-NOTICE.txt') -Value $notice -Encoding UTF8
Write-Host "FFmpeg preparado e verificado: $($asset.name)"
