import { bundleFromJSON, type SerializedBundle } from "@sigstore/bundle";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify";
import trustedRoot from "./trustedRoot.json";

export interface Origin {
	/** Workflow file and branch that must have built it. */
	workflow: string;
	/** Never reused by GitHub, unlike the name of a repository. */
	repositoryId: number;
}
export interface BuiltFile {
	name: string;
	sha256: string;
}

const ISSUER = "https://token.actions.githubusercontent.com";
/** Repository id, in the certificates given to GitHub Actions. */
const REPOSITORY_ID = [1, 3, 6, 1, 4, 1, 57264, 1, 15];

/**
 * Checks, with no network, the statement GitHub signs while a release is built: this exact file came
 * out of this workflow. `trustedRoot.json` holds the public keys of Sigstore. If they change, old
 * versions of the app refuse the update and keep the link to the page.
 */
export function verifyProvenance(attestation: unknown, file: BuiltFile, origin: Origin): void {
	const bundle = bundleFromJSON(attestation as SerializedBundle);
	const signer = new Verifier(toTrustMaterial(TrustedRoot.fromJSON(trustedRoot))).verify(toSignedEntity(bundle), {
		extensions: { issuer: ISSUER },
		oids: [{ oid: { id: REPOSITORY_ID }, value: Buffer.from(String(origin.repositoryId)) }],
	});
	// The library would take the name as a pattern, where a dot matches anything.
	if (!origin.workflow || signer.identity?.subjectAlternativeName !== origin.workflow) throw new Error("Outra origem.");
	if (bundle.content.$case !== "dsseEnvelope") throw new Error("Atestado sem declaração.");
	const { subject } = JSON.parse(bundle.content.dsseEnvelope.payload.toString("utf8")) as {
		subject?: { name?: string; digest?: { sha256?: string } }[];
	};
	if (!subject?.some(({ name, digest }) => name === file.name && digest?.sha256 === file.sha256))
		throw new Error("Outro arquivo.");
}
