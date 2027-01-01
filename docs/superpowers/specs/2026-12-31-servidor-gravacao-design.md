# Servidor de gravação do MyLocalCam

> Historical document: from v0.47.0, the package and CLI use English names. For current installation and command syntax, see the root README.

Proposta para aprovação, 31/12/2026. Base: 0.41.0. Cada item diz se foi **pedido** pelo usuário ou se é uma **proposta** que ele ainda pode mudar.

## Por que

O DVR parou de gravar. Hoje as câmeras são vistas, mas nada fica registrado. Um PC Linux ligado o tempo todo passa a gravar, e o app do Windows passa a trabalhar pelo servidor, para que cada ajuste feito no PC valha para todos os aparelhos.

## O que foi pedido

- Serviço no Debian 13 x64, sem monitor, acessado por SSH, que volta sozinho depois de queda de energia.
- Gravação 24h só no servidor, apagando o vídeo mais antigo para gravar o novo.
- Vários HDs, com escolha do HD de cada câmera.
- Celular e TV na rede local, com QR code ou endereço, como no acesso remoto atual: ao vivo e gravações.
- O app instalado conectado ao servidor, com a mesma interface. O que for configurado ali muda o servidor, não o computador, e a tela deixa claro qual dos dois está em uso.
- O modo local continua existindo.

## Fora do escopo

- Acesso de fora de casa.
- Gravação contínua no modo local.
- Detecção de movimento, reconhecimento de imagem e conversão de vídeo.
- Atualização automática do servidor.
- Formatar discos, instalar o Debian, Wi-Fi, BIOS e SSH.

## O que seria um fracasso

- Parar de gravar sem ninguém perceber.
- Encher o disco do sistema porque um HD não montou.
- O app trocar de servidor para computador sem avisar, e o usuário configurar o lugar errado.
- Bloquear o usuário do DVR por repetir uma senha recusada.

## Limites conhecidos

- As câmeras chegam pela rede. Se a rede entre elas e o servidor cair, o período fica sem gravação. O serviço reconecta e mostra a falha na linha do tempo.
- 500 GB guardam cerca de 5 dias de 4 câmeras a 2 Mb/s cada. É uma conta, não uma medida: a etapa 1 mede o consumo real.
- Sem internet, um aviso só chega a quem está com o app ou a página abertos.
- H.265 é gravado como veio. Se um aparelho não souber mostrar esse formato, a página diz isso.

## Abordagens

O usuário escolheu o **serviço próprio, no mesmo repositório, reaproveitando o código das câmeras**. O app atual em tela virtual dependeria de uma tela que não existe. O Frigate traria outra interface e outro cadastro.

Para ligar o app ao servidor havia três formas. A escolha abaixo é proposta:

| Forma | Vantagem | Problema |
|---|---|---|
| **Repassar os comandos do app ao servidor (proposta)** | A interface é a mesma, e o processo principal só muda quem responde | Exige separar o código das câmeras da janela do Electron |
| Abrir no app uma página servida pelo servidor | O app muda pouco | Seria uma segunda interface, sem câmera flutuante, fotos e outros recursos |
| Copiar as configurações entre os dois | Funciona com o servidor desligado | Dois cadastros que divergem, o oposto do pedido |

## Como o usuário vê

### No app

```
Ajustes > Onde ficam as câmeras
  ( ) Este computador    4 câmeras
  (•) Servidor           cameras · conectado · gravando 4 de 4   [Desconectar]

Barra do topo:  MyLocalCam  [● Servidor: cameras]  Ao vivo  Câmeras  Ajustes
```

- A etiqueta fica sempre na barra do topo, com texto e cor. No modo local, só aparece se já existir um servidor pareado.
- Em Ajustes, cada grupo diz "Vale no servidor" ou "Só neste computador".
- Sem conexão, a tela mostra "Servidor sem resposta", tenta de novo sozinha e oferece "Usar este computador". **O app nunca troca de modo sozinho.**
- Trocar de modo recarrega as janelas. As câmeras e os layouts locais ficam guardados, sem mudança.
- Na primeira conexão com um servidor vazio, o app oferece copiar as câmeras e os layouts deste computador.
- Conectado ao servidor, o app não abre conexão direta com nenhuma câmera.

| Vale no servidor | Só neste computador |
|---|---|
| Câmeras, senhas, ordem, posição da imagem | Tema, idioma, qualidade, modo adaptativo |
| Layouts | Layout aberto agora, monitores, painel, tela cheia |
| Gravação, discos, trechos protegidos | Câmera flutuante, atalhos |
| Celulares e TVs autorizados | Senha de desbloqueio e bloqueio |
| Avisos de câmera fora do ar, histórico de quedas | Pasta de fotos e trechos, atualização do app |
| Exportar e importar câmeras | Registro de erros do app |

Câmera flutuante, painel e monitores apontam para câmeras e layouts. Essas escolhas são guardadas separadas para cada modo, ou apontariam para itens que não existem no outro.

### Rever gravações

- É a tela atual de gravações: dia, linha do tempo, pausa e saltos. O vídeo vem do servidor.
- Falhas aparecem como espaços vazios.
- Uma câmera de DVR mostra a escolha "Servidor" ou "DVR".
- "Proteger trecho" impede que o período seja apagado. "Salvar no computador" baixa os arquivos do período escolhido.

### No celular e na TV

- A página atual, servida pelo servidor, com o mesmo QR code, nome fixo e código de uso único. A autorização é feita no app conectado ou por SSH.
- Cada câmera ganha "Gravações", com dia, linha do tempo e reprodução.
- Cada aparelho tem a opção "Pode rever gravações", ligada por padrão (proposta).
- A página continua sem poder alterar nada.

### Por SSH

Comando `mylocalcam-servidor`:

| Comando | Faz |
|---|---|
| `estado` | Câmeras, discos, espaço, dias guardados e última falha |
| `importar <arquivo>` | Lê o backup exportado pelo app e pede a senha dele |
| `disco adicionar <pasta> [--limite 40GB]`, `disco reserva <nome>`, `disco listar`, `disco remover` | Escolhe onde gravar. Remover não apaga vídeo |
| `camera <nome> --disco <disco ou automático>` | Escolhe o disco da câmera |
| `parear` | Mostra o código para conectar um PC (a partir da etapa 2) |

## Gravação

Regras propostas:

1. Grava em HD, sem converter, o que a câmera envia. O som é gravado quando o formato permitir e pode ser desligado por câmera.
2. Cada câmera usa uma conexão HD aberta uma vez. Quem assiste em HD pelo servidor usa a mesma. O SD abre só enquanto alguém assiste.
3. O vídeo chega sem interrupção e é dividido em arquivos de cerca de 5 minutos, sempre em um quadro completo, sem perder quadros entre dois arquivos.
4. Queda de energia perde no máximo os últimos 10 segundos. Ao ligar, o serviço conclui os arquivos interrompidos.
5. Para ver o que acabou de acontecer, o serviço encerra o arquivo atual no próximo quadro completo e começa outro.
6. Sem vídeo por 12 segundos, reconecta, com espera crescente de 1 a 30 segundos, sem limite de tentativas.
7. Senha recusada: uma tentativa a cada 30 minutos, ou ao editar a câmera. A regra vale para a câmera inteira, somando gravação e quem assiste.
8. Uma câmera pausada não grava. Remover uma câmera mantém suas gravações até a limpeza normal.

### Arquivos

`<disco>/MyLocalCam/<id da câmera>/<dia>/<início em UTC>.mp4`, com um índice por dia que pode ser refeito a partir dos arquivos. São MP4 comuns e abrem em qualquer player. O dia e a hora mostrados usam o fuso do servidor.

### Discos

- Cada disco autorizado recebe um arquivo de identificação. Antes de gravar, o serviço confere o arquivo e se o disco está mesmo montado. Sem isso, não grava ali.
- Os HDs podem estar montados em qualquer pasta (pedido do usuário, 0.46.0; antes, só em `/srv/mylocalcam`). O sistema fica em somente leitura, e no resto valem as permissões do usuário do serviço, que não tem privilégios.
- O SSD do sistema só é usado com um limite de tamanho. Isso permite testar antes de os HDs chegarem.
- **Limpeza:** abaixo de 5% livres ou 10 GB, o que for maior, apaga o arquivo mais antigo do disco que não esteja protegido, de qualquer câmera.
- **Automático:** distribui as câmeras em proporção ao tamanho dos discos e só redistribui quando muda a lista de câmeras ou discos.
- **Falha:** se o disco falhar, suas câmeras passam para outro disco em bom estado, mesmo as que tinham disco fixo. Voltam quando ele voltar.
- **Reserva:** um disco pode ser marcado como reserva. Ele fica fora do Automático e só grava quando outro falha. O usuário quer o HD de 500 GB como principal e o de 250 GB, antigo, como "backup". Falta ele dizer se isso é reserva ou uma segunda cópia. Até lá, vale a reserva (proposta).
- Trechos protegidos ocupam até 25% de cada disco. Acima disso, o app recusa novos e explica.

### Avisos

Câmera sem gravar há 2 minutos, disco ausente ou com erro, e disco sem nada que possa ser apagado. Aparecem no `estado`, na barra do app, como notificação do Windows com o app aberto e como faixa na página do celular.

## Conexão e segurança

- **PC e servidor:** conexão TLS em porta própria. O servidor cria o próprio certificado, e o código de pareamento traz a impressão digital dele, conferida pelo app. O código vale 5 minutos e uma vez.
- O primeiro PC é pareado com um código mostrado por SSH. Os próximos podem usar um código criado em um PC já conectado.
- Todo PC pareado tem controle total. Pode ser desconectado pela lista de aparelhos.
- **Celular e TV:** HTTP na rede local, como hoje, sem criptografia, porque um certificado próprio faria cada aparelho mostrar um alerta. Só veem e nunca configuram.
- As duas portas aceitam apenas endereços da rede local.
- O go2rtc continua só em `127.0.0.1`. O servidor repassa apenas vídeo de transmissões conhecidas, nunca os comandos que cadastram endereços.
- As senhas das câmeras ficam cifradas com uma chave guardada no próprio servidor. Isso protege uma cópia do arquivo de dados, não o roubo da máquina, risco já aceito pelo usuário. As gravações não são cifradas.
- Senhas nunca voltam do servidor para a interface, como já é hoje.
- O bloqueio do app fecha a conexão daquele PC. O servidor continua gravando.
- App e servidor trocam a versão do protocolo. Se não forem compatíveis, a tela diz qual dos dois atualizar.

## Partes do código

| Parte | Responsabilidade |
|---|---|
| Núcleo comum | Câmeras, resolução, go2rtc, layouts, histórico e regras. Não importa Electron |
| Entrada do Electron | Janela, cofre do sistema, IPC e recursos do computador |
| `src/server` | Entrada do serviço, comandos por SSH, gravador, discos, limpeza e portas |
| Cliente do servidor, no processo principal do app | Pareamento, conexão, repasse dos comandos do servidor e túnel do vídeo |

- Os tratadores atuais recebem a janela que chamou. Passam a receber um "chamador" que avisa quando some, seja janela ou conexão.
- Hoje `applicationStore`, `encryptionService`, `go2rtcService`, `guard`, `recordings`, `history` e `log` dependem do Electron. A dependência passa a ser entregue pela entrada. O comportamento do modo local não muda, e os testes atuais precisam continuar passando.
- Uma tabela única diz onde cada comando é atendido. Um comando sem lugar definido não compila.
- No modo servidor, o go2rtc local não inicia. O túnel ocupa `127.0.0.1:1984` e exige a mesma origem, então a interface e a proteção atual continuam iguais.
- A gravação reaproveita o leitor de MP4 dos trechos (`clips/mp4.ts`), acrescentando a divisão contínua.
- A reprodução usa os arquivos por HTTP com intervalos, sem passar pelo go2rtc.

### Instalação

Um pacote `mylocalcam-servidor_<versão>_amd64.deb`, publicado junto com o app, sem renomear os arquivos atuais. Inclui o go2rtc e o próprio Node.js, porque o [Debian 13 traz a versão 20](https://packages.debian.org/trixie/nodejs) e o projeto usa a API da 24. O systemd inicia o serviço com o sistema, sem esperar pela rede, e o reinicia se cair. Ele roda com usuário próprio, sem privilégios de administrador. Remover o pacote mantém dados e gravações.

## Etapas

Cada etapa sai em uma versão e já serve sozinha.

1. **Gravar.** Separação do núcleo, pacote, comandos por SSH, gravador, discos, limpeza e recuperação. Nenhuma porta aberta na rede. As câmeras vêm do backup exportado pelo app.
   *Pronto quando:* 24 horas gravadas com as câmeras reais, resistindo a corte de energia, queda da rede e retirada de um disco de teste.
2. **App pelo servidor e celular ao vivo.** Pareamento, etiqueta de modo, repasse dos comandos, cópia inicial, ao vivo, PTZ e página atual servida pelo servidor.
   *Pronto quando:* uma câmera editada no PC muda no servidor e no celular, e o cadastro local continua igual.
3. **Rever no app.** Linha do tempo, disco por câmera, trechos protegidos, download e avisos.
   *Pronto quando:* o usuário encontra e salva um momento de ontem e outro de dois minutos atrás.
4. **Rever no celular e na TV.** Linha do tempo na página, permissão por aparelho e faixa de avisos.
   *Pronto quando:* funciona nos aparelhos reais da casa.

## A confirmar antes de construir cada parte

- **Etapa 1:** o som das câmeras no MP4. O go2rtc [documenta FLAC para som G.711](https://github.com/AlexxIT/go2rtc), mas falta testar com as câmeras reais. Se não funcionar, grava sem som e avisa.
- **Etapa 1:** se o DVR aceita a conexão HD de todos os canais ao mesmo tempo, o dia inteiro.
- **Etapa 2:** WebRTC por TCP dentro do túnel. Se não funcionar, o vídeo usa MSE, que o app já aceita, e falar pela câmera fica indisponível pelo servidor.
- **Etapa 4:** reprodução dos arquivos no iPhone e na TV, com o formato real das câmeras.

## Testes

- Regras de divisão, limpeza, escolha de disco, reconexão e senha recusada sem Electron, com relógio e disco simulados.
- Corte do processo no meio da escrita, disco cheio e disco desmontado, com as câmeras de teste do repositório.
- O pacote instalado em um Debian 13 na CI.
- Os testes atuais do modo local, sem mudança de resultado.
- O app contra um servidor de teste, inclusive queda e retorno da conexão.

## Documentação

O `CLAUDE.md` muda na etapa 1: a proibição de gravação contínua, agendamento e retenção passa a valer para o modo local. A regra de "nenhum servidor" muda na etapa 2, quando a porta passa a existir. Cada etapa aumenta a versão `minor`. Nenhum endereço ou senha real entra no repositório.

## A critério de quem constrói

Números de porta, formato das mensagens, organização interna dos arquivos, textos finais e o desenho da linha do tempo no celular, desde que respeitem as regras acima.
