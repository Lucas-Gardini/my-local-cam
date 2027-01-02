# MyLocalCam

**Português** · [English](README.en.md)

<div align="center">

<img src="src/renderer/src/assets/logo.png" alt="Logo do MyLocalCam" width="112">

<p>
  <a href="https://github.com/Lucas-Gardini/my-local-cam/releases/latest"><img src="https://img.shields.io/github/v/release/Lucas-Gardini/my-local-cam?display_name=tag&sort=semver" alt="Release"></a>
  <a href="https://github.com/Lucas-Gardini/my-local-cam/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/Lucas-Gardini/my-local-cam/release.yml" alt="Build"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/platform-Windows%2011%20%7C%20Linux-0078D6" alt="Platform: Windows 11 | Linux">
  <img src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" alt="Electron">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/telemetry-none-success" alt="No telemetry">
</p>

**Visualizador local de câmeras para Windows 11 e Linux.** Não grava sozinho, sem nuvem, sem conta, sem telemetria.
Acessa câmeras ONVIF, RTSP e XMEye/DVR-IP exclusivamente pela rede local. A internet só é usada para procurar e baixar versões novas, e dá para desligar.

<img src="docs/images/ao-vivo.png" alt="Quatro câmeras de demonstração em grade, só com o nome de cada uma" width="900">

</div>

---

## Índice

- [Recursos](#recursos)
- [Instalação](#instalação)
- [Interface](#interface)
- [Câmeras](#câmeras)
- [Backup](#backup)
- [Servidor de gravação](#servidor-de-gravação) · [instalar do zero](#instalar-do-zero)
- [Configurações](#configurações)
- [Segurança](#segurança)
- [Stack](#stack)
- [Desenvolvimento](#desenvolvimento)
- [Validação local](#validação-local)
- [Empacotamento](#empacotamento)
- [Histórico de versões](#histórico-de-versões)
- [Contribuindo](#contribuindo)
- [Licença](#licença)

## Recursos

- Várias câmeras na mesma tela, em layouts que você monta e salva.
- Câmeras ONVIF, RTSP, XMEye/DVR-IP, Tapo, MJPEG por HTTP e webcams USB, com busca de câmeras na rede e cadastro de todos os canais de um DVR de uma vez.
- Imagem limpa: os detalhes e controles só aparecem ao passar o mouse.
- Modo painel para telas dedicadas, e janelas em outros monitores, cada uma com o seu layout.
- Som, fala pelo microfone, foto da câmera e controle de movimento (PTZ) nos modelos compatíveis, por botões, teclado ou controle de videogame.
- Trechos curtos salvos em MP4 quando você pede, e acesso ao que um DVR XMEye já gravou.
- Aviso do sistema quando uma câmera cai, e na tela há quanto tempo ela está sem imagem.
- Câmera flutuante por cima do jogo ou programa em uso, com atalho de teclado.
- Acesso opcional pelo navegador do celular, da TV ou de outro computador, para assistir e, se você permitir, girar as PTZ, com câmeras escolhidas por aparelho.
- Opção de deixar as câmeras fora de chamadas e capturas de tela, no Windows.
- Servidor opcional para Debian, que grava as câmeras 24 horas por dia e pode ser controlado pelo app. Veja [como instalar do zero](#instalar-do-zero).
- Senha para abrir o app, bloqueio na hora, por inatividade ou junto com o sistema, e backup protegido.

## Instalação

### Windows

1. Abra a [página da última versão](https://github.com/Lucas-Gardini/my-local-cam/releases/latest) e baixe o arquivo `MyLocalCam-Setup-<versão>.exe`.
2. Abra o arquivo e siga o instalador.
3. O instalador não é assinado, então o Windows pode mostrar o aviso **O Windows protegeu o computador**. Confira se o arquivo veio da página acima, clique em **Mais informações** e depois em **Executar assim mesmo**.

<details>
<summary>Conferir o arquivo baixado (opcional)</summary>

A partir da versão 0.31.0, cada versão traz `SHA256SUMS.txt`, com a soma de cada arquivo, e um atestado de que eles foram gerados pelo GitHub a partir deste repositório:

- **Soma:** no PowerShell, `Get-FileHash MyLocalCam-Setup-<versão>.exe` deve mostrar o mesmo valor do `SHA256SUMS.txt`. No Linux, use `sha256sum --check --ignore-missing SHA256SUMS.txt`.
- **Origem:** com o [GitHub CLI](https://cli.github.com), `gh attestation verify MyLocalCam-Setup-<versão>.exe --repo Lucas-Gardini/my-local-cam`.

</details>

### Linux

Baixe o pacote da [página da última versão](https://github.com/Lucas-Gardini/my-local-cam/releases/latest), para x64 ou arm64 (Raspberry Pi com sistema de 64 bits):

- **Ubuntu, Debian e Mint:** `sudo apt install ./MyLocalCam-<versão>-amd64.deb`
- **Fedora e openSUSE:** instale o `.rpm`.
- **Outras:** dê permissão de execução ao `.AppImage` e abra. Em algumas distribuições é preciso instalar o `libfuse2`.

Sem um cofre de senhas ativo (GNOME Keyring ou KWallet), o app avisa e continua funcionando, com proteção fraca para as senhas das câmeras. No Wayland, os atalhos da câmera flutuante podem não funcionar fora do app.

### Adicione a primeira câmera

O computador precisa estar na mesma rede das câmeras. Tenha em mãos o usuário e a senha da câmera.

1. Na tela **Ao vivo**, clique em **Buscar câmeras**.
2. Escolha a sua na lista. Se ela não aparecer, confira se o ONVIF está ativado nela ou digite o endereço indicado no manual ou no aplicativo do fabricante.
3. Dê um nome, preencha usuário e senha e clique em **Testar conexão**.
4. Se a imagem for a da câmera certa, clique em **Adicionar câmera**. Com **Mostrar no layout atual** marcado, ela já aparece em **Ao vivo**.
5. Para mudar a posição ou o tamanho, use **Editar layout**.

## Interface

A barra lateral leva a **Ao vivo**, **Câmeras** e **Ajustes**. O logo volta sempre para as câmeras.

### Ao vivo

<img src="docs/images/detalhes.png" alt="Câmera com o mouse em cima, mostrando canal, qualidade e botões" width="720">

- Em repouso, cada câmera mostra só o nome. Status, canal, resolução e botões aparecem ao passar o mouse ou navegar pelo teclado. Problemas de conexão aparecem sempre.
- Duplo clique amplia a câmera e `Esc` volta. `F11` alterna a tela cheia. Nos dois casos, os detalhes e o cursor somem após 3 segundos sem mover o mouse.
- `1` a `9` ampliam a câmera daquela posição. Com uma ampliada, `←` e `→` passam para a anterior ou a próxima. `Ctrl+1` a `Ctrl+9` trocam de layout. `?` mostra todos os atalhos.
- O botão HD/SD troca a qualidade da câmera e fica salvo para ela naquele layout. **Padrão** volta a seguir os Ajustes. Quadros com menos de 480 pixels de largura usam SD, onde a diferença não aparece; dá para desligar em **Ajustes → Reprodução**. A qualidade adaptativa, opcional, usa SD na grade e HD ao ampliar. Em **Ajustes → Reprodução**, escolha **Sempre** ou **Automática**: só enquanto outro programa, como um jogo, usar muito a placa de vídeo. No Linux, a **Automática** aparece só com placas AMD e Intel.
- Com a câmera em foco, `M` liga ou desliga o som e `S` salva uma imagem PNG. Outro botão copia a imagem para colar com `Ctrl+V`. Em **Ajustes → Fotos e trechos**, escolha uma pasta para salvar sem perguntar. **Fotografar todas**, no topo, salva uma imagem de cada câmera que está na tela. O som começa desligado e só uma câmera por janela pode tocar.
- A roda do mouse aproxima a imagem em até 8×, no ponto do cursor. Arraste para mover. No teclado, use `+`, `-`, `0` para voltar ao normal e `Shift` com as setas para mover. Se a grade tiver barra de rolagem, segure `Ctrl`. Com zoom, salvar e copiar guardam só a parte visível.
- **Preencher** ocupa toda a área e pode cortar as bordas. **Exibir inteira** mostra a imagem completa. A escolha fica salva por câmera.
- Com a câmera ampliada, **Girar 90°** e **Espelhar** corrigem a imagem de câmeras instaladas no teto ou de lado. A posição fica salva por câmera e vale também para foto, câmera flutuante, outros aparelhos e PTZ.
- Com a câmera ampliada, segure o botão do microfone para falar por ela e solte para parar. Ele só aparece quando a câmera aceita áudio. O som dela fica mudo durante a fala, e o microfone fecha ao trocar de janela ou bloquear. Em DVR XMEye, só aparece no primeiro canal, porque o áudio sai no próprio aparelho.
- O controle PTZ aparece em câmeras ONVIF e XMEye e depende do modelo. As XMEye não informam se giram, então o botão aparece em todas. Segure o botão para mover e solte para parar. Se o app travar, a câmera para em até 1,5 segundo. Nas XMEye, quem manda parar é o app: se o computador desligar ou perder a rede durante o movimento, ela pode continuar girando.
- Com o PTZ aberto, as setas do teclado giram a câmera, e `Page Up` e `Page Down` controlam o zoom dela. Em um controle de videogame, use o analógico esquerdo e os gatilhos. O botão **Média** troca a velocidade.
- Em câmeras que guardam posições, **PTZ → Posições** vai até uma delas com um clique ou salva a posição atual com um nome. As posições ficam na própria câmera, e o app pergunta antes de substituir uma.
- O botão de atividade, no topo, abre o diagnóstico, a reconexão de câmeras fora do ar, um relatório local sem nomes de câmeras, a rotação de layouts e as janelas por monitor. Fechar a janela principal encerra todas.
- O diagnóstico também mede cada vídeo enquanto está aberto: quadros por segundo, taxa em Mbps, formato, tipo de conexão (WebRTC ou MSE), quadros perdidos e se a placa de vídeo decodifica aquele formato.

### Histórico de quedas

Em **Configurações → Histórico de quedas**, veja por câmera quando ela ficou sem sinal nos últimos 30 dias, por quanto tempo e o motivo. O app só sabe de uma queda enquanto o vídeo está aberto. Por isso, o tempo com o vídeo não aberto e com o app fechado aparece separado. O histórico fica só neste computador e pode ser apagado.

### Gravar um trecho

Amplie a câmera e clique em **Gravar trecho**, ou use `G`. Clique de novo para terminar. O arquivo MP4 vai para a pasta das fotos, com o nome da câmera e a hora.

- Cada trecho tem no máximo 5 minutos, e só um é gravado por vez. O tempo fica visível na tela durante a gravação.
- O vídeo é o mesmo que está na tela, na qualidade escolhida, sem converter e sem abrir outra conexão com a câmera. **Girar** vale para o arquivo; **Espelhar** e o zoom, não.
- Sair da câmera ampliada, bloquear ou fechar o app termina o trecho e salva o que já foi gravado.
- Câmeras em H.265 geram arquivos em H.265, que alguns programas só abrem com um complemento.
- O app nunca grava por conta própria: não há agenda, gravação contínua nem por movimento.

### Câmeras olho de peixe

Amplie a câmera e clique em **Corrigir imagem olho de peixe**. A imagem redonda vira uma vista plana: arraste para olhar em volta e use a roda do mouse, ou `+` e `-`, para aproximar. `Shift` com as setas também move, e `0` volta ao início.

Em **Ajustar a lente**, escolha se a câmera está no teto, na parede ou na mesa. Se as linhas retas saírem curvas, confira se a linha verde contorna a imagem e mude a abertura ou o tipo da lente. O ajuste fica neste computador. As fotos saem corrigidas; os trechos gravados, a grade e os outros aparelhos continuam com a imagem original.

### Gravações do DVR

Em câmeras XMEye, passe o mouse sobre a câmera e clique em **Gravações**. Escolha o dia e clique na linha do tempo, ou digite o horário e clique em **Ir**. As cores separam gravação contínua, por movimento e por alarme.

- O horário é o do relógio do DVR, o mesmo escrito na imagem.
- O usuário cadastrado precisa ter permissão para ver gravações no DVR.
- O app só mostra: não copia, não altera e não apaga nada no DVR.
- Câmeras ONVIF e RTSP ainda não têm essa opção.

### Painel e outros monitores

Em **Ajustes → Painel e monitores**, para uma tela dedicada às câmeras:

- **Abrir em tela cheia** e **Layout ao abrir** valem desde o início do app. Combine com **Iniciar com o sistema**. Com senha, o app abre bloqueado.
- **Manter a tela ligada** age só enquanto **Ao vivo** estiver visível. Nesse tempo o sistema também não se bloqueia sozinho, mas o bloqueio do app por inatividade continua valendo, e aí a tela pode apagar. **Deixar apagar à noite** define um horário para a economia de energia.
- Marque em quais monitores abrir. **Reabrir nos outros monitores** traz as janelas de volta ao iniciar, cada uma com o último layout escolhido nela. Um monitor desligado é ignorado até voltar.

### Câmera flutuante

Ative em **Ajustes → Câmera flutuante**. De uma a quatro câmeras aparecem no canto da tela, por cima do que você estiver usando, sem tirar o foco. Os cliques passam direto para o programa de trás.

- `Ctrl+Shift+F8` mostra ou esconde. `Ctrl+Shift+F9` passa para a próxima câmera ou o próximo grupo. Troque os atalhos em Ajustes. Se outro programa já usar algum deles, o app avisa.
- Em **Posição e tamanho → Ajustar**, arraste e redimensione a janela, ou use as setas e `Shift` com as setas. `Esc` ou **Concluir** salva. Se o monitor usado for desconectado, ela volta para o principal.
- Escolha quais câmeras participam, quantas aparecem juntas e se a troca é automática. Cada câmera na tela é um vídeo a mais aberto. O som só toca com uma por vez.
- **Transparência** deixa ver o que está atrás. Não existe no Linux.
- Começa em SD e sem som. Ao esconder, a conexão de vídeo é encerrada.
- Funciona com jogos em **janela sem bordas**. Em tela cheia exclusiva, pode não aparecer. Não há garantia de compatibilidade com sistemas antitrapaça.
- Não aparece com o app bloqueado. Enquanto ela estiver na tela, o bloqueio por inatividade fica suspenso.
- Fechar a janela principal fecha a câmera flutuante e libera os atalhos.

### Abrir por atalho ou comando

Para um ícone na área de trabalho, um botão do Stream Deck ou uma automação, acrescente ao comando do MyLocalCam:

| Opção | O que faz |
|---|---|
| `--layout "Entrada"` | Abre naquele layout |
| `--camera "Portão"` | Amplia a câmera |
| `--tela-cheia` | Abre em tela cheia |

- No Windows, copie o atalho do MyLocalCam, abra **Propriedades** e escreva a opção no fim do campo **Destino**, depois das aspas.
- Com o app aberto, a janela que já existe é usada. Bloqueado, ele pede a senha primeiro. Um nome que não existe gera um aviso.
- As opções só abrem telas: nenhuma muda câmeras ou ajustes.
- No Windows, os layouts também aparecem no botão direito do ícone na barra de tarefas. Com uma senha definida, só enquanto o app está desbloqueado.

### Acesso por outros aparelhos

Ative em **Ajustes → Acesso por outros aparelhos**. O computador com o MyLocalCam aberto transmite as câmeras para o navegador de outros aparelhos. É **só para assistir**: nenhuma configuração muda por ali. Para um aparelho também girar as câmeras PTZ, edite-o e marque **Mover e falar**, que vem desmarcado. A fala só funciona no [endereço fora de casa](#endereço-fora-de-casa-experimental), porque o navegador exige HTTPS para usar o microfone.

1. Escolha as câmeras liberadas e clique em **Gerar código**.
2. No celular, leia o QR code. Em outro computador, abra o link de **Copiar link**, que conecta direto. Na TV, abra o endereço mostrado e digite o código.
3. Se o Windows perguntar, permita só em **redes privadas**.

- Cada código, com o seu link, vale para um aparelho e vence em 5 minutos. Depois de conectado, basta o endereço, que pode ir para os favoritos. O acesso vence após 30 dias sem uso, e cada uso renova o prazo. **Remover** corta o acesso na hora.
- **Editar** dá um nome ao aparelho e escolhe as câmeras dele. Sem escolha própria, ele vê todas as liberadas. Tirar uma câmera encerra o vídeo dela na hora.
- O botão no topo da página troca entre **Todas as câmeras** e os layouts do computador. Em telas estreitas, as câmeras do layout ficam uma abaixo da outra. Só aparecem as câmeras liberadas para aquele aparelho.
- Toque em uma câmera para ampliar. Dois dedos ou dois toques dão zoom, e deslizar passa para a próxima. Na TV, use as setas para os lados. **Rodar** troca de layout, ou de câmera com uma ampliada, a cada 10, 30 ou 60 segundos.
- Abre em SD, com opção de HD e som. Até 4 aparelhos assistem ao mesmo tempo.
- Com o app bloqueado, ninguém vê as câmeras. Enquanto alguém assiste, o bloqueio por inatividade fica suspenso.
- **Ícone na tela de início:** no iPhone, abra a página no Safari e use **Compartilhar → Adicionar à Tela de Início**. Ela abre em tela própria, como um app. Se pedir um código, gere outro no computador. No Android, o menu do Chrome cria um atalho.
- O QR code usa um **endereço fixo**, terminado em `.local`, que continua valendo se o IP do computador mudar. Se o aparelho não abrir esse endereço, escolha um IP em **Endereço usado no código**. Nesse caso, reserve o IP do computador no roteador, porque o ícone para de abrir se ele mudar.
- Em **Nome do endereço**, troque o nome sorteado por um seu, como `mylocalcam-casa.local`. Quem usava o nome antigo precisa se conectar de novo. Se outro computador da rede já tiver o nome, o anterior é mantido.
- Enquanto alguém assiste, o computador não suspende sozinho, mas a tela pode apagar. Em notebook, por padrão, isso vale só na tomada. Mude em **Evitar que o computador suspenda**.
- Com o computador desligado ou suspenso, não há transmissão.
- Câmeras em H.265 podem não abrir em alguns navegadores.
- **Fora de casa**, instale uma VPN pessoal, como o Tailscale, no computador e no aparelho. Escolha o IP dela em **Endereço usado no código**; o endereço fixo só vale na rede de casa. Não abra portas no roteador.

### Compartilhamento de tela

No Windows, o app pergunta uma vez se deve ficar fora de chamadas, transmissões e capturas de tela. Mude quando quiser em **Ajustes → Compartilhamento de tela**, com uma opção para a janela principal e outra para a câmera flutuante.

- Você continua vendo tudo. Quem recebe a tela vê o que está atrás da janela.
- É um pedido ao sistema, não uma garantia: algum programa pode ignorar, e uma foto do monitor continua possível.
- Em programas de acesso remoto, o app também pode sumir da tela.
- No Linux, a opção não existe.

### Editor de layout

<img src="docs/images/editor.png" alt="Editor de layout com a grade e o painel lateral" width="720">

- Comece por um arranjo pronto, **Foco**, **Grade** ou **Tira**, ou arraste e redimensione as câmeras livremente.
- Pelo teclado, `Tab` chega a cada câmera da grade, as setas movem e `Shift` com as setas redimensiona.
- No painel lateral, renomeie o layout e adicione, remova ou reordene câmeras. Também dá para duplicar ou excluir o layout, com **Desfazer** por 10 segundos.
- Tudo é salvo automaticamente. Crie quantos layouts quiser e troque entre eles pelo topo da tela.

## Câmeras

Veja a [lista de câmeras testadas](docs/cameras-testadas.md).

<img src="docs/images/cameras.png" alt="Tela Câmeras com a lista e o formulário de edição" width="720">

### Cadastro individual, edição e teste

Adicione ou edite uma câmera por vez no formulário da página Câmeras. Ao editar, a senha salva não aparece: deixe em branco para mantê-la. O botão **Testar conexão** valida o acesso antes de salvar e mostra uma imagem em SD e HD, com a resolução e o formato. A imagem não é gravada em disco. O teste avisa se só uma das qualidades está disponível ou se as duas são a mesma transmissão.

Arraste as câmeras da lista para mudar a ordem, ou use `Alt` com as setas. O número do canal, a câmera flutuante e o acesso por outros aparelhos seguem essa ordem.

### Busca na rede e troca de IP

**Buscar câmeras** pergunta por aparelhos ONVIF e XMEye em todas as redes do computador, só quando você clica. Nenhuma senha é enviada. As câmeras já cadastradas aparecem marcadas, e um DVR XMEye abre direto o cadastro dos canais.

Se o roteador der outro IP a uma câmera, ela fica fora do ar e aparece **Procurar na rede**. O app acha o aparelho pela identificação ONVIF dele, mostra o endereço antigo e o novo e só troca se você confirmar. A identificação pode ser copiada por outro aparelho, e a senha passa a ir para o endereço novo: confirme só se reconhecer a sua rede. Para o IP não mudar mais, reserve um para a câmera no roteador.

Se a câmera usa RTSP e você não sabe as URLs, abra **Montar as URLs pela marca da câmera**, escolha Intelbras, Hikvision, Dahua, Amcrest, TP-Link Tapo ou Reolink e informe o IP e o canal. O caminho pode mudar com o modelo: teste a conexão e edite se precisar.

### MJPEG, Tapo e webcam USB

- **MJPEG por HTTP** (ESP32-CAM, OctoPrint): deixe o endereço em branco e cole a URL `http://` do vídeo nos campos de qualidade.
- **Tapo:** use `tapo://IP` e a senha da conta TP-Link. Em alguns modelos com firmware novo, o usuário é `admin` e a senha é o hash MD5 ou SHA-256 dela, em maiúsculas.
- **Webcam USB:** use `usb://0` para a primeira, `usb://1` para a segunda. No Windows, instale antes o [FFmpeg](https://ffmpeg.org), por exemplo com `winget install Gyan.FFmpeg`. No Linux, normalmente não precisa.

### DVR com vários canais

Ache o DVR em **Buscar câmeras** ou clique em **Adicionar DVR**, escolha XMEye ou ONVIF e informe o IP, o usuário e a senha. No XMEye, informe também o número de canais. O app testa um canal por vez e marca os que têm imagem. Ajuste os nomes, escolha se eles vão para um layout novo, para o atual ou para nenhum, e cadastre todos de uma vez. Canais já cadastrados não se repetem.

Se o DVR recusar a senha, a busca para no primeiro canal, para ele não bloquear o usuário. Ao trocar a senha de um canal, os outros canais do mesmo aparelho que usavam a senha antiga também são atualizados.

### Pausar, verificar e remover

**Pausar** serve para uma câmera em manutenção ou que deva ficar fechada por um tempo. Ela continua no cadastro e nos layouts, mas nada se conecta a ela até você clicar em **Ativar**.

Ao abrir **Câmeras**, o app testa uma vez cada câmera cadastrada e mostra quais respondem, mesmo fora do layout. O resultado vale por 5 minutos, e **Verificar agora** repete na hora. Ao remover uma câmera, **Desfazer** fica disponível por 10 segundos.

### Importação em lote

Em **Câmeras → Importar JSON**, escolha um arquivo `.json` de até 1 MB, arraste-o para a tela ou cole o conteúdo. Se alguma câmera falhar, só ela fica na tela para você tentar de novo. O formato é este:

```json
[
	{
		"name": "Garagem",
		"xaddrs": "http://192.168.0.10/onvif/device_service",
		"username": "usuario",
		"password": "senha",
		"low_quality_url": "",
		"high_quality_url": ""
	},
	{
		"name": "Quintal",
		"xaddrs": "xm://192.168.0.20:34567/:0",
		"username": "usuario",
		"password": "senha"
	}
]
```

Só `name`, `xaddrs`, `username` e `password` são obrigatórios. `low_quality_url`/`high_quality_url` são opcionais — se omitidos, valem como string vazia (`""`).

Regras de resolução de fonte (ver `src/main/cameras/cameraResolver.ts`):

- `xaddrs` no formato `xm://host:porta/:canal` → XMEye/DVR-IP, convertido para `dvrip://`. `low_quality_url`/`high_quality_url` são sempre ignorados nesse caso (o DVR só devolve metadados ali, nunca URL) — pode até omitir as duas chaves.
- `low_quality_url`/`high_quality_url` com `rtsp://` → usado diretamente, com credenciais injetadas se ausentes.
- `xaddrs` iniciando com `http(s)://` **e** `low_quality_url`/`high_quality_url` vazios ou ausentes → perfis ONVIF resolvidos via `GetProfiles`/`GetStreamUri`, menor resolução vira baixa qualidade e maior vira alta. Em DVR ou NVR com vários canais, vale o primeiro canal; para outro, termine o endereço com `#channel=2`, `#channel=3` e assim por diante. **Preencher essas duas chaves com uma URL RTSP faz a câmera cair na regra anterior e pular a descoberta ONVIF** — pra ONVIF de verdade, deixe as duas de fora ou vazias.

## Backup

Em **Configurações → Backup e restauração**, defina uma senha de pelo menos dez caracteres para exportar um arquivo portátil protegido com scrypt e AES-256-GCM. Guarde a senha separadamente. Deixe o campo vazio para gerar JSON v1 com credenciais legíveis após confirmação. O backup inclui câmeras, layouts, seleção, tema e qualidade. A senha de abertura e o início com Windows permanecem locais.

Para restaurar, informe a senha do arquivo protegido e selecione **Restaurar arquivo**. Confira as contagens antes de substituir os dados. Limite de 32 MB. O leitor aceita o formato v1 e backups antigos compatíveis, incluindo o legado criptografado pela mesma conta do Windows.

### Backup automático

Em **Configurações → Backup automático**, escolha uma senha e uma pasta, de preferência em outro disco. Com o app aberto e desbloqueado, ele grava uma cópia protegida quando algo muda, no máximo uma vez por dia, e mantém as 5 mais novas. Outros arquivos da pasta não são tocados.

- Guarde a senha fora do computador: sem ela, não há como abrir as cópias.
- Se a pasta não estiver disponível, o app avisa e tenta de novo sozinho.
- Para restaurar, use **Restaurar arquivo** com a senha das cópias.
- As preferências da câmera flutuante não entram no backup, porque os atalhos e a posição são de cada computador.

## Servidor de gravação

Um pacote separado, para um computador com Debian 13 (x64) que fica ligado e sem monitor. Ele grava todas as câmeras ativas, na melhor qualidade, e apaga o vídeo mais antigo para gravar o novo. O app do computador pode trabalhar por ele, com a mesma interface. Os discos são escolhidos por comandos, no próprio servidor ou por SSH.

### Instalar do zero

> **A partir da v0.47.0:** use apenas o pacote `MyLocalCam-Server` e os comandos em inglês abaixo. Não instale os antigos pacotes `MyLocalCam-Servidor` (v0.46.0 e anteriores); esta mudança não oferece migração entre os dois nomes. O app desktop não é afetado.

Você precisa de um computador com Debian 13 de 64 bits ligado ao roteador, de preferência por cabo, e de um usuário com `sudo`. Os comandos são todos no servidor, no teclado dele ou por SSH.

**1. Prepare o HD.** Se ele já está montado em uma pasta, em qualquer lugar, pule para o passo 2.

Veja os discos ligados:

```bash
lsblk -o NAME,SIZE,MODEL,FSTYPE,MOUNTPOINT
```

Ache o HD pelo tamanho e pelo modelo. Os exemplos usam `/dev/sdX1`: troque pelo nome da partição do seu HD, como `/dev/sdb1`. Ele precisa estar em um formato do Linux, como ext4. Se não estiver, formate. **Isto apaga tudo o que há nessa partição, então confira o nome antes:**

```bash
sudo mkfs.ext4 /dev/sdX1
```

Se o `lsblk` mostra o HD sem nenhuma partição, crie uma antes com `sudo cfdisk /dev/sdX`.

Crie a pasta em que ele vai ficar e descubra o UUID da partição:

```bash
sudo mkdir -p /mnt/hd1
sudo blkid /dev/sdX1
```

Abra o `/etc/fstab` com `sudo nano /etc/fstab` e acrescente uma linha com esse UUID. O `nofail` deixa o servidor iniciar mesmo sem o HD:

```
UUID=cole-o-uuid-aqui  /mnt/hd1  ext4  defaults,nofail  0  2
```

Monte e confira se o HD aparece na pasta:

```bash
sudo systemctl daemon-reload
sudo mount /mnt/hd1
findmnt /mnt/hd1
```

**2. Instale o servidor.** Baixe `MyLocalCam-Server-<versão>-amd64.deb` da [página da última versão](https://github.com/Lucas-Gardini/my-local-cam/releases/latest) e, na pasta do arquivo, rode:

```bash
sudo apt install ./MyLocalCam-Server-<versão>-amd64.deb
```

Ele já começa a funcionar e passa a iniciar junto com a máquina.

**3. Diga onde gravar.** Use a pasta em que o HD está montado:

```bash
sudo mylocalcam-server disk add /mnt/hd1
```

Repita para cada HD. Para usar só uma parte de um disco, ou o disco do sistema, crie uma pasta e informe um limite:

```bash
sudo mkdir -p /srv/gravacoes
sudo mylocalcam-server disk add /srv/gravacoes --limit 40GB
```

**4. Conecte o app.** Instale no computador a mesma versão do MyLocalCam. No servidor, gere um código, que vale 5 minutos:

```bash
sudo mylocalcam-server pair
```

No app, abra **Configurações → Onde ficam as câmeras**, cole o código, clique em **Conectar** e escolha o servidor. Ele oferece copiar as câmeras e os layouts do computador. Sem nada para copiar, cadastre as câmeras pelo app normalmente.

**5. Confira.** Cada câmera deve aparecer como `recording on hd1`:

```bash
sudo mylocalcam-server status
```

Para deixar o servidor sempre no mesmo endereço, reserve um IP para ele no roteador.

### Atualizar o servidor

O app avisa quando o servidor está atrás da versão mais nova e mostra o comando pronto para copiar. Câmeras, discos, aparelhos e gravações continuam, e a gravação para só por alguns segundos.

- **No servidor:** `sudo mylocalcam-server upgrade` baixa a última versão, confere a origem dela e instala.
- **Pelo app:** vem desligado. Rode uma vez no servidor `sudo mylocalcam-server updates on` e use **Atualizar servidor** em **Configurações → Onde ficam as câmeras**. O app só pode pedir uma versão mais nova, e qualquer computador conectado pode fazer isso. `updates off` desliga.
- **Da v0.52 ou anterior:** a primeira vez é manual. Baixe o pacote novo e repita o passo 2.

Se a versão nova não iniciar, a anterior volta sozinha, e o app diz o que houve. Atualize o app junto: se as versões não se entenderem, ele diz qual dos dois atualizar.

### Onde os vídeos podem ficar

O disco pode estar montado em qualquer pasta, como `/mnt/hd1`, `/gravacoes/hd500` ou `/srv/videos`. Só não valem as pastas do sistema, como `/usr` e `/etc`, e as temporárias, como `/tmp`. O servidor cria nela a pasta `MyLocalCam` e não mexe em mais nada.

O nome do disco nos comandos e no app é o da pasta: `/gravacoes/hd500` vira `hd500`.

### Se algo der errado

| Mensagem ou sintoma | O que fazer |
|---|---|
| `No disk is mounted at this folder` | O HD não está montado ali. Confira com `findmnt /mnt/hd1`. Para usar só uma pasta de um disco, informe `--limit` |
| `a folder in the path is accessible only to its owner` | O serviço roda com um usuário próprio, sem acesso a pastas pessoais fechadas. Monte o disco em outro lugar, como `/mnt/hd1` |
| `It must use a Linux filesystem` | O HD está em NTFS, exFAT ou parecido. Formate em ext4, o que apaga o conteúdo |
| `… already exists with other files` | Há outra pasta `MyLocalCam` no disco. Mude o nome dela |
| O app não conecta | Confira se os dois estão na mesma rede e se um firewall no servidor bloqueia a porta 8390 TCP |
| Outro problema | Veja as mensagens do serviço com `sudo journalctl -u mylocalcam-server -n 50` |

### O app pelo servidor

- O topo mostra **Servidor** com o nome dele, ou **Este computador**. O app só troca quando você escolhe, e o cadastro de cada lado fica guardado.
- Câmeras, layouts, celulares autorizados, avisos e histórico ficam no servidor e valem para todos os computadores conectados. Tema, qualidade, câmera flutuante, senha do app e pasta de fotos continuam sendo de cada computador.
- Para conectar outro computador, use **Conectar outro computador** nas configurações ou `pair` de novo. Quem se conecta controla tudo: remova os que não usa mais.
- Se o endereço do servidor mudar, use **O endereço mudou**. Não é preciso outro código. Reservar um IP para ele no roteador evita isso.
- Webcams USB ficam só no computador em que estão ligadas.

### Endereço fora de casa (experimental)

Um endereço na internet para o servidor de gravação, por uma VPS sua, sem abrir portas no roteador. Cada celular que você liberar vê **ao vivo** só as câmeras escolhidas para ele e, se você permitir, o que foi gravado delas e os controles para mover e falar. Nenhuma configuração muda por fora. Vem desligado.

1. No DNS do seu domínio, crie um registro `A` de um subdomínio, como `cameras.exemplo.com`, com o IP da VPS. No Cloudflare, deixe a nuvem cinza.
2. Na VPS (Debian 12 ou 13, ou Ubuntu 24.04), baixe `MyLocalCam-Bridge-<versão>-all.deb` da [página da última versão](https://github.com/Lucas-Gardini/my-local-cam/releases/latest) e rode:

   ```bash
   sudo apt install ./MyLocalCam-Bridge-<versão>-all.deb
   sudo mylocalcam-bridge setup cameras.exemplo.com
   ```

3. No app, com o servidor em uso, abra **Configurações → Acesso fora de casa**, cole o código e clique em **Vincular**. Ele vale uma vez, por 10 minutos.

**Liberar um celular**, em casa:

1. Em **Configurações → Acesso fora de casa**, clique em **Liberar um celular**, marque as câmeras e crie o código. Ele vale para um aparelho, por 10 minutos. **Ver gravações** e **Mover e falar** vêm desmarcadas, e podem ser mudadas depois em **Editar**.
2. Leia o QR code com a câmera do celular.
   - **iPhone e iPad:** a página mostra como instalar: **Compartilhar → Adicionar à Tela de Início**. Abra o app instalado e digite o código. O acesso dado no Safari não passa para o app, por isso o código fica guardado para ele.
   - **Android:** a página já abre as câmeras e oferece **Instalar**.
3. O acesso vence após 14 dias sem uso. A lista mostra o último uso e o último IP de cada celular, e **Remover** ou **Encerrar todos os acessos** corta o vídeo na hora.

**Gravações fora de casa:** com a permissão, a câmera ampliada mostra o botão **Gravações**, com a mesma linha do tempo da rede de casa. É só para assistir, sem opção de baixar. O vídeo vem em HD, como foi gravado, e passa sempre pela VPS, mesmo no Wi-Fi de casa: depende do envio da sua internet. Se ela não der conta, a página avisa que está carregando e continua sozinha. Com a permissão, o celular também mostra os avisos de gravação.

**Mover e falar fora de casa:** com a permissão, a câmera ampliada mostra o que ela aceita.

- **Mover:** um toque nas setas faz um movimento curto, e segurar continua. As posições salvas na câmera aparecem ao lado, só para ir até elas. Se o celular perder a conexão, a câmera para em até 1,5 segundo.
- **Segure para falar:** fala enquanto o botão está pressionado, por até 2 minutos. Uma pessoa por vez em cada câmera; a outra vê **Em uso por outra pessoa**. Vale para câmeras RTSP e Tapo com alto-falante e para o primeiro canal de DVR XMEye.

Até 3 celulares assistem ao mesmo tempo, ao vivo ou às gravações, cada um com um vídeo em HD. Este cadastro é separado do de **Acesso por outros aparelhos**. Se a casa ou o celular ficar sem internet, o app instalado avisa e, se o acesso na rede local estiver ligado, oferece **Abrir pela rede de casa**.

O app guarda a própria página no celular para abrir na hora, sem guardar nenhuma imagem. Quando o servidor tem uma versão nova, ele mostra **Atualizando o app…** e abre de novo sozinho.

No Wi-Fi de casa, o app tenta receber o vídeo direto do servidor, inclusive em H.265 e com áudio AAC quando o navegador aceita esses formatos. A autorização ainda depende da internet. A câmera ampliada mostra **Rede de casa** ou **Internet**. Se a conexão direta falhar ou você sair de casa, o vídeo volta pela internet. Se houver firewall no servidor, permita UDP de 8392 a 8423 apenas para a rede de casa. O caminho anterior usa TCP 8391. Não encaminhe essas portas no roteador.

A instalação só acrescenta um site ao nginx e uma regra ao SSH. Os outros sites não são alterados e, se algo falhar, ela desfaz o que fez. O certificado é do Let's Encrypt e se renova sozinho. A conexão sempre parte de casa; se a VPS ou a internet cair, a gravação continua e a ligação volta sozinha.

Na VPS, `sudo mylocalcam-bridge status` mostra a ligação, `link` gera outro código e `remove` desfaz tudo. Para atualizar, rode `sudo mylocalcam-bridge upgrade`, que baixa a última versão, confere a origem e instala: o vínculo e os celulares continuam. Da v0.52 ou anterior, a primeira vez é pelo `.deb` novo. O app avisa quando a VPS está desatualizada, mas não pode atualizá-la: isso é sempre feito por você, nela.

O HTTPS termina na VPS: quem a invadir poderá ver o que passar por ela, mas não as senhas das câmeras nem o resto da sua rede. Mantenha a VPS atualizada.

### Rever gravações

- No app, passe o mouse sobre uma câmera e use **Gravações**. O botão também aparece em uma câmera fora do ar. Escolha o dia e clique na linha do tempo. Ela abre nas horas que têm gravação: use os botões de zoom, a roda do mouse ou **Dia inteiro**, e arraste para os lados. Os espaços vazios são períodos sem gravação, e os horários são os do servidor.
- **Há 2 minutos** mostra o que acabou de acontecer.
- Use **Marcar início** e **Marcar fim** para escolher um trecho. **Proteger trecho** impede que ele seja apagado; os protegidos ocupam no máximo 25% de cada disco. **Salvar no computador** copia os arquivos inteiros daquele período, de até 5 minutos cada, para a pasta de fotos.
- Em **Configurações → Gravação contínua** ficam os discos, o disco e o som de cada câmera, e desde quando há vídeo guardado.
- Se uma câmera ficar 2 minutos sem gravar, ou um disco sair ou encher, o app aberto avisa.
- No celular e na TV, abra uma câmera na página e use **Gravações**. Na TV, as setas andam na linha do tempo e entre os botões. Para um aparelho ver só ao vivo, edite-o em **Acesso por outros aparelhos** e desmarque **Pode rever gravações**. Uma faixa na página mostra os avisos.
- Uma câmera em H.265 é gravada como veio. Se o computador não mostrar esse formato, o app diz isso, e o trecho pode ser salvo.

### Comandos

Execute `mylocalcam-server --help` para a lista completa. Os comandos de administração do serviço usam inglês, independentemente do idioma do app.

| Comando | O que faz |
|---|---|
| `status` | Câmeras, discos, espaço e avisos |
| `pair` | Mostra o código para conectar um computador. Vale 5 minutos e uma vez |
| `computer list`, `computer remove <name>` | Mostra quem está conectado e tira o acesso |
| `import <file> [--yes]` | Lê o backup do app e troca as câmeras do servidor, sem precisar do pareamento. `--yes` dispensa a confirmação |
| `disk list`, `disk add <folder> [--limit 40GB]`, `disk remove <name>` | Escolhe os discos. Remover mantém os vídeos |
| `disk reserve <name> [--undo]` | Só grava nele quando outro falhar. `--undo` desfaz |
| `camera <name> --disk <disk>` | Fixa a câmera em um disco. `auto` desfaz |
| `camera <name> --audio off` | Grava sem som. `on` volta a gravar com som |
| `outside`, `outside link`, `outside on`, `off` ou `forget` | Endereço fora de casa, por uma VPS sua |
| `outside pair <camera>... [--recordings] [--control]` | Libera um celular. As opções deixam ver gravações, e mover e falar |
| `upgrade` | Baixa, confere e instala a última versão |
| `updates`, `updates on` ou `off` | Deixa o app atualizar o servidor. Vem desligado |
| `outside pair <câmera>... [--recordings]`, `outside devices`, `outside revoke <aparelho>` | Celulares que entram por esse endereço. `--recordings` libera também as gravações |

- Os vídeos ficam em `MyLocalCam/<câmera>/<dia>`, em arquivos MP4 de 5 minutos. O horário no nome é UTC.
- Sobra sempre um espaço livre em cada disco. O que não for vídeo do MyLocalCam nunca é apagado.
- Se um disco falhar ou for retirado, as câmeras dele passam para outro, e o `status` avisa. Um disco que não está montado nunca recebe vídeo.
- Depois de uma queda de energia, o serviço volta sozinho. O arquivo que estava sendo gravado perde no máximo os últimos segundos.
- Uma senha recusada pela câmera é tentada de novo só depois de 30 minutos.
- O serviço abre a porta 8390 para a rede local. Ela é criptografada, recusa a internet e só responde a computadores autorizados. Não a abra no roteador. A página para celulares e TVs só existe se você ligar o acesso nas configurações.
- Endereços e senhas ficam criptografados, mas a chave está no mesmo disco: quem levar o servidor consegue ler tudo, inclusive os vídeos.
- Desinstalar mantém as câmeras e as gravações.

## Configurações

<img src="docs/images/ajustes.png" alt="Tela de Configurações com tema, qualidade e backup" width="720">

**Avisos:** escolha as câmeras e, depois de 1 a 30 minutos sem resposta, o sistema mostra um aviso, mesmo com o app minimizado. O app só vê se a câmera responde na rede: não abre vídeo nem usa a senha. Por isso, uma câmera que responde mas está sem imagem não gera aviso. Com o app fechado, não há avisos.

Escolha tema, idioma, qualidade, início com o sistema e senha de abertura. O app segue o idioma do sistema: português, ou inglês nos demais. Trocar em **Aparência → Idioma** recarrega as janelas. A página dos outros aparelhos segue o idioma de cada um. Não há recuperação automática da senha.

Com uma senha definida, o app pode bloquear de três formas. Todas encerram a reprodução em todas as janelas até o desbloqueio:

- **Na hora:** pelo cadeado no topo ou com `Ctrl+Shift+L`.
- **Por inatividade:** depois do tempo escolhido. Fica suspenso enquanto alguém assiste.
- **Junto com o sistema:** quando o Windows ou o Linux é bloqueado, mesmo com alguém assistindo. No Linux, precisa do `dbus-monitor`, que já vem em muitas distribuições, e de um ambiente que avise o bloqueio, como GNOME, KDE, Cinnamon, MATE ou Xfce.

Depois de três senhas erradas, é preciso esperar para tentar de novo: 5 segundos no começo, até 5 minutos.

**Registro de erros:** o app guarda as falhas em um arquivo pequeno neste computador, sem senhas, endereços nem nomes de câmeras. Dá para abrir a pasta e apagar. Ele só entra no relatório do diagnóstico se você marcar a opção, e nada é enviado.

**Versão nova:** ao abrir e uma vez por dia, o app consulta o GitHub e avisa se houver uma versão mais recente. No Windows, **Baixar e instalar** traz o instalador e confere a origem dele. Depois, **Reiniciar e instalar** fecha o app, atualiza e abre de novo, com as mesmas câmeras, layouts e senha. No Linux e em instalações para todos os usuários, o aviso traz o link para baixar. Na primeira abertura, ele pergunta se você quer manter ou desativar. Em **Configurações → Atualização**, dá para mudar a escolha ou clicar em **Procurar atualização**.

## Segurança

- O app só usa a internet para procurar versões novas e, quando você clica, baixar o instalador. Os dois vêm do GitHub, e o app não envia nada sobre você, o computador ou as câmeras. Como em qualquer site, o GitHub vê o seu endereço IP. A consulta só acontece depois da sua resposta na primeira abertura e para quando desligada.
- Antes de instalar uma versão nova, o app confere no próprio computador um atestado assinado de que aquele arquivo foi gerado pela publicação deste repositório. Um instalador trocado, alterado ou de outra versão é apagado sem ser aberto.
- O servidor e a VPS fazem a mesma conferência, e também só vão ao GitHub quando você pede a atualização. O serviço que grava não tem poder para instalar nada: quem instala é um programa separado, que aceita só um número de versão mais nova.
- A API do go2rtc escuta somente em `127.0.0.1` — nunca é exposta na rede.
- O acesso por outros aparelhos vem desligado. Quando ligado, um servidor separado (porta 8377) entrega só uma página, os nomes das câmeras liberadas para aquele aparelho, os layouts em que elas estão e o vídeo delas. No servidor de gravação, entrega também o que foi gravado delas, aos aparelhos com essa permissão. Ele recusa conexões vindas da internet e nunca envia endereços ou senhas das câmeras. Na rede de casa, a transmissão usa HTTP, sem criptografia: quem controlar a rede pode interceptá-la. Pela VPN, ela vai criptografada.
- Toda a conexão persistida de cada câmera (`xaddrs`, usuário, senha e fontes HD/SD) fica em um único blob criptografado pelo `safeStorage`/DPAPI. O arquivo local deixa legíveis apenas metadados como nome, estado e preferência de enquadramento.
- Na primeira abertura da versão 0.6, câmeras do formato anterior são migradas de forma atômica. Se qualquer entrada não puder ser descriptografada, o arquivo original não é parcialmente sobrescrito e o bridge não inicia.
- O go2rtc recebe apenas uma configuração inline sem streams na linha de comando. As fontes são registradas pela API em loopback depois do boot e permanecem somente na memória; nenhum YAML com credenciais é criado.
- O player recebe nomes temporários de stream. O formulário de edição recebe dados sem a senha armazenada.
- `contextIsolation`, `sandbox` e `nodeIntegration: false` estão habilitados na janela principal.
- A exportação legível exige confirmação. Prefira o formato protegido por senha.

Essa proteção reduz a exposição por leitura ou cópia casual do arquivo local e vincula os dados
criptografados à conta do Windows. Ela não protege contra malware ou um administrador executando
processos na mesma sessão do usuário.

## Stack

Electron + electron-vite + React + TypeScript + TailwindCSS + `react-grid-layout` + Zod + `electron-store` + [go2rtc](https://github.com/AlexxIT/go2rtc) embutido, empacotado com `electron-builder` (NSIS). A reprodução de vídeo usa o cliente do próprio go2rtc (`VideoRTC`, vendorizado em `src/renderer/src/lib/video-rtc.js`) conectado direto por WebSocket — sem iframe e sem controles nativos do `<video>`.

## Desenvolvimento

```bash
npm install
npm run dev
```

`npm run dev` sobe o Electron com hot-reload do renderer. O processo principal inicia o `go2rtc.exe` de `resources/go2rtc/go2rtc.exe` automaticamente, escutando apenas em `127.0.0.1:1984`.

### Comandos

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Ambiente de desenvolvimento |
| `npm run lint` | Análise estática com Biome |
| `npm run typecheck` | Checagem de tipos (main/preload + renderer) |
| `npm test` | Testes com Vitest |
| `npm run build` | Build de produção (electron-vite) |
| `npm run smoke` | Abre o build em um perfil isolado, com uma câmera de teste, e percorre as telas |
| `npm run test:installed -- <pasta>` | Abre o app instalado e percorre as telas. Só no CI |
| `npm run dist` | typecheck + build + instalador NSIS (`dist/MyLocalCam-Setup-<versão>.exe`) |
| `npm run dist:portable` | typecheck + build + versão portátil |
| `npm run dist:linux` | typecheck + build + AppImage, `.deb` e `.rpm` para x64 e arm64 (rodar no Linux) |

### CI e releases

- **Pull requests:** lint, tipos, testes e build rodam em paralelo no Windows (`ci.yml`).
- **Push na `master`:** as mesmas verificações rodam de novo. Se a `version` do `package.json` ainda não tiver uma tag, o instalador é gerado e publicado em uma nova release (`release.yml`). Sem mudança de versão, nada é publicado.
- **Dependências:** toda segunda-feira o Dependabot abre PRs agrupados com as versões novas do npm e do GitHub Actions (`dependabot.yml`). As ações ficam fixadas por commit.

## Validação local

Execute `npm run lint`, `npm test`, `npm run typecheck`, `npm run build` e `npm run smoke` no Windows. O último comando usa uma cópia do build com perfil isolado, portas locais próprias e janelas fora da tela, em onze partes, até três por vez. A última, `fala`, abre uma janela que precisa de foco: não use outra enquanto ela roda. Procure uma mensagem SMOKE PASS para cada uma. O teste de senha incorreta gera um erro esperado no console.

## Empacotamento

`npm run dist` gera `dist/MyLocalCam-Setup-<versão>.exe` via NSIS, incluindo `go2rtc.exe` como recurso extra. O aplicativo não cria ícone na bandeja e encerra completamente (incluindo o `go2rtc.exe`) ao fechar a janela. O registro de inicialização com o Windows é opt-in pela tela de Configurações (desligado por padrão).

O binário `resources/go2rtc/go2rtc.exe` já está incluído no repositório (baixado da release oficial `AlexxIT/go2rtc`, checksum verificado). Para atualizá-lo, baixe `go2rtc_win64.zip`, `go2rtc_linux_amd64` e `go2rtc_linux_arm64` da [página de releases](https://github.com/AlexxIT/go2rtc/releases), confira o SHA-256 e siga o `NOTICE.md` da pasta. Atualize junto o `video-rtc.js`, copiado da mesma versão.

### Manter o Electron em dia

O Electron leva um navegador inteiro para dentro do instalador, e o `npm audit --omit=dev` não o confere. Cada versão principal recebe correções por cerca de 6 meses; as datas estão no [calendário do Electron](https://releases.electronjs.org/schedule). A 45, usada hoje, tem suporte até abril de 2027.

- **Correções da mesma versão:** `npm update electron`, de preferência todo mês.
- **Versão principal nova:** antes do fim do suporte, leia as [mudanças incompatíveis](https://www.electronjs.org/docs/latest/breaking-changes) e atualize também `electron-vite` e `electron-builder`, se preciso. A 46 remove os métodos síncronos do `safeStorage` que o app usa em `encryptionService.ts` e `vault.ts`.
- **Antes de publicar:** rode a [validação local](#validação-local), confira vídeo por WebRTC, MSE e H.265, a câmera flutuante com os atalhos, e abra um perfil salvo pela versão anterior.

## Histórico de versões

Consulte o [CHANGELOG.md](CHANGELOG.md) para as mudanças de cada versão.

## Contribuindo

Testou uma câmera? [Conte se funciona](https://github.com/Lucas-Gardini/my-local-cam/issues/new?template=camera.yml), e ela entra na [lista de câmeras testadas](docs/cameras-testadas.md).

Issues e PRs são bem-vindos. Antes de abrir um PR:

1. Rode `npm run lint`, `npm run typecheck`, `npm test` e `npm run build`. O CI verifica os quatro.
2. Texto novo na interface vai em português dentro de `t("…")`, com a versão em inglês em `src/shared/en.ts`. Sem ela, o código não compila.
3. Se mudar código, aumente a `version` no `package.json` seguindo semver (ver `CLAUDE.md`), na mesma alteração.
4. Descreva o que muda no contrato de IPC/persistência, se aplicável.

## Licença

[MIT](LICENSE) © [Lucas Gardini](https://github.com/Lucas-Gardini)
