use base64::Engine as _;
use serde::{Deserialize, Serialize};
use std::{fs::{self, OpenOptions}, path::PathBuf, process::Command, time::{SystemTime, UNIX_EPOCH}};
use tauri::{path::BaseDirectory, Manager};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportOptions {
    pub mode: String,
    pub format: String,
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub bitrate: u32,
    pub audio_bitrate: u32,
}

fn unique_id() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    format!("{}-{nanos}", std::process::id())
}

fn cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| format!("Pasta temporária indisponível: {e}"))?.join("exports");
    fs::create_dir_all(&dir).map_err(|e| format!("Não foi possível criar a pasta temporária: {e}"))?;
    Ok(dir)
}

fn upload_path(app: &tauri::AppHandle, upload_id: &str) -> Result<PathBuf, String> {
    if upload_id.is_empty() || upload_id.len() > 100 || !upload_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Identificador de exportação inválido.".into());
    }
    Ok(cache_dir(app)?.join(format!("{upload_id}.webm")))
}


#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeMetadata {
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub has_video: bool,
    pub has_audio: bool,
}

pub fn probe_media(app: &tauri::AppHandle, media_path: &str) -> Result<ProbeMetadata, String> {
    let data_dir = app.path().app_data_dir().map_err(|e| format!("Pasta de dados indisponível: {e}"))?;
    let allowed_root = data_dir.canonicalize().map_err(|e| format!("Pasta de dados ainda não foi criada: {e}"))?;
    let target = PathBuf::from(media_path).canonicalize().map_err(|e| format!("Arquivo de mídia não encontrado: {e}"))?;
    if !target.starts_with(&allowed_root) { return Err("O arquivo solicitado não está na biblioteca local do Gula Cut.".into()); }
    let ffprobe = resolve_binary(app, "ffprobe.exe", "ffprobe");
    let output = Command::new(&ffprobe)
        .args(["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,duration", "-of", "json"])
        .arg(&target).output().map_err(|e| format!("Não foi possível executar FFprobe: {e}"))?;
    if !output.status.success() {
        return Err(format!("FFprobe não conseguiu analisar a mídia: {}", String::from_utf8_lossy(&output.stderr).trim()));
    }
    let info: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|e| format!("Resposta inválida do FFprobe: {e}"))?;
    let streams = info.get("streams").and_then(serde_json::Value::as_array).cloned().unwrap_or_default();
    let video = streams.iter().find(|s| s.get("codec_type").and_then(serde_json::Value::as_str) == Some("video"));
    let audio = streams.iter().any(|s| s.get("codec_type").and_then(serde_json::Value::as_str) == Some("audio"));
    let duration = info.get("format").and_then(|f| f.get("duration")).and_then(serde_json::Value::as_str)
        .and_then(|v| v.parse::<f64>().ok()).filter(|v| v.is_finite() && *v > 0.0)
        .or_else(|| streams.iter().filter_map(|s| s.get("duration").and_then(serde_json::Value::as_str).and_then(|v| v.parse::<f64>().ok())).find(|v| v.is_finite() && *v > 0.0))
        .unwrap_or(0.0);
    Ok(ProbeMetadata {
        duration,
        width: video.and_then(|v| v.get("width")).and_then(serde_json::Value::as_u64).unwrap_or(0) as u32,
        height: video.and_then(|v| v.get("height")).and_then(serde_json::Value::as_u64).unwrap_or(0) as u32,
        has_video: video.is_some(),
        has_audio: audio,
    })
}

pub fn resolve_binary(app: &tauri::AppHandle, bundled_name: &str, path_name: &str) -> PathBuf {
    // Tauri preserves the configured resource path (resources/ffmpeg.exe) in bundles.
    for relative in [PathBuf::from("resources").join(bundled_name), PathBuf::from(bundled_name)] {
        if let Ok(path) = app.path().resolve(relative, BaseDirectory::Resource) {
            if path.is_file() {
                return path;
            }
        }
    }
    let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources").join(bundled_name);
    if dev_path.is_file() {
        return dev_path;
    }
    PathBuf::from(path_name)
}


fn import_temp_path(app: &tauri::AppHandle, import_id: &str) -> Result<PathBuf, String> {
    if import_id.is_empty() || import_id.len() > 100 || !import_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err("Identificador de importação inválido.".into());
    }
    let dir = app.path().app_cache_dir().map_err(|e| format!("Pasta temporária indisponível: {e}"))?.join("media-imports");
    fs::create_dir_all(&dir).map_err(|e| format!("Não foi possível criar a pasta temporária: {e}"))?;
    Ok(dir.join(format!("{import_id}.part")))
}

pub fn begin_media_import(app: &tauri::AppHandle) -> Result<String, String> {
    let id = format!("import-{}", unique_id());
    let path = import_temp_path(app, &id)?;
    fs::File::create(path).map_err(|e| format!("Não foi possível iniciar a importação da mídia: {e}"))?;
    Ok(id)
}

pub fn append_media_import_chunk(app: &tauri::AppHandle, import_id: &str, chunk_base64: &str) -> Result<(), String> {
    if chunk_base64.len() > 2_000_000 { return Err("Bloco de mídia muito grande.".into()); }
    let bytes = base64::engine::general_purpose::STANDARD.decode(chunk_base64).map_err(|e| format!("Bloco de mídia inválido: {e}"))?;
    let path = import_temp_path(app, import_id)?;
    let mut file = OpenOptions::new().create(false).append(true).open(&path).map_err(|e| format!("Sessão de importação não encontrada: {e}"))?;
    use std::io::Write;
    file.write_all(&bytes).map_err(|e| format!("Falha gravando mídia temporária: {e}"))?;
    Ok(())
}

pub fn finish_media_import(app: &tauri::AppHandle, import_id: &str, file_name: &str) -> Result<String, String> {
    let temp = import_temp_path(app, import_id)?;
    if !temp.is_file() { return Err("Arquivo temporário da mídia não foi encontrado.".into()); }
    let data_dir = app.path().app_data_dir().map_err(|e| format!("Pasta de dados indisponível: {e}"))?.join("media");
    fs::create_dir_all(&data_dir).map_err(|e| format!("Não foi possível criar a pasta de mídias: {e}"))?;
    let name = std::path::Path::new(file_name).file_name().and_then(|s| s.to_str()).unwrap_or("media.bin");
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || ".-_".contains(c) { c } else { '_' }).collect();
    let target = data_dir.join(format!("{}-{safe}", import_id));
    match fs::rename(&temp, &target) {
        Ok(()) => {}
        Err(rename_error) => {
            // Cache and roaming AppData can be on different Windows volumes.
            fs::copy(&temp, &target).map_err(|copy_error| {
                format!("Não foi possível mover a mídia importada ({rename_error}); a cópia também falhou: {copy_error}")
            })?;
            fs::remove_file(&temp).map_err(|error| format!("A mídia foi copiada, mas não foi possível limpar o arquivo temporário: {error}"))?;
        }
    }
    Ok(target.to_string_lossy().to_string())
}

pub fn cancel_media_import(app: &tauri::AppHandle, import_id: &str) -> Result<(), String> {
    let path = import_temp_path(app, import_id)?;
    if path.exists() { fs::remove_file(path).map_err(|e| format!("Não foi possível remover a importação temporária: {e}"))?; }
    Ok(())
}

pub fn begin_upload(app: &tauri::AppHandle) -> Result<String, String> {
    let id = format!("export-{}", unique_id());
    let path = upload_path(app, &id)?;
    fs::File::create(path).map_err(|e| format!("Não foi possível iniciar a exportação: {e}"))?;
    Ok(id)
}

pub fn append_upload_chunk(app: &tauri::AppHandle, upload_id: &str, chunk_base64: &str) -> Result<(), String> {
    if chunk_base64.len() > 2_000_000 { return Err("Bloco de exportação muito grande.".into()); }
    let bytes = base64::engine::general_purpose::STANDARD.decode(chunk_base64).map_err(|e| format!("Bloco inválido: {e}"))?;
    let path = upload_path(app, upload_id)?;
    let mut file = OpenOptions::new().create(false).append(true).open(&path).map_err(|e| format!("Sessão de exportação não encontrada: {e}"))?;
    use std::io::Write;
    file.write_all(&bytes).map_err(|e| format!("Falha gravando dados temporários: {e}"))?;
    Ok(())
}

pub fn cancel_upload(app: &tauri::AppHandle, upload_id: &str) -> Result<(), String> {
    let path = upload_path(app, upload_id)?;
    if path.exists() { fs::remove_file(path).map_err(|e| format!("Não foi possível remover dados temporários: {e}"))?; }
    Ok(())
}

pub fn finish_upload(app: &tauri::AppHandle, upload_id: &str, options: ExportOptions, suggested_name: &str) -> Result<Option<String>, String> {
    let input = upload_path(app, upload_id)?;
    if !input.is_file() { return Err("Arquivo temporário da exportação não foi encontrado.".into()); }
    let result = transcode_recording(app, &input, options, suggested_name);
    let _ = fs::remove_file(&input);
    result
}

fn transcode_recording(
    app: &tauri::AppHandle,
    input: &PathBuf,
    options: ExportOptions,
    suggested_name: &str,
) -> Result<Option<String>, String> {
    let audio_only = match options.mode.as_str() {
        "audio" => true,
        "video" => false,
        _ => return Err("Modo de exportação inválido.".into()),
    };
    let ext = match (audio_only, options.format.as_str()) {
        (false, "mp4") => "mp4",
        (false, "mov") => "mov",
        (false, "webm") => "webm",
        (true, "m4a") => "m4a",
        (true, "aac") => "aac",
        (true, "ogg") => "ogg",
        (true, "webm") => "webm",
        _ => return Err("Formato incompatível com o tipo de exportação selecionado.".into()),
    };
    let base = std::path::Path::new(suggested_name)
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or(if audio_only { "Gula-Cut-Audio" } else { "Gula-Cut-Video" });
    let safe: String = base
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || "-_ ".contains(character) {
                character
            } else {
                '_'
            }
        })
        .collect();
    let suggested = format!(
        "{}.{}",
        if safe.trim().is_empty() {
            "Gula-Cut-Export"
        } else {
            safe.trim()
        },
        ext
    );
    let Some(mut output_path) = rfd::FileDialog::new()
        .add_filter("Arquivo exportado", &[ext])
        .set_file_name(&suggested)
        .save_file()
    else {
        return Ok(None);
    };
    if !output_path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case(ext))
    {
        output_path.set_extension(ext);
    }

    let ffmpeg = resolve_binary(app, "ffmpeg.exe", "ffmpeg");
    let encoder_output = Command::new(&ffmpeg)
        .args(["-hide_banner", "-encoders"])
        .output()
        .map_err(|error| format!("Não foi possível consultar os encoders do FFmpeg: {error}"))?;
    if !encoder_output.status.success() {
        return Err(format!(
            "O FFmpeg não conseguiu listar os encoders: {}",
            String::from_utf8_lossy(&encoder_output.stderr).trim()
        ));
    }
    let encoder_list = String::from_utf8_lossy(&encoder_output.stdout).to_string();
    let has_encoder = |name: &str| {
        encoder_list
            .lines()
            .any(|line| line.split_whitespace().any(|part| part == name))
    };

    let mut command = Command::new(&ffmpeg);
    command
        .arg("-hide_banner")
        .arg("-nostdin")
        .arg("-y")
        .arg("-loglevel")
        .arg("error")
        .arg("-i")
        .arg(input);

    let audio_bitrate = options.audio_bitrate.clamp(48, 512);
    if audio_only {
        command.arg("-vn").arg("-map").arg("0:a:0");
        if matches!(ext, "m4a" | "aac") {
            command
                .args(["-c:a", "aac", "-b:a"])
                .arg(format!("{audio_bitrate}k"));
        } else {
            let audio_encoder = if has_encoder("libopus") {
                "libopus"
            } else if has_encoder("libvorbis") {
                "libvorbis"
            } else {
                return Err(
                    "O FFmpeg incluído não possui encoder Opus nem Vorbis. Escolha M4A/AAC."
                        .into(),
                );
            };
            command
                .args(["-c:a", audio_encoder, "-b:a"])
                .arg(format!("{audio_bitrate}k"));
        }
    } else {
        let width = options.width.clamp(64, 7680);
        let height = options.height.clamp(64, 4320);
        let fps = options.fps.clamp(1, 240);
        let video_bitrate = options.bitrate.clamp(250_000, 200_000_000);
        let video_filter = format!("scale={width}:{height}:flags=lanczos,fps={fps}");
        command
            .arg("-map")
            .arg("0:v:0")
            .arg("-map")
            .arg("0:a:0?")
            .args(["-vf", video_filter.as_str()]);

        if ext == "webm" {
            let video_encoder = if has_encoder("libvpx-vp9") {
                "libvpx-vp9"
            } else if has_encoder("libvpx") {
                "libvpx"
            } else {
                return Err(
                    "O FFmpeg incluído não possui encoder VP8/VP9. Escolha MP4 ou reinstale o runtime FFmpeg."
                        .into(),
                );
            };
            command
                .args(["-c:v", video_encoder, "-b:v"])
                .arg(video_bitrate.to_string())
                .args(["-pix_fmt", "yuv420p"]);
            if video_encoder == "libvpx-vp9" {
                command.args(["-deadline", "good", "-cpu-used", "2"]);
            }
            let audio_encoder = if has_encoder("libopus") {
                "libopus"
            } else if has_encoder("libvorbis") {
                "libvorbis"
            } else {
                return Err("O FFmpeg incluído não possui encoder Opus nem Vorbis para WebM.".into());
            };
            command
                .args(["-c:a", audio_encoder, "-b:a"])
                .arg(format!("{audio_bitrate}k"));
        } else {
            let video_encoder = if has_encoder("libx264") {
                "libx264"
            } else if has_encoder("h264_mf") {
                "h264_mf"
            } else if has_encoder("libopenh264") {
                "libopenh264"
            } else {
                "mpeg4"
            };
            if video_encoder == "libx264" {
                command
                    .args(["-c:v", video_encoder, "-preset", "medium", "-b:v"])
                    .arg(video_bitrate.to_string());
            } else {
                command
                    .args(["-c:v", video_encoder, "-b:v"])
                    .arg(video_bitrate.to_string());
            }
            command
                .args(["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a"])
                .arg(format!("{audio_bitrate}k"));
            if ext == "mp4" || ext == "mov" {
                command.args(["-movflags", "+faststart"]);
            }
        }
    }

    command.arg(&output_path);
    let output_result = command
        .output()
        .map_err(|error| format!("Não foi possível iniciar FFmpeg ({}): {error}", ffmpeg.display()))?;
    if !output_result.status.success() {
        let stderr = String::from_utf8_lossy(&output_result.stderr);
        let _ = fs::remove_file(&output_path);
        return Err(format!(
            "FFmpeg não conseguiu finalizar a exportação: {}",
            stderr
                .lines()
                .rev()
                .take(7)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join(" | ")
        ));
    }
    let metadata = match fs::metadata(&output_path) {
        Ok(metadata) => metadata,
        Err(error) => {
            let _ = fs::remove_file(&output_path);
            return Err(format!("FFmpeg terminou, mas o arquivo exportado não pôde ser lido: {error}"));
        }
    };
    if metadata.len() == 0 {
        let _ = fs::remove_file(&output_path);
        return Err("FFmpeg terminou sem gerar conteúdo no arquivo exportado.".into());
    }
    Ok(Some(output_path.to_string_lossy().to_string()))
}

#[cfg(test)]
mod tests {
    use super::unique_id;
    #[test]
    fn upload_ids_are_unique_enough_for_parallel_jobs() { assert_ne!(unique_id(), unique_id()); }
}
