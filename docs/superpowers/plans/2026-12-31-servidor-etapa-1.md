# Servidor de gravação, etapa 1: gravar — plano

> Historical document: from v0.47.0, the package and CLI use English names. For current installation and command syntax, see the root README.

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Execução nesta sessão, sem subagentes (limite do usuário).

**Goal:** um serviço sem tela, instalado por `.deb` no Debian 13, que grava as câmeras 24 h em um ou mais discos e apaga o mais antigo.

**Architecture:** o código das câmeras deixa de importar Electron: quem inicia o programa entrega pasta de dados, cofre e armazenamento (`host.ts`). `src/server` é outra entrada, compilada em um arquivo só para Node 24. O gravador lê `stream.mp4` do go2rtc local, divide em quadros completos e escreve MP4 comuns.

**Tech Stack:** TypeScript, Node 24, go2rtc 1.x já embutido, Vite (SSR), systemd, `dpkg-deb`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-servidor-gravacao-design.md`

## Global Constraints

- Nenhuma porta aberta na rede nesta etapa. go2rtc só em `127.0.0.1`.
- Arquivos em `<disco>/MyLocalCam/<id da câmera>/<dia local>/<início em UTC>.mp4`; índice por dia que pode ser refeito.
- Cerca de 5 minutos por arquivo, dividido em quadro completo; `fdatasync` a cada 5 s (perda máxima de 10 s).
- Sem vídeo por 12 s: reconecta, esperas de 1, 2, 4, 8, 16, 30 s, sem limite.
- Senha recusada: uma tentativa a cada 30 min por aparelho (todos os canais do mesmo DVR), ou ao editar.
- Limpeza abaixo de 5% livres ou 10 GB, o maior; nunca o protegido.
- Discos só em `/srv/mylocalcam/<nome>`; sem ponto de montagem, só com `--limite`.
- O modo local não muda de comportamento.
- `src/server` e o que ele importa não podem importar `electron`; um teste percorre os imports.
- Textos do serviço por SSH só em português.

## Review Focus

- HD montado depois do serviço, ou desmontado com ele rodando: nunca gravar na pasta vazia que sobra.
- Disco travado (sem erro, sem resposta): os outros continuam gravando.
- Relógio que volta (hora corrigida pela rede depois de ligar): nome repetido não substitui arquivo.
- Câmera só com som, ou que troca de codec/resolução no meio: arquivo novo, nunca um arquivo corrompido.
- Importar outro backup por cima: gravações das câmeras removidas continuam e são limpas normalmente.

### Task 1: núcleo sem Electron

**Files:** Create `src/main/host.ts`, `src/main/ipc/lock.ts`, `src/main/log/page.ts`; Modify `storage/applicationStore.ts`, `bridge/go2rtcService.ts`, `ipc/guard.ts`, `log/index.ts`, `cameras/cameraRepository.ts`, `index.ts`; Test `tests/serverCore.test.ts`, `tests/removals.test.ts`.

**Interfaces — Produces:**
- `provideHost(h: Host)`, `host(): Host`; `Host { dataFolder: string; resourcesFolder: string; cipher: ConnectionCipher; openStore<T>(defaults: T): KeyStore<T> }`
- `KeyStore<T> { store: T; get(k); set(k, v); onDidChange(k, listener) }`
- `lock.ts`: `isLocked, lock, unlock, assertUnlocked, lockListeners` (reexportados por `guard.ts`)

- [ ] Teste: a partir de `src/server/service.ts`, nenhum módulo alcançado importa `electron` nem `electron-store`. Falha.
- [ ] Separar; todos os testes atuais passam; `npm run smoke` passa.

### Task 2: dados do serviço

**Files:** Create `src/server/files.ts` (`writeAtomic(file, text)`, `openJsonStore(file, defaults)`), `src/server/key.ts` (`openCipher(file)`); Test `tests/serverData.test.ts`.

- [ ] Testes: chave criada com 32 bytes e reaproveitada; texto cifrado diferente a cada vez e recusado se alterado; chave perdida com dados salvos dá erro, não uma chave nova; gravação deixa o arquivo antigo inteiro se falhar.

### Task 3: divisão e arquivo

**Files:** Create `src/server/recording/fragments.ts` (`class FragmentReader { feed(chunk): Fragment[]; init: Init | null }`), `src/server/recording/segmentFile.ts` (`openSegment`, `recoverSegment`); Modify `src/main/clips/mp4.ts` (exporta `readFragment`, `describeTracks`); Test `tests/serverSegments.test.ts`.

**Produces:** `Fragment { data: Buffer; video: boolean; key: boolean }`; `Init { data: Buffer; video: string | null; audio: string | null }`; `openSegment(folder, start: Date, init) → { write(fragment), sync(), finish(): Promise<{ file, start, end, size }> }`.

- [ ] Testes: fluxo cortado em qualquer ponto dá os mesmos fragmentos; dois arquivos seguidos juntos têm todos os quadros, e cada um começa em quadro completo; `ffprobe`/leitor próprio abre; arquivo interrompido em qualquer byte é concluído e mantém os quadros inteiros; interrompido sem quadro é apagado; nome repetido não substitui.

### Task 4: catálogo e limpeza

**Files:** Create `src/server/recording/catalog.ts`, `src/server/recording/cleanup.ts`; Test `tests/serverCatalog.test.ts`.

**Produces:** `openCatalog(root) → { segments(camera?, from?, to?), add(segment), remove(segment), used(), cameras() }`; `toDelete({ free, total, used, limit, segments, protectedPeriods }) → Segment[]`.

- [ ] Testes: índice perdido, truncado ou com arquivo a mais é refeito; mais antigo primeiro, de qualquer câmera; protegido fica; limite do SSD; nada a apagar é informado.

### Task 5: discos e escolha

**Files:** Create `src/server/recording/placement.ts` (`assign(cameras, disks)`, `place(...)`), `src/server/recording/disks.ts`; Test `tests/serverDisks.test.ts`.

- [ ] Testes: distribuição proporcional e estável; reserva fora do Automático; falha usa a reserva primeiro, depois os outros, inclusive para disco fixo; volta quando o disco volta; identificação errada ou desmontado não grava; sem limite e sem montagem recusa; escrita que não termina em 10 s conta como falha.

### Task 6: gravador

**Files:** Create `src/server/recording/gate.ts`, `src/server/recording/cameraRecorder.ts`, `src/server/recording/index.ts`; Test `tests/serverRecorder.test.ts`, `tests/serverGate.test.ts`.

- [ ] Testes com servidor HTTP falso e tempos curtos: divide no tempo; silêncio reconecta; esperas crescentes; uma senha recusada segura todos os canais do DVR e é liberada ao editar; câmera pausada não abre; disco que falha no meio passa para o outro; `cut()` encerra no próximo quadro completo.

### Task 7: serviço e comandos

**Files:** Create `src/server/service.ts`, `src/server/control.ts`, `src/server/cli.ts`, `src/server/index.ts`, `vite.server.config.ts`; Modify `package.json` (`build:server`), `tsconfig.node.json`; Test `tests/serverControl.test.ts`, `scripts/servidor.cjs` (serviço compilado com câmera e DVR de teste, corte no meio da escrita).

- [ ] `estado`, `importar`, `disco adicionar|reserva|listar|remover`, `camera <nome> --disco|--som`.
- [ ] Roteiro: importar, gravar, matar com SIGKILL, ligar de novo, arquivo concluído e gravação retomada.

### Task 8: pacote e CI

**Files:** Create `scripts/pacote-servidor.sh`, `resources/servidor/*` (unit, postinst, prerm, postrm), `scripts/debian.sh` (teste instalado); Modify `ci.yml`, `release.yml`.

- [ ] `MyLocalCam-Servidor-<versão>-amd64.deb`; Node 24 oficial com soma conferida; instala e inicia em Debian 13 com systemd; remover mantém dados e gravações.

### Task 9: documentação e versão 0.42.0

- [ ] `CHANGELOG.md`, `CLAUDE.md`, `README.md`/`README.en.md`, revisão própria do diff, commit, push, acompanhar a release.
