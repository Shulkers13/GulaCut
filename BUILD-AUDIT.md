# Gula Cut — relatório de revisão do build

Data: 16/12/2026

## Correções aplicadas

1. Removida a dependência do cmdlet PowerShell `Get-FileHash`; SHA-256 é calculado por `System.Security.Cryptography.SHA256`.
2. A verificação usa o digest SHA-256 publicado pela API do GitHub quando disponível e, como alternativa, lê `checksums.sha256`. O build falha de forma segura se não houver hash verificável.
3. Removida a dependência de `Expand-Archive` e `Get-ChildItem -File`; extração e busca dos executáveis usam APIs .NET.
4. Corrigida a cópia do FFmpeg/FFprobe: `Directory.GetFiles` retorna caminhos de texto, portanto a cópia não tenta mais acessar `.FullName`.
5. O workflow agora compila o frontend antes dos testes do backend Tauri, de modo que `src-tauri/../dist` exista durante a etapa Rust.
6. `npm run validate` ganhou verificações para impedir o retorno dessas falhas no downloader.

## Verificações executadas nesta sessão

- `node --check scripts/run-tauri.mjs`: passou.
- `node --check scripts/check-project.mjs`: passou.
- `npm run validate`: passou.
- Leitura de `package.json`, `package-lock.json` e `tauri.conf.json`: JSON válido.
- Parse do workflow GitHub Actions: YAML válido.
- Smoke test local de FFmpeg + FFprobe: gerou MP4 de teste com `mpeg4,video` e `aac,audio`; passou.
- Integridade do ZIP final: será validada após empacotamento.

## Limitações de validação

- A execução do `.ps1` não foi feita neste ambiente porque não há PowerShell instalado.
- O build TypeScript/Vite não foi executado: a instalação local de dependências npm expirou e os pacotes do projeto não ficaram disponíveis.
- `cargo test` e `tauri build` não foram executados: Rust/Cargo e um ambiente Windows não estão instalados aqui.

Portanto, esta revisão corrige as falhas identificadas e adiciona validações estáticas, mas não afirma que um instalador Windows foi produzido. A confirmação final continua sendo a execução do workflow no GitHub Actions.
