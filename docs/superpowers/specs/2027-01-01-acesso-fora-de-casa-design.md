# Acesso fora de casa: desenho

Issue: #96. Estado: **caminho escolhido pelo usuário (simples, com HTTPS na VPS)**. Nada foi construído nem alterado na VPS ou no DNS.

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

1. No app, na lista de aparelhos já pareados em casa, ligar **Fora de casa**. O app pede as câmeras; nenhuma vem marcada.
2. Em casa, a página do aparelho passa a mostrar **Usar fora de casa**. O toque abre o endereço de fora já autorizado.
3. A página sugere colocar esse endereço na tela de início.

Opções por aparelho: câmeras de fora (só entre as que ele já vê em casa), **Gravações fora de casa** (desligada no início) e **Mover e falar** (ligada ao liberar). **[proposta]**

### Usar

- **Qualidade:** SD na grade; HD por escolha, na câmera ampliada.
- **PTZ:** um toque faz um movimento curto; segurar continua movendo. Posições salvas podem ser chamadas, nunca gravadas.
- **PTZ em casa:** também aparece na página local para quem tem **Mover e falar**. Aparelhos que já existem começam com isso desligado. **[proposta]**
- **Fala:** segurar para falar, uma pessoa por câmera; outra vê "em uso". Só no endereço de fora, porque o navegador exige HTTPS. Vale para as mesmas câmeras em que o app já fala: RTSP, Tapo e o canal 1 de DVR.
- **Sem autorização:** a página diz apenas que o acesso é liberado em casa, sem nomes de câmeras ou aparelhos.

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

- O botão em casa pede um código de 256 bits, de uso único, válido por 1 minuto e preso àquele aparelho. Ele vai depois do `#` do endereço, que o navegador não envia a servidores.
- O endereço de fora troca o código por um cookie `__Host-`, `Secure`, `HttpOnly` e `SameSite=Strict`. No disco fica só o resumo dele.
- Um aparelho tem no máximo uma autorização de fora. Liberar de novo substitui a anterior.
- 14 dias contados do último uso **de fora**. O uso em casa não renova o de fora; o de fora mantém o cadastro de casa.
- Remover o aparelho, tirar uma permissão ou desligar a função encerra vídeo, arquivos, PTZ e fala na hora.
- Adivinhar o código é inviável, então não há bloqueio geral que um estranho possa provocar. Há limite de tentativas por IP.
- O app avisa quando um aparelho é autorizado de fora e mostra o último acesso. Registro em casa: aparelho, IP e horário, por 30 dias. Na VPS, sem registro de visitas a esse site.

**Risco aceito:** em casa a página é HTTP. Alguém já dentro da rede poderia capturar o código e usá-lo antes, dentro de 1 minuto. O dono veria o próprio acesso falhar e o aviso no app.

### PTZ

- Comandos por um WebSocket próprio, e não por pedidos soltos, para manter a ordem.
- Usa o `createMotion` atual: renovação a cada 0,5 s e parada automática em 1,5 s. Fechar a conexão, perder a permissão ou sair da câmera para na hora.
- Respeita a proteção de senha recusada já existente.

### Fala

- A página capta o microfone só com o botão pressionado, converte para G.711 de 8 kHz e envia pela conexão.
- O servidor oferece o som ao go2rtc em um endereço de loopback com chave aleatória, e o go2rtc o entrega à câmera (`Play`).
- Para ao soltar, ao sair da página, ao perder a conexão ou após 2 minutos.
- **Falta confirmar em teste** que o go2rtc 1.11.0 aceita esse formato ao vivo, e com que atraso. Se não aceitar, a etapa da fala volta para decisão antes de ser construída.

### Limites iniciais

Três aparelhos de fora ao mesmo tempo, contados à parte dos quatro de casa, e no máximo um vídeo em HD por aparelho. Serão ajustados após a medição. **[proposta]**

Gravações continuam em HD, sem conversão. Se o envio da internet de casa não der conta, o vídeo espera carregar e a página explica.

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
3. **Gravações.**
4. **PTZ**, em casa e fora.
5. **Fala.**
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
