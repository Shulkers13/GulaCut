$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Calculate SHA-256 with the .NET cryptography API for compatibility across PowerShell editions.
function Get-Sha256Hex {
    param([Parameter(Mandatory = $true)][string]$Path)

    $sha256 = [System.Security.Cryptography.SHA256]::Create()
    $stream = $null
    try {
        $stream = [System.IO.File]::OpenRead($Path)
        $hashBytes = $sha256.ComputeHash($stream)
        return ([System.BitConverter]::ToString($hashBytes)).Replace('-', '').ToLowerInvariant()
    }
    finally {
        if ($null -ne $stream) { $stream.Dispose() }
        if ($null -ne $sha256) { $sha256.Dispose() }
    }
}

# Resolve paths from this script, never from the caller's current directory.
$repoRoot = Split-Path -Parent $PSScriptRoot
$resourceDir = Join-Path $repoRoot 'src-tauri\resources'
New-Item -ItemType Directory -Force -Path $resourceDir | Out-Null
$ffmpegPath = Join-Path $resourceDir 'ffmpeg.exe'
$ffprobePath = Join-Path $resourceDir 'ffprobe.exe'
$noticePath = Join-Path $resourceDir 'FFMPEG-NOTICE.txt'

Write-Host "Gula Cut repository: $repoRoot"
Write-Host "FFmpeg destination: $resourceDir"

# Avoid downloading the 170+ MiB archive again when the files are already ready.
$existingReady = (Test-Path $ffmpegPath) -and (Test-Path $ffprobePath)
if ($existingReady) {
    $ffmpegInfo = Get-Item $ffmpegPath
    $ffprobeInfo = Get-Item $ffprobePath
    if ($ffmpegInfo.Length -gt 1MB -and $ffprobeInfo.Length -gt 1MB) {
        if (-not (Test-Path $noticePath)) {
            Set-Content -Path $noticePath -Encoding UTF8 -Value 'FFmpeg LGPL runtime. See https://ffmpeg.org/legal.html and the FFmpeg-Builds project for license details.'
        }
        Write-Host 'FFmpeg and FFprobe já existem e têm tamanho válido. Download ignorado.'
        Write-Host "ffmpeg.exe: $($ffmpegInfo.Length) bytes"
        Write-Host "ffprobe.exe: $($ffprobeInfo.Length) bytes"
        exit 0
    }
}

$headers = @{ 'User-Agent' = 'Gula-Cut-GitHub-Actions' }
$releaseApi = 'https://api.github.com/repos/FFmpeg-Builds/FFmpeg-Builds/releases/tags/latest'
Write-Host "Consultando release LGPL em $releaseApi"
$release = Invoke-RestMethod -Uri $releaseApi -Headers $headers -Method Get

# Prefer the stable alias asset; fall back to the latest non-shared x64 LGPL archive.
$asset = $release.assets | Where-Object { $_.name -eq 'ffmpeg-master-latest-win64-lgpl.zip' } | Select-Object -First 1
if (-not $asset) {
    $asset = $release.assets |
        Where-Object { $_.name -match 'win64-lgpl.*\.zip$' -and $_.name -notmatch 'shared|dev' } |
        Select-Object -First 1
}
$checksumsAsset = $release.assets | Where-Object { $_.name -eq 'checksums.sha256' } | Select-Object -First 1
if (-not $asset) { throw 'O release latest não contém um pacote Windows x64 LGPL estático.' }

$tempBase = if ($env:RUNNER_TEMP) { $env:RUNNER_TEMP } else { $env:TEMP }
if (-not $tempBase) { $tempBase = [System.IO.Path]::GetTempPath() }
$tempRoot = Join-Path $tempBase 'gula-cut-ffmpeg'
$extractPath = Join-Path $tempRoot 'extract'
New-Item -ItemType Directory -Force -Path $tempRoot | Out-Null
$archivePath = Join-Path $tempRoot $asset.name
$checksumPath = Join-Path $tempRoot 'checksums.sha256'

Write-Host "Baixando $($asset.name)"
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $archivePath -Headers $headers

# GitHub's release API may expose a digest directly. Prefer it; otherwise read
# the release checksum file. A missing checksum is treated as a hard failure.
$expectedHash = $null
if ($asset.digest -and $asset.digest -match '^sha256:([A-Fa-f0-9]{64})$') {
    $expectedHash = $Matches[1].ToLowerInvariant()
}
if (-not $expectedHash) {
    if (-not $checksumsAsset) {
        throw 'O release não publicou digest SHA-256 nem checksums.sha256; download sem validação não será aceito.'
    }
    Invoke-WebRequest -Uri $checksumsAsset.browser_download_url -OutFile $checksumPath -Headers $headers
    $checksumLine = Get-Content -LiteralPath $checksumPath | Where-Object {
        $_.Contains($asset.name)
    } | Select-Object -First 1
    if (-not $checksumLine) {
        throw "Não foi encontrado o SHA-256 de $($asset.name) em checksums.sha256."
    }
    $checksumMatch = [regex]::Match($checksumLine, '^\s*([A-Fa-f0-9]{64})\s+\*?')
    if (-not $checksumMatch.Success) { throw "Checksum inválido para $($asset.name): $checksumLine" }
    $expectedHash = $checksumMatch.Groups[1].Value.ToLowerInvariant()
}
$actualHash = Get-Sha256Hex -Path $archivePath
if ($actualHash -ne $expectedHash) {
    throw "Falha na verificação SHA-256 do FFmpeg. Esperado: $expectedHash; recebido: $actualHash"
}
Write-Host "SHA-256 validado: $actualHash"

if (Test-Path $extractPath) { Remove-Item $extractPath -Recurse -Force }
New-Item -ItemType Directory -Force -Path $extractPath | Out-Null

# Use the .NET ZIP and directory APIs to avoid dependencies on optional PowerShell modules.
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($archivePath, $extractPath)

$ffmpeg = $null
$ffprobe = $null
$ffmpegCandidates = [System.IO.Directory]::GetFiles($extractPath, 'ffmpeg.exe', [System.IO.SearchOption]::AllDirectories)
$ffprobeCandidates = [System.IO.Directory]::GetFiles($extractPath, 'ffprobe.exe', [System.IO.SearchOption]::AllDirectories)
foreach ($candidate in $ffmpegCandidates) {
    if ((Split-Path -Leaf (Split-Path -Parent $candidate)) -ieq 'bin') { $ffmpeg = $candidate; break }
}
foreach ($candidate in $ffprobeCandidates) {
    if ((Split-Path -Leaf (Split-Path -Parent $candidate)) -ieq 'bin') { $ffprobe = $candidate; break }
}
if (-not $ffmpeg -or -not $ffprobe) {
    throw "O ZIP baixado não contém bin\ffmpeg.exe e bin\ffprobe.exe. Pasta extraída: $extractPath"
}

Copy-Item -LiteralPath $ffmpeg -Destination $ffmpegPath -Force
Copy-Item -LiteralPath $ffprobe -Destination $ffprobePath -Force

foreach ($path in @($ffmpegPath, $ffprobePath)) {
    if (-not (Test-Path $path)) { throw "O binário não foi copiado para o caminho exigido pelo Tauri: $path" }
    if ((Get-Item $path).Length -le 1MB) { throw "O binário baixado parece incompleto: $path" }
}

$notice = @"
Gula Cut - FFmpeg runtime notice

Release: $($release.tag_name)
Archive: $($asset.name)
SHA-256: $actualHash
Source archive: $($asset.browser_download_url)
Build project: https://github.com/FFmpeg-Builds/FFmpeg-Builds
FFmpeg project: https://ffmpeg.org/
License information: https://ffmpeg.org/legal.html

The selected package is an LGPL build. FFmpeg is launched as a separate process
by Gula Cut. Review the exact package license and corresponding source obligations
before redistributing the application. Keep this notice with distributed copies.
"@
Set-Content -Path $noticePath -Value $notice -Encoding UTF8

Write-Host 'Validando os executáveis instalados no caminho esperado pelo Tauri...'
& $ffmpegPath -hide_banner -version | Select-Object -First 1
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg.exe foi copiado, mas não iniciou corretamente.' }
& $ffprobePath -hide_banner -version | Select-Object -First 1
if ($LASTEXITCODE -ne 0) { throw 'ffprobe.exe foi copiado, mas não iniciou corretamente.' }

Write-Host 'FFmpeg preparado com sucesso. Arquivos exigidos pelo Tauri:'
Get-Item $ffmpegPath, $ffprobePath, $noticePath | Select-Object FullName, Length
