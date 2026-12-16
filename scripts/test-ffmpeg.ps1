$ErrorActionPreference = 'Stop'
$resourceDir = Join-Path $PSScriptRoot '..\src-tauri\resources'
$ffmpeg = Join-Path $resourceDir 'ffmpeg.exe'
$ffprobe = Join-Path $resourceDir 'ffprobe.exe'
if (-not (Test-Path $ffmpeg)) { throw "FFmpeg não encontrado: $ffmpeg" }
if (-not (Test-Path $ffprobe)) { throw "FFprobe não encontrado: $ffprobe" }

$tempFile = Join-Path $env:TEMP ("gula-cut-smoke-{0}.mp4" -f [guid]::NewGuid().ToString('N'))
try {
    Write-Host 'Verificando a versão do FFmpeg...'
    & $ffmpeg -hide_banner -version | Select-Object -First 1
    if ($LASTEXITCODE -ne 0) { throw 'FFmpeg não iniciou corretamente.' }

    Write-Host 'Gerando um vídeo de teste com vídeo e áudio...'
    & $ffmpeg -hide_banner -loglevel error -y `
        -f lavfi -i 'testsrc2=size=160x90:rate=24:duration=1' `
        -f lavfi -i 'sine=frequency=440:sample_rate=48000:duration=1' `
        -c:v mpeg4 -q:v 5 -pix_fmt yuv420p -c:a aac -b:a 96k `
        -movflags +faststart $tempFile
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tempFile)) { throw 'FFmpeg não conseguiu gerar o MP4 de teste.' }

    Write-Host 'Validando o arquivo gerado com FFprobe...'
    $streams = & $ffprobe -v error -show_entries stream=codec_type,codec_name -of csv=p=0 $tempFile
    if ($LASTEXITCODE -ne 0) { throw 'FFprobe não conseguiu ler o MP4 de teste.' }
    $joined = ($streams -join "`n")
    if ($joined -notmatch '(?m)(^|,)mpeg4,video(,|$)' -or $joined -notmatch '(?m)(^|,)aac,audio(,|$)') {
        throw "O MP4 de teste não contém os codecs esperados: $joined"
    }
    Write-Host 'FFmpeg/FFprobe passaram no teste de exportação MP4.'
}
finally {
    if (Test-Path $tempFile) { Remove-Item $tempFile -Force }
}
