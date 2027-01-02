# Acesso fora de casa: desenho

Issue: #96. Estado: **etapas 0, 1 e 2 prontas (0.52.0) e etapas 3, gravações, 4, PTZ, e 5, fala, na 0.54.0**, com o pacote 0.51.0 instalado na VPS do usuário. Medido no 4G: 489 ms de ida e volta e 34 Mbps.

Medido em 01/01/2027 no iPhone, no 4G, com a 0.51.0: ampliar uma câmera levou de 2,2 a 3,4 s (meta: 2,5 s) e abrir o app, 5,5 s. A 0.52.0 amplia sem reabrir o vídeo e abre a página guardada no celular. Por decisão do usuário, não foi medida de novo no iPhone.

Legenda: **[usuário]** foi decidido por quem usa; **[proposta]** é escolha deste desenho e pode ser corrigida.

## Intenção

Conferir a casa de longe, pelo navegador do celular no 4G: ao vivo e gravações, sem instalar nada. A casa tem double-NAT, então não há como abrir porta no roteador. Um servidor na nuvem do próprio usuário (a **VPS**) faz a ligação.

```
celular ── HTTPS ──> VPS (nginx) ──> SSH aberto pela casa ──> servidor de casa ──> câmeras
```

## Objetivos

- Ao vivo, gravações, PTZ e fala, de fora de casa. **[usuário]**
- Só pessoas de confiança, liberadas dentro de casa. De fora não existe pareamento. **[usuário]**
- O acesso de fora acaba após 14 dias sem uso. **[usuário]**
- Instalação e vínculo o mais automáticos possível. **[usuário]**
- Ligação por SSH. **[usuário]**
- Endereço sem porta no navegador: `https://cameras.exemplo.com`. **[usuário]**
- Um app só na tela de início do celular, sempre no endereço de fora. Em casa, o vídeo vai direto pelo Wi-Fi, e a troca é automática. **[usuário]**
- Endereço fixo, reconexão sozinha e nenhuma porta aberta em casa.

## Fora do escopo

Serviço de nuvem do projeto, gravação na nuvem, contas, app do computador pela VPS, mudar configurações de fora, salvar posições de PTZ de fora, passkey, limite mensal de tráfego e funcionamento sem o servidor de gravação Debian. **[proposta]**

## O que seria um fracasso, mesmo funcionando

- Uma VPS invadida obter senhas de câmeras, mudar configurações ou alcançar outro endereço da casa.
- O portfólio na mesma VPS sair do ar.
- A internet ou a VPS cair e isso afetar a gravação ou o acesso local.
- Uma câmera continuar girando, ou o microfone aberto, depois que o celular perdeu a conexão.

## Caminhos considerados

| Caminho | Troca | Resultado |
|---|---|---|
| **SSH de saída + nginx** | Maduro, sem programa nosso exposto; exige preparar a VPS | **Escolhido pelo usuário**, com a preparação automatizada |
| Programa próprio na VPS | Integração melhor; protocolo nosso para corrigir para sempre | Descartado |
| frp ou semelhante | Rápido de montar; mais um serviço exposto | Descartado |

Onde o HTTPS é aberto:

| Caminho | Troca | Resultado |
|---|---|---|
| **Na VPS, em um site comum do nginx** | Simples; quem invadir a VPS vê o que passa por ela | **Escolhido**: a VPS é do usuário e só pessoas de confiança entram |
| Só em casa | A VPS não vê nada; exige dividir a porta 443, regra extra no DNS e certificado próprio | Descartado por ser complicado demais para o ganho |

WireGuard liga redes inteiras, e um erro de firewall exporia a casa.

Para a fala: enviar o som pela conexão da página (**escolhido**) ou usar WebRTC, que exigiria uma porta pública até o go2rtc.

## Como fica para quem usa

### Instalar

1. No DNS, criar um registro `A` do subdomínio para o IP da VPS. No Cloudflare, nuvem cinza, para o vídeo não passar por eles.
2. Na VPS (Debian ou Ubuntu), dois comandos. O segundo mostra um código:

```
sudo apt install ./MyLocalCam-Bridge-<versão>.deb
sudo mylocalcam-bridge setup cameras.exemplo.com
```

3. No app, **Configurações > Acesso fora de casa**, colar o código.

O app mostra se a VPS está ligada e, se não, a causa: não responde, identidade diferente ou acesso recusado.

### Liberar um aparelho

1. Em casa, no app: **Configurações > Acesso fora de casa > Liberar um celular**. Escolher as câmeras; nenhuma vem marcada. O app mostra um QR e um código de 8 letras, válido por 10 minutos e para um aparelho.
2. No celular, o QR abre o endereço de fora. No iPhone, a página pede primeiro **Adicionar à Tela de Início** e mostra o código, sem gastá-lo, porque o app instalado não recebe o acesso dado no Safari (confirmado pelo usuário).
3. A pessoa abre o app instalado e digita o código uma vez.

O cadastro de fora é independente do cadastro da rede de casa. **[proposta, mudou em 01/01/2027]** Opções por aparelho: câmeras, **Ver gravações** e **Mover e falar**, as duas desligadas no início.

### Em casa e na rua

- A página vem sempre pela VPS. O vídeo tenta o caminho direto na rede de casa e, se não der, segue pela VPS. Ninguém escolhe nada.
- Redirecionar para o endereço local foi descartado: é outro site, o que tira o app da tela cheia, pede outro cadastro e não dá para detectar com segurança a partir de uma página HTTPS.
- Sem internet em casa, o app mostra **Abrir pela rede de casa**, que leva ao endereço local no navegador, com o cadastro de lá.

### Usar

- **Qualidade:** SD na grade; HD por escolha, na câmera ampliada.
- **PTZ:** um toque faz um movimento curto; segurar continua movendo. Posições salvas podem ser chamadas, nunca gravadas.
- **PTZ em casa:** também aparece na página local para quem tem **Mover e falar**. Aparelhos que já existem começam com isso desligado. **[proposta]**
- **Fala:** segurar para falar, uma pessoa por câmera; outra vê "em uso". Só no endereço de fora, porque o navegador exige HTTPS. Vale para as mesmas câmeras em que o app já fala: RTSP, Tapo e o canal 1 de DVR.
- **Sem autorização:** a página pede o código e diz que ele é criado em casa, sem nomes de câmeras ou aparelhos. Ela se identifica como MyLocalCam, porque precisa poder ser instalada.

## Como funciona

### VPS: pacote `mylocalcam-bridge`

- Scripts, sem serviço próprio. Depende de `nginx`, `openssh-server`, `certbot` e `curl`.
- **Só acrescenta arquivos.** Não edita os sites existentes:
  - Um site do nginx para o subdomínio, na porta 443 normal, que repassa páginas e WebSocket para um socket Unix. A pasta dele só é aberta ao nginx e ao usuário da ligação, para que nenhum outro programa da VPS se passe pela casa. Não guarda vídeo em disco nem registra visitas, limita pedidos e conexões por IP e **substitui** o cabeçalho com o IP do visitante.
  - Regra do SSH para o usuário `mylocalcam-bridge`: só encaminhamento remoto, sem terminal nem senha, com queda de conexões mortas em cerca de 45 s.
- O certificado vem do certbot (validação por arquivo na porta 80), que também o renova.
- `setup` confere se o DNS aponta para a VPS e valida `nginx -t` e `sshd -t` antes de recarregar. Se algo falhar, retira o que acrescentou. Se o nome já tiver um site, para sem mudar nada.
- `status`, `link` (novo código, que troca a chave da casa) e `remove`. Remover o pacote também desfaz tudo.

### Vínculo

1. `setup` gera uma chave temporária e a registra com comando forçado, `restrict` e `expiry-time` de 10 minutos.
2. O código leva endereço, porta do SSH, identidade da VPS, nome do site e a chave temporária.
3. O servidor de casa confere a identidade **antes** de enviar algo, cria a própria chave e registra a parte pública pelo comando forçado, que então apaga a temporária.
4. A chave definitiva só permite criar esse socket. Não abre terminal, portas nem conexões a partir da VPS.

A chave privada nasce em casa, não sai de lá e fica cifrada no disco. O `ssh` a recebe em um arquivo `0600` dentro de `/run/mylocalcam`, apagado ao parar.

### Servidor de casa: `src/server/outside`

- Processo `ssh` do sistema (o pacote passa a depender de `openssh-client`), com identidade fixa, sem ler configurações do usuário, `ExitOnForwardFailure` e verificação a cada 15 s. Reconecta com espera crescente, até 1 minuto.
- O encaminhamento termina em um socket Unix em `/run/mylocalcam`. O destino é fixado pela casa; a VPS não o escolhe.
- **Entrada separada** da local, que só existe nesse socket. Aceita apenas o nome configurado e a origem `https://` dele. O IP do visitante só é lido ali, e serve para limites e registro, nunca para autorizar.
- A entrada local continua recusando endereços públicos. As duas usam as mesmas partes de vídeo e gravação, com permissões próprias.
- Nada disso roda enquanto a função está desligada.

### Autorização

- O código nasce só no app, ligado ao servidor dentro de casa. De fora, a única coisa possível é trocá-lo pelo acesso: 8 letras de 31 possíveis, 10 minutos, um uso e 5 tentativas por IP.
- A troca grava um cookie `__Host-`, `Secure`, `HttpOnly` e `SameSite=Strict`. No disco fica só o resumo dele.
- 14 dias contados do último uso.
- Remover o aparelho, tirar uma permissão ou desligar a função encerra vídeo, arquivos, PTZ e fala na hora.
- Tentativas de estranhos nunca cancelam um código válido.
- A lista do app mostra o último acesso e o último IP de cada aparelho. Nenhum histórico além disso. Na VPS, sem registro de visitas a esse site.

### Vídeo direto em casa

- O go2rtc continua em `127.0.0.1`. O servidor abre uma porta TCP própria na rede de casa, só enquanto o acesso de fora está ligado, e repassa a ela apenas vídeo WebRTC.
- A combinação do WebRTC passa pela VPS. A conexão direta só é aceita se a primeira mensagem trouxer o identificador de uma sessão recém-autorizada; o resto é fechado. Endereços públicos são recusados.
- Remover o aparelho ou a câmera fecha a conexão direta na hora.
- Porta TCP 8391. O pacote não mexe no firewall: com a porta fechada, o vídeo segue pela VPS.
- Testado em 01/01/2027 em um iPhone (iOS 18.7, app instalado), com vídeos gerados: H.264 abriu em 0,6 a 2,0 s, sem pedir permissão. H.265 conectou e não mostrou imagem, então essas câmeras seguem sempre pela VPS. Ao desligar o Wi-Fi, o iPhone só avisou em 6,6 s: a página conta os quadros e troca em 3 s. **Falta testar em um Android.**
- O som vai direto só quando a câmera usa um formato do WebRTC. Com AAC, ligar o som leva a câmera de volta para a VPS.

### PTZ

- Comandos por um WebSocket próprio, e não por pedidos soltos, para manter a ordem.
- Usa o `createMotion` atual: renovação a cada 0,5 s e parada automática em 1,5 s. Fechar a conexão, perder a permissão ou sair da câmera para na hora.
- Respeita a proteção de senha recusada já existente. Uma recusa do ONVIF vale para o aparelho inteiro e fica guardada à parte, por 30 minutos ou até a câmera ser editada: há câmeras em que ele recusa a senha que o vídeo aceita, e isso não pode parar a gravação.
- Mensagens em uma lista fechada (`move`, `stop`, `go`, `talk`, `quiet`). Qualquer outra fecha a conexão. A página recebe só estados, nunca o texto do go2rtc ou da câmera.
- Velocidade fixa, na metade. As posições são chamadas uma depois da outra: em cada câmera, uma em andamento e só a mais nova à espera. Até 2 conexões por aparelho e 16 no total.
- Limite por celular, e não por conexão: 20 ordens por segundo (60 de uma vez) e 50 pedaços de som (1.500 de uma vez, para a rede que volta). Passar dele fecha a conexão.
- Abrir o controle pergunta à câmera o que ela faz uma vez só, para todos que chegarem durante a pergunta. A resposta vale 30 s, ou 10 s quando a câmera não respondeu. Os canais de um mesmo aparelho perguntam um de cada vez, dentro da fila de senha da gravação.

### Fala

- A página capta o microfone só com o botão pressionado, converte para G.711 de 8 kHz e envia pela conexão.
- O servidor oferece o som ao go2rtc em um endereço de loopback com chave aleatória, e o go2rtc o entrega à câmera (`Play`).
- Para ao soltar, ao sair da página, ao perder a conexão, após 2 minutos ou após 3 s sem chegar som.
- **Confirmado em 02/01/2027** com o go2rtc 1.11.0 e câmeras de teste, no mesmo PC: abre em 2 a 4 ms e o som chega à câmera 30 a 130 ms depois, sem interromper o vídeo. Do toque até a câmera ouvir, com a página inteira, foram cerca de 670 ms, com a abertura do microfone. Falta medir no 4G e em câmeras reais.
- A fala abre uma **conexão própria** com a câmera, só enquanto dura. No mesmo vídeo de quem assiste, o go2rtc encerrava a fala quando qualquer pessoa fechava aquele vídeo. Usa sempre o SD, para não atingir o que está sendo gravado em HD.
- O endereço do som vale uma vez. O que chega antes de a câmera ouvir, ou mais rápido que o tempo real (0,5 s de folga), é descartado, para a fala nunca atrasar.
- Em cada câmera, só uma fala espera o fim da anterior, e nada é aberto antes da vez dela.
- O som da câmera fica mudo durante a fala e volta depois.
- "Em uso" vale entre os celulares. A fala pelo app, em casa, não é contada: se as duas acontecerem juntas, quem decide é a câmera.

### Gravações (etapa 3)

Aprovado pelo usuário em 02/01/2027: permissão **Ver gravações** por aparelho, só para assistir, e aviso de conexão lenta.

| Caminho | Troca | Resultado |
|---|---|---|
| **Os mesmos arquivos, pela VPS** | Vale para tudo que já foi gravado e usa a página da rede de casa; depende do envio da internet de casa | **Escolhido** |
| Gravar também em SD | Leve no 4G; gasta disco, abre mais uma conexão com cada câmera e só vale para gravações novas | Descartado por enquanto |
| Pelo caminho direto do Wi-Fi | Rápido em casa; exige levar arquivos, com saltos, pelo canal de dados | Fica para depois |

- A permissão só vale quando é exatamente "sim". Ausente quer dizer não, também nos aparelhos liberados antes dela. Na rede de casa continua como era: ausente quer dizer sim.
- A página recebe o dia por `/api/gravacoes` e o vídeo por `/gravacao`, por partes. O arquivo é achado no catálogo pela câmera e pelo nome: nenhum caminho entra ou sai.
- Não há botão nem rota de baixar, e o endereço de um arquivo aberto no navegador é recusado. Isso evita o engano, não a cópia: quem pode assistir consegue, com ferramentas, guardar o que recebeu.
- Tirar a permissão, a câmera ou o aparelho, ou desligar a função, corta o arquivo a caminho na hora. O celular ainda pode mostrar os segundos que já tinha recebido. Uma câmera pausada ou removida do servidor sai em até 5 s, como no vídeo ao vivo.
- Quem assiste a uma gravação ocupa um dos três lugares, porque usa o mesmo envio de internet. Cada aparelho tem até 6 arquivos a caminho; o sétimo encerra o mais antigo, para que os deixados por uma troca de rede não prendam ninguém.
- **Há 2 minutos** precisa fechar o arquivo que está sendo gravado (`agora=1`). De fora, no máximo uma vez a cada 30 s por câmera, somando todos os aparelhos, para não encher o disco de arquivos pequenos. Antes disso, a página pede para tentar de novo em alguns segundos.
- Os avisos de gravação só vão para quem tem a permissão: os dos discos, pelo nome, e os das câmeras dele.
- Ao abrir as gravações, a página fecha os vídeos ao vivo que guardava, para não disputarem o envio. Voltar reabre a câmera.
- O dia que abre é o do servidor, mesmo que o celular esteja em outro fuso.
- O service worker não responde nem guarda nada das gravações, e os arquivos vão com `no-store`.
- O site do nginx não mudou, só um comentário dele: as partes passam pela memória, nunca pelo disco da VPS. Uma VPS com o pacote anterior serve.

**Limites conhecidos:** a velocidade é a do envio da internet de casa e, mesmo no Wi-Fi de casa, a gravação passa pela VPS. Não há versão em SD. Uma gravação puxada com folga pode deixar mais lento o vídeo ao vivo de outro celular. Falta testar em iPhone e Android reais, no 4G.

### Limites iniciais

Três aparelhos de fora ao mesmo tempo, ao vivo ou às gravações, contados à parte dos quatro de casa, e no máximo um vídeo em HD por aparelho. Serão ajustados após a medição. **[proposta]**

Gravações continuam em HD, sem conversão. Se o envio da internet de casa não der conta, o vídeo espera carregar e a página explica.

Desligar o acesso corta quem está dentro na hora, sem esperar o fim do `ssh` nem um vínculo em andamento, que então termina desligado.

## O que uma VPS invadida consegue

**Consegue:** ver o que estiver passando por ela, copiar o cookie de quem acessar e, com ele, usar o que aquele aparelho pode: câmeras liberadas para fora e, se permitidos, gravações, PTZ e fala.

**Não consegue:** obter senhas de câmeras, mudar configurações, liberar aparelhos, ver câmeras não liberadas ou escolher outro destino na casa.

**Para reduzir o dano:** nenhuma câmera liberada por padrão, gravações desligadas no início, 14 dias de validade e um botão em casa que desliga tudo na hora. **Encerrar todos os acessos de fora** invalida os cookies de uma vez.

A entrada de fora é pequena, tem lista fechada de rotas e passa por revisão de segurança antes de ser recomendada.

## O que muda no projeto

- `CLAUDE.md`, README e textos do app: registrar a exceção, opcional e na VPS do usuário. A página deixa de ser somente visualização para quem tem **Mover e falar**.
- `PROTOCOL` sobe, porque app e servidor ganham comandos novos. A versão sobe uma `minor` por etapa.
- `release.yml` passa a publicar e atestar o `.deb` da VPS.
- Backup: as permissões e chaves de fora não entram.

## Etapas

0. **Teste descartável**, sem câmeras reais, com autorização à parte para VPS e DNS. Mede velocidade e atraso no 4G com um site temporário e, com a câmera de teste no PC, a fala no go2rtc. Tudo é desfeito no fim.
1. **VPS e vínculo:** pacote, código e reconexão, mostrando só uma página de estado.
2. **Ao vivo:** liberação em casa, permissões, limites e avisos.
3. **Gravações:** pronta na 0.54.0.
4. **PTZ**, em casa e fora: pronta na 0.54.0.
5. **Fala:** pronta na 0.54.0.
6. **Revisão de segurança** e guia completo. Até aqui, a função aparece como experimental.

Cada etapa é testada no CI com uma VPS simulada (contêiner com nginx, SSH e certificado de teste). A VPS real só é tocada com confirmação.

## Pronto quando

- Ao vivo, gravações, PTZ e fala funcionam no 4G, em iPhone e Android, inclusive pela tela de início do iPhone.
- O endereço abre sem porta, e os outros sites da VPS continuam respondendo.
- Os três passos bastam para instalar, sem editar arquivos na VPS.
- Uma falha provocada no `setup` deixa o nginx e os sites como estavam.
- Com a VPS nas mãos do teste: nenhum outro endereço da casa responde, nenhuma senha aparece e nenhuma configuração muda.
- Cortar a conexão durante o PTZ para a câmera em até 1,5 s; durante a fala, encerra o som.
- Remover o aparelho corta tudo na hora; 14 dias sem uso encerram o acesso.
- Internet ou VPS fora: a gravação e o acesso local seguem, e a ligação volta sozinha.

## A cargo de quem constrói

Formato do código e das mensagens, nomes internos, organização dos arquivos, textos finais e aparência dos controles, respeitando as regras acima.
