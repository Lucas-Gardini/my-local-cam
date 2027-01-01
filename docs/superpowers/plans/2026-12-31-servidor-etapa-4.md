# Servidor, etapa 4: rever no celular e na TV

> Historical document: from v0.47.0, the package and CLI use English names. For current installation and command syntax, see the root README.

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Execução nesta sessão, sem subagentes (limite do usuário).

**Goal:** na página servida pelo servidor, rever o que cada câmera gravou, com permissão por aparelho e uma faixa de avisos.

**Architecture:** o controle da reprodução (dois vídeos, corte, repetição) vira JavaScript puro em `src/renderer/src/lib/saved-player.js`, usado pelo app e entregue também à página, como já acontece com `video-rtc.js`. O servidor de acesso remoto ganha a consulta do dia e a entrega dos arquivos por intervalos, com `sendFile`.

**Spec:** `docs/superpowers/specs/2026-12-31-servidor-gravacao-design.md` ("No celular e na TV", "Avisos")

## Global Constraints

- A página não altera nada: só consulta e assiste.
- "Pode rever gravações" por aparelho, ligada por padrão. Só existe quando quem serve a página é o servidor de gravação.
- Cada pedido confere aparelho, câmera liberada, permissão e bloqueio. Retirar o acesso encerra o vídeo em andamento.
- Tudo funciona com as setas e o Enter do controle da TV.
- Textos em português e inglês em `remote/page/text.js`.
- `PROTOCOL` passa a 3.

## Review Focus

- Aparelho sem permissão pede o arquivo direto pelo endereço: recusado.
- Permissão retirada durante a reprodução: o vídeo para.
- Câmera não liberada nem aparece nos avisos.
- TV com um só decodificador: a página não prepara o próximo arquivo ao mesmo tempo.
- Aparelho que some da rede com o vídeo aberto: a conexão não fica presa.

## Tarefas

1. `saved-player.js` com `createReplay({ videos, address, read, cut, onChange, ahead })`; `ServerRecordings.tsx` passa a usá-lo. Testes com vídeos simulados.
2. `remote/server.ts`: `/api/gravacoes?camera=&dia=[&agora=1]`, `/gravacao?camera=&arquivo=`, `recordings` e `warnings` em `/api/state`. Testes em `tests/remoteServer.test.ts`.
3. `StoredDevice.recordings`, `changeDevice`, caixa "Pode rever gravações" em `RemoteSettings.tsx`.
4. `remote/page/replay.js`: dia, linha do tempo, saltos, "Há 2 minutos", som, tela cheia, setas. Faixa de avisos.
5. Verificação com um navegador de verdade no smoke do servidor, documentação e versão 0.45.0.
