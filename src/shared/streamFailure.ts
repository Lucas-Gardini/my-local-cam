export type FailureReason =
	| "authentication"
	| "timeout"
	| "unavailable"
	| "unsupported-codec"
	| "unknown";

/**
 * Cause of a go2rtc error message. The message itself may carry addresses, so only the cause
 * leaves this function. Numbers need word boundaries: the text has ports, such as 54014.
 */
export function classifyFailure(detail: string): FailureReason {
	// XMEye devices refuse the login with a code: wrong user or password, locked or blocked user.
	if (
		/wrong user\/pass|\b40[13]\b|unauthorized|forbidden|authentication|invalid password|"Ret"\s*:\s*(106|20[3-6])\b/i.test(
			detail,
		)
	)
		return "authentication";
	if (/codecs not matched/i.test(detail)) return "unsupported-codec";
	if (/timeout|timed out|deadline exceeded/i.test(detail)) return "timeout";
	if (
		/refused|unreachable|dial tcp|no such host|connectex|fetch failed|offline|read tcp|write tcp|\bEOF\b/i.test(
			detail,
		)
	)
		return "unavailable";
	return "unknown";
}
