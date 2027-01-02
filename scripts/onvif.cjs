// A PTZ camera for the tests: answers the ONVIF calls the app makes and points to a video given to it.
const { once } = require("node:events");
const { createServer } = require("node:http");

const escape = (text) => text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
const unescape = (text) => text.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(code));
const field = (body, name) => {
	const found = new RegExp(`<${name}>([^<]*)</${name}>`).exec(body);
	return found && unescape(found[1]);
};

/**
 * `positions`: [token, name], or null for a camera that does not keep them. `cheap` imitates a real one
 * that hangs up on what it does not know, lists only part of its services and does not describe the movement.
 */
async function startOnvif({ url, positions = [], home = true, cheap = false }) {
	const log = [];
	/** Each movement and each stop, with its time. */
	const turns = [];
	const saved = new Map(positions);
	const answers = {
		GetSystemDateAndTime() {
			const now = new Date();
			return `<SystemDateAndTime><UTCDateTime><Time><Hour>${now.getUTCHours()}</Hour><Minute>${now.getUTCMinutes()}</Minute><Second>${now.getUTCSeconds()}</Second></Time><Date><Year>${now.getUTCFullYear()}</Year><Month>${now.getUTCMonth() + 1}</Month><Day>${now.getUTCDate()}</Day></Date></UTCDateTime></SystemDateAndTime>`;
		},
		GetServices: () =>
			[["http://www.onvif.org/ver10/media/wsdl", "media"], ["http://www.onvif.org/ver20/ptz/wsdl", "ptz"]]
				.map(([space, path]) => `<Service><Namespace>${space}</Namespace><XAddr>${address()}/onvif/${path}</XAddr><Version><Major>2</Major><Minor>0</Minor></Version></Service>`)
				.join(""),
		GetVideoSources: () => '<VideoSources token="s1"><Resolution><Width>320</Width><Height>180</Height></Resolution></VideoSources>',
		GetProfiles: () => `<Profiles token="p1" fixed="true"><Name>HD</Name><VideoSourceConfiguration token="vs"><Name>vs</Name><SourceToken>s1</SourceToken></VideoSourceConfiguration><VideoEncoderConfiguration token="ve"><Name>ve</Name><Resolution><Width>320</Width><Height>180</Height></Resolution></VideoEncoderConfiguration><PTZConfiguration token="ptz"><Name>ptz</Name><NodeToken>no</NodeToken><DefaultContinuousPanTiltVelocitySpace>http://www.onvif.org/ver10/tptz/PanTiltSpaces/VelocityGenericSpace</DefaultContinuousPanTiltVelocitySpace></PTZConfiguration></Profiles>`,
		GetStreamUri: () => `<MediaUri><Uri>${escape(url)}</Uri></MediaUri>`,
		GetNodes: () => `<PTZNode token="no"><Name>no</Name><HomeSupported>${home}</HomeSupported></PTZNode>`,
		GetPresets: () =>
			positions && [...saved].map(([token, name]) => `<Preset token="${escape(token)}"><Name>${escape(name)}</Name></Preset>`).join(""),
		GotoPreset(body) {
			const token = field(body, "PresetToken");
			if (!saved.has(token)) return null;
			log.push(`ir ${token}`);
			return "";
		},
		GotoHomePosition() {
			log.push("ir início");
			return "";
		},
		SetPreset(body) {
			const [token, name] = [field(body, "PresetToken"), field(body, "PresetName")];
			log.push(`salvar ${token ?? "novo"} ${name}`);
			const place = token ?? `novo-${saved.size + 1}`;
			saved.set(place, name);
			return `<PresetToken>${escape(place)}</PresetToken>`;
		},
		GetCapabilities: () =>
			`<Capabilities><Media><XAddr>${address()}/onvif/ptz_service</XAddr></Media><PTZ><XAddr>${address()}/onvif/deviceio_service</XAddr></PTZ></Capabilities>`,
		ContinuousMove(body) {
			log.push("mover");
			turns.push({ move: true, at: Date.now(), body });
			return "";
		},
		Stop() {
			turns.push({ move: false, at: Date.now() });
			return "";
		},
	};
	if (cheap) {
		for (const name of ["GetSystemDateAndTime", "GetNodes", "GetPresets", "Stop"]) delete answers[name];
		const { GetProfiles } = answers;
		answers.GetProfiles = () => GetProfiles().replace(/<DefaultContinuous.*?<\/DefaultContinuous\w+>/, "");
		answers.GetServices = () => `<Service><Namespace>http://www.onvif.org/ver10/events/wsdl</Namespace><XAddr>${address()}/onvif/device_service</XAddr><Version><Major>0</Major><Minor>3</Minor></Version></Service>`;
	}
	const server = createServer(async (request, response) => {
		let body = "";
		for await (const part of request) body += part;
		const name = Object.keys(answers).find((action) => new RegExp(`<${action}[ />]`).test(body));
		if (cheap && !name) return request.socket.destroy();
		const answer = name ? answers[name](body) : null;
		const content =
			answer === null
				? "<s:Fault><s:Code><s:Value>s:Sender</s:Value></s:Code><s:Reason><s:Text>Not supported</s:Text></s:Reason></s:Fault>"
				: `<${name}Response>${answer}</${name}Response>`;
		response.writeHead(answer === null ? 500 : 200, { "Content-Type": "application/soap+xml" });
		response.end(`<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body>${content}</s:Body></s:Envelope>`);
	}).listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = () => `http://127.0.0.1:${server.address().port}`;
	return {
		xaddrs: `${address()}/onvif/device_service`,
		log,
		turns,
		saved,
		stop() {
			server.closeAllConnections();
			server.close();
		},
	};
}
module.exports = { startOnvif };
