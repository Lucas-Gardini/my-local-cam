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
- [ ] Criar teste ou cenário para validar esquema de câmera inválida e instalação limpa.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar CI de PR Windows com lint, testes, tipos e build. Conferir binário e dependências.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 2 — Bridge
Arquivos em main/bridge/go2rtcService.ts, ipc/bridgeHandlers.ts.
- [ ] Criar teste ou cenário para simular saída tardia, porta ocupada, falha de spawn, alterações de A preservando B e parada durante retry.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar serializar supervisor e sincronização incremental por fonte, tentativas 1/2/4/8/16s, verificar PUT e limpar probes.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 3 — Câmeras
Arquivos em main/cameras, ipc/cameraHandlers.ts, CamerasPage.tsx, shared/ipc.types.ts, preload.
- [ ] Criar teste ou cenário para testar exclusão durante resolução, credencial em destino diferente, HD e SD distintos e falha após salvar.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar test(input,id?) e mutações versionadas, separar persistência de mídia pendente e invalidar fontes antigas.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 4 — Player
Arquivos em CameraCard, CameraPlayer, ViewerPage, LayoutGrid.
- [ ] Criar teste ou cenário para simular quadro antigo, suspensão 5s, congelamento 15s, eventos tardios e desmontagem.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar coordenar VideoRTC, estados e qualidade adaptativa, áudio único, PNG e atalhos.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 5 — Dados
Arquivos em applicationStore, layoutHandlers, settingsBackupService, settingsHandlers, SettingsPage.
- [ ] Criar teste ou cenário para restaurar legado, rejeitar referências inválidas, senha incorreta e alterações de conteúdo sem gravação.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar gravações atômicas e limpeza de tiles, confirmar resumo, backup autenticado versionado com preferências visuais.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 6 — Sessão e janelas
Arquivos em main/index, createWindow, ipc, App, TopBar.
- [ ] Criar teste ou cenário para bloquear janela secundária e impedir IPC sensível ou reprodução, fechar monitor.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar sessão no principal, inatividade opcional, janelas por monitor, rotação independente e temas.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 7 — Dispositivos
Arquivos em main/cameras/onvifResolver, CamerasPage, CameraCard.
- [ ] Criar teste ou cenário para simular descoberta cancelada e perda de foco no PTZ.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar descobrir localmente sob demanda, deduplicar, confirmar cadastro e limitar movimento por capacidade.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 8 — Diagnóstico
Arquivos em main/ipc, renderer/pages, preload.
- [ ] Criar teste ou cenário para garantir relatório sem dados pessoais e reconectar apenas offline.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar expor métricas locais e relatório sanitizado.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.

### Task 9 — Entrega
Arquivos em README, CHANGELOG, package.json, testes de integração.
- [ ] Criar teste ou cenário para verificar regressões e execução local com duas fontes e go2rtc distribuído.
- [ ] Executar isoladamente e verificar a lacuna.
- [ ] Implementar integrar alterações, versionar pré-1.0, validar instaladores e registrar pendências de hardware, grades 4/9/16/25 e 72h.
- [ ] Rodar npm test e npm run typecheck e confirmar o resultado esperado.
- [ ] Revisar diferenças e incluir no commit de integração.
