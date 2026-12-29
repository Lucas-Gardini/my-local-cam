/** The language of the browser that is watching, which may not be the one of the app. */
export const en = {
	"Reconectando…": "Reconnecting…",
	"Este aparelho não conseguiu abrir o vídeo desta câmera.": "This device could not open the video of this camera.",
	"Este navegador não abre o formato desta câmera.": "This browser cannot open the format of this camera.",
	"Câmera sem sinal.": "No signal from the camera.",
	"Conectando…": "Connecting…",
	"Código de acesso": "Access code",
	"Conectar este aparelho": "Connect this device",
	"No computador, abra MyLocalCam → Ajustes → Acesso por outros aparelhos e gere um código.": "On the computer, open MyLocalCam → Settings → Access from other devices and generate a code.",
	"Conectar": "Connect",
	"Rodar: não": "Rotate: no",
	"Todas as câmeras": "All cameras",
	"Trocar de layout": "Change layout",
	"Som": "Sound",
	"Mudo": "Mute",
	"Ligar ou desligar o som": "Turn the sound on or off",
	"Trocar a qualidade": "Change the quality",
	"Tela cheia": "Full screen",
	"Câmera anterior": "Previous camera",
	"Próxima câmera": "Next camera",
	"← Voltar": "← Back",
	"Voltar para todas as câmeras": "Back to all cameras",
	"Nenhuma câmera liberada": "No shared cameras",
	"Escolha as câmeras em Ajustes, no computador.": "Choose the cameras in Settings, on the computer.",
	"Sem contato com o computador": "No contact with the computer",
	"Ele pode estar desligado, suspenso, fora da rede ou com o MyLocalCam fechado. Tentando de novo…": "It may be off, asleep, off the network or with MyLocalCam closed. Trying again…",
	"MyLocalCam bloqueado": "MyLocalCam is locked",
	"Desbloqueie o app no computador para ver as câmeras.": "Unlock the app on the computer to see the cameras.",
	"Código inválido ou vencido. Gere outro no computador.": "Invalid or expired code. Generate another one on the computer.",
	"Sem contato com o computador.": "No contact with the computer.",
	"Rodar: {0} s": "Rotate: {0} s",
	"Ampliar {0}": "Expand {0}",
	"Trocar de layout sozinho": "Change the layout automatically",
	"Trocar de câmera sozinho": "Change the camera automatically",
};

const english = typeof navigator !== "undefined" && !/^pt/i.test(navigator.language || "pt");
if (english && typeof document !== "undefined") document.documentElement.lang = "en";

export function t(text, value) {
	return ((english && en[text]) || text).replace("{0}", () => value);
}
