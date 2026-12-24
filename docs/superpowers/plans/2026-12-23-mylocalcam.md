# MyLocalCam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Preservar vídeo independente por câmera e evoluir o visualizador local.
**Architecture:** Principal controla dados e mídia. Preload tipado e renderer sem segredos.
**Tech Stack:** Windows 11, Electron, TypeScript, React, go2rtc, Vitest.
**Spec:** ../specs/2026-12-23-mylocalcam-1.0-design.md

## Global Constraints
Sem publicação, nuvem, gravação contínua, bandeja ou telemetria. Preservar formatos antigos e recursos indicados na especificação. Cada módulo novo expõe seus tipos via shared e testa com dependências locais simuladas.

## Review Focus
Saída tardia de processo, exclusão durante resolução, senha incorreta de backup, quadro antigo após troca e bloqueio em janela secundária devem ser cobertos nos respectivos testes.

### Task 1 — Base
Arquivos em package.json, vitest.config.ts, .github/workflows/ci.yml.
- [x] Criar teste ou cenário para validar esquema de câmera inválida e instalação limpa.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Implementar CI de PR Windows com lint, testes, tipos e build. Conferir binário e dependências.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 2 — Bridge
Arquivos em main/bridge/go2rtcService.ts, ipc/bridgeHandlers.ts.
- [x] Criar teste ou cenário para simular saída tardia, porta ocupada, falha de spawn, alterações de A preservando B e parada durante retry.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Serializar supervisor e sincronização incremental por fonte, tentativas 1/2/4/8/16s, verificar PUT e limpar probes.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 3 — Câmeras
Arquivos em main/cameras, ipc/cameraHandlers.ts, CamerasPage.tsx, shared/ipc.types.ts, preload.
- [x] Criar teste ou cenário para testar exclusão durante resolução, credencial em destino diferente, HD e SD distintos e falha após salvar.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Implementar test(input,id?) e mutações versionadas, separar persistência de mídia pendente e invalidar fontes antigas.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 4 — Player
Arquivos em CameraCard, CameraPlayer, ViewerPage, LayoutGrid.
- [x] Criar teste ou cenário para simular quadro antigo, suspensão 5s, congelamento 15s, eventos tardios e desmontagem.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Coordenar VideoRTC, estados e qualidade adaptativa, áudio único, PNG e atalhos.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 5 — Dados
Arquivos em applicationStore, layoutHandlers, settingsBackupService, settingsHandlers, SettingsPage.
- [x] Criar teste ou cenário para restaurar legado, rejeitar referências inválidas, senha incorreta e alterações de conteúdo sem gravação.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Implementar gravações atômicas e limpeza de tiles, confirmar resumo, backup autenticado versionado com preferências visuais.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 6 — Sessão e janelas
Arquivos em main/index, createWindow, ipc, App, TopBar.
- [x] Criar teste ou cenário para bloquear janela secundária e impedir IPC sensível ou reprodução, fechar monitor.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Implementar sessão no principal, inatividade opcional, janelas por monitor, rotação independente e temas.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 7 — Dispositivos
Arquivos em main/cameras/onvifResolver, CamerasPage, CameraCard.
- [x] Criar teste ou cenário para simular descoberta cancelada e perda de foco no PTZ.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Descobrir localmente sob demanda, deduplicar, confirmar cadastro e limitar movimento por capacidade.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 8 — Diagnóstico
Arquivos em main/ipc, renderer/pages, preload.
- [x] Criar teste ou cenário para garantir relatório sem dados pessoais e reconectar apenas offline.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Expor métricas locais e relatório sanitizado.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

### Task 9 — Entrega
Arquivos em README, CHANGELOG, package.json, testes de integração.
- [x] Criar teste ou cenário para verificar regressões e execução local com duas fontes e go2rtc distribuído.
- [x] Executar isoladamente e verificar a lacuna.
- [x] Integrar alterações, gerar e conferir os pacotes pré-1.0 e registrar pendências de hardware, grades 4/9/16/25 e 72h.
- [x] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [x] Revisar diferenças e incluir no commit de integração.

## Resultado integrado em 24/12/2026

Entrega local 0.7.0 na branch feature/local-viewer. O aceite de 1.0 permanece aberto. A equipe trabalhou em módulos independentes na mesma branch. A revisão e o commit consolidam os módulos juntos. Os testes de IPC, bridge, câmeras e reprodução são automatizados. O fluxo de configurações e a conexão WebSocket foram exercitados com o Electron em perfil separado. O teste do go2rtc usa duas fontes sintéticas e observa o produtor de controle.

### Validação de campo pendente antes da versão 1.0

- [ ] Validar o instalador e o portátil em Windows limpo, incluindo atualização a partir da versão 0.6.1, cancelamento e encerramento sem processo residual.
- [ ] Conferir áudio, PNG, PTZ, descoberta e reconexão usando câmeras físicas RTSP, ONVIF e DVR-IP. Verificar redirecionamentos de mídia no go2rtc.
- [ ] Validar o segundo monitor, a remoção dele durante uso e o bloqueio das duas janelas.
- [ ] Comparar 0.6.1 e 0.7.0 com as mesmas fontes e resolução em grades de 4, 9, 16 e 25. Registrar CPU, memória, sessões e continuidade de uma câmera de controle ao trocar outra.
- [ ] Executar 72 horas contínuas com decodificação real e ciclos de perda de rede. O teste de 72 horas virtuais cobre temporizadores e limpeza de sessões simuladas.
