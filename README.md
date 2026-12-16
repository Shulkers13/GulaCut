# Gula Cut — Editor de vídeo para Windows

Gula Cut é um editor desktop baseado em Tauri 2, com interface React/TypeScript e backend nativo em Rust.

## O que esta versão implementa

- **Importação persistente no Windows:** ao importar mídias no app desktop, os arquivos são copiados em blocos para a pasta de dados do Gula Cut. O editor mantém o caminho nativo para reabrir as mídias.
- **Projetos portáteis `.gcpkg`:** `Arquivo > Salvar` e `Salvar como` criam um pacote ZIP com o manifesto do projeto e as mídias originais. `Ctrl+S` atualiza o pacote atual; `Ctrl+Shift+S` cria outro. `Arquivo > Abrir projeto` extrai os arquivos e reconecta as mídias automaticamente. Projetos JSON antigos `.gcp`, `.cfp` e `.json` também podem ser abertos.
- **Processamento nativo com FFmpeg chamado pelo Rust:** no desktop, o backend Rust recebe a gravação composta pelo editor, verifica encoders disponíveis e executa a codificação final. Também aplica escala Lanczos e conversão de FPS na etapa nativa, além de selecionar codecs compatíveis para MP4/MOV, WebM e áudio. O binário FFmpeg é executado como processo separado.
- **FFmpeg/FFprobe empacotados no instalador:** o workflow baixa um runtime Windows x64 LGPL e o inclui como recurso do aplicativo.
- **Build de Windows e Release:** GitHub Actions valida o frontend, formata/verifica o Rust, compila o instalador NSIS e publica anexos quando uma tag `v*` é enviada.

## Limite técnico importante desta versão

A composição de múltiplas faixas da Timeline, a pré-visualização, os efeitos de Canvas, textos, transições, máscaras e keyframes continuam sendo executados pelo motor TypeScript/Canvas existente. O Rust executa importação e análise nativa de mídias, cria/abre pacotes portáteis e aplica a escala, taxa de quadros e codificação final via FFmpeg. Portanto, **a migração do motor visual inteiro para Rust ainda não foi concluída**. O resultado visual da Timeline é composto pelo motor atual e enviado ao FFmpeg para o processamento final do arquivo.

## Requisitos para desenvolver localmente no Windows

1. Windows 10/11 x64.
2. Node.js 22.
3. Rust stable + target MSVC e os Build Tools do Visual Studio (C++).
4. WebView2 Runtime.
5. PowerShell.

## Preparar e executar

```powershell
npm ci
npm run setup:ffmpeg
npm run tauri:dev
```

Para gerar o instalador localmente (as duas formas abaixo são aceitas):

```powershell
# O comando prepara/verifica FFmpeg antes de iniciar o Tauri
npm run tauri:build

# Também funciona e passa pelo mesmo preflight
npm run tauri build
```

Validações adicionais antes do build:

```powershell
npm run validate
npx tsc --noEmit
cargo fmt --manifest-path src-tauri/Cargo.toml --all
cargo test --manifest-path src-tauri/Cargo.toml
```

O instalador NSIS estará em `src-tauri/target/release/bundle/nsis/`. O workflow do GitHub também verifica se o executável, o instalador e os binários FFmpeg foram realmente produzidos.

## Gerar o executável pelo GitHub

1. Extraia este ZIP.
2. Envie **todo o conteúdo extraído** para a raiz de um repositório GitHub.
3. Abra a aba **Actions** e acompanhe `Build Gula Cut for Windows`.
4. Ao terminar com sucesso, baixe `Gula-Cut-Windows-x64` em Artifacts.
5. Para publicar uma Release, crie e envie uma tag, por exemplo `v0.1.1`.

O workflow executa `npm run setup:ffmpeg` e verifica explicitamente os três arquivos em `src-tauri/resources/` antes de chamar o Tauri. O instalador do FFmpeg verifica SHA-256 usando `System.Security.Cryptography` do .NET (sem depender do cmdlet `Get-FileHash`) e extrai o ZIP usando `System.IO.Compression.ZipFile` (sem depender dos cmdlets `Expand-Archive` ou `Get-ChildItem -File`). O próprio comando `npm run tauri:build` também passa por `scripts/run-tauri.mjs`, que detecta a ausência dos binários, executa o download no Windows e interrompe o build com uma mensagem clara se eles continuarem ausentes. Os binários não precisam ser adicionados manualmente ao Git. Antes de compilar, o CI cria um vídeo de teste, codifica MP4 com áudio e verifica o resultado com FFprobe. A compilação real do Windows e os testes Rust são executados pelo GitHub Actions após o push.

## Projetos

- `.gcpkg`: pacote portátil recomendado para Windows desktop. Contém `project.json` e cópias dos arquivos de mídia.
- `.gcp` / `.cfp` / `.json`: projetos JSON antigos também podem ser abertos pelo seletor desktop, mas podem exigir que as mídias sejam importadas novamente.

## FFmpeg e licenças

Os binários são baixados do projeto [FFmpeg-Builds/FFmpeg-Builds](https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases) no momento do build. Consulte o aviso incluído no instalador e a documentação de licença em https://ffmpeg.org/legal.html antes de redistribuir builds modificados.


## Diagnóstico desta atualização do build

Esta atualização remove o uso do cmdlet `Get-FileHash` do PowerShell. O cálculo SHA-256 agora é feito diretamente com `System.Security.Cryptography.SHA256`, e a extração do ZIP é feita com `System.IO.Compression.ZipFile`. Isso evita depender de cmdlets que podem faltar em algumas versões/instalações do PowerShell. A localização dos executáveis extraídos também é tratada como caminho de texto retornado pela API .NET, antes de copiá-los para `src-tauri/resources/`.

Se o log do GitHub ainda mostrar `Get-FileHash`, o workflow está executando um commit antigo: confirme que o novo `scripts/download-ffmpeg.ps1` foi enviado ao repositório e execute novamente o workflow no commit mais recente.
