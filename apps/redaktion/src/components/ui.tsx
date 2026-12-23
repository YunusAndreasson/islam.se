import { useRouter } from "@tanstack/react-router";
import { Fragment, type ReactNode, useCallback, useEffect, useState } from "react";
import type { Answer } from "../server/desk.ts";

/** Run a change, show what the desk says if it refuses, and load the page's data again. */
export function useAct() {
	const router = useRouter();
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState("");
	const run = useCallback(
		async <T extends object>(change: () => Promise<Answer<T>>): Promise<T | null> => {
			setBusy(true);
			setProblem("");
			try {
				const result = await change();
				if (result.error !== undefined) {
					setProblem(result.error);
					return null;
				}
				await router.invalidate();
				return result as T;
			} catch (error) {
				setProblem(error instanceof Error ? error.message : "The desk did not answer. Try again.");
				return null;
			} finally {
				setBusy(false);
			}
		},
		[router],
	);
	return { run, busy, problem };
}

export const Problem = ({ children }: { children: ReactNode }) =>
	children ? (
		<p className="problem" role="alert">
			{children}
		</p>
	) : null;

/** Keep the page current while the desk works. */
export function useLive() {
	const router = useRouter();
	useEffect(() => {
		const events = new EventSource("/api/events");
		let timer: ReturnType<typeof setTimeout> | undefined;
		const reload = () => {
			clearTimeout(timer);
			timer = setTimeout(() => router.invalidate(), 250);
		};
		events.onmessage = reload;
		// After sleep the line may have been down for hours.
		events.onopen = reload;
		return () => {
			clearTimeout(timer);
			events.close();
		};
	}, [router]);
}

export function Since({ at }: { at: string | null }) {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	if (!at || now === null) return null;
	const min = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
	return (
		<span className="since">
			{min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`}
		</span>
	);
}

export const day = (at: string | null) =>
	at
		? new Date(at).toLocaleDateString("en-GB", {
				day: "numeric",
				month: "long",
				timeZone: "Europe/Stockholm",
			})
		: "";
export const clock = (at: string | null) =>
	at
		? new Date(at).toLocaleTimeString("en-GB", {
				hour: "2-digit",
				minute: "2-digit",
				timeZone: "Europe/Stockholm",
			})
		: "";

/** Text with its web addresses as short links. Percent-encoded Arabic runs over a whole card. */
export const Linked = ({ text }: { text: string }) =>
	text.split(/(https?:\/\/[^\s»«]+)/).map((part, i) => {
		if (i % 2 === 0) return part;
		const url = part.replace(/[.,;:)]+$/, "");
		return (
			// biome-ignore lint/suspicious/noArrayIndexKey: the text never changes under us.
			<Fragment key={i}>
				<a href={url} target="_blank" rel="noreferrer">
					{URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url}
				</a>
				{part.slice(url.length)}
			</Fragment>
		);
	});

export const EssayLinks = ({ to }: { to: Array<{ slug: string; how: string }> }) => (
	<ul className="plain">
		{to.map((t) => (
			<li key={t.slug + t.how}>
				<a href={`https://islam.se/${t.slug}/`} target="_blank" rel="noreferrer">
					{t.slug}
				</a>
				: {t.how}
			</li>
		))}
	</ul>
);
