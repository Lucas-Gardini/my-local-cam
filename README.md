# MyLocalCam

Visualizador local de câmeras para Windows 11. Sem gravação, sem nuvem, sem conta, sem telemetria. Acessa câmeras ONVIF, RTSP e XMEye/DVR-IP exclusivamente pela rede local.

## Stack

Electron + electron-vite + React + TypeScript + TailwindCSS + `react-grid-layout` + Zod + `electron-store` + [go2rtc](https://github.com/AlexxIT/go2rtc) embutido, empacotado com `electron-builder` (NSIS).

## Desenvolvimento

```bash
npm install
npm run dev
```

`npm run dev` sobe o Electron com hot-reload do renderer. O processo principal inicia o `go2rtc.exe` de `resources/go2rtc/go2rtc.exe` automaticamente, escutando apenas em `127.0.0.1:1984`.

### Comandos

```bash
npm run dev            # ambiente de desenvolvimento
npm run typecheck      # checagem de tipos (main/preload + renderer)
npm run build           # build de produção (electron-vite)
npm run dist             # typecheck + build + instalador NSIS (dist/MyLocalCam-Setup-<versão>.exe)
npm run dist:portable    # typecheck + build + versão portátil
```

## Importando câmeras

Em **Câmeras → Importar JSON**, cole um array no formato:

```json
[
	{
		"name": "Garagem",
		"xaddrs": "http://192.168.127.6:5000/onvif/device_service",
		"username": "username",
		"password": "password",
		"low_quality_url": "",
		"high_quality_url": ""
	}
]
```

Regras de resolução de fonte (ver `src/main/cameras/cameraResolver.ts`):

- `xaddrs` iniciando com `xm://host:port/:canal` → convertido para `dvrip://` (XMEye/DVR-IP).
- `low_quality_url`/`high_quality_url` com `rtsp://` → usado diretamente, com credenciais injetadas se ausentes.
- `xaddrs` iniciando com `http(s)://` sem URLs RTSP → perfis ONVIF resolvidos via `GetProfiles`/`GetStreamUri`, menor resolução vira baixa qualidade e maior vira alta.

## Segurança

- A API do go2rtc escuta somente em `127.0.0.1` — nunca é exposta na rede.
- Usuário e senha das câmeras são criptografados em disco via `safeStorage` do Electron.
- O renderer nunca recebe URLs de stream ou credenciais — apenas nomes de stream (`lowStreamName`/`highStreamName`).
- `contextIsolation`, `sandbox` e `nodeIntegration: false` estão habilitados na janela principal.

## Empacotamento

`npm run dist` gera `dist/MyLocalCam-Setup-<versão>.exe` via NSIS, incluindo `go2rtc.exe` como recurso extra. O aplicativo não se registra para iniciar com o Windows, não cria ícone na bandeja e encerra completamente (incluindo o `go2rtc.exe`) ao fechar a janela.

O binário `resources/go2rtc/go2rtc.exe` já está incluído no repositório (baixado da release oficial `AlexxIT/go2rtc`, checksum verificado). Para atualizá-lo, baixe `go2rtc_win64.zip` da [página de releases](https://github.com/AlexxIT/go2rtc/releases) e substitua o executável.
