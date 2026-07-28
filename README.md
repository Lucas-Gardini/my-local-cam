# MyLocalCam

<div align="center">

<img width="1448" height="1086" alt="image" src="https://github.com/user-attachments/assets/a93d6b90-bab7-47e8-8913-c2e86f996301" />

<p>
  <a href="https://github.com/Lucas-Gardini/my-local-cam/releases/latest"><img src="https://img.shields.io/github/v/release/Lucas-Gardini/my-local-cam?display_name=tag&sort=semver" alt="Release"></a>
  <a href="https://github.com/Lucas-Gardini/my-local-cam/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/Lucas-Gardini/my-local-cam/release.yml" alt="Build"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2011-0078D6?logo=windows&logoColor=white" alt="Platform: Windows 11">
  <img src="https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/telemetry-none-success" alt="No telemetry">
</p>

**Visualizador local de câmeras para Windows 11.** Sem gravação, sem nuvem, sem conta, sem telemetria.
Acessa câmeras ONVIF, RTSP e XMEye/DVR-IP exclusivamente pela rede local.

</div>

---

## Índice

- [Stack](#stack)
- [Desenvolvimento](#desenvolvimento)
- [Interface](#interface)
- [Câmeras](#câmeras)
- [Backup](#backup)
- [Configurações](#configurações)
- [Segurança](#segurança)
- [Empacotamento](#empacotamento)
- [Histórico de versões](#histórico-de-versões)
- [Contribuindo](#contribuindo)
- [Licença](#licença)

## Stack

Electron + electron-vite + React + TypeScript + TailwindCSS + `react-grid-layout` + Zod + `electron-store` + [go2rtc](https://github.com/AlexxIT/go2rtc) embutido, empacotado com `electron-builder` (NSIS). A reprodução de vídeo usa o cliente do próprio go2rtc (`VideoRTC`, vendorizado em `src/renderer/src/lib/video-rtc.js`) conectado direto por WebSocket — sem iframe e sem controles nativos do `<video>`.

## Desenvolvimento

```bash
npm install
npm run dev
```

`npm run dev` sobe o Electron com hot-reload do renderer. O processo principal inicia o `go2rtc.exe` de `resources/go2rtc/go2rtc.exe` automaticamente, escutando apenas em `127.0.0.1:1984`.

### Comandos

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Ambiente de desenvolvimento |
| `npm run typecheck` | Checagem de tipos (main/preload + renderer) |
| `npm run build` | Build de produção (electron-vite) |
| `npm run dist` | typecheck + build + instalador NSIS (`dist/MyLocalCam-Setup-<versão>.exe`) |
| `npm run dist:portable` | typecheck + build + versão portátil |

## Interface

- Janela sem bordas nativas do Windows — barra de título própria (arrastar, minimizar, maximizar, fechar).
- Grade abre sempre na melhor qualidade (HD); cada câmera tem um botão **HD/SD** próprio pra trocar de qualidade individualmente.
- Cada câmera também pode alternar entre **Preencher** (padrão, ocupa toda a área e pode cortar as bordas) e **Exibir inteira** (preserva toda a imagem, com barras quando necessário). A escolha fica salva por câmera.
- Duplo clique numa câmera amplia num modal; `Esc` fecha, `F11` alterna tela cheia.
- Editor de layout: criar, renomear, duplicar, excluir, arrastar e redimensionar câmeras livremente (sem grades fixas 2×2/3×3).

## Câmeras

### Importação em massa

Em **Câmeras → Importar JSON de câmeras**, cole um array no formato:

```json
[
	{
		"name": "Garagem",
		"xaddrs": "http://192.168.127.6:5000/onvif/device_service",
		"username": "usuario",
		"password": "senha",
		"low_quality_url": "",
		"high_quality_url": ""
	},
	{
		"name": "Fora 1",
		"xaddrs": "xm://192.168.127.19:34567/:0",
		"username": "usuario",
		"password": "senha"
	}
]
```

Só `name`, `xaddrs`, `username` e `password` são obrigatórios. `low_quality_url`/`high_quality_url` são opcionais — se omitidos, valem como string vazia (`""`).

Regras de resolução de fonte (ver `src/main/cameras/cameraResolver.ts`):

- `xaddrs` no formato `xm://host:porta/:canal` → XMEye/DVR-IP, convertido para `dvrip://`. `low_quality_url`/`high_quality_url` são sempre ignorados nesse caso (o DVR só devolve metadados ali, nunca URL) — pode até omitir as duas chaves.
- `low_quality_url`/`high_quality_url` com `rtsp://` → usado diretamente, com credenciais injetadas se ausentes.
- `xaddrs` iniciando com `http(s)://` **e** `low_quality_url`/`high_quality_url` vazios ou ausentes → perfis ONVIF resolvidos via `GetProfiles`/`GetStreamUri`, menor resolução vira baixa qualidade e maior vira alta. **Preencher essas duas chaves com uma URL RTSP faz a câmera cair na regra anterior e pular a descoberta ONVIF** — pra ONVIF de verdade, deixe as duas de fora ou vazias.

### Cadastro individual, edição e teste

Também dá pra adicionar/editar uma câmera por vez no formulário da página Câmeras — ao editar, a senha some do formulário (fica em branco = mantém a atual). Botão **Testar conexão** valida o acesso antes de salvar; pra XMEye, testa baixa e alta qualidade separadamente e avisa se só uma das duas está disponível.

## Backup

**Exportar configurações** / **Importar configurações** salvam ou restauram câmeras, conexões, layouts e a seleção atual num arquivo `.json` versionado (`format: "mylocalcam-backup"`, `version: 1`) via diálogo nativo do Windows.

O backup é portátil e, por isso, contém endereços, usuários, senhas e URLs das câmeras em texto legível. Antes de abrir o diálogo de salvamento, o app exige uma confirmação explícita sobre esse risco. Guarde o arquivo como uma credencial: qualquer pessoa que conseguir lê-lo poderá acessar esses dados.

O importador valida o arquivo inteiro antes de alterar os dados atuais. Ele aceita o formato versionado, a mesma estrutura em texto simples sem cabeçalho e backups legados do MyLocalCam 0.5; estes últimos só podem ser descriptografados pela mesma conta do Windows que os criou.

## Configurações

Na aba **Config** dá pra ajustar:

- **Iniciar com o Windows** — desligado por padrão; liga/desliga o registro de login-item do Windows.
- **Qualidade padrão ao abrir** — HD ou SD; define o estado inicial do botão HD/SD de cada câmera (o botão continua podendo trocar por câmera, independente do padrão).
- **Senha de desbloqueio** (opcional) — se definida, o app pede essa senha toda vez que abre (só na abertura, não tranca de novo depois). Fica salva como hash (`scrypt`), nunca em texto puro. Sem recuperação automática: esquecer a senha exige remover os dados locais do app pra resetar.

## Segurança

- A API do go2rtc escuta somente em `127.0.0.1` — nunca é exposta na rede.
- Toda a conexão persistida de cada câmera (`xaddrs`, usuário, senha e fontes HD/SD) fica em um único blob criptografado pelo `safeStorage`/DPAPI. O arquivo local deixa legíveis apenas metadados como nome, estado e preferência de enquadramento.
- Na primeira abertura da versão 0.6, câmeras do formato anterior são migradas de forma atômica. Se qualquer entrada não puder ser descriptografada, o arquivo original não é parcialmente sobrescrito e o bridge não inicia.
- O go2rtc recebe apenas uma configuração inline sem streams na linha de comando. As fontes são registradas pela API em loopback depois do boot e permanecem somente na memória; nenhum YAML com credenciais é criado.
- O renderer nunca recebe URLs de stream ou credenciais — apenas nomes de stream (`lowStreamName`/`highStreamName`).
- `contextIsolation`, `sandbox` e `nodeIntegration: false` estão habilitados na janela principal.
- Backups exportados são a exceção consciente à proteção em disco: usam texto simples para permitir restauração em outra máquina e exigem confirmação antes de serem salvos.

Essa proteção reduz a exposição por leitura ou cópia casual do arquivo local e vincula os dados
criptografados à conta do Windows. Ela não protege contra malware ou um administrador executando
processos na mesma sessão do usuário.

## Empacotamento

`npm run dist` gera `dist/MyLocalCam-Setup-<versão>.exe` via NSIS, incluindo `go2rtc.exe` como recurso extra. O aplicativo não cria ícone na bandeja e encerra completamente (incluindo o `go2rtc.exe`) ao fechar a janela. O registro de inicialização com o Windows é opt-in pela tela de Configurações (desligado por padrão).

O binário `resources/go2rtc/go2rtc.exe` já está incluído no repositório (baixado da release oficial `AlexxIT/go2rtc`, checksum verificado). Para atualizá-lo, baixe `go2rtc_win64.zip` da [página de releases](https://github.com/AlexxIT/go2rtc/releases) e substitua o executável.

## Histórico de versões

Consulte o [CHANGELOG.md](CHANGELOG.md) para as mudanças de cada versão.

## Contribuindo

Issues e PRs são bem-vindos. Antes de abrir um PR:

1. Rode `npm run typecheck` e `npm run build` — ambos precisam passar.
2. Bump de `version` no `package.json` seguindo semver (ver `CLAUDE.md`), na mesma alteração.
3. Descreva o que muda no contrato de IPC/persistência, se aplicável.

## Licença

[MIT](LICENSE) © [Lucas Gardini](https://github.com/Lucas-Gardini)
