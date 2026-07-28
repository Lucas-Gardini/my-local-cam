# Changelog

Todas as mudanças relevantes do MyLocalCam são documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[Versionamento Semântico](https://semver.org/lang/pt-BR/). O histórico detalhado abaixo começa
na versão 0.4.0.

## [0.6.1](https://github.com/Lucas-Gardini/my-local-cam/releases/tag/v0.6.1) - 2026-07-28

### Corrigido

- Tela preta ao abrir a aplicação com câmeras no layout. O player agora só aplica o enquadramento
  depois que o elemento `<video>` interno foi criado.
- Falha ao iniciar o bridge com fontes DVR-IP. O app agora aguarda o carregamento dos protocolos
  necessários e registra os streams sequencialmente somente depois que o go2rtc está pronto.

## [0.6.0](https://github.com/Lucas-Gardini/my-local-cam/releases/tag/v0.6.0) - 2026-07-27

### Segurança

- Toda a conexão persistida de cada câmera — endereço `xaddrs`, usuário, senha e fontes HD/SD —
  passou a ser protegida em um único blob `connectionEncrypted` com `safeStorage`/DPAPI.
- A migração do formato 0.5 agora é automática e atômica. Se uma câmera não puder ser
  descriptografada, nenhum registro é sobrescrito parcialmente e o bridge não é iniciado.
- O comando do go2rtc passou a receber somente configuração inline sem segredos. As fontes
  deixaram de ser gravadas em YAML e agora são registradas pela API em loopback depois do boot.
- Arquivos temporários `mylocalcam-go2rtc.yaml` deixados por versões anteriores são removidos na
  inicialização e no encerramento.

### Backup

- Novo formato portátil com `format: "mylocalcam-backup"` e `version: 1`.
- Backups exportados contêm conexões e credenciais em texto legível e exigem confirmação explícita
  antes do salvamento.
- A importação valida o arquivo completo antes de substituir os dados e protege as conexões em
  memória antes da gravação.
- Mantida compatibilidade com backups estruturalmente equivalentes e com backups criptografados da
  versão 0.5, quando importados pela mesma conta do Windows.

## [0.5.0] - 2026-07-27

### Adicionado

- Enquadramento individual por câmera com os modos **Preencher** e **Exibir inteira**.
- Persistência da preferência de enquadramento e controle disponível no visualizador e na expansão.

## [0.4.0] - 2026-07-27

### Adicionado

- Tela de configurações com inicialização automática no Windows e qualidade padrão HD/SD.
- Senha opcional de desbloqueio na abertura, armazenada como hash `scrypt`.

### Corrigido

- Fluxo de definição e validação da senha de desbloqueio.
- Remontagem desnecessária da aplicação ao salvar a senha.
- Decisão da tela de bloqueio limitada ao início de cada sessão.
