# Gula Cut — Editor de Vídeo

Aplicativo desktop para Windows empacotado com **Tauri 2**. A camada desktop e o executável são compilados em Rust; a interface atual do editor continua sendo React + TypeScript, renderizada no WebView2 do Windows.

> **Importante:** esta configuração prepara o projeto para gerar um instalador Windows `.exe` pelo GitHub Actions. Ela não converte automaticamente o motor de edição para Rust e não adiciona FFmpeg. A pré-visualização e a exportação atuais ainda dependem das APIs multimídia do WebView2.

## Gerar o executável pelo GitHub

1. Extraia este ZIP.
2. Crie um repositório no GitHub.
3. Envie **todo o conteúdo desta pasta** para a raiz do repositório (incluindo `.github` e `src-tauri`).
4. Faça push para a branch `main` ou `master`.
5. No GitHub, abra a aba **Actions** e entre na execução chamada **Build Gula Cut for Windows**.
6. Quando a execução terminar com sucesso, baixe o artefato **Gula-Cut-Windows-x64** na seção **Artifacts**.

O artefato contém:

- `gula-cut.exe`: executável principal do aplicativo.
- `Gula Cut_*_x64-setup.exe`: instalador do Windows (nome gerado pelo Tauri).

Também é possível iniciar uma compilação manual em **Actions → Build Gula Cut for Windows → Run workflow**.

## Compilar localmente no Windows

Pré-requisitos: Node.js 22, Rust stable com o target `x86_64-pc-windows-msvc`, Microsoft C++ Build Tools e WebView2 Runtime.

No PowerShell, na pasta do projeto:

```powershell
npm ci
npm run tauri dev
```

Para gerar o executável e o instalador:

```powershell
npm run tauri build
```

Os arquivos gerados ficam em `src-tauri/target/release/` e `src-tauri/target/release/bundle/nsis/`.

## Desenvolvimento web (opcional)

```powershell
npm ci
npm run dev
```

## Observações

- O workflow compila para Windows x64.
- O instalador NSIS é um `.exe` e instala o aplicativo no Windows.
- O Windows pode exibir um aviso de aplicativo não reconhecido porque o executável não está assinado com um certificado de code signing.
- O app utiliza o WebView2 do Windows; o instalador Tauri está configurado para baixar o bootstrapper do WebView2 quando necessário.
- Novos projetos são salvos com a extensão `.gcp`; projetos antigos `.cfp` do ClipForge continuam podendo ser abertos.
