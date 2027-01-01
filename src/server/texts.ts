import type { FailureReason } from "@shared/streamFailure";

export const FAILURES: Record<FailureReason, string> = {
	authentication: "the camera rejected the password",
	timeout: "the camera stopped responding",
	unavailable: "camera unavailable",
	"unsupported-codec": "unsupported video format",
	unknown: "unknown failure",
};
