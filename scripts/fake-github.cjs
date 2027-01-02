// Um GitHub falso, só para os testes em contêiner: a prova verdadeira da 0.52.0 com outro pacote no lugar.
// Uso: node fake-github.cjs <pacote> <prova> <onde escrever o certificado>
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const https = require("node:https");

const [file, proof, certificate] = process.argv.slice(2);
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=github.com", "-addext", "subjectAltName=DNS:github.com", "-keyout", "/falso.key", "-out", `${certificate}.parcial`], { stdio: "ignore" });
https
	.createServer({ key: fs.readFileSync("/falso.key"), cert: fs.readFileSync(`${certificate}.parcial`) }, ({ url, headers }, response) => {
		if (url.endsWith("/releases/latest")) return response.writeHead(302, { Location: `https://${headers.host}${url.replace("latest", "tag/v0.52.0")}` }).end();
		response.end(fs.readFileSync(url.endsWith(".json") ? proof : file));
	})
	.listen(443, "127.0.0.1", () => fs.renameSync(`${certificate}.parcial`, certificate));
