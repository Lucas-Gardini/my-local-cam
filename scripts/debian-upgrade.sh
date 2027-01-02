#!/bin/bash
# Dentro do Debian de teste: o servidor se atualiza, a pedido do app e por comando. Veja scripts/debian.sh.
# shellcheck disable=SC2016
set -euo pipefail
name=mylocalcam-server
socket=/run/$name-upgrade.sock
state=/var/lib/$name-upgrade/state.json
fail() {
	echo "FALHOU: $1" >&2
	cat "$state" >&2 || true
	journalctl -n 60 --no-pager >&2 || true
	exit 1
}
ok() { echo "ok: $1"; }
until_ok() { # descrição, segundos, comando
	local end=$((SECONDS + $2))
	while ((SECONDS < end)); do
		if eval "$3" >/dev/null 2>&1; then ok "$1"; return; fi
		sleep 0.5
	done
	fail "$1"
}
version() { dpkg-query -W -f '${Version}' $name; }
status() { mylocalcam-server status | head -n 1; }
says() { grep -q "$1" "$state"; }
systemctl is-system-running --wait >/dev/null 2>&1 || true
cd /teste

# Esta versão, com o número de uma anterior.
dpkg-deb -R dist/*.deb velho
current=$(sed -n 's/^Version: //p' velho/DEBIAN/control)
sed -i 's/^Version: .*/Version: 0.0.1/' velho/DEBIAN/control
sed -i "s/\"$current\"/\"0.0.1\"/g" velho/usr/lib/$name/server.mjs
dpkg-deb -Znone -b velho velho.deb >/dev/null
# Fora do pacote, para os casos em que a versão publicada ainda não tem o atualizador.
cp velho/usr/lib/$name/upgrade.mjs velho/usr/lib/$name/node /root/
ask() { # usuário, texto
	setpriv --reuid "$1" --regid "$(id -g "$1")" --clear-groups /teste/velho/usr/lib/$name/node -e '
		require("node:net").connect(process.argv[1], function () { this.end(process.argv[2]); }).on("error", () => process.exit(3)).resume()' "$socket" "$2"
}
chmod -R a+rX /teste
apt-get install -y ./velho.deb >/dev/null 2>&1 || fail "instalação"
until_ok "a versão anterior inicia" 30 '[ "$(status)" = "MyLocalCam server 0.0.1" ]'
key=$(sha256sum /var/lib/mylocalcam/chave)

# Desligado: não há por onde pedir.
mylocalcam-server updates | grep -q "^Off" || fail "vem desligado"
[ ! -e $socket ] && ! systemctl is-active -q $name-upgrade.socket || fail "desligado, o pedido chega"
ok "desligado, não há por onde pedir"
mylocalcam-server updates on | grep -q "^On" || fail "ligar"
[ "$(stat -c '%U %a' $socket)" = "mylocalcam 600" ] || fail "permissões: $(stat -c '%U %a' $socket)"
if ask nobody $'0.52.0\n'; then fail "outro usuário conseguiu pedir"; else [ "$?" = 3 ] || fail "não testou o socket"; fi
[ ! -e $state ] || fail "o pedido de outro usuário chegou"
ok "ligado, só o serviço pode pedir"

# Um serviço tomado por outra pessoa manda o que quiser.
for text in reboot '0.52.0; touch /invadido' '../../0.52.0' 0.0.1 0.0.0 "$(head -c 5000 /dev/zero | tr '\0' 9)" ''; do
	rm -f $state
	ask mylocalcam "$text"$'\n' || fail "pedir: ${text:0:20}"
	until_ok "recusa '${text:0:26}'" 10 'says "\"refused\""'
done
[ ! -e /invadido ] && [ "$(version)" = 0.0.1 ] || fail "um pedido estranho fez algo"

# Um GitHub falso, com a prova verdadeira e outro pacote.
hosts=$(cat /etc/hosts)
echo "127.0.0.1 github.com" >> /etc/hosts
sed -i 's/^Version: .*/Version: 0.52.0/' velho/DEBIAN/control
dpkg-deb -Znone -b velho trocado.deb >/dev/null
/root/node scripts/fake-github.cjs trocado.deb prova.json /falso.pem & fake=$!
until [ -s /falso.pem ]; do sleep 0.2; done
mkdir -p /run/systemd/system/$name-upgrade@.service.d
printf '[Service]\nEnvironment=NODE_EXTRA_CA_CERTS=/falso.pem\n' > /run/systemd/system/$name-upgrade@.service.d/falso.conf
systemctl daemon-reload
main=$(systemctl show -p MainPID --value $name)
ask mylocalcam $'0.52.0\n'
until_ok "recusa um pacote trocado" 30 'says "\"origin\""'
[ "$(version)" = 0.0.1 ] && [ "$(systemctl show -p MainPID --value $name)" = "$main" ] || fail "o pacote trocado mexeu no serviço"
# Uma versão que não existe, com a prova de outra.
ask mylocalcam $'9.9.9\n'
until_ok "recusa a prova de outra versão" 30 'says "9.9.9.*\"origin\""'
kill $fake
printf '%s\n' "$hosts" > /etc/hosts
rm -r /run/systemd/system/$name-upgrade@.service.d
systemctl daemon-reload

# A versão publicada de verdade, a pedido do serviço.
latest=$(/root/node -e 'fetch("https://github.com/Lucas-Gardini/my-local-cam/releases/latest", { redirect: "manual" }).then((r) => console.log(r.headers.get("location").split("/v").pop()))')
ask mylocalcam "$latest"$'\n'
until_ok "baixa, confere e instala a $latest" 120 'says "\"done\""'
[ "$(version)" = "$latest" ] && [ "$(status)" = "MyLocalCam server $latest" ] || fail "a versão nova não está no ar"
[ "$(sha256sum /var/lib/mylocalcam/chave)" = "$key" ] || fail "trocou a chave dos dados"
setpriv --reuid mylocalcam --regid mylocalcam --clear-groups cat $state >/dev/null || fail "o serviço não lê o resultado"
[ ! -e /var/lib/$name-upgrade/work ] || fail "sobrou o arquivo baixado"
ok "o serviço voltou na versão nova, com os mesmos dados"

# Uma versão nova que não inicia: a anterior, também publicada, volta sozinha.
/root/node -e 'fetch("https://github.com/Lucas-Gardini/my-local-cam/releases/download/v0.52.0/MyLocalCam-Server-0.52.0-amd64.deb").then(async (r) => require("fs").writeFileSync("/root/anterior.deb", Buffer.from(await r.arrayBuffer())))'
dpkg -i --force-downgrade /root/anterior.deb >/dev/null 2>&1 || fail "instalar a 0.52.0"
mkdir -p /etc/systemd/system/$name.service.d
printf '[Service]\nExecStartPre=/bin/sh -c "dpkg-query -W -f \\"\\$\\${Version}\\" %s | grep -qx 0.52.0"\n' $name > /etc/systemd/system/$name.service.d/quebra.conf
systemctl daemon-reload
if /root/node /root/upgrade.mjs server >/tmp/saida 2>&1; then cat /tmp/saida; fail "uma versão que não inicia foi aceita"; fi
grep -q "previous one is back" /tmp/saida || { cat /tmp/saida; fail "não voltou"; }
[ "$(version)" = 0.52.0 ] && [ "$(status)" = "MyLocalCam server 0.52.0" ] || fail "a versão anterior não está no ar"
rm -r /etc/systemd/system/$name.service.d
systemctl daemon-reload
ok "uma versão que não inicia dá lugar à anterior"

# A energia caiu no meio da instalação.
dpkg --unpack dist/*.deb >/dev/null 2>&1
[ "$(dpkg-query -W -f '${Status}' $name)" != "install ok installed" ] || fail "o pacote não ficou no meio"
mkdir -p -m 700 /var/lib/$name-upgrade/work
cp dist/*.deb /var/lib/$name-upgrade/work/
sum=$(sha256sum dist/*.deb | cut -d' ' -f1)
printf %s "$sum" > "/var/lib/$name-upgrade/work/MyLocalCam-Server-$current-amd64.deb.sha256"
echo "{\"state\":\"installing\",\"version\":\"$current\",\"at\":1}" > $state
# A unidade só é ligada ao fim da instalação: aqui vale o programa. O início da máquina é conferido abaixo.
systemctl daemon-reload
systemctl start $name-upgrade-recover.service || fail "a unidade que conclui"
until_ok "conclui uma instalação cortada no meio" 60 'says "\"done\""'
[ "$(version)" = "$current" ] && [ "$(status)" = "MyLocalCam server $current" ] || fail "não concluiu"
systemctl is-enabled -q $name-upgrade-recover.service || fail "não conclui sozinho ao ligar"

mylocalcam-server updates on >/dev/null
mylocalcam-server updates off | grep -q "^Off" && [ ! -e $socket ] || fail "desligar"
mylocalcam-server updates on >/dev/null
apt-get remove -y $name >/dev/null 2>&1
[ ! -e $socket ] && [ ! -e /var/lib/$name-upgrade ] && [ -f /var/lib/mylocalcam/mylocalcam.json ] || fail "remover"
! find /etc/systemd -name "*$name*" | grep . || fail "remover deixou unidades ligadas"
ok "desligar e remover não deixam por onde pedir"
echo "UPGRADE PASS"
