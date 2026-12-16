#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod media_engine;
mod project_bundle;

#[tauri::command]
async fn probe_media(app: tauri::AppHandle, media_path: String) -> Result<media_engine::ProbeMetadata, String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::probe_media(&app, &media_path))
        .await.map_err(|e| format!("Falha na tarefa de análise da mídia: {e}"))?
}

#[tauri::command]
async fn ffmpeg_status(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ffmpeg = media_engine::resolve_binary(&app, "ffmpeg.exe", "ffmpeg");
        let output = std::process::Command::new(&ffmpeg)
            .arg("-version")
            .output()
            .map_err(|_| "FFmpeg não encontrado. Verifique o executável incluído no aplicativo.".to_string())?;
        if !output.status.success() {
            return Err("FFmpeg foi encontrado, mas não iniciou corretamente.".into());
        }
        Ok(String::from_utf8_lossy(&output.stdout)
            .lines()
            .next()
            .unwrap_or("FFmpeg disponível")
            .to_string())
    })
    .await
    .map_err(|error| format!("Falha ao consultar FFmpeg: {error}"))?
}

#[tauri::command]
async fn save_project_bundle(
    app: tauri::AppHandle,
    project_json: String,
    suggested_name: String,
    target_path: Option<String>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        project_bundle::save_bundle(&app, &project_json, &suggested_name, target_path.as_deref())
    })
        .await.map_err(|e| format!("Falha na tarefa de salvamento: {e}"))?
}

#[tauri::command]
async fn open_project_bundle(app: tauri::AppHandle) -> Result<Option<project_bundle::OpenedProject>, String> {
    tauri::async_runtime::spawn_blocking(move || project_bundle::open_bundle_dialog(&app))
        .await.map_err(|e| format!("Falha na tarefa de abertura: {e}"))?
}

#[tauri::command]
async fn begin_media_import(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::begin_media_import(&app))
        .await.map_err(|e| format!("Falha iniciando a importação: {e}"))?
}

#[tauri::command]
async fn append_media_import_chunk(app: tauri::AppHandle, import_id: String, chunk_base64: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::append_media_import_chunk(&app, &import_id, &chunk_base64))
        .await.map_err(|e| format!("Falha gravando a mídia: {e}"))?
}

#[tauri::command]
async fn finish_media_import(app: tauri::AppHandle, import_id: String, file_name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::finish_media_import(&app, &import_id, &file_name))
        .await.map_err(|e| format!("Falha finalizando a importação: {e}"))?
}

#[tauri::command]
async fn cancel_media_import(app: tauri::AppHandle, import_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::cancel_media_import(&app, &import_id))
        .await.map_err(|e| format!("Falha cancelando a importação: {e}"))?
}

#[tauri::command]
async fn begin_export_upload(app: tauri::AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::begin_upload(&app))
        .await.map_err(|e| format!("Falha iniciando a exportação: {e}"))?
}

#[tauri::command]
async fn append_export_upload(app: tauri::AppHandle, upload_id: String, chunk_base64: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::append_upload_chunk(&app, &upload_id, &chunk_base64))
        .await.map_err(|e| format!("Falha gravando a exportação: {e}"))?
}

#[tauri::command]
async fn cancel_export_upload(app: tauri::AppHandle, upload_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::cancel_upload(&app, &upload_id))
        .await.map_err(|e| format!("Falha cancelando a exportação: {e}"))?
}

#[tauri::command]
async fn finish_export_upload(app: tauri::AppHandle, upload_id: String, options: media_engine::ExportOptions, suggested_name: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || media_engine::finish_upload(&app, &upload_id, options, &suggested_name))
        .await.map_err(|e| format!("Falha na tarefa de exportação: {e}"))?
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            ffmpeg_status,
            probe_media,
            save_project_bundle,
            open_project_bundle,
            begin_media_import,
            append_media_import_chunk,
            finish_media_import,
            cancel_media_import,
            begin_export_upload,
            append_export_upload,
            cancel_export_upload,
            finish_export_upload
        ])
        .run(tauri::generate_context!())
        .expect("Não foi possível iniciar o Gula Cut");
}
