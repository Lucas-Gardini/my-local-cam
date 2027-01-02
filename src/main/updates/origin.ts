import type { Origin } from "./provenance";

export const REPOSITORY = "Lucas-Gardini/my-local-cam";
/** Renaming the workflow file or the branch stops the installed versions from updating. */
export const ORIGIN: Origin = {
	workflow: `https://github.com/${REPOSITORY}/.github/workflows/release.yml@refs/heads/master`,
	repositoryId: 1311595794,
};
