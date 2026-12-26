/**
 * Read a usage limit out of a CLI error, and when it ends.
 *
 * The pipeline returns the CLI's own words. Claude Code says »You've hit your session limit
 * · resets 3:45pm (Europe/Stockholm)« or, for the weekly one, »… · resets Dec 28 at 9am«;
 * older versions said »usage limit reached|1766530800«. Codex says »try again in 2 hours 5
 * minutes«, which codex-runner shortens to »rate or usage limit reached«.
 */

const LIMIT = /hit your .{0,30}limit|usage limit|session limit|weekly limit|rate or usage limit/i;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** When no time is given: ask again in half an hour. */
const FALLBACK_MS = 30 * 60_000;
/** The clock in the message has no seconds, and a limit lifted late fails the job again. */
const MARGIN_MS = 3 * 60_000;

export function isUsageLimit(error: string | undefined): boolean {
	return !!error && LIMIT.test(error);
}

/** The network or the service was away. Nothing is wrong with the job, so it tries again. */
const AWAY =
	/EAI_AGAIN|ENOTFOUND|ECONNRE(?:SET|FUSED)|ETIMEDOUT|EPIPE|can't reach the api|connection error|network error|fetch failed|socket hang up|stream disconnected|overloaded|API Error: 5\d\d|\b(?:502|503|504|529)\b.{0,40}(?:error|unavailable|gateway|timeout)/i;
export const isAway = (error: string): boolean => AWAY.test(error);

/** Three minutes, then six, twelve … When about three hours have been tried, null. */
export function tryAgainAt(tries: number, now = Date.now()): number | null {
	return tries >= 6 ? null : now + 3 * 2 ** tries * 60_000;
}

/** Minutes the zone is ahead of UTC at a given instant. */
function zoneOffset(zone: string, at: number): number {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
		})
			.formatToParts(at)
			.map((p) => [p.type, Number(p.value)]),
	);
	const local = Date.UTC(
		parts.year ?? 0,
		(parts.month ?? 1) - 1,
		parts.day ?? 1,
		parts.hour ?? 0,
		parts.minute ?? 0,
	);
	return Math.round((local - Math.floor(at / 60_000) * 60_000) / 60_000);
}

export function limitResetsAt(error: string, now = Date.now()): number {
	const epoch = /limit reached\|(\d{10})/.exec(error)?.[1];
	if (epoch) return Number(epoch) * 1000 + MARGIN_MS;

	const wait =
		/try again in\s+(?:(\d+)\s*days?)?\s*(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?/i.exec(
			error,
		);
	if (wait && (wait[1] || wait[2] || wait[3])) {
		const minutes = Number(wait[1] ?? 0) * 1440 + Number(wait[2] ?? 0) * 60 + Number(wait[3] ?? 0);
		return now + minutes * 60_000 + MARGIN_MS;
	}

	const clock =
		/resets\s+(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2})(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*\(([A-Za-z_]+\/[A-Za-z_]+|UTC)\))?/i.exec(
			error,
		);
	if (!clock) return now + FALLBACK_MS;
	const zone = clock[6] ?? "UTC";
	let offset: number;
	try {
		offset = zoneOffset(zone, now);
	} catch {
		return now + FALLBACK_MS;
	}
	const local = new Date(now + offset * 60_000);
	const hour = (Number(clock[3]) % 12) + (clock[5]?.toLowerCase() === "pm" ? 12 : 0);
	const month = clock[1] ? MONTHS.indexOf(clock[1].toLowerCase()) : local.getUTCMonth();
	const day = clock[2] ? Number(clock[2]) : local.getUTCDate();
	if (month === -1) return now + FALLBACK_MS;
	let at =
		Date.UTC(local.getUTCFullYear(), month, day, hour, Number(clock[4] ?? 0)) - offset * 60_000;
	if (at <= now) {
		// A bare time that has passed means tomorrow; a date that has passed means next year.
		at = clock[1]
			? Date.UTC(local.getUTCFullYear() + 1, month, day, hour, Number(clock[4] ?? 0)) -
				offset * 60_000
			: at + 86_400_000;
	}
	return at + MARGIN_MS;
}

/**
 * An essay takes about two hours and the site is rebuilt at 01:30, which needs most of the
 * machine. So nothing long starts between eleven and two at night, Swedish time.
 */
export function nightBuildNear(now: number): boolean {
	const hour = Number(
		new Intl.DateTimeFormat("en-GB", {
			hour: "2-digit",
			hourCycle: "h23",
			timeZone: "Europe/Stockholm",
		}).format(now),
	);
	return hour >= 23 || hour < 2;
}
