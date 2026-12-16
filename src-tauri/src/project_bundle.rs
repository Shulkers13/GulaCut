use serde::Serialize;
use serde_json::Value;
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{Read, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

const MAX_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;
const MAX_MEDIA_ENTRY_BYTES: u64 = 50 * 1024 * 1024 * 1024;
const MAX_TOTAL_MEDIA_BYTES: u64 = 150 * 1024 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES: usize = 100_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedProject {
    pub json: String,
    pub path: String,
}

fn unique_id() -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("{}-{now}", std::process::id())
}

fn is_safe_windows_segment(segment: &str) -> bool {
    if segment.is_empty() || segment.ends_with('.') || segment.ends_with(' ') {
        return false;
    }
    if !segment
        .chars()
        .all(|character| character.is_ascii_alphanumeric() || ".-_".contains(character))
    {
        return false;
    }
    let stem = segment
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") {
        return false;
    }
    !matches!(
        stem.as_str(),
        "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    )
}

fn safe_leaf(path: &str) -> String {
    let normalized = path.replace('\\', "/");
    let leaf = normalized.rsplit('/').next().unwrap_or("media.bin");
    let mut safe: String = leaf
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || ".-_".contains(character) {
                character
            } else {
                '_'
            }
        })
        .collect();
    if !is_safe_windows_segment(&safe) {
        safe.insert(0, '_');
    }
    if safe.is_empty() {
        "media.bin".to_string()
    } else {
        safe
    }
}

fn safe_media_id(id: &str) -> String {
    let safe: String = id
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || "-_".contains(character) {
                character
            } else {
                '_'
            }
        })
        .collect();
    if safe.is_empty() {
        "media".to_string()
    } else {
        safe
    }
}

fn safe_asset_path(name: &str) -> Result<PathBuf, String> {
    if name.contains('\\') {
        return Err("O pacote contém uma referência de mídia insegura.".into());
    }
    let parts: Vec<&str> = name.split('/').collect();
    if parts.len() != 3
        || parts[0] != "assets"
        || !is_safe_windows_segment(parts[1])
        || !is_safe_windows_segment(parts[2])
    {
        return Err("O pacote contém um caminho de mídia inseguro.".into());
    }
    Ok(PathBuf::from("assets").join(parts[1]).join(parts[2]))
}

fn app_projects_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Pasta de dados indisponível: {error}"))?
        .join("projects");
    fs::create_dir_all(&dir)
        .map_err(|error| format!("Não foi possível criar a pasta de projetos: {error}"))?;
    Ok(dir)
}

fn app_storage_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Pasta de dados indisponível: {error}"))?;
    fs::create_dir_all(&dir)
        .map_err(|error| format!("Não foi possível acessar os dados do Gula Cut: {error}"))?;
    dir.canonicalize()
        .map_err(|error| format!("Não foi possível validar a pasta de dados do aplicativo: {error}"))
}

pub fn save_bundle(
    app: &tauri::AppHandle,
    json: &str,
    suggested_name: &str,
    target_path: Option<&str>,
) -> Result<Option<String>, String> {
    let target = if let Some(path) = target_path {
        let target = PathBuf::from(path);
        let extension = target
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("");
        if !extension.eq_ignore_ascii_case("gcpkg") {
            return Err("O caminho de salvamento não é um pacote .gcpkg válido.".into());
        }
        if !target.parent().is_some_and(Path::is_dir) {
            return Err("A pasta do projeto não existe mais. Use Salvar como para escolher outro local.".into());
        }
        target
    } else {
        let suggested = if suggested_name.to_lowercase().ends_with(".gcpkg") {
            suggested_name.to_string()
        } else {
            format!("{suggested_name}.gcpkg")
        };
        let selected = rfd::FileDialog::new()
            .add_filter("Projeto Gula Cut", &["gcpkg"])
            .set_file_name(&suggested)
            .save_file();
        let Some(mut target) = selected else {
            return Ok(None);
        };
        if !target
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("gcpkg"))
        {
            target.set_extension("gcpkg");
        }
        target
    };

    let operation_id = unique_id();
    let temp = target.with_file_name(format!(".gula-cut-{operation_id}.tmp"));
    let backup = target.with_file_name(format!(".gula-cut-{operation_id}.bak"));
    let result = save_bundle_file(app, json, &temp).and_then(|_| {
        if target.exists() {
            fs::rename(&target, &backup)
                .map_err(|error| format!("Não foi possível proteger o pacote anterior antes de atualizar: {error}"))?;
            if let Err(error) = fs::rename(&temp, &target) {
                return match fs::rename(&backup, &target) {
                    Ok(()) => Err(format!("Não foi possível atualizar o pacote; o original foi restaurado: {error}")),
                    Err(restore_error) => Err(format!(
                        "Não foi possível atualizar o pacote ({error}) nem restaurar o original ({restore_error}). O backup foi preservado em '{}'.",
                        backup.display()
                    )),
                };
            }
            let _ = fs::remove_file(&backup);
        } else {
            fs::rename(&temp, &target)
                .map_err(|error| format!("Não foi possível finalizar o pacote portátil: {error}"))?;
        }
        Ok(())
    });

    if result.is_err() && temp.exists() {
        let _ = fs::remove_file(&temp);
    }
    result.map(|()| Some(target.to_string_lossy().to_string()))
}

fn save_bundle_file(app: &tauri::AppHandle, json: &str, target: &Path) -> Result<(), String> {
    if json.len() as u64 > MAX_MANIFEST_BYTES {
        return Err("O manifesto do projeto é muito grande para ser empacotado.".into());
    }
    let mut manifest: Value = serde_json::from_str(json)
        .map_err(|error| format!("Projeto JSON inválido: {error}"))?;
    let media_root = app_storage_dir(app)?;
    let media = manifest
        .get_mut("media")
        .and_then(Value::as_array_mut)
        .ok_or("O projeto não contém a lista de mídias.")?;

    let file = File::create(target)
        .map_err(|error| format!("Não foi possível criar o pacote temporário: {error}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);

    for (media_index, item) in media.iter_mut().enumerate() {
        if let Some(object) = item.as_object_mut() {
            object.remove("bundlePath");
        }
        let missing = item
            .get("missing")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let native_path = item
            .get("nativePath")
            .and_then(Value::as_str)
            .map(str::to_string);

        if let Some(native_path) = native_path {
            let source_path = PathBuf::from(&native_path);
            if !source_path.is_file() {
                if missing {
                    if let Some(object) = item.as_object_mut() {
                        object.remove("nativePath");
                    }
                    continue;
                }
                return Err(format!(
                    "A mídia '{}' não foi encontrada no computador. Reimporte-a antes de salvar o pacote.",
                    item.get("name").and_then(Value::as_str).unwrap_or("sem nome")
                ));
            }
            let source = source_path
                .canonicalize()
                .map_err(|error| format!("Não foi possível validar a mídia: {error}"))?;
            if !source.starts_with(&media_root) {
                return Err("Uma mídia do projeto está fora da biblioteca local do Gula Cut. Reimporte-a antes de salvar o pacote portátil.".into());
            }
            let id = item.get("id").and_then(Value::as_str).unwrap_or("media");
            let relative = format!("assets/{}-{}/{}", media_index, safe_media_id(id), safe_leaf(&native_path));
            let mut input = File::open(&source)
                .map_err(|error| format!("Não foi possível ler '{}': {error}", source.display()))?;
            zip.start_file(&relative, options.clone())
                .map_err(|error| format!("Erro ao adicionar mídia ao pacote: {error}"))?;
            std::io::copy(&mut input, &mut zip)
                .map_err(|error| format!("Erro ao copiar mídia para o pacote: {error}"))?;
            item["bundlePath"] = Value::String(relative);
        } else if !missing {
            return Err(format!(
                "A mídia '{}' ainda não possui uma cópia local. Reimporte-a no Gula Cut antes de salvar como pacote portátil.",
                item.get("name").and_then(Value::as_str).unwrap_or("sem nome")
            ));
        }

        if let Some(object) = item.as_object_mut() {
            object.remove("nativePath");
        }
    }

    let manifest_text = serde_json::to_string(&manifest)
        .map_err(|error| format!("Não foi possível serializar o projeto: {error}"))?;
    zip.start_file("project.json", options)
        .map_err(|error| format!("Erro ao criar manifesto: {error}"))?;
    zip.write_all(manifest_text.as_bytes())
        .map_err(|error| format!("Erro ao gravar manifesto: {error}"))?;
    zip.finish()
        .map_err(|error| format!("Não foi possível finalizar o pacote: {error}"))?;
    Ok(())
}

fn extract_bundle(app: &tauri::AppHandle, file: File) -> Result<String, String> {
    let mut archive = ZipArchive::new(file)
        .map_err(|error| format!("Pacote Gula Cut inválido: {error}"))?;
    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err("O pacote contém um número excessivo de arquivos.".into());
    }

    let mut manifest = String::new();
    {
        let mut entry = archive
            .by_name("project.json")
            .map_err(|_| "O pacote não contém project.json.".to_string())?;
        if entry.size() > MAX_MANIFEST_BYTES {
            return Err("O manifesto do projeto excede o limite permitido.".into());
        }
        entry
            .take(MAX_MANIFEST_BYTES + 1)
            .read_to_string(&mut manifest)
            .map_err(|error| format!("Não foi possível ler o projeto: {error}"))?;
        if manifest.len() as u64 > MAX_MANIFEST_BYTES {
            return Err("O manifesto do projeto excede o limite permitido.".into());
        }
    }

    let mut value: Value = serde_json::from_str(&manifest)
        .map_err(|error| format!("Manifesto do projeto inválido: {error}"))?;
    let root = app_projects_dir(app)?.join(unique_id());
    let assets_root = root.join("assets");
    fs::create_dir_all(&assets_root)
        .map_err(|error| format!("Não foi possível criar a pasta de mídias extraídas: {error}"))?;

    let extraction = (|| -> Result<(), String> {
        let mut seen = HashSet::new();
        let mut total_uncompressed = 0_u64;

        for index in 0..archive.len() {
            let mut entry = archive
                .by_index(index)
                .map_err(|error| format!("Erro lendo o pacote: {error}"))?;
            let name = entry.name().to_string();
            if !name.starts_with("assets/") || entry.is_dir() {
                continue;
            }
            if !seen.insert(name.to_ascii_lowercase()) {
                return Err("O pacote contém nomes de mídia duplicados (ignorando maiúsculas/minúsculas).".into());
            }
            let relative = safe_asset_path(&name)?;
            let declared_size = entry.size();
            let compressed_size = entry.compressed_size();
            if declared_size > MAX_MEDIA_ENTRY_BYTES {
                return Err("Uma mídia do pacote excede o limite de 50 GB.".into());
            }
            if compressed_size > 0
                && declared_size > 1024 * 1024
                && declared_size / compressed_size.max(1) > 500
            {
                return Err("O pacote contém uma mídia com taxa de compressão suspeita.".into());
            }
            total_uncompressed = total_uncompressed.saturating_add(declared_size);
            if total_uncompressed > MAX_TOTAL_MEDIA_BYTES {
                return Err("O tamanho total das mídias do pacote excede 150 GB.".into());
            }

            let output = root.join(relative);
            if !output.starts_with(&root) {
                return Err("O pacote contém um caminho fora da pasta de destino.".into());
            }
            if let Some(parent) = output.parent() {
                fs::create_dir_all(parent)
                    .map_err(|error| format!("Erro criando pasta de mídia: {error}"))?;
            }
            let mut out = File::create(&output)
                .map_err(|error| format!("Não foi possível extrair mídia: {error}"))?;
            let copied = std::io::copy(&mut entry, &mut out)
                .map_err(|error| format!("Erro extraindo mídia: {error}"))?;
            if copied != declared_size {
                return Err("O tamanho de uma mídia extraída não corresponde ao manifesto ZIP.".into());
            }
        }

        if let Some(items) = value.get_mut("media").and_then(Value::as_array_mut) {
            for item in items {
                if let Some(rel) = item.get("bundlePath").and_then(Value::as_str) {
                    let relative = safe_asset_path(rel)?;
                    let full = root.join(relative);
                    if full.is_file() {
                        item["nativePath"] = Value::String(full.to_string_lossy().to_string());
                        item["missing"] = Value::Bool(false);
                    } else {
                        item["missing"] = Value::Bool(true);
                    }
                } else {
                    item["missing"] = Value::Bool(true);
                }
            }
        }
        Ok(())
    })();

    if let Err(error) = extraction {
        let _ = fs::remove_dir_all(&root);
        return Err(error);
    }

    serde_json::to_string(&value)
        .map_err(|error| format!("Não foi possível finalizar a abertura do projeto: {error}"))
}

pub fn open_bundle_dialog(app: &tauri::AppHandle) -> Result<Option<OpenedProject>, String> {
    let selected = rfd::FileDialog::new()
        .add_filter("Projetos Gula Cut", &["gcpkg", "gcp", "cfp", "json"])
        .pick_file();
    let Some(path) = selected else {
        return Ok(None);
    };
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if extension == "gcpkg" {
        let file = File::open(&path)
            .map_err(|error| format!("Não foi possível abrir '{}': {error}", path.display()))?;
        let json = extract_bundle(app, file)?;
        return Ok(Some(OpenedProject {
            json,
            path: path.to_string_lossy().to_string(),
        }));
    }

    let metadata = fs::metadata(&path)
        .map_err(|error| format!("Não foi possível consultar '{}': {error}", path.display()))?;
    if metadata.len() > MAX_MANIFEST_BYTES {
        return Err("O arquivo de projeto JSON excede o limite de 16 MB.".into());
    }
    let json = fs::read_to_string(&path)
        .map_err(|error| format!("Não foi possível ler '{}': {error}", path.display()))?;
    Ok(Some(OpenedProject {
        json,
        path: path.to_string_lossy().to_string(),
    }))
}

#[cfg(test)]
mod tests {
    use super::{safe_asset_path, safe_leaf};

    #[test]
    fn safe_leaf_discards_directories_and_windows_reserved_names() {
        assert_eq!(safe_leaf("C:/videos/my clip.mp4"), "my_clip.mp4");
        assert_eq!(safe_leaf("C:\\videos\\CON.mp4"), "_CON.mp4");
    }

    #[test]
    fn asset_paths_reject_traversal_and_invalid_windows_names() {
        assert!(safe_asset_path("assets/../outside.mp4").is_err());
        assert!(safe_asset_path("assets\\..\\outside.mp4").is_err());
        assert!(safe_asset_path("assets/CON/clip.mp4").is_err());
        assert!(safe_asset_path("assets/folder/clip:stream.mp4").is_err());
        assert!(safe_asset_path("assets/clip/video.mp4").is_ok());
    }
}
