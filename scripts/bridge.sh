#!/bin/bash
# O acesso fora de casa de ponta a ponta, em Docker: uma VPS Ubuntu com um site que já existia e a casa com o
# servidor de gravação. Três cenários ao mesmo tempo: o uso e os abusos, as quedas, e a instalação que falha.
# shellcheck disable=SC2012,SC2015,SC2016
set -euo pipefail
cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1
server=$(ls dist/MyLocalCam-Server-*-amd64.deb | tail -1)
bridge=$(ls dist/MyLocalCam-Bridge-*-all.deb | tail -1)
version=${bridge#*Bridge-} version=${version%-all.deb}
id=mylocalcam-fora-$$
falha=$id-falha
work=$(mktemp -d)
jobs=()
trap 'docker rm -f "$id-uso-vps" "$id-uso-casa" "$id-quedas-vps" "$id-quedas-casa" "$falha" >/dev/null 2>&1; docker network rm "$id" >/dev/null 2>&1; rm -rf "$work"' EXIT

# Cada VPS em um sistema. Um dos sites antigos não diz o nome: é ele que responde pelo IP.
build() { docker build -q "$@" - >/dev/null; }
builds=()
for system in ubuntu:24.04 debian:13 debian:12; do
	build --build-arg "SYSTEM=$system" -t "mylocalcam-vps-${system//:/-}" <<'IMAGE' & builds+=($!)
ARG SYSTEM
FROM $SYSTEM
RUN echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/teste && apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends systemd systemd-sysv dbus iproute2 procps nginx openssh-server certbot curl openssl nodejs ca-certificates && apt-get clean
RUN rm -f /etc/nginx/sites-enabled/default && mkdir -p /certificado && openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=teste -keyout /certificado/privkey.pem -out /certificado/fullchain.pem 2>/dev/null
RUN site() { printf 'server {\n listen 80;\n listen 443 ssl;\n server_name %s;\n ssl_certificate /certificado/fullchain.pem;\n ssl_certificate_key /certificado/privkey.pem;\n location / { return 200 "%s\\n"; }\n}\n' "$2" "$3" > "/etc/nginx/sites-enabled/$1"; }; site sem-nome _ "sem nome"; site velho velho.teste "site antigo"; nginx -t
CMD ["/sbin/init"]
IMAGE
done
build -t mylocalcam-casa <<'IMAGE' & builds+=($!)
FROM debian:13
RUN echo force-unsafe-io > /etc/dpkg/dpkg.cfg.d/teste && apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv dbus iproute2 procps curl openssh-client && apt-get clean
CMD ["/sbin/init"]
IMAGE
for build in "${builds[@]}"; do wait "$build"; done
docker network create --subnet 172.31.96.0/24 "$id" >/dev/null
run() { docker run -d --name "$1" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp --network "$id" "${@:2}" >/dev/null; }
run "$id-uso-vps" --ip 172.31.96.10 mylocalcam-vps-ubuntu-24.04
run "$id-uso-casa" --ip 172.31.96.11 mylocalcam-casa
run "$id-quedas-vps" --ip 172.31.96.20 mylocalcam-vps-debian-13
run "$id-quedas-casa" --ip 172.31.96.21 mylocalcam-casa
run "$falha" mylocalcam-vps-debian-12
on() { docker exec -i "$1" bash -c "$2"; }
fail() {
	echo "FALHOU: $1" >&2
	on "$casa" "mylocalcam-server outside; journalctl -u mylocalcam-server -n 15 --no-pager" >&2 || true
	on "$vps" "mylocalcam-bridge status; journalctl -u ssh -n 15 --no-pager" >&2 || true
	exit 1
}
ok() { echo "ok: $1"; }
until_ok() { # descrição, segundos, comando...
	local what=$1 end=$((SECONDS + $2))
	shift 2
	while ((SECONDS < end)); do
		if "$@" >/dev/null 2>&1; then ok "$what"; return; fi
		sleep 0.5
	done
	fail "$what"
}
# ---- A instalação que dá errado deixa tudo como estava.
falhas() {
	ligada "$falha" "$bridge"
	on "$falha" 'dpkg -i /pacote.deb >/dev/null 2>&1' || { echo "FALHOU: instalar o pacote"; return 1; }
	on "$falha" '
		set -u
		shot() { { find /etc/nginx /etc/ssh /var/www /etc/passwd /etc/group -type f -exec sha256sum {} +; ls -d /var/lib/mylocalcam-bridge /etc/mylocalcam-bridge; } 2>&1 | sort; }
		old() { [ "$(curl -sk --resolve velho.teste:443:127.0.0.1 https://velho.teste/; curl -sk https://127.0.0.1/)" = "$(printf "site antigo\nsem nome")" ]; }
		# O useradd reescreve o arquivo com as mesmas linhas na primeira vez.
		before=$(shot)
		must_fail() { # o que, texto esperado, argumentos
			what=$1 text=$2; shift 2
			output=$(mylocalcam-bridge setup "$@" 2>&1) && { echo "FALHOU: $what foi aceito"; exit 1; }
			printf "%s" "$output" | grep -q "$text" || { echo "FALHOU: $what: $output"; exit 1; }
			[ "$(shot)" = "$before" ] || { echo "FALHOU: $what deixou mudanças"; diff <(echo "$before") <(shot); exit 1; }
			old || { echo "FALHOU: $what derrubou o site antigo"; exit 1; }
			echo "ok: recusa $what sem deixar nada"
		}
		must_fail "um nome que já tem site" "already has a site" velho.teste --address 127.0.0.1
		must_fail "um nome inválido" "not a valid name" "a;b" --address 127.0.0.1
		must_fail "um nome fora do DNS" "does not exist in the DNS" cameras.invalid
		mkdir -p /ruim; echo x > /ruim/fullchain.pem; echo x > /ruim/privkey.pem
		must_fail "um certificado estragado" "nginx refused" cameras.teste --address 127.0.0.1 --certificate /ruim
		# Sem internet para este nome, o certbot não consegue emitir.
		must_fail "um certificado que não foi emitido" "certificate was not issued" cameras.teste --address 127.0.0.1
		# A conexão de quem instala caiu: nem as mensagens podem ser escritas.
		mylocalcam-bridge setup cameras.teste --address 127.0.0.1 --certificate /ruim >/dev/full 2>&1 && exit 1
		[ "$(shot)" = "$before" ] || { echo "FALHOU: sem terminal, não desfez"; exit 1; }
		echo "ok: desfaz mesmo sem terminal"
		echo "AllowUsers root" > /etc/ssh/sshd_config.d/10.conf
		before=$(shot)
		must_fail "um ssh que só aceita outros nomes" "Add mylocalcam-bridge to the AllowUsers line" cameras.teste --address 127.0.0.1 --certificate /certificado
		echo "AllowUsers root mylocalcam-bridge" > /etc/ssh/sshd_config.d/10.conf
		before=$(shot)
		# Um banco em contêiner tem só um número, que o sistema daria a um usuário novo.
		neighbor() { systemd-run -q --unit="vizinho-$1" setpriv --reuid "$1" --regid "$1" --clear-groups sleep infinity; }
		neighbors() { for uid in $numbers; do systemctl is-active -q "vizinho-$uid" || { echo "FALHOU: $1 derrubou um programa com o número $uid"; exit 1; }; done; }
		numbers=
		for uid in 899 $(seq 980 999); do getent passwd "$uid" >/dev/null || { neighbor "$uid"; numbers="$numbers $uid"; }; done
		sleep 1; neighbors "o próprio teste"
		mylocalcam-bridge setup cameras.teste --address 127.0.0.1 --certificate /certificado | grep -q "^mlcb1:" || { echo "FALHOU: com o nome liberado, não instalou"; exit 1; }
		neighbors setup
		own=$(id -u mylocalcam-bridge)
		case " $numbers " in *" $own "*) echo "FALHOU: o usuário ficou com o número de outro programa"; exit 1 ;; esac
		# Um contêiner que chega depois pode usar o mesmo número.
		neighbor "$own"; numbers="$numbers $own"; sleep 1
		mylocalcam-bridge link >/dev/null; neighbors link
		old || { echo "FALHOU: instalar derrubou um site antigo"; exit 1; }
		mylocalcam-bridge remove | grep -q "Everything was undone" && [ "$(shot)" = "$before" ] || { echo "FALHOU: remover deixou mudanças"; exit 1; }
		neighbors remove
		echo "ok: nenhum programa de outro com o mesmo número é encerrado"
		echo "ok: instala com o nome liberado no ssh, e remover volta ao que era"
		echo "Match User x" > /etc/ssh/sshd_config.d/zz.conf; echo "Invalido sim" >> /etc/ssh/sshd_config.d/zz.conf
		before=$(shot)
		must_fail "um ssh que já estava com erro" "ssh already has an error" cameras.teste --address 127.0.0.1 --certificate /certificado
	'
}
ligada() { # máquina, pacote
	docker exec "$1" systemctl is-system-running --wait >/dev/null 2>&1 || true
	docker cp -q "$2" "$1:/pacote.deb"
}
visit() { on "$casa" "curl -sk -m 5 --resolve cameras.teste:443:$VPS_IP https://cameras.teste$1 ${2:-}"; }
page() { visit / | grep -q "<title>MyLocalCam</title>"; }
offline() { visit / | grep -q "not available right now"; }
old() { [ "$(on "$casa" "curl -sk -m 5 --resolve velho.teste:443:$VPS_IP https://velho.teste/; curl -sk -m 5 https://$VPS_IP/; curl -s -m 5 http://$VPS_IP/")" = $'site antigo\nsem nome\nsem nome' ]; }
outside() { on "$casa" "mylocalcam-server outside $1" </dev/null; }
link() { on "$casa" "mylocalcam-server outside link" <<<"$1"; }
says() { outside status | grep -q "$1"; }
# Um celular: troca o código pelo acesso e assiste, tudo pela VPS.
CAMERA='{"format":"mylocalcam-backup","version":1,"layouts":[],"selectedLayoutId":null,"cameras":[CADA]}'
UMA='{"id":"ID","name":"NOME","sourceType":"rtsp","xaddrs":"ONVIF","username":"","password":"","lowQualitySource":"URL","highQualitySource":"URL","enabled":true,"fitMode":"cover","createdAt":"2026-01-01T00:00:00.000Z","updatedAt":"2026-01-01T00:00:00.000Z"}'
celular() {
	on "$casa" 'mkdir -p /teste/resources/go2rtc; echo "'"$VPS_IP"' cameras.teste" >> /etc/hosts'
	docker cp -q scripts "$casa:/teste/scripts"
	docker cp -q resources/go2rtc/linux-x64 "$casa:/teste/resources/go2rtc/linux-x64"
	on "$casa" 'cat > /teste/camera.cjs; setsid /usr/lib/mylocalcam-server/node /teste/camera.cjs >/dev/null 2>&1 &' <<'JS'
// Uma câmera que gira e tem alto-falante. O que ela recebe fica em ouvido.json.
const fs = require("node:fs");
const save = (name, text) => { fs.writeFileSync(`/teste/${name}.novo`, text); fs.renameSync(`/teste/${name}.novo`, `/teste/${name}`); };
(async () => {
	const speaker = await require("/teste/scripts/speaker.cjs").startSpeaker();
	const ptz = await require("/teste/scripts/onvif.cjs").startOnvif({ url: speaker.url });
	setInterval(() => save("ouvido.json", JSON.stringify({ packets: speaker.log.packets, turn: ptz.turns.at(-1) ?? null })), 50);
	save("camera.txt", `${speaker.url} ${ptz.xaddrs}\n`);
})();
JS
	until_ok "câmera de teste no ar" 30 on "$casa" "test -s /teste/camera.txt"
	local url onvif one two
	read -r url onvif < <(on "$casa" "cat /teste/camera.txt")
	one=${UMA//URL/$url} two=${UMA//URL/$url}
	one=${one/ONVIF/$onvif} two=${two/ONVIF/}
	one=${one/ID/portao-1} two=${two/ID/sala-1}
	on "$casa" 'cat > /teste/backup.json; mylocalcam-server import /teste/backup.json --yes' <<<"${CAMERA/CADA/${one/NOME/Portão},${two/NOME/Sala}}" | grep -q "2 cameras" || fail "importar as câmeras"
	on "$casa" 'cat > /teste/assistir.mjs' <<'JS'
const socket = new WebSocket("wss://cameras.teste/ws?camera=" + process.argv[2] + "&formats=avc1.640029,avc1.64002A,avc1.640033", { headers: { Origin: "https://cameras.teste", Cookie: process.argv[3] ?? "" } });
socket.binaryType = "arraybuffer";
let bytes = 0;
socket.onmessage = ({ data }) => {
	if (typeof data !== "string" && (bytes += data.byteLength) > 20000) process.exit(0);
};
socket.onclose = socket.onerror = () => process.exit(1);
setTimeout(() => process.exit(1), 10000);
JS
	local code
	code=$(outside "pair Portão" | grep -oE '[A-Z0-9]{4}-[A-Z0-9]{4}') || fail "criar o código do celular"
	[ "$(trocar AAAA-AAAA)" = 403 ] || fail "recusar um código errado"
	[ "$(trocar "$code")" = 204 ] || fail "trocar o código pela VPS"
	cookie=$(on "$casa" "awk '\$6 == \"__Host-mlc\" { print \$6 \"=\" \$7 }' /teste/cookie")
	[ -n "$cookie" ] || fail "receber o cookie"
	[ "$(trocar "$code")" = 403 ] || fail "o código valeu duas vezes"
}
trocar() { visit /api/pair "-o /dev/null -w %{http_code} -c /teste/cookie -A Linux -H 'Origin: https://cameras.teste' -d '{\"code\":\"$1\"}'"; }
assiste() { on "$casa" "NODE_NO_WARNINGS=1 NODE_TLS_REJECT_UNAUTHORIZED=0 /usr/lib/mylocalcam-server/node /teste/assistir.mjs $1 '${2:-}'"; }
# As gravações passam pelo nginx como ele é: por partes, inteiras, e cortadas ao tirar o acesso. Nada vai para o disco da VPS.
gravacoes() {
	local day file first="$cookie"
	on "$casa" "mkdir -p /teste/disco && chmod 755 /teste && mylocalcam-server disk add /teste/disco --limit 2GB" >/dev/null || fail "escolher o disco das gravações"
	[ "$(visit "/api/gravacoes?camera=portao-1&dia=2027-01-01" "-o /dev/null -w %{http_code} -H 'Cookie: $first'")" = 403 ] || fail "as gravações sem permissão"
	[ "$(trocar "$(outside "pair Portão --recordings" | grep -oE '[A-Z0-9]{4}-[A-Z0-9]{4}')")" = 204 ] || fail "liberar as gravações"
	on "$casa" "awk '\$6 == \"__Host-mlc\" { print \$6 \"=\" \$7 }' /teste/cookie" > "$work/gravacoes"
	sleep 15
	day=$(on "$casa" "date +%F")
	file=$(visit "/api/gravacoes?camera=portao-1&dia=$day&agora=1" "-H 'Cookie: $(cat "$work/gravacoes")'" | grep -oE '"file":"[^"]+' | head -n 1 | cut -d'"' -f4)
	[ -n "$file" ] || fail "a lista das gravações pela VPS"
	[ "$(visit "/gravacao?camera=portao-1&arquivo=$file" "-r 4-7 -H 'Cookie: $(cat "$work/gravacoes")'")" = ftyp ] || fail "uma parte da gravação pela VPS"
	visit "/gravacao?camera=portao-1&arquivo=$file" "-o /teste/inteira.mp4 -H 'Cookie: $(cat "$work/gravacoes")'" || fail "a gravação inteira pela VPS"
	on "$casa" "cmp /teste/inteira.mp4 \$(find /teste/disco -name '*.mp4' ! -name '*.gravando.mp4' | sort | head -n 1)" || fail "a gravação chegou diferente"
	[ "$(visit "/gravacao?camera=sala-1&arquivo=$file" "-o /dev/null -w %{http_code} -H 'Cookie: $(cat "$work/gravacoes")'")" = 404 ] || fail "a gravação de outra câmera"
	ok "as gravações passam pela VPS, só com a permissão"
}
# Mover e falar: só com a permissão, só na câmera liberada, e tudo para quando o celular some ou perde o acesso.
controla() { on "$casa" "${3:-} env NODE_NO_WARNINGS=1 NODE_TLS_REJECT_UNAUTHORIZED=0 /usr/lib/mylocalcam-server/node /teste/controlar.mjs $1 '$2'"; }
parada() { # quando, em ms: a câmera parou até 1,5 s depois e não ouve mais nada
	on "$casa" "sleep 2; /usr/lib/mylocalcam-server/node -e '
		const read = () => JSON.parse(require(\"node:fs\").readFileSync(\"/teste/ouvido.json\"));
		const { packets, turn } = read();
		setTimeout(() => process.exit(!turn.move && turn.at - $1 < 1500 && read().packets === packets ? 0 : 1), 500)'"
}
mexendo() { on "$casa" "/usr/lib/mylocalcam-server/node -e 'const { packets, turn } = JSON.parse(require(\"node:fs\").readFileSync(\"/teste/ouvido.json\")); process.exit(turn?.move && packets > $1 ? 0 : 1)'"; }
ouvidos() { on "$casa" "grep -oE '\"packets\":[0-9]+' /teste/ouvido.json | cut -d: -f2"; }
controles() {
	local mine before cut phone
	on "$casa" 'cat > /teste/controlar.mjs' <<'JS'
const socket = new WebSocket("wss://cameras.teste/control?camera=" + process.argv[2], { headers: { Origin: "https://cameras.teste", Cookie: process.argv[3] } });
const send = (message) => socket.send(JSON.stringify(message));
const move = () => send({ type: "move", move: { x: 0.5, y: 0, zoom: 0 } });
socket.onmessage = ({ data }) => {
	const { type, state, panTilt } = JSON.parse(data);
	if (type === "ptz" && panTilt) setInterval(move, 500, move());
	if (type === "talk" && state === "ready") send({ type: "talk" });
	if (type === "talk" && state === "open") setInterval(() => socket.send(new Uint8Array(320).fill(0xd5)), 40);
};
socket.onclose = socket.onerror = () => process.exit(7);
JS
	! controla portao-1 "$cookie" "timeout 5" || fail "mover sem permissão"
	[ "$(ouvidos)" = 0 ] && ! mexendo -1 || fail "a câmera obedeceu a quem não podia"
	[ "$(trocar "$(outside "pair Portão --control" | grep -oE '[A-Z0-9]{4}-[A-Z0-9]{4}')")" = 204 ] || fail "liberar mover e falar"
	mine=$(on "$casa" "awk '\$6 == \"__Host-mlc\" { print \$6 \"=\" \$7 }' /teste/cookie")
	local status=0
	controla sala-1 "$mine" "timeout 5" || status=$?
	[ "$status" = 7 ] || fail "mover uma câmera que não foi liberada"
	# O celular some, sem se despedir.
	controla portao-1 "$mine" "timeout -s KILL 12" >/dev/null 2>&1 &
	until_ok "mover e falar passam pela VPS, só com a permissão" 10 mexendo 10
	on "$casa" "pkill -KILL -f controlar.mjs"
	cut=$(on "$casa" "date +%s%3N")
	parada "$cut" || fail "a câmera continuou depois da queda"
	wait $! || true
	before=$(ouvidos)
	controla portao-1 "$mine" "timeout 20" >/dev/null 2>&1 &
	until_ok "o celular volta a mover e falar" 10 mexendo "$((before + 10))"
	phone=$(outside devices | grep "moves and speaks" | sed -E 's/^ +//; s/: [0-9]+ camera.*//')
	cut=$(on "$casa" "date +%s%3N")
	outside "revoke '$phone'" >/dev/null || fail "remover o celular"
	parada "$cut" || fail "a câmera continuou depois de remover o celular"
	wait $! || true
	ok "a câmera para e a fala termina com a queda e sem a permissão"
}
main() { on "$casa" "systemctl show -p MainPID --value mylocalcam-server"; }

# ---- O caminho de quem usa, igual nos dois pares de máquinas.
preparar() { # par, endereço da VPS
vps=$id-$1-vps casa=$id-$1-casa VPS_IP=$2
ligada "$vps" "$bridge"
ligada "$casa" "$server"
on "$vps" 'dpkg -i /pacote.deb >/dev/null 2>&1' || fail "instalar o pacote da VPS"
on "$casa" 'dpkg -i /pacote.deb >/dev/null 2>&1' || fail "instalar o servidor"
setup=$(on "$vps" "mylocalcam-bridge setup cameras.teste --address $VPS_IP --certificate /certificado" 2>&1) || { echo "$setup"; fail "setup"; }
code=$(grep '^mlcb1:' <<<"$setup")
offline || fail "com a casa desligada, a página neutra"
old || fail "o site antigo"
until_ok "o servidor da casa no ar" 30 on "$casa" "mylocalcam-server status"
link "$code" >/dev/null || fail "vincular"
until_ok "a página abre pela VPS" 20 page
old || fail "o site antigo"
ok "o site que já existia responde igual"
on "$vps" "mylocalcam-bridge status" | grep -q "server is connected" || fail "o estado na VPS"
}

uso() {
preparar uso 172.31.96.10

again=$(link "$code" 2>&1) && fail "o código repetido foi aceito"
grep -q "already used or has expired" <<<"$again" || fail "recusar o código repetido: $again"
page || fail "a ligação depois do código repetido"
ok "o mesmo código não vale duas vezes, e a ligação continua"

on "$casa" "! grep -q -e '$VPS_IP' -e PRIVATE /var/lib/mylocalcam/fora.json && ! grep -rq '$VPS_IP' /var/lib/mylocalcam/registro 2>/dev/null" || fail "dados da VPS em claro no disco"
[ "$(visit /api/state "-o /dev/null -w %{http_code}")" = 401 ] || fail "as câmeras sem autorização"
[ "$(visit /api/streams "-o /dev/null -w %{http_code}")" = 404 ] || fail "outra rota"
# A porta do vídeo direto: só com o acesso ligado, e fecha quem não traz uma sessão.
outside status | grep -q "port 8391" || fail "a porta do vídeo na rede de casa"
on "$vps" 'exec 3<>/dev/tcp/172.31.96.11/8391; printf "GET / HTTP/1.1\r\n\r\n" >&3; timeout 3 cat <&3 >/tmp/estranho 2>/dev/null; [ $? != 124 ] && [ ! -s /tmp/estranho ]' || fail "a porta do vídeo respondeu a um estranho"
outside off >/dev/null; on "$casa" "! ss -ltn | grep -q :8391" || fail "a porta do vídeo ficou aberta com o acesso desligado"
outside on >/dev/null; until_ok "a porta do vídeo direto só existe com o acesso ligado" 20 page
celular
visit /api/state "-H 'Cookie: $cookie'" | grep -q '"name":"Portão"' || fail "a câmera liberada"
! visit /api/state "-H 'Cookie: $cookie'" | grep -qE 'Sala|rtsp|_low' || fail "apareceu mais do que foi liberado"
assiste portao-1 "$cookie" || fail "o vídeo pela VPS"
! assiste sala-1 "$cookie" || fail "o vídeo de uma câmera que não foi liberada"
! assiste portao-1 || fail "o vídeo sem autorização"
ok "o celular assiste pela VPS só a câmera liberada"
gravacoes
controles
# Um estranho com pedidos pela metade: eles esperam na VPS, sem ocupar o lugar de ninguém em casa.
on "$casa" 'cat > /teste/lento.mjs' <<'JS'
import { connect } from "node:tls";
for (let i = 0; i < 30; i++)
	connect({ host: "cameras.teste", port: 443, servername: "cameras.teste", rejectUnauthorized: false }, function () {
		this.write("POST /api/pair HTTP/1.1\r\nHost: cameras.teste\r\nOrigin: https://cameras.teste\r\nContent-Length: 50\r\n\r\n{");
	}).on("error", () => {});
setTimeout(() => process.exit(0), 6000);
JS
on "$casa" "/usr/lib/mylocalcam-server/node /teste/lento.mjs & sleep 3; [ \$(ss -tnH state established '( dport = :443 )' | wc -l) -ge 30 ]" || fail "o teste dos pedidos pela metade não abriu as conexões"
held=$(on "$vps" 'ss -xH state established | grep -c door/home.sock' || true)
[ "$held" -lt 25 ] || fail "pedidos pela metade ocupam $held ligações com a casa"
ok "pedidos pela metade não chegam em casa"

# A versão seguinte do pacote troca o site do nginx, sem novo vínculo.
on "$vps" '
	set -e
	site=/etc/nginx/sites-enabled/zz-mylocalcam-bridge
	before=$(sha256sum "$site" /etc/mylocalcam-bridge/site /var/lib/mylocalcam-bridge/authorized_keys /etc/passwd)
	old() { sed -i "/^upstream /,/^}/d; s|http://mylocalcam_home|http://unix:/var/lib/mylocalcam-bridge/door/home.sock|" "$site"; nginx -t 2>/dev/null; systemctl reload nginx; }
	pid=$(pgrep -u mylocalcam-bridge | head -n 1)
	setpriv --reuid 999 --regid 999 --clear-groups sleep 300 & neighbor=$!
	setpriv --reuid "$(id -u mylocalcam-bridge)" --regid "$(id -g mylocalcam-bridge)" --clear-groups sleep 300 & same=$!
	old
	older=$(sha256sum "$site")
	# Um site de outro, com erro: o nosso volta ao que era, e o pacote fica instalado.
	echo "errado" > /etc/nginx/sites-enabled/outro
	dpkg -i /pacote.deb >/dev/null 2>&1
	[ "$(sha256sum "$site")" = "$older" ]
	rm /etc/nginx/sites-enabled/outro
	# A chave de quem vinculou antes da 0.53.
	sed -i "s|/usr/lib/mylocalcam-bridge/version|/bin/false|" /var/lib/mylocalcam-bridge/authorized_keys
	dpkg -i /pacote.deb >/dev/null 2>&1
	[ "$(sha256sum "$site" /etc/mylocalcam-bridge/site /var/lib/mylocalcam-bridge/authorized_keys /etc/passwd)" = "$before" ]
	kill -0 "$pid" "$neighbor" "$same"
	kill "$neighbor" "$same"' || fail "atualizar o pacote da VPS"
page && assiste portao-1 "$cookie" || fail "o vídeo depois de atualizar a VPS"
old || fail "o site antigo depois de atualizar"
# Uma versão anterior, com o atualizador desta: baixa a publicada, confere a prova e instala.
until_ok "a casa sabe a versão da VPS" 20 says "VPS package: $version"
on "$vps" '
	set -e
	dpkg-deb -R /pacote.deb /velho && sed -i "s/^Version: .*/Version: 0.0.1/" /velho/DEBIAN/control && dpkg-deb -b /velho /velho.deb >/dev/null
	dpkg -i --force-downgrade /velho.deb >/dev/null 2>&1
	before=$(sha256sum /etc/mylocalcam-bridge/site /etc/passwd; cut -d" " -f3 /var/lib/mylocalcam-bridge/authorized_keys)
	pid=$(pgrep -u mylocalcam-bridge | head -n 1)
	mylocalcam-bridge upgrade >/saida 2>&1 || { cat /saida; exit 1; }
	grep -q "Origin confirmed" /saida && grep -q "updated from 0.0.1 to" /saida
	[ "$(dpkg-query -W -f "\${Version}" mylocalcam-bridge)" != 0.0.1 ]
	[ "$(sha256sum /etc/mylocalcam-bridge/site /etc/passwd; cut -d" " -f3 /var/lib/mylocalcam-bridge/authorized_keys)" = "$before" ]
	kill -0 "$pid"; [ ! -e /var/lib/mylocalcam-bridge-upgrade/work ]
	dpkg -i /pacote.deb >/dev/null 2>&1' || fail "mylocalcam-bridge upgrade"
ok "a VPS baixa, confere e instala a versão publicada"
# Um GitHub falso, com um pacote trocado e a prova verdadeira.
docker cp -q scripts/fake-github.cjs "$vps:/falso.cjs"
docker cp -q tests/fixtures/release.sigstore.json "$vps:/prova.json"
on "$vps" '
	set -e
	dpkg -i --force-downgrade /velho.deb >/dev/null 2>&1
	before=$(sha256sum /etc/nginx/sites-enabled/* /var/lib/mylocalcam-bridge/authorized_keys)
	hosts=$(cat /etc/hosts); echo "127.0.0.1 github.com" >> /etc/hosts
	systemctl stop nginx
	sed -i "s/^Version: .*/Version: 0.52.0/" /velho/DEBIAN/control
	dpkg-deb -b /velho /trocado.deb >/dev/null
	node /falso.cjs /trocado.deb /prova.json /falso.pem & fake=$!
	until [ -s /falso.pem ]; do sleep 0.2; done
	export NODE_EXTRA_CA_CERTS=/falso.pem
	! mylocalcam-bridge upgrade >/saida 2>&1
	kill $fake; printf "%s\n" "$hosts" > /etc/hosts; systemctl start nginx
	grep -q "origin of the package could not be confirmed" /saida || { cat /saida; exit 1; }
	[ "$(dpkg-query -W -f "\${Version}" mylocalcam-bridge)" = 0.0.1 ]
	[ "$(sha256sum /etc/nginx/sites-enabled/* /var/lib/mylocalcam-bridge/authorized_keys)" = "$before" ]
	dpkg -i /pacote.deb >/dev/null 2>&1' || fail "um pacote trocado na VPS"
page || fail "a página depois de recusar o pacote trocado"
ok "um pacote trocado é recusado, e nada muda na VPS"
ok "atualizar a VPS mantém o vínculo, o arquivo anterior se algo falhar e os programas vizinhos"
[ "$(on "$vps" "curl -s -o /dev/null -w '%{http_code}' --unix-socket /var/lib/mylocalcam-bridge/door/home.sock http://127.0.0.1:1984/api/streams")" = 421 ] || fail "outro nome pela ligação"
ok "da VPS só se alcança a página"
on "$vps" '
	door=/var/lib/mylocalcam-bridge/door
	other() { su -s /bin/sh nobody -c "$1" 2>/dev/null; }
	! other "curl -s --unix-socket $door/home.sock http://cameras.teste/" && ! other "touch $door/x" && ! other "cat $door/../authorized_keys"
	! su -s /bin/sh www-data -c "touch $door/x" 2>/dev/null' || fail "outro usuário da VPS alcança a ligação"
ok "outro usuário da VPS não alcança a ligação nem se passa pela casa"

# Com a chave definitiva nas mãos de outra pessoa.
on "$casa" 'cat > /tentar <<"SH"
set -u
options="-F none -i /run/mylocalcam/fora-chave -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/run/mylocalcam/fora-identidade -o ExitOnForwardFailure=yes"
who=mylocalcam-bridge@$1
timeout 10 ssh $options $who "id; cat /etc/passwd" 2>/dev/null | grep -vx "[0-9.]*" && { echo "abriu um terminal"; exit 1; }
timeout 6 ssh $options -N -R 127.0.0.1:19999:127.0.0.1:22 $who 2>&1 | grep -q "forwarding failed" || { echo "abriu outra porta"; exit 1; }
timeout 6 ssh $options -N -R 0.0.0.0:8080:127.0.0.1:22 $who 2>&1 | grep -q "forwarding failed" || { echo "abriu a porta para a internet"; exit 1; }
timeout 8 ssh $options -N -L 19998:127.0.0.1:80 -D 19997 $who >/dev/null 2>&1 &
trap "kill $! 2>/dev/null; wait" EXIT
sleep 3
curl -s -m 2 -H "Host: velho.teste" http://127.0.0.1:19998/ | grep . && { echo "alcançou a VPS por dentro"; exit 1; }
curl -s -m 2 --socks5 127.0.0.1:19997 -H "Host: velho.teste" http://127.0.0.1/ | grep . && { echo "usou a VPS como proxy"; exit 1; }
exit 0
SH'
on "$casa" "bash /tentar $VPS_IP" || fail "a chave serve para mais do que a ligação"
ok "a chave da casa só serve para a ligação"

outside "revoke Linux" >/dev/null || fail "remover o celular"
[ "$(visit /api/state "-o /dev/null -w %{http_code} -H 'Cookie: $cookie'")" = 401 ] || fail "o celular removido continua entrando"
! assiste portao-1 "$cookie" || fail "o celular removido continua assistindo"
ok "removido em casa, o celular perde o acesso"

outside off >/dev/null
until_ok "desligado em casa, o endereço só mostra a página neutra" 15 offline
on "$casa" '! pgrep -x ssh && [ ! -e /run/mylocalcam/fora-chave ]' || fail "desligado, algo ficou aberto"
outside on >/dev/null
until_ok "ligado de novo sem outro código" 20 page

on "$vps" 'rm /etc/ssh/ssh_host_ed25519_key*; ssh-keygen -q -t ed25519 -N "" -f /etc/ssh/ssh_host_ed25519_key; systemctl restart ssh; pkill -KILL -u mylocalcam-bridge || true'
until_ok "recusa uma VPS com outra identidade" 30 says "identity"
code=$(on "$vps" "mylocalcam-bridge link" | grep '^mlcb1:')
link "$code" >/dev/null || fail "vincular de novo"
until_ok "um código novo refaz a ligação" 20 page

on "$vps" 'apt-get remove -y mylocalcam-bridge >/dev/null 2>&1; ! ls -d /etc/nginx/*/*mylocalcam* /etc/ssh/sshd_config.d/mylocalcam* /var/lib/mylocalcam-bridge /etc/mylocalcam-bridge /var/www/mylocalcam-bridge 2>/dev/null && ! getent passwd mylocalcam-bridge && nginx -t 2>/dev/null && sshd -t' || fail "remover o pacote deixou algo"
old || fail "o site antigo depois de remover"
until_ok "removido da VPS, a casa diz que não é mais aceita" 90 says "no longer accepts"

}

quedas() {
preparar quedas 172.31.96.20
celular
assiste portao-1 "$cookie" || fail "o vídeo pela VPS"
pid=$(main)
on "$casa" "pkill -KILL -x ssh || true; systemctl kill -s KILL --kill-whom=main mylocalcam-server"
until_ok "depois de morto à força, o serviço e a ligação voltam" 60 page
[ "$(main)" != "$pid" ] && [ "$(on "$casa" 'pgrep -xc ssh')" = 1 ] || fail "sobrou um ssh"
ok "nenhum ssh ficou para trás"

pid=$(main)
on "$casa" "ip link set eth0 down"
sleep 60
[ "$(main)" = "$pid" ] && on "$casa" "timeout 3 mylocalcam-server status" >/dev/null || fail "o servidor sem internet"
says connecting || fail "sem internet, dizer que está tentando"
on "$casa" "ip link set eth0 up"
until_ok "a ligação volta depois da queda da internet" 120 page
until_ok "o vídeo volta depois da queda da internet" 30 assiste portao-1 "$cookie"
ok "a casa seguiu funcionando sem internet"

docker restart -t 5 "$vps" >/dev/null
until_ok "a ligação volta depois de a VPS reiniciar" 90 page
until_ok "o vídeo volta depois de a VPS reiniciar" 30 assiste portao-1 "$cookie"
old || fail "o site antigo depois de reiniciar"
on "$vps" "mylocalcam-bridge link" >/dev/null || fail "um código novo"
until_ok "um código novo encerra a ligação anterior" 15 offline
until_ok "a casa diz que não é mais aceita" 90 says "no longer accepts"
}

# Sem nada escrito, os três.
names=(uso quedas falhas)
[ $# = 0 ] || names=("$@")
for name in "${names[@]}"; do ("$name") >"$work/$name" 2>&1 & jobs[${#jobs[@]}]=$!; done
bad=0
for index in "${!names[@]}"; do
	wait "${jobs[$index]}" || bad=1
	echo "== ${names[$index]}"
	cat "$work/${names[$index]}"
done
[ $bad = 0 ] || exit 1
echo "BRIDGE PASS"
