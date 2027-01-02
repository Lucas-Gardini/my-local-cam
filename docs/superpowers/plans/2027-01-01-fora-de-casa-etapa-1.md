# Acesso fora de casa, etapas 0 e 1: plano de construção

> **Para quem executa:** usar superpowers:executing-plans (ou subagent-driven-development), tarefa por tarefa.

**Objetivo:** `https://cameras.exemplo.com` mostra, pela VPS, uma página servida pelo servidor de casa, com vínculo por um código e reconexão sozinha. Ainda sem câmeras.

**Arquitetura:** o servidor de casa mantém um processo `ssh` que abre `127.0.0.1:18443` na VPS e o liga a um socket Unix em casa. Nesse socket há um servidor HTTP novo e separado. Na VPS, um site comum do nginx recebe o HTTPS e repassa para essa porta.

**Tecnologias:** TypeScript, Node 24, Zod, Vitest, OpenSSH, nginx, certbot, POSIX sh, Docker nos testes.

**Desenho:** `docs/superpowers/specs/2027-01-01-acesso-fora-de-casa-design.md`

**Próximos planos:** ao vivo, gravações, PTZ, fala e revisão, um por etapa, depois dos resultados da etapa 0.

## Regras gerais

- Commit, push, VPS real e DNS só com autorização do usuário. Onde o método pede commit, parar em um ponto testado e seguir.
- Nada alcançado por `src/server/index.ts` importa Electron (`tests/serverCore.test.ts`).
- Textos do app em português dentro de `t("…")`, com a versão em `src/shared/en.ts`. Comandos e pacote da VPS em inglês.
- Nenhum processo, socket ou conexão existe com a função desligada, que é o padrão.
- Endereço, nome, identidade e chaves da VPS não vão para o registro de erros.
- O pacote da VPS só acrescenta arquivos; nunca edita um site existente.
- Versão `0.50.0` e `PROTOCOL = 4`, na mesma mudança.
- Porta na VPS: `127.0.0.1:18443`. Usuário na VPS: `mylocalcam-bridge`. Código válido por 10 minutos, uma vez.

## Atenção na revisão

1. Código colado com quebras de linha do terminal: deve funcionar (tarefa 2).
2. Código vencido ou já usado: mensagem clara, e o vínculo que já existia continua (tarefa 4).
3. Internet cai e a VPS ainda segura a sessão antiga: o app mostra "conectando" e volta sozinho em até 2 minutos (tarefas 3 e 7).
4. O nome já tem um site no nginx, ou o certificado falha: `setup` sai com erro e tudo fica como antes (tarefa 6).
5. Serviço de casa morto à força: nenhum `ssh` órfão continua segurando a ligação (tarefa 7).

## Arquivos

| Arquivo | Papel |
|---|---|
| `src/server/outside/code.ts` | Lê o código mostrado pela VPS |
| `src/server/outside/tunnel.ts` | Mantém o `ssh` vivo e diz o estado |
| `src/server/outside/enroll.ts` | Troca a chave temporária pela definitiva |
| `src/server/outside/entry.ts` | Servidor HTTP do socket, só para quem vem de fora |
| `src/server/outside/index.ts` | Junta tudo, guarda em `fora.json` |
| `src/shared/outside.types.ts` | Estado mostrado no app |
| `src/renderer/src/components/OutsideSettings.tsx` | Tela em Configurações |
| `resources/bridge/*`, `scripts/package-bridge.sh` | Pacote da VPS |
| `scripts/bridge.sh` | VPS simulada em Docker |

---

### Tarefa 0: testes descartáveis

Nada daqui entra no repositório.

- [ ] **Fala, no PC.** Com `scripts/camera.cjs` ou outro servidor RTSP de teste que aceite som de volta e o go2rtc do projeto, servir em loopback um WAV G.711 A-law de 8 kHz sem fim, um bloco a cada 20 ms, e chamar `POST /api/streams?dst=<stream>&src=<http do WAV>`.
  Registrar: o som chega? atraso? abre um segundo login na câmera? parar a origem encerra o envio? Repetir com `dvrip://…?backchannel=1`.
- [ ] **Autorização do usuário** para o teste na VPS: registro `A` temporário, um site temporário no nginx e um `ssh -R`.
- [ ] **VPS, somente leitura:** versões de nginx e OpenSSH, firewall, `nginx -T` e espaço livre.
- [ ] **4G:** página com código aleatório, arquivo de 50 MB e um WebSocket de ida e volta. Medir Mbps e atraso pelo celular, três vezes. Referência: SD das câmeras pede menos de 1 Mbps cada.
- [ ] Desfazer tudo na VPS, conferir o portfólio e escrever os números no desenho.

**Decisão:** menos de 2 Mbps estáveis, ou atraso de ida e volta acima de 600 ms, para o trabalho e volta para conversa. Se a fala falhar, só a etapa 5 volta para decisão.

### Tarefa 1: contrato entre app e servidor

**Arquivos:** criar `src/shared/outside.types.ts`; mudar `src/shared/ipc.types.ts`, `src/main/serverMode/places.ts`, `src/main/wire.ts`, `src/preload/index.ts`, `package.json`.

**Produz:**

```ts
export type OutsideFailure = "unreachable" | "identity" | "refused" | "busy" | "no-ssh";
export interface OutsideState {
	/** The address on the internet. Null before linking. */
	link: { name: string } | null;
	enabled: boolean;
	status: "off" | "connecting" | "connected";
	/** Why the last attempt failed, while it keeps trying. */
	failure: OutsideFailure | null;
}
```

Canais, todos `"server"`: `outsideState: "outside:state"`, `outsideLink: "outside:link"`, `outsideEnable: "outside:enable"`, `outsideForget: "outside:forget"`. No preload, `outside: { state(), link(code: string), enable(on: boolean), forget() }`, e cada um responde `OutsideState`.

- [ ] Criar tipos, canais e preload; subir `PROTOCOL` e a versão.
- [ ] `npm run typecheck && npx vitest run tests/serverMode.test.ts`: sem erros.

### Tarefa 2: código de vínculo

**Arquivos:** criar `src/server/outside/code.ts`, `tests/outsideCode.test.ts`.

**Produz:** `interface BridgeCode { address: string; port: number; name: string; hostKey: string; key: string }` e `decodeBridgeCode(typed: string): BridgeCode | null`.

Formato, feito para o shell gerar: `mlcb1:<IPv4>:<porta ssh>:<nome>:<chave pública ed25519 em base64>:<corpo base64 da chave privada OpenSSH>`. Espaços e quebras são retirados antes de ler. `key` volta como arquivo OpenSSH completo.

- [ ] Testes primeiro:

```ts
const code = `mlcb1:203.0.113.10:22:cameras.exemplo.com:${HOST_KEY}:${KEY_BODY}`;
it("lê o código, mesmo quebrado pelo terminal", () => {
	const broken = code.replace(/.{70}/g, "$&\r\n ");
	expect(decodeBridgeCode(broken)).toMatchObject({ address: "203.0.113.10", port: 22, name: "cameras.exemplo.com", hostKey: HOST_KEY });
	expect(decodeBridgeCode(broken)?.key).toBe(KEY_FILE);
});
it.each(["", "mlcb2:x", code.replace("203.0.113.10", "-oProxyCommand=x"), code.replace(":22:", ":70000:"), code.replace("cameras.exemplo.com", "a b;c"), `${code}:x`])(
	"recusa %s", (typed) => expect(decodeBridgeCode(typed)).toBeNull());
```

- [ ] Rodar e ver falhar; implementar com expressões fechadas (nada que comece com `-`); rodar e ver passar.

### Tarefa 3: ligação que se mantém

**Arquivos:** criar `src/server/outside/tunnel.ts`, `tests/outsideTunnel.test.ts`.

**Consome:** `OutsideFailure`.

**Produz:**

```ts
export interface BridgeLink { address: string; port: number; hostKey: string; key: string }
export function sshArguments(link: Pick<BridgeLink, "address" | "port">, files: { key: string; known: string }, socket: string): string[];
export function readFailure(output: string): OutsideFailure;
export function createTunnel(deps: {
	link: BridgeLink; folder: string; socket: string;
	spawn(args: string[]): ChildProcess; changed(): void;
}): { status(): "connecting" | "connected"; failure(): OutsideFailure | null; stop(): Promise<void> };
```

Regras:
- Argumentos: `-F none -N -T -v -p <porta>`, e por `-o`: `BatchMode=yes`, `IdentitiesOnly=yes`, `IdentityFile`, `StrictHostKeyChecking=yes`, `UserKnownHostsFile`, `GlobalKnownHostsFile=none`, `HostKeyAlgorithms=ssh-ed25519`, `ExitOnForwardFailure=yes`, `ServerAliveInterval=15`, `ServerAliveCountMax=3`, `ConnectTimeout=15`; depois `-R 127.0.0.1:18443:<socket> mylocalcam-bridge@<endereço>`.
- Ligado quando a saída traz `remote forward success`. A saída é lida sempre, guardando só os últimos 4 KB, e nunca vai para o registro.
- Causas: `Host key verification failed` → `identity`; `Permission denied` → `refused`; `remote port forwarding failed` → `busy`; `ENOENT` ao abrir → `no-ssh`; o resto → `unreachable`.
- Espera entre tentativas: 1, 2, 4… até 60 s; volta a 1 s após 60 s ligado. `identity` e `refused` esperam sempre 60 s.
- Chave e identidade em arquivos `0600` em `folder`, apagados por `stop()`.

- [ ] Testes com processo falso e relógio falso: passa a `connected`; cada causa acima; sequência de esperas `1000, 2000, 4000`; depois de uma queda com `busy`, liga na tentativa seguinte; `stop()` mata o processo, apaga os arquivos e não abre outro; argumentos exatos.
- [ ] Ver falhar, implementar, ver passar.

### Tarefa 4: vínculo, entrada e serviço

**Arquivos:** criar `src/server/outside/{enroll,entry,index}.ts`, `tests/outsideEntry.test.ts`, `tests/outsideLink.test.ts`; mudar `src/server/service.ts`, `src/server/cli.ts`.

**Produz:**

```ts
/** Sends the public key with the temporary one. Throws a translated message. */
export function enroll(code: BridgeCode, publicKey: string, folder: string): Promise<void>;
export function createEntry(deps: { name: string }): { listen(socket: string): Promise<void>; close(): Promise<void> };
export function openOutside(deps: { data: string; run: string; cipher: ConnectionCipher; changed(): void }): {
	state(): OutsideState; link(typed: string): Promise<OutsideState>;
	enable(on: boolean): Promise<OutsideState>; forget(): Promise<OutsideState>; dispose(): Promise<void>;
};
```

Regras:
- `fora.json`: `{ enabled: boolean, link: { name, secret } | null }`, com endereço, porta, identidade e chave juntos e cifrados em `secret`.
- `link`: lê o código, cria a chave com `ssh-keygen -t ed25519 -N ""`, registra na VPS com identidade conferida e limite de 20 s, **e só então** substitui o vínculo anterior e liga.
- Entrada: só `GET /`, e só com `Host` igual ao nome; outro nome recebe 421 e outra rota 404. Usa os mesmos `HEADERS` de segurança de `remote/server.ts`, exportados de lá. A página, em português e inglês pelo idioma do navegador, diz: "O acesso a esta página é liberado em casa." Sem nome do projeto, de câmera ou de aparelho.
- No Windows, usado só para desenvolver, o socket segue a regra de `control.ts`.
- CLI: `mylocalcam-server outside status|link <code>|on|off|forget`.
- `service.ts` abre depois de `openDoor()`, publica `"outside"` a cada mudança e fecha em `stop()`. Uma falha aqui é registrada e não impede a gravação.

- [ ] Testes: desligado não cria socket nem processo; nome errado 421; resposta sem palavras do projeto; `POST /` 405; vínculo que falha mantém o anterior intacto; `fora.json` não contém endereço nem chave em claro; `forget` apaga o segredo; arquivo `fora.json` danificado não derruba o serviço.
- [ ] Ver falhar, implementar, ver passar. Rodar também `tests/serverCore.test.ts`.

### Tarefa 5: tela

**Arquivos:** criar `OutsideSettings.tsx`; mudar `SettingsPage.tsx`, `src/shared/en.ts`.

- Aparece só no modo servidor, abaixo de **Acesso por outros aparelhos**, com a etiqueta "Experimental".
- Sem vínculo: explicação curta, comandos da VPS com **Copiar**, campo do código e **Vincular**.
- Com vínculo: chave liga/desliga, endereço com **Copiar**, estado em palavras e **Desvincular**, com confirmação na tela.
- Textos das causas: "A VPS não responde." · "A identidade da VPS mudou. Por segurança, a ligação foi recusada." · "A VPS não aceita mais este servidor. Gere um novo código com `sudo mylocalcam-bridge link`." · "A ligação anterior ainda está aberta na VPS. Tentando de novo." · "Falta o programa ssh no servidor."

- [ ] Montar a tela; `npm run typecheck`, `npm run lint`, `npx vitest run tests/i18n.test.ts`.
- [ ] Incluir a tela na parte `server` de `scripts/smoke.cjs`, conferindo nomes dos controles e contraste nos dois temas.

### Tarefa 6: pacote da VPS

**Arquivos:** criar `resources/bridge/{mylocalcam-bridge,enroll,prerm}`, `scripts/package-bridge.sh`; mudar `scripts/package-server.sh` (`Depends` ganha `openssh-client`).

Pacote `mylocalcam-bridge`, `Architecture: all`, `Depends: nginx, openssh-server, certbot, curl`. Gera `dist/MyLocalCam-Bridge-<versão>-all.deb`.

Comandos: `setup <name> [--certificate <folder>] [--address <ip>]`, `link`, `status`, `remove`. As duas opções dispensam certbot e DNS para quem tem o próprio certificado, e servem ao teste.

O que `setup` acrescenta:
- Usuário de sistema `mylocalcam-bridge`, shell `/bin/sh`, senha `*`, pasta `/var/lib/mylocalcam-bridge` (`0700`).
- `/etc/ssh/sshd_config.d/mylocalcam-bridge.conf`: um bloco `Match User mylocalcam-bridge` com `AuthenticationMethods publickey`, `AuthorizedKeysFile /var/lib/mylocalcam-bridge/authorized_keys`, `AllowTcpForwarding remote`, `PermitListen 127.0.0.1:18443`, `AllowStreamLocalForwarding no`, `AllowAgentForwarding no`, `X11Forwarding no`, `PermitTTY no`, `PermitTunnel no`, `ClientAliveInterval 15`, `ClientAliveCountMax 3`.
- `/etc/nginx/conf.d/mylocalcam-bridge.conf`: porta 80 só com `/.well-known/acme-challenge/` e redirecionamento; porta 443 com `proxy_pass http://127.0.0.1:18443`, WebSocket, `proxy_set_header X-Real-IP $remote_addr`, `proxy_buffering off`, `proxy_request_buffering off`, `proxy_read_timeout 1h`, `client_max_body_size 4k`, `access_log off`, HSTS, 20 pedidos/s por IP (rajada 60) e 40 conexões por IP. Com a casa desligada, responde 503 com uma página neutra.

Ordem do `setup`: root → nome válido → nome ainda sem site em `nginx -T` → `A` do nome igual ao IP público → guarda a resposta dos outros sites → porta 80 → `certbot certonly --webroot` → porta 443 → `nginx -t` e `sshd -t` → recarrega → confere este site e os outros → mostra o código. Uma armadilha de erro retira tudo que este `setup` criou e recarrega.

Código: chave temporária com `restrict,command="/usr/lib/mylocalcam-bridge/enroll",expiry-time="<hora local + 10 min>"`. `enroll` lê uma linha, aceita só `^ssh-ed25519 [A-Za-z0-9+/]{68}$` e troca o arquivo inteiro, de uma vez, por `restrict,port-forwarding,permitlisten="127.0.0.1:18443",command="/bin/false" <chave>`. `link` retira a chave anterior e encerra a sessão dela antes de gerar o código.

- [ ] Escrever os scripts em `sh`, com `set -eu`, e passar `shellcheck` neles.
- [ ] `bash scripts/package-bridge.sh` gera o pacote; `dpkg-deb -c` mostra só `/usr`.

### Tarefa 7: teste de ponta a ponta e publicação

**Arquivos:** criar `scripts/bridge.sh`; mudar `ci.yml`, `release.yml`, `README.md`, `README.en.md`, `CLAUDE.md`.

Dois contêineres com systemd, como em `scripts/debian.sh`: **vps** (Ubuntu 24.04, com um site que já existe na 443) e **casa** (Debian 13 com o pacote do servidor). Certificado próprio de teste.

- [ ] Verificações, cada uma com mensagem própria:
  1. `setup` e `outside link`: a página abre por HTTPS, e o site que já existia responde igual.
  2. O mesmo código de novo é recusado, e a ligação continua.
  3. Com a chave definitiva: sem terminal, sem `-L`, sem `-D` e sem `-R` em outra porta.
  4. Da VPS, `127.0.0.1:18443` só alcança a página; as portas 1984, 8390 e 8377 da casa não respondem.
  5. Rede cortada por 60 s e religada: a página volta em até 2 minutos, e a gravação de teste não teve falha.
  6. VPS reiniciada: volta sozinha.
  7. `kill -9` no serviço de casa: não sobra `ssh`, e a ligação volta com o serviço.
  8. Identidade da VPS trocada: recusa com `identity`.
  9. `setup` com nome já usado e com certificado inválido: sai com erro, e os arquivos do nginx e do SSH são idênticos aos de antes.
  10. `outside off`: a página mostra a resposta neutra 503. `apt remove` na VPS não deixa arquivos.
- [ ] CI: passo no trabalho "Servidor" e o pacote entre os artefatos. `release.yml`: publicar, somar e atestar `MyLocalCam-Bridge-*.deb`, sem mudar os nomes que já existem.
- [ ] README com os três passos, `CLAUDE.md` com a exceção e as regras deste plano.
- [ ] Final: `npm run typecheck && npm run lint && npm test && npm run build && npm run build:server && npm run smoke && npm run smoke:server` e `bash scripts/bridge.sh`, tudo sem falhas.
