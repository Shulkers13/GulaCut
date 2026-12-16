import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const errors = [];
const checks = [];

function readJson(relativePath) {
  const fullPath = path.join(root, relativePath);
  try {
    return JSON.parse(fs.readFileSync(fullPath, "utf8"));
  } catch (error) {
    errors.push(`${relativePath}: não foi possível ler JSON (${error.message})`);
    return null;
  }
}

function requireFile(relativePath) {
  const fullPath = path.join(root, relativePath);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    errors.push(`Arquivo obrigatório ausente: ${relativePath}`);
    return false;
  }
  checks.push(`Arquivo encontrado: ${relativePath}`);
  return true;
}

function requireDir(relativePath) {
  const fullPath = path.join(root, relativePath);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isDirectory()) {
    errors.push(`Pasta obrigatória ausente: ${relativePath}`);
    return false;
  }
  checks.push(`Pasta encontrada: ${relativePath}`);
  return true;
}

const pkg = readJson("package.json");
const lock = readJson("package-lock.json");
const tauri = readJson("src-tauri/tauri.conf.json");

for (const file of [
  "index.html",
  "vite.config.ts",
  "src/main.tsx",
  "src/App.tsx",
  "src/native.ts",
  "src/tauri.d.ts",
  "src-tauri/Cargo.toml",
  "src-tauri/build.rs",
  "src-tauri/src/main.rs",
  "src-tauri/src/media_engine.rs",
  "src-tauri/src/project_bundle.rs",
  "src-tauri/resources/README.txt",
  "scripts/download-ffmpeg.ps1",
  "scripts/run-tauri.mjs",
  "scripts/test-ffmpeg.ps1",
  ".github/workflows/build-windows.yml",
]) requireFile(file);

for (const dir of ["src", "src-tauri/icons", ".github/workflows"]) requireDir(dir);

if (pkg && lock) {
  if (pkg.name !== lock.name) errors.push("package.json e package-lock.json têm nomes diferentes.");
  if (pkg.version !== lock.version) errors.push("package.json e package-lock.json têm versões diferentes.");
  if (!pkg.scripts?.tauri) errors.push("Script npm tauri não configurado.");
  if (pkg.scripts?.tauri !== "node scripts/run-tauri.mjs") errors.push("O comando tauri precisa passar pelo preflight que prepara o FFmpeg.");
  if (!pkg.scripts?.["tauri:build"]) errors.push("Script npm tauri:build não configurado.");
  if (!pkg.scripts?.["setup:ffmpeg"]) errors.push("Script npm setup:ffmpeg não configurado.");
  if (!pkg.scripts?.validate) errors.push("Script npm validate não configurado.");
  if (JSON.stringify(pkg.dependencies ?? {}) !== JSON.stringify(lock.packages[""]?.dependencies ?? {})) {
    errors.push("As dependências de package.json e package-lock.json não correspondem.");
  }
}

if (pkg && tauri && tauri.version !== pkg.version) {
  errors.push(`Versão divergente: package.json=${pkg.version}, tauri.conf.json=${tauri.version}.`);
}

if (tauri) {
  if (tauri.productName !== "Gula Cut") errors.push("productName do Tauri precisa ser Gula Cut.");
  if (!tauri.identifier?.startsWith("com.gulacut.")) errors.push("Identificador Tauri inesperado.");
  if (!tauri.bundle?.targets?.includes("nsis")) errors.push("O instalador NSIS não está habilitado.");
  if (!tauri.app?.withGlobalTauri) errors.push("A ponte Tauri global precisa estar habilitada para a integração desktop.");
  if (!tauri.app?.security?.assetProtocol?.enable) errors.push("O protocolo asset precisa estar habilitado para mídias persistidas.");
  if (!(tauri.app?.security?.assetProtocol?.scope ?? []).includes("$APPDATA/**/*")) errors.push("O escopo asset precisa permitir mídias locais do Gula Cut.");
  for (const resource of ["resources/ffmpeg.exe", "resources/ffprobe.exe", "resources/FFMPEG-NOTICE.txt"]) {
    if (!(tauri.bundle?.resources ?? []).includes(resource)) errors.push(`Recurso Tauri ausente na configuração: ${resource}`);
  }
  const frontendDist = path.resolve(root, "src-tauri", tauri.build?.frontendDist ?? "");
  if (!frontendDist.startsWith(root + path.sep)) errors.push("frontendDist precisa apontar para uma pasta dentro do projeto.");
  for (const icon of tauri.bundle?.icon ?? []) requireFile(path.join("src-tauri", icon));
}

const ffmpegDownloader = fs.readFileSync(path.join(root, "scripts/download-ffmpeg.ps1"), "utf8");
if (/^\s*Get-FileHash\b/m.test(ffmpegDownloader)) errors.push("O download do FFmpeg não pode depender do cmdlet Get-FileHash; use SHA-256 via .NET.");
if (!ffmpegDownloader.includes("ComputeHash")) errors.push("O download do FFmpeg precisa verificar SHA-256 via System.Security.Cryptography.");
if (!ffmpegDownloader.includes("System.IO.Compression.ZipFile")) errors.push("A extração do FFmpeg precisa usar a API ZIP do .NET.");
if (/^\s*Expand-Archive\b/m.test(ffmpegDownloader) || /^\s*Get-ChildItem\b.*-File/m.test(ffmpegDownloader)) errors.push("O download do FFmpeg ainda depende de cmdlets PowerShell desnecessários/variáveis por versão.");
if (ffmpegDownloader.includes("$ffmpeg.FullName") || ffmpegDownloader.includes("$ffprobe.FullName")) errors.push("Os caminhos FFmpeg enumerados via .NET são strings e não podem usar a propriedade .FullName.");
if (!ffmpegDownloader.includes("Copy-Item -LiteralPath $ffmpeg -Destination $ffmpegPath") || !ffmpegDownloader.includes("Copy-Item -LiteralPath $ffprobe -Destination $ffprobePath")) errors.push("O downloader precisa copiar os binários FFmpeg/FFprobe encontrados pelo .NET.");

const workflow = fs.readFileSync(path.join(root, ".github/workflows/build-windows.yml"), "utf8");
if (!workflow.includes("npm run setup:ffmpeg")) errors.push("O workflow precisa preparar o FFmpeg antes de chamar o Tauri.");
if (!workflow.includes("npm run tauri:build")) errors.push("O workflow precisa usar o script de build com preflight do Tauri.");
if (workflow.indexOf("npm run setup:ffmpeg") > workflow.indexOf("npm run tauri:build")) errors.push("O FFmpeg precisa ser preparado antes do build do Tauri.");
if (workflow.indexOf("npm run build") < 0 || workflow.indexOf("npm run build") > workflow.indexOf("cargo test --manifest-path src-tauri/Cargo.toml")) errors.push("O frontend precisa ser compilado antes dos testes/build do backend Tauri.");

const cargo = fs.readFileSync(path.join(root, "src-tauri/Cargo.toml"), "utf8");
const cargoName = cargo.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
const cargoVersion = cargo.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (!/^rust-version\s*=\s*"1\.90"/m.test(cargo)) errors.push("O backend Tauri precisa declarar Rust 1.90 ou superior.");
if (cargoName !== "gula-cut") errors.push(`Nome do pacote Cargo inesperado: ${cargoName ?? "não encontrado"}.`);
if (pkg && cargoVersion !== pkg.version) errors.push(`Versão divergente no Cargo.toml: ${cargoVersion ?? "não encontrada"}.`);
for (const dependency of ["serde", "serde_json", "base64", "zip", "rfd"]) {
  if (!new RegExp(`^${dependency}\\s*=`, "m").test(cargo)) errors.push(`Dependência Rust ausente no Cargo.toml: ${dependency}.`);
}
const rustMain = fs.readFileSync(path.join(root, "src-tauri/src/main.rs"), "utf8");
for (const command of ["begin_media_import", "probe_media", "save_project_bundle", "open_project_bundle", "begin_export_upload", "append_export_upload", "finish_export_upload"]) {
  if (!rustMain.includes(command)) errors.push(`Comando nativo Rust não registrado: ${command}.`);
}

if (errors.length) {
  console.error("\nFalha na validação do Gula Cut:\n- " + errors.join("\n- "));
  process.exit(1);
}

console.log("Validação do Gula Cut concluída:");
for (const check of checks) console.log(`  ✓ ${check}`);
console.log("  ✓ Nome, versões, scripts, runtime Rust e configuração do Tauri conferidos.");
