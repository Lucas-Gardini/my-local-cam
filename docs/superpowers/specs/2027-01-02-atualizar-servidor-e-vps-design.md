# Avisar e atualizar o servidor e o pacote da VPS (#100)

## Peças
- `src/upgrade` → `out-server/upgrade.mjs`, um arquivo só, nos dois pacotes. Baixa, confere a prova do GitHub com o mesmo
  código do app (`src/main/updates`), instala e registra o resultado. Compilado para Node 18, o mais antigo das VPS aceitas.
- **Prova na VPS:** o pacote passa a depender de `nodejs`. Foi medido com a prova real da 0.52.0 em Debian 12 e 13 e Ubuntu 24.04.
  Descartados: conferir em shell ou Python (reescrever a verificação), `gh` e `cosign` (ausentes ou antigos nas distribuições),
  e só a soma (quem troca o pacote troca a soma).
- **Pedido ao servidor:** `mylocalcam-server-upgrade.socket`, do systemd, de `mylocalcam`, modo 0600. Só existe depois de
  `sudo mylocalcam-server updates on`. Cada pedido é uma linha com `X.Y.Z`; nada mais passa. O serviço não ganha poder.
- **Resultado:** `/var/lib/mylocalcam-server-upgrade/state.json`, escrito pelo root e lido pelo serviço, que avisa o app.
- **Versão da VPS:** o comando forçado da chave da casa deixa de ser `/bin/false` e passa a escrever a versão. A casa lê por
  uma segunda conexão curta. `/bin/false` (saída 1, sem texto) quer dizer "anterior à 0.53". Nada novo na internet.

## Entre versões que não se entendem
`hello.update`, `{ update: estado }` e `{ update: "X.Y.Z" }` ficam fora dos comandos e valem com qualquer `PROTOCOL`.
Não podem mudar de forma. Como só acrescentam, o `PROTOCOL` continua 5.

## Versão mais nova
`latest` do verificador, ou a do próprio app quando não há outra. Nenhum pedido novo à internet.
A faixa de aviso respeita `updateCheck`; Ajustes mostra sempre, porque só compara o que já sabe.

## Falhas
- Versão igual ou menor, texto estranho, outra origem ou arquivo trocado: recusa sem instalar.
- A pasta de trabalho é só do root (0700), e o arquivo é conferido de novo logo antes de instalar.
- Instalação que falha ou versão que não responde em 90 s: volta para a versão anterior, baixada e conferida do mesmo jeito.
- Queda de energia: `mylocalcam-server-upgrade-recover.service` conclui no início seguinte. Na VPS, basta repetir o comando.
- Um por vez, por `flock`.
