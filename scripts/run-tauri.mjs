import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const resources = path.join(root, "src-tauri", "resources");
const required = [
  path.join(resources, "ffmpeg.exe"),
  path.join(resources, "ffprobe.exe"),
  path.join(resources, "FFMPEG-NOTICE.txt"),
];

function validResource(file) {
  try {
    return fs.statSync(file).isFile() && fs.statSync(file).size > 1024 * 1024;
  } catch {
    return false;
  }
}

function assertResources() {
  const invalid = required.filter((file, index) => {
    if (index === 2) {
      try { return !fs.statSync(file).isFile(); } catch { return true; }
    }
    return !validResource(file);
  });
  if (invalid.length) {
    console.error("\nFFmpeg não está preparado para o bundle do Tauri.");
    for (const file of invalid) console.error(` - Ausente ou inválido: ${path.relative(root, file)}`);
    console.error("Execute: npm run setup:ffmpeg\n");
    process.exit(1);
  }
}

if (process.platform === "win32" && required.some((file, index) => index < 2 && !validResource(file))) {
  console.log("FFmpeg/FFprobe não encontrados. Preparando automaticamente antes do build do Tauri...");
  const script = path.join(root, "scripts", "download-ffmpeg.ps1");
  const result = spawnSync(
    "powershell.exe",
    ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script],
    { cwd: root, stdio: "inherit", windowsHide: true },
  );
  if (result.error) {
    console.error(`Não foi possível iniciar o PowerShell: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

assertResources();

const cliArgs = ["--yes", "@tauri-apps/cli@2.13.1", ...process.argv.slice(2)];
const command = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(command, cliArgs, {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
  windowsHide: true,
});

if (result.error) {
  console.error(`Falha ao iniciar Tauri CLI: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
