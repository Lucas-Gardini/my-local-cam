# MyLocalCam 1.0 — evolução por etapas

Proposta para aprovação em 23/12/2026. Base revisada em de3426b (0.6.1).

## Objetivo e limites

Quem acompanha várias câmeras no Windows 11 deve poder corrigir uma conexão sem interromper as demais, distinguir vídeo ao vivo de uma imagem parada e restaurar seus dados com segurança. Manter Electron, React, TypeScript, Zod, electron-store e o go2rtc embarcado. Preservar operação local, sem gravação contínua, nuvem, telemetria, conta externa, bandeja ou processo após fechar. Captura é uma imagem estática salva por ação explícita. Não incluir publicação, envio de logs ou atualização automática.

## Abordagens

O usuário escolheu B, evolução completa em etapas com integração final. A estabilização isolada (A) reduziria risco imediato e adiaria os recursos pedidos. Implementar tudo simultaneamente (C) aumentaria conflitos no IPC, persistência e reprodução. B permite testar cada dependência antes de expandir o trabalho paralelo. A inclusão dos recursos no planejamento foi acordada. As regras de comportamento e os padrões abaixo são propostas técnicas para aprovação.

## Base a preservar e verificar

A inspeção foi estática. CameraCard, ViewerPage e App já oferecem duplo clique, Esc, F11, HD/SD manual, qualidade padrão e enquadramento. LayoutGrid já permite editar a grade. VideoRTC já tenta reconectar o WebSocket e suspende o documento oculto. A expansão monta um segundo player. CameraPlayer só informa o primeiro carregamento. O repositório testa DVR-IP, resolve ONVIF e aceita RTSP sem provar a transmissão. O serviço já aguarda protocolos e registra streams sequencialmente.

Manter inicialização opcional com Windows, proteção das conexões por safeStorage, migração legada, backup portátil v1 com aviso, importação legada compatível, configuração sem segredos no YAML, instalador e portátil. Antes de cada tarefa, confirmar a lacuna no código atual, registrar um teste ou cenário de reprodução e pular implementações já atendidas.

## Etapa 1 — contratos e testes

Adicionar Vitest e testes de unidade com armazenamento, relógio, subprocesso e rede simulados. Separar CI de pull requests no Windows da publicação por versão. Executar instalação pelo lockfile, verificação de tipos, lint, testes e build sem credenciais ou câmeras físicas. Verificar origem, versão e integridade do binário distribuído contra artefato confiável. Revisar dependências e compatibilidade antes de atualizar.

O processo principal controla sessões, dados e bridge. Expor apenas operações tipadas pelo preload, validar argumentos e remetente no processo principal. Diferenciar explicitamente gravação recusada, gravação concluída com mídia pendente e sucesso completo. Devolver ID e estado após persistir. Em falha de mídia, atualizar a lista e permitir repetir somente a sincronização. Nunca reenviar senha salva à interface.

## Etapa 2 — câmeras, dados e bridge

- Serializar mutações de câmeras, layouts e restaurações. Resolver operações lentas fora da escrita e conferir versão e existência ao confirmar. Rejeitar resultados obsoletos após edição, exclusão ou restauração. Alterações independentes devem sobreviver. Gravar câmera e limpeza de seus blocos numa operação, preservando as posições restantes. Validar IDs únicos, referências e seleção antes de importar. Se houver inconsistência, explicar e manter o estado anterior. Permitir seleção nula e usar o primeiro layout disponível.
- Testar fontes distintas HD e SD com conexão real pelo probe temporário do go2rtc, inclusive após resolução ONVIF. Reutilizar a senha no principal quando a edição a deixar vazia e o destino permanecer o mesmo. Exigir nova confirmação de credenciais para outro destino. Remover recursos temporários mesmo em timeout. Distinguir falha parcial por qualidade, autenticação quando identificável, indisponibilidade, timeout e erro desconhecido. Só declarar conexão quando o produtor conectar. A reprodução de quadros é verificada pelo player.
- Um único supervisor serializa início, parada e reconciliação. Tratar erro de criação e saída, consumir ou descartar saídas, ignorar eventos antigos e cancelar tentativas ao fechar. Após falha inesperada tentar em 1, 2, 4, 8 e 16 segundos, depois oferecer tentativa manual. Restaurar a configuração mais recente. Evitar segunda instância disputando a porta e interromper a inicialização da mídia com aviso se a porta estiver ocupada.
- Comparar fontes desejadas e aplicadas por ID e qualidade em memória. Alterar nome ou enquadramento não toca no vídeo. Atualizar ou excluir apenas streams afetados, em sequência. Validar no binário embarcado substituição com espectadores ativos, inclusive resposta HTTP de erro após aplicação. Conferir fonte efetiva e continuidade de uma câmera de controle. Se a substituição direta for ambígua, registrar novo nome versionado, migrar os players afetados e retirar o antigo. Falhas ficam pendentes com aviso. Reservar reinício global para queda do serviço ou ação explícita.

### Regras propostas após revisão independente

- Ao confirmar mudança de fonte ou restauração, invalidar a geração anterior nas janelas afetadas, limpar a imagem e ignorar eventos atrasados, mesmo com IDs reutilizados. Mostrar mídia pendente até o primeiro quadro novo. Nunca exibir a câmera anterior com o novo nome.
- Manter o teste opcional. Como em buildCamera, exigir resolução válida para salvar. Se houver fontes válidas e o teste falhar ou o bridge estiver indisponível, permitir salvar com aviso e indicar as qualidades pendentes. Se faltar resolução obrigatória, preservar o cadastro anterior.
- Para reutilizar senha, comparar usuário, protocolo, host normalizado e porta efetiva com os destinos já autorizados daquela câmera. Em ONVIF, aceitar a porta RTSP anunciada pelo dispositivo no mesmo host. Para outro host, pedir autorização explícita antes de enviar credenciais. Não propagar credenciais em redirecionamentos para destinos não autorizados.
- A comparação de desempenho orienta otimização. Bloqueiam o aceite perda de reprodução reproduzível em carga antes suportada, vazamento confirmado de memória ou conexões e processos residuais. Registrar diferenças de CPU e memória com contexto de hardware, sem fixar um limite universal.

## Etapa 3 — reprodução e proteção

- Um controlador por reprodução coordena eventos do VideoRTC e avanço de quadros. Exibir conectando, online, reconectando com contagem, indisponível ou vídeo parado. Após 15 segundos sem avanço durante reprodução visível, tentar recuperar somente esse player. Não confundir cena imóvel com ausência de quadros. Evitar temporizadores concorrentes com a reconexão nativa. Cancelar recursos ao desmontar. Alterar nome ou enquadramento não recria o player.
- Preservar qualidade manual por padrão. Modo adaptativo opcional usa SD na grade e HD ao ampliar, com preferência manual por câmera e retorno à qualidade anterior ao reduzir. Suspender após 5 segundos oculto, fora de vista ou minimizado. Reutilizar ou suspender o player coberto na expansão. Retomar ao voltar sem acumular conexões.
- Com senha configurada, bloquear acesso a dados, operações sensíveis e reprodução até desbloquear. Aplicar no principal e em todas as janelas. Parar sessões e bridge ao bloquear. Bloqueio por inatividade opcional, desligado por padrão, com intervalo configurável. Não registrar teclas. Manter verificação de senha existente.
- Oferecer backup portátil protegido por senha com biblioteca mantida, derivação de chave e criptografia autenticada em formato versionado. Manter leitura dos formatos suportados e exportação legível com aviso explícito. Incluir câmeras, layouts, seleção e preferências visuais. Excluir senha de desbloqueio, inicialização do Windows e caminhos locais. Mostrar resumo antes de substituir. Senha incorreta, conteúdo alterado ou falha de escrita preservam dados anteriores.

## Etapa 4 — recursos de uso diário

- Diagnóstico local sob demanda mostra estado do bridge, tempo ativo, CPU e memória do app e bridge, câmeras por estado, resolução quando disponível e última falha. Indicar dados indisponíveis. Permitir reconectar apenas as offline e salvar relatório local sanitizado sem URLs, credenciais, endereços, nomes de câmeras ou caminhos pessoais.
- No cartão, áudio inicialmente mudo, uma câmera audível por janela e captura PNG do quadro atual por diálogo de salvamento. Desabilitar quando a mídia não permitir. Acrescentar atalhos de áudio e captura no cartão em foco, sem interceptar formulários. Manter F11, Esc e duplo clique.
- Rotação opcional de layouts selecionados por janela com intervalo configurável, pausada ao editar, bloquear ou ampliar. Tema escuro padrão e opção clara persistida. Uma janela auxiliar de visualização por monitor adicional, com seleção independente. Ao desconectar monitor, recolher a janela auxiliar. Fechar a principal encerra todas.
- Descoberta ONVIF apenas por ação do usuário na rede local, com cancelamento, deduplicação e confirmação antes de cadastrar. PTZ manual apenas em dispositivos ONVIF compatíveis. Oferecer direção e zoom conforme capacidades, com parada ao soltar, perder foco ou bloquear e limite de duração no dispositivo. Sem movimento automático.

## Integração e aceite

Subagentes trabalham em módulos separados após definir contratos comuns. A coordenação integra por etapa, revisa conflitos e consolida a entrega final local com documentação, changelog e versão conforme regras do projeto. Não publicar versão 1.0 automaticamente. Escolhas de componentes, bibliotecas compatíveis, divisão de arquivos e detalhes de apresentação ficam com a implementação.

Exigir regressões automatizadas para falhas e cancelamentos, escrita simultânea, restauração inválida, bloqueio, limpeza de players e reconciliação. Executar contra o go2rtc distribuído com fontes locais controladas. Validar instalação e portátil no Windows. Comparar CPU, memória, conexões e recuperação em grades de 4, 9, 16 e 25 câmeras com a mesma carga antes e depois. Testar perda de rede, queda do bridge, troca de layout, suspensão e encerramento sem processo residual. Registrar ensaio de 72 horas e testes reais RTSP, ONVIF, XMEye, PTZ e múltiplos monitores. Marcar como pendente qualquer cenário sem equipamento, tempo ou ambiente disponível. Simulações não certificam hardware.
