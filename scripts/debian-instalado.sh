#!/bin/bash
# Dentro do Debian de teste. Veja scripts/debian.sh.
set -euo pipefail
node=/usr/lib/mylocalcam-servidor/node
hd=/gravacoes/hd
fail() {
	echo "FALHOU: $1" >&2
	mylocalcam-servidor estado >&2 || true
	journalctl -u mylocalcam-servidor -n 40 --no-pager >&2 || true
	exit 1
}
until_ok() { # descrição, comando
	for _ in $(seq 60); do
		if eval "$2" >/dev/null 2>&1; then echo "ok: $1"; return; fi
		sleep 0.5
	done
	fail "$1"
}
says() { mylocalcam-servidor estado | grep -qE "$1"; }
finished() { find "$hd/MyLocalCam" -name '*.mp4' ! -name '*.gravando.mp4' | wc -l; }
camera() {
	cat > /teste/camera.cjs <<'JS'
const { startCamera } = require("/teste/scripts/camera.cjs");
startCamera().then(({ url }) => require("node:fs").writeFileSync("/teste/camera.txt", url));
JS
	rm -f /teste/camera.txt
	setsid "$node" /teste/camera.cjs >/dev/null 2>&1 &
	until_ok "câmera de teste no ar" "test -s /teste/camera.txt"
}
systemctl is-system-running --wait >/dev/null 2>&1 || true

if [ "${1:-}" = religado ]; then
	until_ok "o serviço volta sozinho com a máquina" "systemctl is-active mylocalcam-servidor && says Câmeras"
	until_ok "sem o disco montado, avisa e não grava" "says 'hd: O disco não está montado'"
	[ -z "$(ls -A $hd)" ] || fail "gravou no disco do sistema"
	mount -o loop /teste/hd.img "$hd"
	until_ok "o disco volta a ser usado" "says 'hd: .*livres'"
	until_ok "o arquivo cortado pela energia foi concluído" "! find $hd/MyLocalCam -name '*.gravando.mp4' | grep -q ."
	for file in $(find "$hd/MyLocalCam" -name '*.mp4'); do
		ffmpeg -v error -i "$file" -fps_mode passthrough -enc_time_base:v demux -f null - 2>&1 | grep . && fail "$file não abre inteiro"
	done
	before=$(finished)
	apt-get remove -y mylocalcam-servidor >/dev/null 2>&1
	[ "$(finished)" = "$before" ] && [ -f /var/lib/mylocalcam/mylocalcam.json ] || fail "remover o pacote apagou dados"
	! systemctl is-active -q mylocalcam-servidor || fail "o serviço continuou depois de removido"
	echo "DEBIAN PASS"
	exit
fi

if [ -d /teste/anterior ]; then
	apt-get install -y /teste/anterior/*.deb >/dev/null 2>&1 || fail "instalação da versão anterior"
	until_ok "a versão anterior inicia" "says nenhuma"
	old=$(dpkg-query -W -f '${Version}' mylocalcam-servidor)
	key=$(sha256sum /var/lib/mylocalcam/chave)
fi
apt-get install -y /teste/dist/*.deb >/dev/null 2>&1 || fail "instalação"
until_ok "o serviço inicia ao instalar" "says nenhuma"
if [ -n "${old:-}" ]; then
	[ "$(sha256sum /var/lib/mylocalcam/chave)" = "$key" ] || fail "a atualização trocou a chave dos dados"
	[ "$(readlink -f /proc/"$(systemctl show -p MainPID --value mylocalcam-servidor)"/exe)" = "$node" ] || fail "o serviço ainda roda o programa antigo"
	echo "ok: atualiza de $old para $(dpkg-query -W -f '${Version}' mylocalcam-servidor)"
fi
[ "$(ps -o user= -p "$(systemctl show -p MainPID --value mylocalcam-servidor)")" = mylocalca+ ] ||
	[ "$(stat -c %U /proc/"$(systemctl show -p MainPID --value mylocalcam-servidor)")" = mylocalcam ] || fail "não roda com usuário próprio"
systemctl is-enabled -q mylocalcam-servidor || fail "não inicia com o sistema"
camera
sed "s#ENDERECO#$(cat /teste/camera.txt)#g" > /teste/backup.json <<'JSON'
{"format":"mylocalcam-backup","version":1,"layouts":[],"selectedLayoutId":null,"cameras":[{"id":"portao-1","name":"Portão","sourceType":"rtsp","xaddrs":"","username":"","password":"","lowQualitySource":"ENDERECO","highQualitySource":"ENDERECO","enabled":true,"fitMode":"cover","createdAt":"2026-01-01T00:00:00.000Z","updatedAt":"2026-01-01T00:00:00.000Z"}]}
JSON
mylocalcam-servidor importar /teste/backup.json | grep -q "1 câmeras" || fail "importar"

mkdir -p "$hd"
refused=$(mylocalcam-servidor disco adicionar "$hd" 2>&1) && fail "aceitou uma pasta do sistema sem limite"
echo "$refused" | grep -q "Nenhum disco está montado" || fail "recusou por outro motivo: $refused"
[ -z "$(ls -A $hd)" ] || fail "escreveu na pasta recusada"
# Montado com o serviço já rodando, como um HD ligado depois.
truncate -s 30G /teste/hd.img
mkfs.ext4 -q -E lazy_itable_init=1,lazy_journal_init=1 /teste/hd.img
mount -o loop /teste/hd.img "$hd"
mkdir "$hd/MyLocalCam" && touch "$hd/MyLocalCam/trabalho.txt"
mylocalcam-servidor disco adicionar "$hd" >/dev/null 2>&1 && fail "tomou uma pasta com arquivos de outra pessoa"
[ "$(stat -c %U "$hd/MyLocalCam/trabalho.txt")" = root ] || fail "mudou o dono de arquivos de outra pessoa"
rm -r "$hd/MyLocalCam"
mylocalcam-servidor disco adicionar "$hd" || fail "adicionar o disco"
# Outros lugares: a pasta pessoal, aberta ou fechada, e o sistema.
mkdir -p /home/maria/videos /home/fechada/videos && chmod 700 /home/fechada
mylocalcam-servidor disco adicionar /home/maria/videos --limite 1GB || fail "pasta pessoal"
until_ok "usa uma pasta pessoal" "says 'videos .*livres'"
mylocalcam-servidor disco remover videos >/dev/null
refused=$(mylocalcam-servidor disco adicionar /home/fechada/videos --limite 1GB 2>&1) && fail "aceitou: pasta fechada"
echo "$refused" | grep -q "só abre para o dono" || fail "pasta fechada: $refused"
refused=$(mylocalcam-servidor disco adicionar /usr/local --limite 1GB 2>&1) && fail "aceitou: pasta do sistema"
echo "$refused" | grep -q "é do sistema" || fail "pasta do sistema: $refused"
until_ok "grava no disco" "says 'Portão: gravando em hd'"
# Só a porta dos computadores, que não responde nada sem autorização.
if ss -Hltun | awk '{print $5}' | grep -vE '^(127\.0\.0\.1|\[::1\]|127\.0\.0\.5[34].*):' | grep -v '^0\.0\.0\.0:8390$'; then fail "abriu outra porta para a rede"; fi
ss -Hltn | grep -q '0\.0\.0\.0:8390' || fail "a porta dos computadores não abriu"
mylocalcam-servidor parear | head -1 | grep -qE '^([A-Z2-9]{6}-){7}[A-Z2-9]{2}$' || fail "parear"

sleep 7
systemctl kill -s SIGKILL --kill-whom=all mylocalcam-servidor
until_ok "volta sozinho e conclui o arquivo" "[ \$(finished) -ge 1 ] && says 'gravando em hd'"

umount -l "$hd"
until_ok "percebe o disco retirado" "says 'hd: O disco não está montado'"
sleep 2
[ -z "$(ls -A $hd)" ] || fail "gravou no disco do sistema"
mount -o loop /teste/hd.img "$hd" || { sleep 1; mount -o loop /teste/hd.img "$hd"; }
until_ok "volta a gravar quando o disco volta" "says 'Portão: gravando em hd'"
systemctl restart mylocalcam-servidor
until_ok "reinicia" "says 'gravando em hd'"
sleep 7
sync
