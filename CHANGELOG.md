# Changelog

Todas as mudanças relevantes do MyLocalCam são documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e o projeto usa
[Versionamento Semântico](https://semver.org/lang/pt-BR/). O histórico detalhado abaixo começa
na versão 0.4.0.

## 0.54.0 — 2027-01-02

- **Gravações fora de casa:** em **Acesso fora de casa**, cada celular ganha a opção **Ver gravações**, desligada no início, também nos já liberados. Com ela, a página mostra a mesma linha do tempo da rede de casa, só para assistir. Tirar a permissão, a câmera ou o aparelho corta o vídeo na hora.
- **Conexão lenta:** a página avisa quando o vídeo gravado ainda está carregando, em vez de parecer travada.
- **Falha de câmera explicada na página:** senha recusada, câmera que não responde ou formato não aceito, cada uma com a sua mensagem, também nos aparelhos da rede de casa.
- **Desligar o acesso fora de casa** corta quem está assistindo na hora, mesmo com a VPS sem responder.
- Mais proteção no vídeo direto pelo Wi-Fi e nas mensagens que chegam aos aparelhos. Recomendado para quem usa o acesso fora de casa.
- App e servidor precisam estar na mesma versão. A VPS não precisa ser atualizada.

## 0.53.0 — 2027-01-02

- **Aviso de servidor e VPS desatualizados:** o app mostra a versão do servidor de gravação e a da VPS e, quando estão atrás, o comando pronto para copiar. Respeita **Avisar de versão nova** e não faz nenhum pedido a mais à internet.
- **Atualizar servidor pelo app**, opcional: ative no servidor com `sudo mylocalcam-server updates on`. O servidor baixa, confere a origem no GitHub e instala. Se a versão nova não iniciar, a anterior volta sozinha.
- **Comandos novos:** `sudo mylocalcam-server upgrade` e `sudo mylocalcam-bridge upgrade`.
- O pacote da VPS passa a precisar do Node.js da própria distribuição, que o `apt` instala junto.
- Da versão 0.52 ou anterior, a primeira atualização do servidor e da VPS ainda é manual.

## 0.49.0 — 2027-01-01

- **Gravações direto da grade:** o botão **Gravações** aparece ao passar o mouse sobre a câmera, sem precisar ampliá-la. Com o servidor, também aparece em uma câmera fora do ar.
- **Câmeras verificadas ao abrir a tela Câmeras**, uma por vez. Um resultado vale por 5 minutos, e sair da tela interrompe o resto. Depois de uma senha recusada, os outros canais do mesmo aparelho não são tentados, e a verificação automática espera 30 minutos. Com o servidor, atualize-o também para isso valer.
- **Quem está assistindo:** clique no aviso da barra lateral para ver o nome dos aparelhos.
- **Câmeras olho de peixe:** com a câmera ampliada, **Corrigir imagem olho de peixe** mostra uma vista plana, que você move arrastando e aproxima com a roda do mouse. O app procura o círculo da lente sozinho, e **Ajustar a lente** permite corrigir. Testado com fotos de lentes reais, mas ainda não com uma câmera: conte se funciona na sua.

## 0.48.0 — 2027-01-01

- **Linha do tempo que mostra gravações curtas:** ela abre aproximada no período gravado, e não mais sempre em 24 horas, onde 5 minutos eram um risco quase invisível. Acima dela aparece o período, como "Gravado das 10:27 às 10:32".
- **Zoom:** botões de aproximar e afastar, **Dia inteiro** e **Só o gravado**. Com a linha aproximada, arraste para os lados. A roda do mouse e dois dedos também aproximam.
- **Horário ao passar o mouse**, com aviso onde não há gravação. Falhas curtas continuam visíveis entre os trechos.
- Vale para as gravações do servidor e do DVR no app, e para a página do celular e da TV. Para a página, atualize também o servidor.

## 0.47.2 — 2027-01-01

- **Servidor:** um disco com defeito não acumula mais arquivos de teste. Antes, cada tentativa de gravação recusada deixava um arquivo `.teste-…` na pasta `MyLocalCam`.

## 0.47.1 — 2027-01-01

- **Pesquisa do Windows:** rodar o app em desenvolvimento no mesmo computador não faz mais a pesquisa abrir um Electron vazio no lugar do MyLocalCam instalado. Quem só usa o app instalado não precisa fazer nada.

## 0.47.0 — 2027-01-01

- **Servidor em inglês:** pacote `MyLocalCam-Server`, serviço systemd e executável `mylocalcam-server`, comandos `status`, `pair`, `import`, `computer`, `disk`, `camera` e respectivas opções em inglês.
- Documentação, scripts de teste, pacote e instruções dentro do aplicativo atualizados. O protocolo de conexão, as gravações e o formato dos dados não mudaram.
- **Não instale** os antigos pacotes de servidor `MyLocalCam-Servidor` (v0.46.0 e anteriores). Instalação limpa do novo pacote; sem migração entre nomes. O app desktop dessas releases não é afetado.

## 0.46.0 — 2027-01-01

- **Servidor: discos em qualquer pasta.** `disco adicionar` aceita o HD onde ele já estiver montado, como `/gravacoes/hd500`, e não só dentro de `/srv/mylocalcam`. Pastas do sistema e temporárias continuam de fora. Quem já usa `/srv/mylocalcam` não precisa mudar nada.
- **Discos com o mesmo nome de pasta:** o segundo recebe um número, como `hd-2`.
- **Mais cuidado com os seus arquivos:** se o disco já tiver uma pasta `MyLocalCam` com outras coisas, o servidor avisa e não mexe nela.
- **Guia do zero no README:** preparar o HD, instalar, escolher o disco, conectar o app, atualizar e resolver os problemas mais comuns.

## 0.45.0 — 2026-12-31

- **Rever no celular e na TV:** na página servida pelo servidor, abra uma câmera e use **Gravações**. Há o dia, a linha do tempo, saltos e **Há 2 minutos**. Tudo funciona também com as setas do controle da TV.
- **Permissão por aparelho:** em **Acesso por outros aparelhos**, edite o aparelho e desmarque **Pode rever gravações** para ele ver só ao vivo. Ela vem ligada, e retirá-la encerra o que estiver tocando.
- **Avisos na página:** uma faixa no topo mostra câmera sem gravar e disco com problema, para quem pode rever gravações e só das câmeras daquele aparelho.
- **Atualize os dois:** o app e o servidor precisam estar nesta versão para conversar.

## 0.44.0 — 2026-12-31

- **Rever pelo app o que o servidor gravou:** amplie uma câmera e use **Gravações**. A linha do tempo mostra o dia, com espaços vazios onde não houve gravação, e o vídeo segue de um arquivo para o outro. **Há 2 minutos** mostra o que acabou de acontecer. Uma câmera de DVR deixa escolher entre o servidor e o próprio DVR.
- **Proteger e salvar um trecho:** marque o início e o fim. **Proteger trecho** impede que o período seja apagado, até 25% de cada disco. **Salvar no computador** copia os arquivos daquele período, de até 5 minutos cada, para a pasta de fotos.
- **Gravação contínua nas configurações:** veja os discos e desde quando há vídeo de cada câmera, e escolha o disco e o som dela.
- **Avisos da gravação:** câmera sem gravar há 2 minutos, disco que saiu ou disco cheio aparecem no topo do app e como notificação do sistema.
- **Atualize os dois:** o app e o servidor precisam estar nesta versão para conversar. O servidor continua gravando enquanto isso.

## 0.43.0 — 2026-12-31

- **O app usa o servidor de gravação:** em **Configurações → Onde ficam as câmeras**, cole o código que o servidor mostra e escolha o servidor. A interface é a mesma: ao vivo, PTZ, layouts, fotos, trechos e cadastro passam a funcionar por ele, e o computador não abre mais conexão direta com as câmeras. O topo mostra sempre onde elas estão, e cada grupo das configurações diz se vale no servidor ou só neste computador.
- **Cadastro inicial:** com o servidor vazio, o app oferece copiar para ele as câmeras e os layouts deste computador. O que está no computador continua guardado, e dá para voltar a usá-lo quando quiser.
- **Celular e TV pelo servidor:** o acesso por outros aparelhos pode ficar no servidor, e o computador pode ser desligado.
- **Sem conexão com o servidor:** o app avisa, tenta de novo sozinho e nunca troca de lugar por conta própria.
- **Servidor:** novos comandos `parear`, `computador listar` e `computador remover`. O servidor agora abre a porta 8390 na rede local, criptografada, e só responde a computadores autorizados.

## 0.42.0 — 2026-12-31

- **Servidor de gravação para Debian:** um pacote separado grava as câmeras 24 horas por dia em um computador sem monitor. Ele usa as câmeras do backup exportado pelo app, divide o vídeo entre os discos e apaga o mais antigo quando falta espaço. Se um disco falha ou é retirado, as câmeras passam para outro. Depois de uma queda de energia, ele volta sozinho e recupera o arquivo que estava sendo gravado. Nesta versão, o controle é só por comandos, e os vídeos são arquivos MP4 comuns; assistir pelo app vem nas próximas. Veja [como instalar](README.md#servidor-de-gravação). O app continua sem gravar por conta própria.

## 0.41.0 — 2026-12-31

- **Tela de início:** enquanto as câmeras conectam, a casa do MyLocalCam se desenha em volta de uma lente, com um anel que acende um pedaço para cada câmera pronta. No fim, a lente dispara e se abre para as câmeras já ao vivo. Ela sai quando todas respondem, ou em no máximo 6 segundos, e um clique ou uma tecla pula. Com as animações desligadas no sistema, nada se move.

## 0.40.1 — 2026-12-31

- **Ampliar sem tela preta:** a câmera passa da grade para a tela inteira, e volta, sem reconectar. Quando a qualidade muda, a imagem anterior continua até a nova chegar. O mesmo vale para o botão SD/HD e para câmeras que se repetem ao trocar de layout.
- **Abertura mais suave:** o app não trava mais por um instante quando as câmeras aparecem, e a imagem não some logo depois de surgir.

## 0.40.0 — 2026-12-28

- **Link para conectar outro computador:** em **Acesso por outros aparelhos**, depois de gerar o código, use **Copiar link**. Quem abre o link já entra, sem digitar nada. Ele serve para um aparelho e vence em 5 minutos.
- **Nome do endereço:** o endereço fixo continua nascendo com um nome sorteado, mas agora você pode trocá-lo, como em `mylocalcam-casa.local`. Ao trocar, quem usava o nome antigo precisa se conectar de novo.

## 0.39.0 — 2026-12-28

- **Interface em inglês:** o app segue o idioma do sistema: português, ou inglês nos demais. Dá para escolher em **Configurações → Aparência → Idioma**. A página dos outros aparelhos usa o idioma de cada um, e há um [README em inglês](README.en.md).

## 0.38.0 — 2026-12-28

- **Qualidade adaptativa automática no Linux:** em computadores com placa AMD ou Intel, as câmeras passam para SD enquanto um jogo ou outro programa usa muito a placa de vídeo.

## 0.37.0 — 2026-12-28

- **Falar pela câmera:** com a câmera ampliada, segure o botão do microfone para falar e solte para parar. Ele só aparece quando a câmera aceita áudio. O som dela fica mudo durante a fala, e o microfone fecha ao soltar, ao trocar de janela ou ao bloquear. Em DVR XMEye, só aparece no primeiro canal, porque o áudio sai no próprio aparelho.
- **Endereço fixo para outros aparelhos:** o QR code agora usa um nome próprio do computador na rede, terminado em `.local`, que continua valendo se o IP mudar. Se um aparelho não abrir esse nome, escolha um IP em **Endereço usado no código**.
- **Segurança:** o acesso por outros aparelhos só responde pelo IP do computador ou por esse nome. Quem abria por outro nome, como o do Tailscale, deve usar o IP.
- **Correção:** pausar uma gravação do DVR logo que ela abria podia deixar a tela preta.

## 0.36.0 — 2026-12-28

- **Mais tipos de câmera:** vídeo MJPEG por HTTP, como o de ESP32-CAM e OctoPrint, câmeras Tapo pelo endereço `tapo://` e webcams USB por `usb://0`. No Windows, a webcam precisa do FFmpeg instalado; o app avisa quando ele falta.
- **Segurança:** só os tipos de endereço conhecidos são aceitos, também ao importar ou restaurar um backup. Endereços que executariam programas são recusados.

## 0.35.0 — 2026-12-28

- **Câmera flutuante com várias câmeras:** mostre de 1 a 4 juntas, escolha quais participam e, se quiser, deixe a troca automática, de 5 segundos a 2 minutos. O atalho **próxima** passa para o grupo seguinte. No Windows, a janela também pode ficar transparente. Com mais de uma na tela, não há som.
- **Abrir direto em um layout ou câmera:** `--layout "Entrada"`, `--camera "Portão"` e `--tela-cheia` servem para atalhos da área de trabalho, Stream Deck e automações, também com o app já aberto. Bloqueado, o app pede a senha antes. No Windows, os layouts aparecem ao clicar com o botão direito no ícone da barra de tarefas; com senha, só enquanto o app está desbloqueado.
- **Editor de layout pelo teclado:** `Tab` chega a cada câmera, as setas movem e `Shift` com as setas redimensiona. As mesmas teclas ajustam a câmera flutuante. Com a imagem aproximada, `Shift` com as setas a move.
- **Leitura mais fácil:** nenhum texto do app tem menos de 12 pixels, e os textos secundários ficaram mais claros no tema escuro. Leitores de tela ouvem quando uma câmera cai e quando volta, sem repetição.
- **Correção:** no tema claro, os botões **Foco**, **Grade** e **Tira** do editor estavam quase ilegíveis.
- **Câmeras testadas:** uma [lista](docs/cameras-testadas.md) para reunir os modelos relatados, com um formulário para enviar o seu.

## 0.34.0 — 2026-12-28

- **PTZ em câmeras XMEye:** o controle PTZ agora aparece também nelas. O aparelho não informa se a câmera gira, então o botão aparece em todas as XMEye.
- **Segurar para girar:** a câmera se move enquanto o botão estiver apertado, sem o limite de 1,5 segundo por toque. Ao soltar, trocar de janela ou bloquear, ela para. Se o app travar, a parada acontece em até 1,5 segundo.
- **PTZ pelo teclado e pelo controle de videogame:** com o PTZ aberto, use as setas, `Page Up` e `Page Down`, ou o analógico esquerdo e os gatilhos. Há três velocidades: lenta, média e rápida.
- **Cada aparelho com seu nome e suas câmeras:** em **Ajustes → Acesso por outros aparelhos**, **Editar** muda o nome e escolhe o que aquele aparelho vê. Tirar uma câmera encerra o vídeo dela na hora. Quem já estava conectado continua vendo o mesmo de antes.
- **Página dos outros aparelhos:** abre os layouts do computador, com a disposição adaptada à tela. Na câmera ampliada, dois dedos dão zoom, e deslizar ou usar as setas do controle da TV passa para a próxima. **Rodar** troca de layout ou de câmera sozinho. Ela continua só para assistir.
- **Compartilhamento de tela:** no Windows, dá para deixar o MyLocalCam fora de chamadas, transmissões e capturas de tela. O app pergunta uma vez, e nada muda antes da resposta. Em **Ajustes → Compartilhamento de tela**, a janela principal e a câmera flutuante têm opções separadas. É um pedido ao sistema, não uma garantia.

## 0.33.0 — 2026-12-27

- **Backup automático:** escolha uma pasta e uma senha em **Ajustes → Backup automático**. O app guarda ali uma cópia protegida quando algo muda, no máximo uma vez por dia, e mantém as 5 mais novas. A senha das cópias fica no cofre do sistema. Se a pasta não estiver disponível, o app avisa.
- **Histórico de quedas:** **Ajustes → Histórico de quedas** mostra, por câmera, quando ela ficou sem sinal nos últimos 30 dias, por quanto tempo e o motivo. O tempo com o app fechado ou com o vídeo não aberto aparece separado e não conta como queda. Fica só neste computador, e dá para apagar.
- **Medidas do vídeo:** o diagnóstico mostra, por câmera, os quadros por segundo, a taxa em Mbps, o formato, o tipo de conexão, os quadros perdidos e se a placa de vídeo decodifica aquele formato. O app só mede com o painel aberto. As medidas também vão para o relatório, sem nomes nem endereços.
- **Registro de erros:** um arquivo pequeno neste computador, sem senhas, endereços nem nomes de câmeras. Em **Ajustes → Registro de erros** dá para abrir a pasta e apagar. Ele só entra no relatório se você marcar a opção, e nada é enviado.

## 0.32.2 — 2026-12-27

- **Corrigido:** **Falha ao consultar PTZ** em câmeras que respondem ao ONVIF só em parte, comuns entre as mais baratas. Elas agora mostram as setas e também podem ser cadastradas só com o endereço ONVIF.

## 0.32.1 — 2026-12-27

- **Corrigido:** o controle PTZ não aparecia em câmeras cadastradas com o endereço ONVIF e também com as URLs RTSP preenchidas. Agora aparece, desde que os dois endereços sejam do mesmo aparelho.

## 0.32.0 — 2026-12-27

- **Posições salvas no PTZ:** nas câmeras ONVIF compatíveis, o controle PTZ tem o botão **Posições**. Ele lista as posições guardadas na câmera, leva até elas com um clique e salva a posição atual com um nome. Se o nome já existir, o app pergunta antes de substituir. A **Posição inicial** aparece quando a câmera tem uma.
- **O computador não suspende enquanto alguém assiste** por outro aparelho. A tela ainda pode apagar, e tudo volta ao normal quando o último aparelho sai ou perde a rede. Em notebook, vale só na tomada. Dá para mudar em **Ajustes → Acesso por outros aparelhos**.

## 0.31.0 — 2026-12-27

- **Atualizar pelo app:** no Windows, o aviso de versão nova agora tem **Baixar e instalar**. O app baixa o instalador do GitHub, confere se ele foi mesmo gerado por este projeto e só então oferece **Reiniciar e instalar**. Câmeras, layouts e senha continuam iguais. Se algo não conferir, o arquivo é apagado e nada é instalado. Nada é baixado nem instalado sem o seu clique. No Linux e em instalações para todos os usuários, continua o link para o GitHub.
- **Conferir os arquivos:** cada versão passa a trazer `SHA256SUMS.txt` e um atestado de origem, que prova que os arquivos saíram do código deste repositório.

## 0.30.0 — 2026-12-27

- **Gravar um trecho:** com a câmera ampliada, o botão **Gravar trecho** (`G`) salva o que está na tela em MP4, com som, por até 5 minutos. O vídeo é o original da câmera, sem converter. Um aviso com o tempo fica sempre visível, e sair da câmera, bloquear ou fechar o app termina o trecho. O app continua sem gravar sozinho: não há agenda nem gravação por movimento.
- **Gravações do DVR:** em câmeras XMEye, **Gravações** abre o que o DVR já gravou. Escolha o dia e clique no horário. A linha do tempo mostra onde há gravação contínua, por movimento ou por alarme. Dá para pausar, avançar e voltar. Nada é copiado para o computador.
- A pasta das fotos agora também recebe os trechos.

## 0.29.1 — 2026-12-27

- **Manutenção:** atualização das bibliotecas de ONVIF e da grade, e das ferramentas que montam o app (Vite 8, electron-vite 6 e TypeScript 7). Nada muda no uso.

## 0.29.0 — 2026-12-27

- **A busca acha mais:** ela sai por todas as redes do computador, mesmo com VPN ou com cabo e Wi-Fi juntos, e encontra também câmeras e DVRs **XMEye**. A lista mostra nome, modelo e o que já está cadastrado. Um DVR XMEye abre direto o cadastro dos canais. Se nada responder, o app diz o que conferir.
- **A câmera mudou de IP?** Quando ela ficar fora do ar, **Procurar na rede** acha o mesmo aparelho em outro endereço. O app mostra o antigo e o novo, e só troca depois da sua confirmação. Os outros canais do aparelho mudam juntos, e nome, layouts e preferências continuam iguais. Vale para câmeras que respondem à busca ONVIF.
- **Testar conexão mostra a imagem** da câmera em SD e HD, com a resolução e o formato, e avisa quando as duas são a mesma transmissão. Dá para testar antes de escolher o nome.
- **Girar e espelhar:** com a câmera ampliada, dois botões giram a imagem de 90 em 90 graus ou a espelham. Zoom, foto, câmera flutuante, acesso por outros aparelhos e PTZ seguem a escolha.
- **Ordem das câmeras:** arraste na lista de Câmeras, ou use `Alt` com as setas. O número do canal, a câmera flutuante e o acesso por outros aparelhos seguem essa ordem. Com 9 câmeras ou mais, aparece uma busca.
- **Painel:** em Ajustes, dá para abrir em tela cheia, escolher o layout ao abrir e manter a tela ligada enquanto Ao vivo estiver visível, com um horário para deixar apagar. Vem tudo desligado.
- **Outros monitores:** escolha em quais abrir e, se quiser, reabra as janelas ao iniciar. Cada monitor lembra o seu layout, e um monitor religado recebe a janela de volta.

## 0.28.0 — 2026-12-27

- **Pausar uma câmera:** em Câmeras, **Pausar** fecha a conexão em todas as telas, na câmera flutuante e nos outros aparelhos, sem apagar o cadastro. No layout ela aparece como **Pausada**, com um botão para ativar.
- **A qualidade escolhida fica salva:** o botão HD/SD de cada câmera vale para ela naquele layout, mesmo depois de fechar o app. **Padrão** volta a seguir os Ajustes.
- **A rotação de layouts fica salva**, com o intervalo e os layouts marcados. As janelas dos outros monitores continuam começando sem rotação.
- **Aviso de câmera fora do ar:** em Ajustes, escolha as câmeras e o tempo sem resposta. O aviso do sistema aparece mesmo com o app minimizado, e vira um só quando todas caem juntas. Dá para avisar também quando a câmera volta. Vem desligado.
- **Fotos direto em uma pasta:** escolha a pasta em Ajustes, e o app para de perguntar onde salvar. O arquivo leva o nome da câmera e a hora, como `Garagem 2026-12-24 21-30-05.png`.
- **Fotografar todas**, no topo de Ao vivo, salva uma imagem de cada câmera que está na tela.
- **SD em quadros pequenos:** câmeras com menos de 480 pixels de largura na tela passam para SD, onde a diferença não aparece, para aliviar o computador. As maiores e a ampliada continuam em HD. Dá para desligar em Ajustes, e a sua escolha manual sempre vence.

## 0.27.2 — 2026-12-27

- **Procurar atualização** não falha mais quando o seu IP passa do limite de consultas do GitHub, comum em internet com IP compartilhado.
- Se o GitHub recusar a consulta, o app diz isso, em vez de mandar verificar a internet.

## 0.27.1 — 2026-12-27

- Ícones atualizados para a versão atual da biblioteca.
- O teste que abre o app antes de cada publicação agora falha quando o app nem chega a abrir. Antes, esse caso passava, e só o teste do instalador percebia.

## 0.27.0 — 2026-12-27

- **Câmera nova já na tela:** ao cadastrar ou importar, a opção **Mostrar no layout atual** vem marcada.
- Sem câmeras, Ao vivo oferece **Buscar câmeras** e **Adicionar manualmente**. Em um layout vazio, **Adicionar todas** coloca todas de uma vez.
- **Atalhos em Ao vivo:** `1` a `9` ampliam uma câmera, as setas passam para a anterior ou a próxima, e `Ctrl+1` a `Ctrl+9` trocam de layout. `?` mostra a lista completa.
- **URLs pela marca:** em câmeras RTSP, escolha Intelbras, Hikvision, Dahua, Amcrest, Tapo ou Reolink, informe o IP e o canal, e o app preenche SD e HD. Dá para editar depois.
- **DVR de uma vez:** em Câmeras, **Adicionar DVR** busca os canais do gravador (XMEye ou ONVIF), mostra quais têm imagem e cadastra os escolhidos, já em um layout novo se você quiser. A busca para na primeira senha recusada, para o DVR não bloquear o usuário.
- Ao trocar o usuário ou a senha de um canal, os outros canais do mesmo aparelho que usavam a senha antiga são atualizados juntos.
- Em DVRs ONVIF, dá para usar qualquer canal, e não só o primeiro: `#channel=2` no fim do endereço.

## 0.26.0 — 2026-12-27

- **Aviso de versão nova:** ao abrir e uma vez por dia, o app pergunta ao GitHub qual é a última versão e mostra um aviso com link se houver uma nova. Nada é baixado sozinho, e nada sobre você ou as câmeras é enviado.
- Na primeira abertura, o app pergunta se você quer manter ou desativar o aviso. Antes da resposta, ele não acessa a internet.
- Ajustes mostra a versão instalada, o botão **Procurar atualização** e a opção de desligar o aviso.

## 0.25.0 — 2026-12-27

- **Bloquear agora:** com uma senha definida, o cadeado no topo ou `Ctrl+Shift+L` bloqueia o app na hora, em todas as janelas.
- **Bloquear junto com o sistema**, em Ajustes: o app bloqueia quando o Windows ou o Linux é bloqueado, mesmo com alguém assistindo pela câmera flutuante ou por outro aparelho. Vem desligado.
- Depois de três senhas erradas, o app espera 5 segundos para aceitar outra. A espera cresce a cada erro, até 5 minutos, e continua valendo se o app for fechado e aberto de novo.
- Conferir ou trocar a senha não trava mais a janela.

## 0.24.1 — 2026-12-27

- Ao desbloquear com a senha, as câmeras aparecem na hora. Antes podiam levar mais de 15 segundos.
- Cada versão agora só é publicada depois de o instalador ser instalado e aberto em um Windows limpo, com uma câmera de teste mostrando vídeo.

## 0.24.0 — 2026-12-27

- Se a janela parar de funcionar ou travar, ela volta sozinha. Depois de cinco quedas em 10 minutos, o app pergunta se deve tentar de novo.
- Ao voltar da suspensão, as câmeras reconectam na hora, sem esperar 15 segundos. Enquanto a rede não volta, o app tenta a cada 3 segundos, por 30 segundos.
- Nos dois casos, o app bloqueado por senha continua bloqueado.

## 0.23.0 — 2026-12-27

- Uma câmera sem imagem agora diz o motivo: **Senha recusada**, com atalho para editar a câmera; **Formato não aceito**, com a opção de usar SD ou a explicação de como mudar para H.264; ou **Câmera não responde**, com o tempo fora do ar.
- Com a senha recusada, o app só tenta de novo a cada 30 minutos, em vez de a cada 15 segundos, para a câmera não bloquear o usuário. Corrigir a senha ou clicar em **Tentar novamente** tenta na hora.
- **Testar conexão** e **Verificar agora** reconhecem a senha errada em câmeras RTSP e XMEye, que antes aparecia como "falha desconhecida", e não confundem mais câmera desligada com senha recusada.
- Tema claro: o ícone de câmera sem imagem volta a aparecer.

## 0.22.0 — 2026-12-27

- go2rtc atualizado da 1.9.14 para a 1.11.0, com correções na conexão com câmeras RTSP e XMEye, na reconexão e em vídeo malformado.
- Câmeras com áudio AAC ou vídeo H.265 passam a abrir por WebRTC quando possível, com menos atraso: de cerca de 1 segundo para menos de meio.
- O go2rtc não mostra mais usuário e senha das câmeras nas respostas internas.

## 0.21.1 — 2026-12-26

- Ferramentas que geram o app e o instalador atualizadas. Nada muda no uso.

## 0.21.0 — 2026-12-26

- Navegador embutido atualizado: do Electron 33, sem correções de segurança desde abril de 2025, para o 45. Câmeras, layouts e senhas salvos continuam os mesmos.
- O instalador do Windows fica maior, de 93 para cerca de 132 MB, e o app usa cerca de 30 MB a mais de memória.

## 0.20.1 — 2026-12-26

- Editor de layout: dá para apagar o nome e digitar outro. Ele é salvo com `Enter` ou ao sair do campo, e volta ao anterior se ficar vazio.
- A janela principal não abre mais fora da tela quando o monitor usado antes foi desconectado.

## 0.20.0 — 2026-12-26

- DVR ou NVR por ONVIF: SD e HD saem sempre do mesmo canal, o primeiro do aparelho, e o PTZ controla esse canal. Se uma câmera já cadastrada troca de imagem entre SD e HD, clique em **Reconectar** nela.
- Câmeras: o status separa "Ao vivo", "Sem sinal" e "Não verificada", e some quando o vídeo fecha. **Verificar agora** testa todas uma vez, e o resultado vale por 5 minutos.
- `Esc` dentro de um campo só tira o foco. Com alterações não salvas em Câmeras ou Ajustes, o app pergunta antes de sair.
- Remover uma câmera ou excluir um layout mostra **Desfazer** por 10 segundos. A câmera volta com a senha e nas mesmas posições.

## 0.19.0 — 2026-12-24

- Qualidade adaptativa automática, no Windows: a grade passa para SD enquanto outro programa, como um jogo, usa muito a placa de vídeo, e volta sozinha cerca de 1 minuto depois. Um aviso no topo mostra quando está ativa.
- A opção em Ajustes agora tem três escolhas: Desligada, Automática e Sempre. Quem já usava ligada fica em Sempre, e o padrão continua desligada.

## 0.18.0 — 2026-12-24

- A página para outros aparelhos pode ser adicionada à tela de início. No iPhone, ela abre em tela própria, com o ícone do MyLocalCam.

## 0.17.1 — 2026-12-24

- Acesso por outros aparelhos: câmeras que anunciam um formato de vídeo diferente do que transmitem não ficam mais em "Reconectando" no iPhone.

## 0.17.0 — 2026-12-24

- Acesso por outros aparelhos: veja as câmeras no navegador do celular, da TV ou de outro computador da casa. Vem desligado e só permite assistir.
- Cada aparelho é autorizado por um QR code ou código de uso único. O acesso vence após 30 dias sem uso, e cada uso renova o prazo.
- Você escolhe quais câmeras ficam disponíveis, vê quem está assistindo e pode remover um aparelho na hora.
- Com o app bloqueado, ninguém vê as câmeras de fora. Enquanto alguém assiste, o app não bloqueia por inatividade.

## 0.16.0 — 2026-12-24

- Primeira versão para Linux, em AppImage, `.deb` e `.rpm`, para x64 e arm64.
- Sem um cofre de senhas no sistema, o app avisa que a proteção das senhas é fraca e continua funcionando.
- "Iniciar com o Windows" passa a se chamar "Iniciar com o sistema" e também funciona no Linux.

## 0.15.2 — 2026-12-24

- O app não bloqueia por inatividade enquanto a câmera flutuante estiver na tela.

## 0.15.1 — 2026-12-24

- Preparação interna para Linux: o caminho do go2rtc e o encerramento forçado são escolhidos por sistema. Nada muda no Windows, e ainda não há versão para Linux.

## 0.15.0 — 2026-12-24

- Câmera flutuante: uma câmera no canto da tela, por cima do jogo ou programa em uso, sem tirar o foco dele. Os cliques passam direto. Vem desligada e é ativada em Ajustes.
- `Ctrl+Shift+F8` mostra ou esconde e `Ctrl+Shift+F9` passa para a próxima câmera. Os dois atalhos podem ser trocados, e o app avisa se outro programa já usa algum deles.
- Um modo de ajuste permite arrastar e redimensionar. Posição, tamanho e última câmera ficam salvos.
- Abre em SD e sem som, com opção de mudar. Ao esconder, a conexão de vídeo é encerrada.

## 0.14.0 — 2026-12-24

- O diagnóstico não conta mais várias vezes a memória compartilhada entre os processos do app.
- O consumo aparece separado em Vídeo/GPU, Interface, Principal e Outros. O relatório salvo também traz essa divisão.

## 0.13.1 — 2026-12-24

- O ponto de status volta para o lado do texto "Ao vivo" e sai do nome da câmera.
- Nome da câmera com sombra leve, sem o fundo escuro em volta das letras.
- A seta das listas de opções fica com a mesma margem do texto.

## 0.13.0 — 2026-12-24

- Zoom digital de até 8× em qualquer câmera, com a roda do mouse ou `+`, `-` e `0`. Arraste para mover a imagem.
- Com zoom, salvar ou copiar a imagem guarda só a parte visível.

## 0.12.0 — 2026-12-24

- Câmeras ao vivo mostram só o nome e o ponto de status. Canal, resolução e controles aparecem ao passar o mouse ou navegar pelo teclado.
- O nome fica embaixo, longe da data gravada por muitas câmeras. O relógio do computador saiu do vídeo.
- Com a câmera ampliada ou em tela cheia, os detalhes e o cursor somem após 3 segundos sem mover o mouse.
- Um ícone ao lado do nome indica quando o áudio da câmera está ligado.

## 0.11.0 — 2026-12-24

- A importação em lote aceita um arquivo `.json`, escolhido ou arrastado, além do JSON colado.
- Mensagens claras para arquivo vazio, inválido ou grande demais, e orientação quando é um backup.
- Se parte das câmeras falhar, só elas ficam na tela para tentar de novo, sem duplicar as demais.

## 0.10.1 — 2026-12-24

- Tela Câmeras: cabeçalho em uma linha, contagem "2 de 4 no ar" e lista visível ao rolar.
- Salvar e Testar conexão, com seus resultados, ficam fixos na base do formulário.
- Em janelas estreitas, a lista de câmeras fica mais compacta acima do formulário.
- Tema claro: a câmera selecionada na lista volta a ser legível.

## 0.10.0 — 2026-12-24

- O aviso de câmera fora do ar mostra há quanto tempo ela está sem imagem.

## 0.9.1 — 2026-12-24

- O logo do MyLocalCam substitui o monograma ML na barra lateral, na abertura e na tela de bloqueio.

## 0.9.0 — 2026-12-24

- Interface redesenhada com visual monocromático e barra lateral para Ao vivo, Câmeras e Ajustes.
- Arranjos rápidos Foco, Grade e Tira, disponíveis na barra superior e no editor de layouts.
- Editor de layouts com grade ao vivo e painel lateral para reordenar, adicionar e remover câmeras.
- Seletor de layouts com contagem de câmeras e criação direta de novos layouts.
- Tela de câmeras com lista e formulário lado a lado e status de cada câmera.
- Cartões com canal, horário e aviso de sinal interrompido com opção de tentar novamente.
- A altura da grade se ajusta à janela e o diagnóstico mostra os nomes das câmeras.
- Botão para voltar às câmeras a partir das demais telas.

## 0.8.0 — 2026-12-24

- Novo ícone do MyLocalCam com casa e lente para o Windows.
- A seção Segurança reúne senha e tempo de inatividade e orienta a ativação do bloqueio.
- Os botões de backup seguem o padrão visual das demais ações de Configurações.
- O botão ao lado da câmera copia o quadro atual para a área de transferência.

## 0.7.0 — 2026-12-24

- Sincronização por câmera, testes de fontes HD/SD, recuperação do serviço e proteção contra edições concorrentes.
- Suspensão de vídeo oculto, qualidade adaptativa opcional, áudio, captura PNG, diagnóstico, rotação, temas e janelas adicionais.
- Descoberta ONVIF sob demanda e controles PTZ para dispositivos compatíveis.
- Bloqueio de sessão no processo principal, backup portátil protegido e validação de referências.
- Testes de integração locais e verificações de pull request no Windows.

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
