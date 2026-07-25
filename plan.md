Fechou. **MyLocalCam** vai ser um visualizador local de câmeras, sem gravação, sem nuvem e sem frescura.

Vou ser bem direta: **fazer somente com Electron, sem nenhum motor de mídia, não é uma boa ideia**. O Chromium não recebe diretamente os streams RTSP e o protocolo proprietário XMEye/DVR-IP do seu exemplo. Para terminar hoje, a solução correta é **embutir o `go2rtc.exe` dentro do instalador**. Para o usuário continuará sendo um único aplicativo: ele não instala, configura ou sequer vê o go2rtc. O MyLocalCam abre o processo junto com a janela e encerra tudo ao fechar. O go2rtc é pequeno, sem dependências e suporta RTSP, ONVIF e DVR-IP/XMEye, inclusive múltiplos canais. ([GitHub][1])

Também é bom alinhar “super leve”: será leve **dentro do universo Electron**, mas um app Electron costuma passar de 100 MB instalado porque carrega Chromium e Node.js. ([Electron][2])

# MyLocalCam — especificação definitiva do MVP

## 1. Objetivo

Aplicativo desktop para Windows 11 que:

- Acessa câmeras exclusivamente pela rede local.
- Aceita quantidade ilimitada de câmeras cadastradas.
- Aceita ONVIF, RTSP e dispositivos XMEye/DVR-IP.
- Possui layouts e grades customizáveis.
- Usa baixa qualidade na grade.
- Usa alta qualidade ao ampliar uma câmera.
- Abre diretamente no último layout utilizado.
- Não grava vídeos.
- Não inicia junto com o Windows.
- Não cria ícone na bandeja.
- Não continua executando ao fechar.
- Não possui servidor externo, conta, telemetria ou nuvem.
- Gera instalador `.exe` para Windows 11 x64.

## 2. Prazo realista

### Em aproximadamente uma hora

É possível entregar um protótipo contendo:

- Importação do JSON.
- Conversão de RTSP e XMEye.
- Grade visual.
- Reprodução das quatro câmeras do exemplo.
- Layout salvo.
- Instalador básico.

### No mesmo dia

É possível deixar:

- CRUD bonito de câmeras.
- Resolução automática de URLs ONVIF.
- Editor visual de layouts.
- Persistência criptografada.
- Tratamento de erros.
- Reconexão.
- Instalador apresentável.

**Minha recomendação:** a primeira hora deve provar que os quatro streams funcionam. Só depois enfeitar a interface. Vídeo é o risco técnico; botão arredondado não é.

---

# 3. Stack

```text
Electron
electron-vite
React
TypeScript
TailwindCSS
react-grid-layout
Zod
electron-store
Lucide React
go2rtc embutido
electron-builder
```

O `electron-vite` já possui suporte direto a Electron, React e TypeScript, além de cuidar separadamente dos processos principal, preload e renderer. A documentação atual pede Node.js 20.19+ ou 22.12+. ([Electron Vite][3])

O instalador será gerado com `electron-builder` usando NSIS, que é o alvo padrão da ferramenta para Windows. ([GitHub][4])

## Dependências

```bash
npm install react react-dom
npm install react-grid-layout react-resizable
npm install electron-store zod yaml lucide-react
npm install onvif
npm install -D electron electron-vite electron-builder
npm install -D typescript @types/react @types/react-dom
npm install -D @types/react-grid-layout tailwindcss
```

Não adicionar:

```text
FFmpeg
Docker
Express
NestJS
SQLite
auto-launch
biblioteca de tray
servidor remoto
```

---

# 4. Arquitetura

```text
┌─────────────────────────────────────────────┐
│ MyLocalCam                                  │
│                                             │
│ Electron Renderer                          │
│ React + grade customizada                   │
│             │                               │
│             │ iframe/WebRTC                 │
│             ▼                               │
│ go2rtc.exe em 127.0.0.1                     │
│             │                               │
│       ┌─────┼────────────┐                  │
│       ▼     ▼            ▼                  │
│     RTSP  ONVIF       DVR-IP/XMEye           │
└─────────────────────────────────────────────┘
```

O processo principal do Electron:

1. Carrega as câmeras.
2. Resolve as fontes de vídeo.
3. Gera um arquivo temporário `go2rtc.yaml`.
4. Inicia `go2rtc.exe`.
5. Aguarda a API local responder.
6. Abre a janela.
7. Encerra o go2rtc quando o aplicativo fecha.
8. Apaga o arquivo temporário.

A API deve escutar **somente em `127.0.0.1`**. A própria documentação alerta que requisições locais não exigem autenticação; portanto, o serviço jamais deve ser exposto em `0.0.0.0` ou na rede doméstica. ([GitHub][5])

---

# 5. Formato recebido

O aplicativo deve importar exatamente este contrato:

```ts
export interface ImportedCamera {
	name: string;
	xaddrs: string;
	username: string;
	password: string;
	low_quality_url: string;
	high_quality_url: string;
}
```

Exemplo:

```json
[
	{
		"name": "Garagem",
		"xaddrs": "http://192.168.127.6:5000/onvif/device_service",
		"username": "username",
		"password": "password",
		"low_quality_url": "",
		"high_quality_url": ""
	},
	{
		"name": "Área",
		"xaddrs": "http://192.168.127.7:5000/onvif/device_service",
		"username": "username",
		"password": "password",
		"low_quality_url": "rtsp://192.168.127.7:554/onvif2",
		"high_quality_url": "rtsp://192.168.127.7:554/onvif1"
	},
	{
		"name": "Fora 1",
		"xaddrs": "xm://192.168.127.19:34567/:0",
		"username": "username",
		"password": "password",
		"low_quality_url": "Channel title: CAM01\nSerial number: 20081125",
		"high_quality_url": "Channel title: CAM01\nSerial number: 20081125"
	},
	{
		"name": "Fora 2",
		"xaddrs": "xm://192.168.127.19:34567/:1",
		"username": "username",
		"password": "password",
		"low_quality_url": "Channel title: CAM02\nSerial number: 20081125",
		"high_quality_url": "Channel title: CAM02\nSerial number: 20081125"
	}
]
```

---

# 6. Modelo interno

```ts
export type CameraSourceType = "rtsp" | "onvif" | "dvrip";

export interface Camera {
	id: string;
	name: string;

	sourceType: CameraSourceType;
	xaddrs: string;

	username: string;
	password: string;

	lowQualitySource: string | null;
	highQualitySource: string | null;

	enabled: boolean;
	createdAt: string;
	updatedAt: string;
}
```

Modelo resolvido usado pelo go2rtc:

```ts
export interface ResolvedCamera {
	id: string;
	name: string;
	lowStreamName: string;
	highStreamName: string;
	lowSource: string;
	highSource: string;
}
```

Exemplo:

```json
{
	"id": "fora-1-a62f",
	"name": "Fora 1",
	"lowStreamName": "camera_fora_1_a62f_low",
	"highStreamName": "camera_fora_1_a62f_high",
	"lowSource": "dvrip://username:password@192.168.127.19:34567?channel=0&subtype=1",
	"highSource": "dvrip://username:password@192.168.127.19:34567?channel=0&subtype=0"
}
```

---

# 7. Regras de resolução das fontes

## Regra 1 — URL RTSP fornecida

Quando `low_quality_url` ou `high_quality_url` começar com `rtsp://`, usar diretamente.

Como as URLs do exemplo não possuem credenciais, o aplicativo deverá inseri-las:

Entrada:

```text
rtsp://192.168.127.7:554/onvif1
```

Resultado:

```text
rtsp://username:password@192.168.127.7:554/onvif1
```

Não duplicar credenciais quando a URL já possuir usuário e senha.

## Regra 2 — ONVIF sem URLs

Quando:

```text
xaddrs começa com http:// ou https://
```

e as URLs estiverem vazias:

1. Extrair hostname e porta de `xaddrs`.
2. Conectar ao serviço ONVIF com usuário e senha.
3. Buscar todos os perfis.
4. Obter a URL RTSP de cada perfil.
5. Ordenar pela resolução.
6. Menor resolução vira `lowSource`.
7. Maior resolução vira `highSource`.
8. Caso exista apenas um perfil, usar a mesma URL nos dois campos.

A biblioteca `onvif` disponibiliza os perfis da câmera e permite solicitar a URI RTSP usando um `profileToken`. ([GitHub][6])

Algoritmo:

```ts
const profiles = camera.profiles
	.map((profile) => ({
		profile,
		width: profile.videoEncoderConfiguration?.resolution?.width ?? 0,
		height: profile.videoEncoderConfiguration?.resolution?.height ?? 0,
	}))
	.sort((a, b) => a.width * a.height - b.width * b.height);

const lowProfile = profiles.at(0);
const highProfile = profiles.at(-1);
```

Depois:

```ts
const lowUri = await camera.getStreamUri({
	protocol: "RTSP",
	profileToken: lowProfile.profile.$.token,
});

const highUri = await camera.getStreamUri({
	protocol: "RTSP",
	profileToken: highProfile.profile.$.token,
});
```

## Regra 3 — XMEye

Quando `xaddrs` começar com:

```text
xm://
```

não usar `low_quality_url` e `high_quality_url` quando eles contiverem apenas:

```text
Channel title
Serial number
```

Esses valores são metadados, não URLs.

Converter:

```text
xm://192.168.127.19:34567/:0
```

para:

```text
Baixa:
dvrip://username:password@192.168.127.19:34567?channel=0&subtype=1

Alta:
dvrip://username:password@192.168.127.19:34567?channel=0&subtype=0
```

E:

```text
xm://192.168.127.19:34567/:1
```

para:

```text
Baixa:
dvrip://username:password@192.168.127.19:34567?channel=1&subtype=1

Alta:
dvrip://username:password@192.168.127.19:34567?channel=1&subtype=0
```

No protocolo DVR-IP usado pelo XMEye, `subtype=0` representa o stream principal e `subtype=1` o stream secundário. Cada canal precisa ser cadastrado como um stream separado. ([GitHub][7])

## Função central de resolução

```ts
export async function resolveCameraSources(camera: ImportedCamera): Promise<{
	lowSource: string;
	highSource: string;
}> {
	if (camera.xaddrs.startsWith("xm://")) {
		return resolveXmCamera(camera);
	}

	const lowIsRtsp = isRtspUrl(camera.low_quality_url);
	const highIsRtsp = isRtspUrl(camera.high_quality_url);

	if (lowIsRtsp || highIsRtsp) {
		const low = lowIsRtsp ? injectCredentials(camera.low_quality_url, camera.username, camera.password) : null;

		const high = highIsRtsp ? injectCredentials(camera.high_quality_url, camera.username, camera.password) : null;

		return {
			lowSource: low ?? high!,
			highSource: high ?? low!,
		};
	}

	if (camera.xaddrs.startsWith("http://") || camera.xaddrs.startsWith("https://")) {
		return resolveOnvifProfiles(camera);
	}

	throw new Error(`Fonte não reconhecida para a câmera "${camera.name}".`);
}
```

---

# 8. Configuração gerada para o go2rtc

Usar a biblioteca `yaml`. Não montar YAML manualmente com concatenação.

```yaml
api:
    listen: "127.0.0.1:1984"

log:
    level: warn

streams:
    camera_garagem_low: "rtsp://..."
    camera_garagem_high: "rtsp://..."

    camera_area_low: "rtsp://..."
    camera_area_high: "rtsp://..."

    camera_fora_1_low: "dvrip://username:password@192.168.127.19:34567?channel=0&subtype=1"
    camera_fora_1_high: "dvrip://username:password@192.168.127.19:34567?channel=0&subtype=0"

    camera_fora_2_low: "dvrip://username:password@192.168.127.19:34567?channel=1&subtype=1"
    camera_fora_2_high: "dvrip://username:password@192.168.127.19:34567?channel=1&subtype=0"
```

O arquivo deverá ser criado em:

```ts
path.join(app.getPath("temp"), "mylocalcam-go2rtc.yaml");
```

Apagar no encerramento.

---

# 9. Reprodução no MVP

Para ficar pronto rapidamente, cada câmera será mostrada usando o player já embarcado no go2rtc:

```tsx
<iframe
	src={`http://127.0.0.1:1984/stream.html?src=${streamName}&mode=webrtc`}
	title={camera.name}
	allow="autoplay; fullscreen"
	className="h-full w-full border-0"
/>
```

Na grade:

```ts
streamName = camera.lowStreamName;
```

Ao ampliar:

```ts
streamName = camera.highStreamName;
```

Não implemente um player WebRTC próprio na primeira versão. Isso transformaria uma tarefa de uma hora em vários dias de depuração.

## Fallback

Ordem:

```text
WebRTC com alta qualidade
↓
WebRTC com baixa qualidade
↓
MSE com baixa qualidade
↓
Mostrar erro
```

Sem FFmpeg, o suporte mais seguro será **H.264**. Caso o stream principal seja H.265 e não seja reproduzido pelo Chromium naquele computador, o aplicativo deve voltar para o stream secundário H.264.

Mensagem:

```text
O stream HD não é compatível com este computador.
Exibindo a qualidade secundária.
```

---

# 10. Grades customizadas

Não criar apenas opções fixas como 2×2 ou 3×3.

Usar `react-grid-layout`.

## Modelo

```ts
export interface CameraLayout {
	id: string;
	name: string;
	columns: number;
	rowHeight: number;
	tiles: CameraLayoutTile[];
	createdAt: string;
	updatedAt: string;
}

export interface CameraLayoutTile {
	id: string;
	cameraId: string;
	x: number;
	y: number;
	width: number;
	height: number;
}
```

Exemplo:

```json
{
	"id": "entrada-casa",
	"name": "Entrada da casa",
	"columns": 12,
	"rowHeight": 80,
	"tiles": [
		{
			"id": "tile-garagem",
			"cameraId": "garagem",
			"x": 0,
			"y": 0,
			"width": 8,
			"height": 6
		},
		{
			"id": "tile-area",
			"cameraId": "area",
			"x": 8,
			"y": 0,
			"width": 4,
			"height": 3
		},
		{
			"id": "tile-fora-1",
			"cameraId": "fora-1",
			"x": 8,
			"y": 3,
			"width": 4,
			"height": 3
		}
	]
}
```

## Recursos do editor

- Criar layout.
- Renomear layout.
- Excluir layout.
- Escolher quantidade de colunas.
- Adicionar qualquer câmera.
- Arrastar câmeras.
- Redimensionar câmeras.
- Remover câmera do layout.
- Salvar automaticamente após a alteração.
- Duplicar layout.
- Restaurar layout padrão.

Não existe limite artificial de câmeras cadastradas ou layouts.

O limite prático será apenas o computador e a rede. Uma câmera cadastrada que não esteja no layout atual não deve abrir stream nem consumir decodificação.

---

# 11. Interface

## Tela principal

```text
┌─────────────────────────────────────────────────────────┐
│ MyLocalCam   [Entrada da casa ▼]   [Editar] [⚙] [□]    │
├─────────────────────────────────────────────────────────┤
│                                                         │
│      Garagem                         Área                │
│                                                         │
│                                                         │
├────────────────────────────────────┬────────────────────┤
│                                    │ Fora 1             │
│                                    ├────────────────────┤
│                                    │ Fora 2             │
└────────────────────────────────────┴────────────────────┘
```

## Design

- Fundo escuro.
- Cartões pretos.
- Borda discreta.
- Cantos arredondados.
- Nome da câmera no canto superior esquerdo.
- Status no canto superior direito.
- Barra superior compacta.
- Sem sidebar permanente.
- Configuração em modal ou página separada.
- Animações de no máximo 150 ms.
- Nada de gradientes exagerados.

## Interações

- Duplo clique: maximizar câmera.
- `Esc`: voltar ao layout.
- `F11`: tela cheia do aplicativo.
- Botão de recarregar no cartão.
- Clique direito opcional:
    - Abrir em alta qualidade.
    - Reconectar.
    - Editar câmera.
    - Remover do layout.

---

# 12. Estados da câmera

```ts
export type CameraStatus =
	| "idle"
	| "resolving"
	| "connecting"
	| "online"
	| "reconnecting"
	| "offline"
	| "authentication-error"
	| "unsupported-codec"
	| "invalid-source";
```

Mensagens:

```text
Preparando câmera…
Conectando…
Ao vivo
Reconectando…
Câmera indisponível
Usuário ou senha inválidos
Codec não compatível
Endereço inválido
```

Botões:

```text
Tentar novamente
Editar câmera
Usar baixa qualidade
```

---

# 13. Persistência

Para entregar rápido, usar `electron-store`.

Armazenar:

```ts
export interface StoredApplicationData {
	cameras: Camera[];
	layouts: CameraLayout[];
	selectedLayoutId: string | null;
	windowBounds?: {
		x?: number;
		y?: number;
		width: number;
		height: number;
		maximized: boolean;
	};
}
```

As credenciais deverão ser criptografadas usando `safeStorage` do Electron.

Estratégia simples:

```ts
const encryptedCredentials = safeStorage
	.encryptString(
		JSON.stringify({
			username,
			password,
		}),
	)
	.toString("base64");
```

O renderer nunca deve receber a URL completa contendo senha.

Ele recebe somente:

```ts
{
  id: camera.id,
  name: camera.name,
  lowStreamName: camera.lowStreamName,
  highStreamName: camera.highStreamName
}
```

---

# 14. Comportamento do processo

## Ao abrir

```text
MyLocalCam abre
↓
Carrega configurações
↓
Descriptografa câmeras
↓
Resolve fontes ainda não resolvidas
↓
Gera go2rtc.yaml
↓
Inicia go2rtc.exe
↓
Aguarda localhost:1984 responder
↓
Abre o último layout
```

## Ao fechar

```text
Usuário fecha a janela
↓
Encerra todos os players
↓
Encerra go2rtc.exe
↓
Apaga go2rtc.yaml temporário
↓
app.quit()
```

Não implementar:

```text
Tray
closeToTray
startWithWindows
janela escondida
serviço do Windows
processo persistente
auto update no MVP
```

Código obrigatório:

```ts
app.on("window-all-closed", () => {
	mediaBridge.stop();
	app.quit();
});

app.on("before-quit", () => {
	mediaBridge.stop();
});
```

No Windows, adicionar fallback caso o processo não encerre:

```ts
spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
```

---

# 15. Estrutura de pastas

```text
mylocalcam/
├── build/
│   ├── icon.ico
│   └── installerSidebar.bmp
│
├── resources/
│   └── go2rtc/
│       └── go2rtc.exe
│
├── src/
│   ├── main/
│   │   ├── index.ts
│   │   ├── createWindow.ts
│   │   │
│   │   ├── cameras/
│   │   │   ├── cameraRepository.ts
│   │   │   ├── cameraResolver.ts
│   │   │   ├── onvifResolver.ts
│   │   │   ├── rtspResolver.ts
│   │   │   ├── xmResolver.ts
│   │   │   └── sourceUtils.ts
│   │   │
│   │   ├── bridge/
│   │   │   ├── go2rtcService.ts
│   │   │   ├── go2rtcConfig.ts
│   │   │   └── processUtils.ts
│   │   │
│   │   ├── storage/
│   │   │   ├── applicationStore.ts
│   │   │   └── encryptionService.ts
│   │   │
│   │   └── ipc/
│   │       ├── cameraHandlers.ts
│   │       ├── layoutHandlers.ts
│   │       ├── importHandlers.ts
│   │       └── bridgeHandlers.ts
│   │
│   ├── preload/
│   │   ├── index.ts
│   │   └── api.d.ts
│   │
│   ├── renderer/
│   │   ├── src/
│   │   │   ├── App.tsx
│   │   │   ├── main.tsx
│   │   │   │
│   │   │   ├── components/
│   │   │   │   ├── CameraCard.tsx
│   │   │   │   ├── CameraPlayer.tsx
│   │   │   │   ├── CameraStatus.tsx
│   │   │   │   ├── LayoutGrid.tsx
│   │   │   │   ├── LayoutSelector.tsx
│   │   │   │   └── TopBar.tsx
│   │   │   │
│   │   │   ├── pages/
│   │   │   │   ├── ViewerPage.tsx
│   │   │   │   ├── CamerasPage.tsx
│   │   │   │   └── LayoutEditorPage.tsx
│   │   │   │
│   │   │   ├── stores/
│   │   │   │   ├── cameraStore.ts
│   │   │   │   └── layoutStore.ts
│   │   │   │
│   │   │   └── styles/
│   │   │       └── globals.css
│   │   │
│   │   └── index.html
│   │
│   └── shared/
│       ├── camera.types.ts
│       ├── layout.types.ts
│       ├── ipc.types.ts
│       └── schemas.ts
│
├── electron.vite.config.ts
├── electron-builder.yml
├── package.json
├── tsconfig.json
└── README.md
```

---

# 16. APIs do preload

```ts
export interface MyLocalCamApi {
	cameras: {
		list(): Promise<CameraViewModel[]>;
		importJson(json: string): Promise<ImportResult>;
		create(input: CameraInput): Promise<CameraViewModel>;
		update(id: string, input: CameraInput): Promise<void>;
		remove(id: string): Promise<void>;
		test(input: CameraInput): Promise<CameraTestResult>;
		reconnect(id: string): Promise<void>;
	};

	layouts: {
		list(): Promise<CameraLayout[]>;
		getSelected(): Promise<CameraLayout | null>;
		create(input: CreateLayoutInput): Promise<CameraLayout>;
		update(layout: CameraLayout): Promise<void>;
		remove(id: string): Promise<void>;
		select(id: string): Promise<void>;
		duplicate(id: string): Promise<CameraLayout>;
	};

	bridge: {
		getBaseUrl(): Promise<string>;
		restart(): Promise<void>;
		getStatus(): Promise<BridgeStatus>;
	};
}
```

No preload:

```ts
contextBridge.exposeInMainWorld("myLocalCam", api);
```

Configuração da janela:

```ts
new BrowserWindow({
	width: 1280,
	height: 800,
	minWidth: 800,
	minHeight: 500,
	backgroundColor: "#09090b",
	show: false,
	webPreferences: {
		preload: preloadPath,
		contextIsolation: true,
		nodeIntegration: false,
		sandbox: true,
	},
});
```

---

# 17. Instalador

## `package.json`

```json
{
	"name": "mylocalcam",
	"productName": "MyLocalCam",
	"version": "0.1.0",
	"description": "Visualizador local de câmeras ONVIF, RTSP e XMEye",
	"main": "./out/main/index.js",
	"scripts": {
		"dev": "electron-vite dev",
		"typecheck": "tsc --noEmit",
		"build": "electron-vite build",
		"dist": "npm run typecheck && npm run build && electron-builder --win nsis --x64",
		"dist:portable": "npm run typecheck && npm run build && electron-builder --win portable --x64"
	}
}
```

## `electron-builder.yml`

```yaml
appId: com.mylocalcam.desktop
productName: MyLocalCam

directories:
    output: dist
    buildResources: build

files:
    - out/**/*
    - package.json

extraResources:
    - from: resources/go2rtc/go2rtc.exe
      to: go2rtc/go2rtc.exe

asar: true

win:
    target:
        - target: nsis
          arch:
              - x64
    icon: build/icon.ico
    artifactName: MyLocalCam-Setup-${version}.${ext}

nsis:
    oneClick: false
    allowToChangeInstallationDirectory: true
    createDesktopShortcut: true
    createStartMenuShortcut: true
    shortcutName: MyLocalCam
    runAfterFinish: true
    deleteAppDataOnUninstall: false
```

Caminho do go2rtc em produção:

```ts
const executablePath = app.isPackaged
	? path.join(process.resourcesPath, "go2rtc", "go2rtc.exe")
	: path.join(process.cwd(), "resources", "go2rtc", "go2rtc.exe");
```

Comando final:

```bash
npm run dist
```

Resultado:

```text
dist/MyLocalCam-Setup-0.1.0.exe
```

---

# 18. Plano agressivo de uma hora

## 0–10 minutos — Scaffold

```bash
npm create @quick-start/electron@latest mylocalcam -- --template react-ts
cd mylocalcam
npm install
npm install react-grid-layout react-resizable
npm install electron-store zod yaml lucide-react onvif
npm install -D electron-builder
```

Adicionar `go2rtc.exe` em:

```text
resources/go2rtc/go2rtc.exe
```

## 10–20 minutos — Processo go2rtc

Implementar:

```text
go2rtcService.start()
go2rtcService.waitUntilReady()
go2rtcService.stop()
```

Gerar configuração estática inicialmente com as quatro câmeras.

**Primeiro marco obrigatório:** abrir manualmente no navegador interno:

```text
stream.html?src=camera_fora_1_low&mode=webrtc
```

Se isso não funcionar, parar tudo e corrigir mídia.

## 20–30 minutos — Importação

- Criar textarea para colar JSON.
- Validar com Zod.
- Converter `xm://` para `dvrip://`.
- Usar URLs RTSP explícitas.
- Salvar câmeras.

Nesse primeiro momento, a Garagem pode aparecer como “resolvendo ONVIF” até o resolver estar pronto.

## 30–40 minutos — Grade

- Criar layout padrão 2×2.
- Renderizar um iframe por tile.
- Usar stream de baixa qualidade.
- Duplo clique abre modal em alta qualidade.
- `Esc` fecha o modal.

## 40–50 minutos — ONVIF

- Ler `xaddrs`.
- Conectar com `onvif`.
- Buscar perfis.
- Escolher menor e maior resolução.
- Obter URLs RTSP.
- Atualizar configuração do go2rtc.
- Reiniciar bridge.

## 50–60 minutos — Build

- Configurar `electron-builder.yml`.
- Gerar instalador.
- Instalar em outra pasta.
- Confirmar que o go2rtc está incluído.
- Confirmar que fechar o app encerra o processo.

---

# 19. Ordem correta para agentes

Não coloque Codex e Claude alterando o mesmo código ao mesmo tempo. Isso vira guerra civil entre robôs.

Use assim:

### Codex

Responsável por:

```text
Scaffold
Electron main/preload
go2rtc process
resolvers
IPC
build
```

### Claude

Responsável por:

```text
Revisar arquitetura
Revisar tipos
Criar interface
Melhorar UX
Encontrar falhas
Revisar segurança
```

Fluxo:

```text
Codex implementa
↓
Claude revisa diff
↓
Codex corrige
↓
Rodar build
↓
Testar com as câmeras reais
```

---

# 20. Prompt mestre para Codex

Curte só este prompt, pronto para colar:

```text
Crie um aplicativo desktop chamado MyLocalCam.

OBJETIVO

O MyLocalCam é um visualizador local de câmeras para Windows 11.
Ele não grava vídeo, não usa nuvem, não cria conta, não inicia com
o Windows, não usa tray e não permanece executando após fechar.

STACK OBRIGATÓRIA

- Electron
- electron-vite
- React
- TypeScript estrito
- TailwindCSS
- react-grid-layout
- Zod
- electron-store
- electron-builder
- go2rtc.exe incluído em resources/go2rtc/go2rtc.exe

RESTRIÇÕES

- Não usar Docker.
- Não usar FFmpeg no MVP.
- Não usar servidor remoto.
- Não usar Express ou NestJS.
- Não usar banco de dados.
- Não usar nodeIntegration no renderer.
- Usar contextIsolation e preload tipado.
- Não deixar processo executando após fechar.
- Não iniciar com o Windows.
- Não implementar tray.
- Não limitar artificialmente o número de câmeras.
- Não limitar artificialmente o número de layouts.

FONTES SUPORTADAS

1. RTSP direto.
2. ONVIF por xaddrs.
3. XMEye no formato xm://, convertido para dvrip://.

O aplicativo receberá JSON neste formato:

interface ImportedCamera {
  name: string;
  xaddrs: string;
  username: string;
  password: string;
  low_quality_url: string;
  high_quality_url: string;
}

REGRAS DE RESOLUÇÃO

- Se low_quality_url ou high_quality_url começar com rtsp://,
  usar essa URL e inserir usuário/senha caso não existam na URL.
- Se xaddrs começar com http:// ou https:// e não houver RTSP,
  conectar por ONVIF, buscar os perfis, ordenar pela quantidade
  de pixels, usar o perfil de menor resolução como low e o de
  maior resolução como high.
- Se existir apenas um perfil ONVIF, usar a mesma URL nos dois.
- Se xaddrs começar com xm://, converter:
  xm://HOST:PORT/:CHANNEL
  para:
  low  = dvrip://USER:PASS@HOST:PORT?channel=CHANNEL&subtype=1
  high = dvrip://USER:PASS@HOST:PORT?channel=CHANNEL&subtype=0
- Ignorar low_quality_url e high_quality_url que contenham apenas
  textos como Channel title ou Serial number.

GO2RTC

- Gerar go2rtc.yaml temporário.
- API deve escutar somente em 127.0.0.1:1984.
- Iniciar go2rtc.exe quando o aplicativo abrir.
- Esperar a API responder antes de renderizar as câmeras.
- Encerrar o processo quando a janela fechar.
- Apagar o YAML temporário.
- Implementar taskkill como fallback no Windows.
- Nunca registrar URLs completas ou senhas em logs.

PLAYER

No MVP, usar o player integrado do go2rtc em iframe:

http://127.0.0.1:1984/stream.html?src=STREAM_NAME&mode=webrtc

- Grade usa stream low.
- Câmera ampliada usa stream high.
- Se high falhar, voltar para low.
- Não criar implementação WebRTC própria.

LAYOUTS

Usar react-grid-layout.

interface CameraLayout {
  id: string;
  name: string;
  columns: number;
  rowHeight: number;
  tiles: CameraLayoutTile[];
  createdAt: string;
  updatedAt: string;
}

interface CameraLayoutTile {
  id: string;
  cameraId: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

Permitir:

- Criar, editar, duplicar e excluir layouts.
- Arrastar e redimensionar câmeras.
- Adicionar qualquer câmera a qualquer layout.
- Salvar automaticamente.
- Abrir o último layout selecionado.
- Renderizar streams somente das câmeras presentes no layout atual.
- Duplo clique amplia a câmera.
- Esc retorna ao layout.
- F11 alterna tela cheia.

INTERFACE

- Moderna e escura.
- Compacta.
- Responsiva.
- Barra superior com nome, seletor de layout, editar layout,
  câmeras e tela cheia.
- Cartões arredondados.
- Nome e status sobre o vídeo.
- Sem gradientes exagerados.
- Sem animações pesadas.
- Usar Lucide React.

PERSISTÊNCIA

Usar electron-store.
Usar safeStorage do Electron para usuário e senha.
O renderer não pode receber URLs contendo credenciais.

INSTALADOR

Configurar electron-builder com NSIS para Windows x64.
Incluir resources/go2rtc/go2rtc.exe via extraResources.
Criar os scripts:

npm run dev
npm run typecheck
npm run build
npm run dist
npm run dist:portable

O comando npm run dist deve gerar:
dist/MyLocalCam-Setup-VERSION.exe

QUALIDADE

- TypeScript strict.
- Não usar any.
- Separar main, preload, renderer e shared.
- Criar tratamento de erros amigável.
- Criar README com instruções de desenvolvimento e build.
- Primeiro implemente a reprodução e somente depois a estética.
- Execute typecheck e build ao finalizar.
```

# 21. Critérios de aceite

O MVP só estará pronto quando:

- O JSON fornecido puder ser importado sem alterações.
- “Garagem” resolver automaticamente os perfis ONVIF.
- “Área” usar as URLs RTSP fornecidas.
- “Fora 1” abrir o canal 0 do DVR XMEye.
- “Fora 2” abrir o canal 1 do DVR XMEye.
- A grade usar os streams de baixa qualidade.
- O duplo clique usar alta qualidade.
- O usuário puder criar grades assimétricas.
- Não houver limite fixo de câmeras.
- Apenas câmeras do layout atual forem abertas.
- Fechar a janela encerrar o MyLocalCam e o go2rtc.
- O aplicativo não aparecer na bandeja.
- O aplicativo não iniciar com o Windows.
- O instalador funcionar em Windows 11 sem Node.js instalado.
- Nenhuma senha aparecer nos logs.
- Nenhuma porta for exposta para outros dispositivos da rede.

A arquitetura certa para esse prazo é **Electron bonito na frente e go2rtc invisível atrás**. Tentar reimplementar RTSP, ONVIF, DVR-IP, decodificação e WebRTC em TypeScript puro seria absolutamente insano para um aplicativo que precisa ficar pronto hoje.

[1]: https://github.com/AlexxIT/go2rtc?utm_source=chatgpt.com "AlexxIT/go2rtc: Ultimate camera streaming application"
[2]: https://www.electronjs.org/docs/latest/why-electron "Why Electron | Electron"
[3]: https://electron-vite.org/ "electron-vite | Next Generation Electron Build Tooling"
[4]: https://github.com/electron-userland/electron-builder?utm_source=chatgpt.com "electron-userland/electron-builder: A complete solution to ..."
[5]: https://github.com/AlexxIT/go2rtc/blob/master/internal/api/README.md "go2rtc/internal/api/README.md at master · AlexxIT/go2rtc · GitHub"
[6]: https://github.com/agsh/onvif "GitHub - agsh/onvif: ONVIF node.js implementation · GitHub"
[7]: https://github.com/AlexxIT/go2rtc/blob/master/internal/dvrip/README.md "go2rtc/internal/dvrip/README.md at master · AlexxIT/go2rtc · GitHub"
