# Servidor, etapa 2: app pelo servidor e celular ao vivo

> Historical document: from v0.47.0, the package and CLI use English names. For current installation and command syntax, see the root README.

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Execução nesta sessão, sem subagentes (limite do usuário).

**Goal:** o app do PC trabalha pelo servidor, com a mesma interface, e o celular vê o ao vivo servido por ele.

**Architecture:** os tratadores das câmeras, dos layouts e do acesso remoto saem do IPC do Electron para um registro neutro (`commands.ts`), que recebe um "chamador". No app, uma tabela diz se cada comando é atendido aqui ou no servidor. A conexão é TLS em porta própria, com o certificado fixado no pareamento. O vídeo chega por um túnel que ocupa `127.0.0.1:1984` e `:8555` do PC.

**Spec:** `docs/superpowers/specs/2026-12-31-servidor-gravacao-design.md`

## Global Constraints

- O app nunca troca de modo sozinho. Conectado ao servidor, não abre conexão com nenhuma câmera, e o go2rtc local não inicia.
- Código de pareamento: 5 minutos, uma vez; a impressão digital é conferida antes de enviar qualquer coisa.
- As portas aceitam só endereços da rede local. O go2rtc continua em `127.0.0.1`.
- O servidor repassa só transmissões conhecidas e só mensagens da lista. Senhas nunca voltam para a interface.
- Senha recusada: uma tentativa a cada 30 minutos, somando gravação e quem assiste.
- Bloquear o app fecha a conexão daquele PC. O servidor continua gravando.
- Um comando sem lugar definido não compila.
- Cadastro local intacto ao trocar de modo.

## Review Focus

- O servidor muda de IP: o PC mostra "sem resposta" e aceita o novo endereço sem parear de novo.
- O servidor reinicia com o app aberto: tudo volta sozinho, sem recarregar o app.
- Dois PCs editando: a mudança de um aparece no outro.
- Outro programa ou uma página da internet tentando a porta local do túnel: recusado.
- App e servidor de versões diferentes: a tela diz qual atualizar, sem apagar o pareamento.

## Tarefas

### 1. Comandos sem Electron
`src/main/commands.ts` (`Caller { id; gone(); onGone(run) }`, `commands.handle(channel, (caller, ...args))`, `runCommand(channel, caller, args)`), `src/main/events.ts` (`publish(kind, except?)`, `onPublish`). Câmeras, layouts, importação, gravações do DVR, histórico, acesso remoto e fala passam a usá-los. `guard.ts` liga o registro ao IPC.
Testes: chamador que some encerra a reprodução; a mudança de layout avisa os outros, não quem mudou; `serverCore` continua sem Electron.

### 2. Porta do servidor
`src/server/door/certificate.ts` (`openCertificate(folder)`), `src/shared/pairingCode.ts` (`encodePairing`, `decodePairing`), `src/shared/wire.ts` (JSON com bytes), `src/server/door/door.ts` (parear, controle, vídeo, trecho, WebRTC por TCP), `src/server/viewing.ts` (a espera de senha para quem assiste).
Testes: aperto de mão real; código de uso único; impressão errada; endereço de fora; comando fora da tabela; transmissão desconhecida; mensagem fora da lista; PC removido perde a conexão; senha recusada não chega à câmera de novo.

### 3. Cliente no app
`src/main/serverMode/places.ts` (tabela), `client.ts` (conexão que volta sozinha), `tunnel.ts` (portas locais), `index.ts` (parear, trocar, copiar, estado). `catalog.ts` entrega câmeras e layouts do modo atual a fotos, trechos, câmera flutuante e barra de tarefas.
Testes: cliente e porta reais, um contra o outro; queda e retorno; troca de modo guarda layout aberto, câmera flutuante, painel e monitores de cada lado.

### 4. Interface
"Onde ficam as câmeras" em Ajustes, etiqueta no topo, "Servidor sem resposta", "Vale no servidor"/"Só neste computador", cópia inicial, computadores conectados. Textos em inglês.

### 5. Servidor completo e prova
Comandos `parear` e `computador`, acesso de celulares pelo servidor, histórico alimentado pelo gravador, avisos de câmera fora do ar. Parte `servidor` do smoke: o app real contra o servidor compilado. Debian na CI confere que só 8390 abre.

### 6. Documentação e versão 0.43.0
