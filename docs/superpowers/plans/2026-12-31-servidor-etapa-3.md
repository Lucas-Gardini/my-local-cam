# Servidor, etapa 3: rever no app

> Historical document: from v0.47.0, the package and CLI use English names. For current installation and command syntax, see the root README.

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Execução nesta sessão, sem subagentes (limite do usuário).

**Goal:** no app conectado ao servidor, achar um momento gravado, protegê-lo e salvá-lo, escolher o disco de cada câmera e ser avisado quando algo para de gravar.

**Architecture:** os arquivos MP4 do servidor chegam ao `<video>` por HTTP com intervalos (`/gravacao`), pela mesma porta e pelo mesmo túnel. O dia vem como uma lista de arquivos com horário no relógio do servidor. Os avisos passam a ser dados, traduzidos por quem mostra.

**Spec:** `docs/superpowers/specs/2026-12-31-servidor-gravacao-design.md` ("Rever gravações", "Discos", "Avisos")

## Global Constraints

- Nenhum caminho sai do servidor nem entra nele: o arquivo é procurado no catálogo pela câmera e pelo nome.
- Protegidos: até 25% de cada disco. Acima disso, recusa e explica.
- Para ver o que acabou de acontecer, o arquivo atual termina no próximo quadro completo. O vídeo nunca é convertido.
- O dia e a hora mostrados são os do servidor.
- Avisos: câmera sem gravar há 2 minutos, disco ausente ou com erro, disco sem nada que possa ser apagado. Barra do app e notificação do sistema.
- O app baixa só para a pasta escolhida pelo usuário na janela do sistema, sem substituir arquivos.
- `PROTOCOL` passa a 2.

## Review Focus

- O arquivo que está tocando é apagado pela limpeza: a tela segue para o próximo.
- O período marcado passa pelo arquivo que ainda está sendo gravado: ele é fechado antes.
- H.265 em um computador sem suporte: a tela diz isso, em vez de ficar preta.
- A conexão cai no meio de um download: nenhum arquivo pela metade com nome final.
- Dia sem gravação, buracos no dia e câmera que mudou de disco no meio do dia.

## Tarefas

### 1. Servidor: dia, corte, proteção
`src/server/recording/protections.ts` (`createProtections({ read, write, disks })` → `isProtected`, `add(camera, from, to)`, `remove(id)`, `list(camera, from, to)`), `src/server/recording/saved.ts` (`createSaved` → `day(camera, day)`, `find(camera, file)`, `cut(camera)`), `src/shared/savedRecordings.ts` (`SavedDay`), canais `saved:*` e `recording:*`.
Testes: dia com dois discos e meia-noite; proteção impede a limpeza; recusa acima de 25%; recusa período vazio.

### 2. Arquivo por HTTP
`src/main/remote/sendFile.ts` (`sendFile(request, response, file)`), rota `/gravacao` na porta e no túnel, chave do túnel posta pelo processo principal só para as páginas do app.
Testes: intervalos, intervalo impossível, arquivo desconhecido, sem autorização, outra página.

### 3. Tela
`ServerRecordings.tsx`, `lib/savedPlayer.ts` (dois vídeos: o próximo arquivo já aberto), `RecordingTimeline.tsx` compartilhada com a tela do DVR, escolha "Servidor"/"DVR", marcar início e fim, proteger, salvar.

### 4. Salvar no computador
`src/main/downloads` (um por vez, `.parte` até o fim, cancelar).

### 5. Discos e avisos
`RecordingSettings.tsx` (disco e som por câmera), avisos como dados (`src/shared/recordingWarnings.ts`), barra e notificação.

### 6. Documentação e versão 0.44.0
