import {
	type KeyboardEvent,
	memo,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { type Anchor, find } from "../desk/anchor.ts";
import { COMMENT_KINDS, type CommentKind } from "../desk/contracts.ts";
import {
	addComment,
	answerQuestion,
	type EssayPage,
	fetchSource,
	finishReading,
	pickOpening,
	rewrite,
	sendComments,
	withdrawComment,
	writeAgain,
} from "../server/desk.ts";
import { Problem, useAct } from "./ui.tsx";

/**
 * The essay as a galley proof: set as the site sets it, with the owner's marks in the
 * margin beside the lines they are about.
 */

const KIND: Record<CommentKind, string> = {
	swedish: "Swedish",
	position: "Position",
	fact: "Fact",
	structure: "Structure",
	good: "Good",
};
const HINT: Record<CommentKind, string> = {
	swedish: "What is wrong with the Swedish?",
	position: "What do you not agree with, and why?",
	fact: "What should be checked?",
	structure: "What should move, go or be added?",
	good: "Why does it work? (may be left empty)",
};

type Comment = EssayPage["comments"][number];
type Question = EssayPage["questions"][number];
type Draft = { anchor: Anchor; kind: CommentKind | "rewrite"; range: Range | null };

/** The sheet's words with single spaces, and where each one stands on the page. */
interface Index {
	text: string;
	at: Array<{ node: Text; offset: number }>;
}
const BLOCK = "p,li,h1,h2,h3,h4,blockquote,pre,td,th,header";

function readSheet(root: Element): Index {
	const chars: string[] = [];
	const at: Index["at"] = [];
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	let block: Element | null = null;
	for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
		const parent = node.parentElement;
		if (!parent || parent.closest(".fn, pre, [data-skip]")) continue;
		const own = parent.closest(BLOCK);
		const space = (offset: number) => {
			if (chars.length === 0 || chars.at(-1) === " ") return;
			chars.push(" ");
			at.push({ node: node as Text, offset });
		};
		if (own !== block) space(0);
		block = own;
		for (let i = 0; i < node.data.length; i++) {
			const char = node.data[i] ?? "";
			if (/\s/.test(char)) space(i);
			else {
				chars.push(char);
				at.push({ node, offset: i });
			}
		}
	}
	return { text: chars.join(""), at };
}

function toRange(index: Index, anchor: Anchor): Range | null {
	const hit = find(index.text, anchor);
	const first = hit && index.at[hit.from];
	const last = hit && index.at[hit.to - 1];
	if (!(first && last)) return null;
	const range = document.createRange();
	range.setStart(first.node, first.offset);
	range.setEnd(last.node, last.offset + 1);
	return range;
}

function toAnchor(index: Index, range: Range): Anchor | null {
	let from = -1;
	let to = -1;
	for (let i = 0; i < index.at.length; i++) {
		const point = index.at[i];
		if (!point || range.comparePoint(point.node, point.offset) !== 0) continue;
		if (range.endContainer === point.node && range.endOffset === point.offset) continue;
		if (from === -1) from = i;
		to = i + 1;
	}
	if (from === -1) return null;
	const quote = index.text.slice(from, to).trim();
	if (quote.length < 2) return null;
	return {
		quote,
		prefix: index.text.slice(Math.max(0, from - 40), from),
		suffix: index.text.slice(to, to + 40),
	};
}

const Sheet = memo(function Sheet({ text }: { text: NonNullable<EssayPage["text"]> }) {
	return (
		<>
			<header>
				<h1>{text.title}</h1>
				<p className="lede">{text.description}</p>
			</header>
			{/* biome-ignore lint/security/noDangerouslySetInnerHtml: renderEssay escapes everything the model wrote, and only its own tags get here. */}
			<div className="prose" dangerouslySetInnerHTML={{ __html: text.html }} />
			{text.notes.length > 0 && (
				<ol className="notes">
					{text.notes.map((note, i) => (
						<li key={note.id} id={`note-${i + 1}`}>
							{/* biome-ignore lint/security/noDangerouslySetInnerHtml: as above. */}
							<p dangerouslySetInnerHTML={{ __html: note.html }} />
						</li>
					))}
				</ol>
			)}
		</>
	);
});

export function ReadingRoom({ essay, editable }: { essay: EssayPage; editable: boolean }) {
	const text = essay.text;
	const room = useRef<HTMLDivElement>(null);
	const sheet = useRef<HTMLElement>(null);
	const margin = useRef<HTMLElement>(null);
	const [selected, setSelected] = useState<{
		anchor: Anchor;
		range: Range;
		x: number;
		y: number;
	} | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [lost, setLost] = useState<number[]>([]);
	const comments = useMemo(
		() => essay.comments.filter((c) => c.kind !== "good" || c.versionId === text?.versionId),
		[essay.comments, text?.versionId],
	);

	/** Paint the marks and put each note beside its passage, pushed down when two would meet. */
	const place = useCallback(() => {
		if (!(sheet.current && margin.current && room.current)) return;
		const index = readSheet(sheet.current);
		const top = margin.current.getBoundingClientRect().top;
		const painted = new Map<string, Range[]>();
		const missing: number[] = [];
		const wanted: Array<{ el: HTMLElement; y: number }> = [];
		for (const c of comments) {
			const range = c.quote ? toRange(index, c) : null;
			if (c.quote && !range) missing.push(c.id);
			if (range) painted.set(c.kind, [...(painted.get(c.kind) ?? []), range]);
			const el = margin.current.querySelector<HTMLElement>(`[data-comment="${c.id}"]`);
			if (el) wanted.push({ el, y: range ? range.getBoundingClientRect().top - top : 0 });
		}
		for (const q of editable ? essay.questions : []) {
			const range = q.quote ? toRange(index, { ...q, prefix: "", suffix: "" }) : null;
			if (range) painted.set("asked", [...(painted.get("asked") ?? []), range]);
			const el = margin.current.querySelector<HTMLElement>(`[data-question="${q.id}"]`);
			if (el) wanted.push({ el, y: range ? range.getBoundingClientRect().top - top : 0 });
		}
		const composer = margin.current.querySelector<HTMLElement>("[data-composer]");
		if (composer && draft) {
			const range = draft.range ?? toRange(index, draft.anchor);
			wanted.push({ el: composer, y: range ? range.getBoundingClientRect().top - top : 0 });
			if (range) painted.set("draft", [range]);
		}
		if ("highlights" in CSS) {
			for (const kind of [...COMMENT_KINDS, "draft", "asked"]) {
				const ranges = painted.get(kind);
				if (ranges) CSS.highlights.set(`mark-${kind}`, new Highlight(...ranges));
				else CSS.highlights.delete(`mark-${kind}`);
			}
		}
		const beside = getComputedStyle(margin.current).position === "relative";
		let free = 0;
		for (const { el, y } of wanted.sort((a, b) => a.y - b.y)) {
			const at = Math.max(y, free);
			el.style.top = beside ? `${at}px` : "";
			free = at + el.offsetHeight + 12;
		}
		margin.current.style.minHeight = beside ? `${free}px` : "";
		setLost((old) => (old.join() === missing.join() ? old : missing));
	}, [comments, draft, editable, essay.questions]);

	useLayoutEffect(place);
	useEffect(() => {
		window.addEventListener("resize", place);
		document.fonts.ready.then(place);
		return () => {
			window.removeEventListener("resize", place);
			if ("highlights" in CSS)
				for (const kind of [...COMMENT_KINDS, "draft", "asked"])
					CSS.highlights.delete(`mark-${kind}`);
		};
	}, [place]);

	useEffect(() => {
		if (!editable) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const look = () => {
			clearTimeout(timer);
			timer = setTimeout(() => {
				const selection = document.getSelection();
				const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
				if (
					!(
						range &&
						!range.collapsed &&
						sheet.current?.contains(range.commonAncestorContainer) &&
						room.current
					)
				) {
					setSelected(null);
					return;
				}
				const anchor = toAnchor(readSheet(sheet.current), range);
				const box = range.getBoundingClientRect();
				const origin = room.current.getBoundingClientRect();
				setSelected(
					anchor && {
						anchor,
						range: range.cloneRange(),
						x: box.left + box.width / 2 - origin.left,
						y: box.top - origin.top,
					},
				);
			}, 120);
		};
		document.addEventListener("selectionchange", look);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("selectionchange", look);
		};
	}, [editable]);

	const begin = useCallback(
		(kind: Draft["kind"]) => {
			if (!selected) return;
			setDraft({ anchor: selected.anchor, kind, range: selected.range });
			setSelected(null);
			document.getSelection()?.removeAllRanges();
		},
		[selected],
	);
	useEffect(() => {
		if (!selected) return;
		const key = (event: globalThis.KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			const kind = COMMENT_KINDS[Number(event.key) - 1];
			if (kind) begin(kind);
			else if (event.key === "6") begin("rewrite");
			else return;
			event.preventDefault();
		};
		document.addEventListener("keydown", key);
		return () => document.removeEventListener("keydown", key);
	}, [selected, begin]);

	if (!text) return null;
	return (
		<div className="room" ref={room}>
			<article className="sheet" lang="sv" ref={sheet}>
				<Sheet text={text} />
				{editable && <Finish essay={essay} versionId={text.versionId} />}
			</article>
			<aside className="margin" ref={margin} aria-label="Your comments">
				{editable &&
					essay.questions.map((q) => (
						<Asked key={q.id} question={q} essayId={essay.id} versionId={text.versionId} />
					))}
				{comments.map((c) => (
					<Mark key={c.id} comment={c} lost={lost.includes(c.id)} editable={editable} />
				))}
				{draft && (
					<Composer
						key={`${draft.kind}-${draft.anchor.quote}`}
						essayId={essay.id}
						versionId={text.versionId}
						draft={draft}
						close={() => setDraft(null)}
					/>
				)}
			</aside>
			{selected && (
				<div
					className="pencils"
					style={{ left: selected.x, top: selected.y }}
					role="toolbar"
					aria-label="Comment on this"
				>
					{COMMENT_KINDS.map((kind, i) => (
						<button
							key={kind}
							type="button"
							className={`kind-${kind}`}
							title={`Key ${i + 1}`}
							// Taking the focus would clear the selection before the click arrives.
							onPointerDown={(e) => e.preventDefault()}
							onClick={() => begin(kind)}
						>
							{KIND[kind]}
						</button>
					))}
					<button
						type="button"
						title="Key 6"
						onPointerDown={(e) => e.preventDefault()}
						onClick={() => begin("rewrite")}
					>
						Rewrite
					</button>
				</div>
			)}
		</div>
	);
}

function Mark({ comment, lost, editable }: { comment: Comment; lost: boolean; editable: boolean }) {
	const { run, busy, problem } = useAct();
	return (
		<div className={`mark kind-${comment.kind}`} data-comment={comment.id}>
			<p className="mark-kind">{KIND[comment.kind]}</p>
			{comment.comment && <p className="lines">{comment.comment}</p>}
			{!comment.quote && <p className="quiet">About the whole text</p>}
			{lost && <p className="quiet">The passage has changed since: {comment.quote}</p>}
			{editable && comment.status !== "answered" && (
				<button
					type="button"
					className="bare"
					disabled={busy}
					onClick={() => run(() => withdrawComment({ data: { id: comment.id } }))}
				>
					Take back
				</button>
			)}
			<Problem>{problem}</Problem>
		</div>
	);
}

/** Something only the owner can decide, beside the sentence it is about. */
function Asked(props: { question: Question; essayId: number; versionId: number }) {
	const { question, essayId, versionId } = props;
	const { run, busy, problem } = useAct();
	const [answer, setAnswer] = useState("");
	const send = (words: string) =>
		run(() =>
			answerQuestion({ data: { essayId, versionId, questionId: question.id, answer: words } }),
		);
	return (
		<form
			className="mark asked"
			data-question={question.id}
			onSubmit={(e) => {
				e.preventDefault();
				send(answer);
			}}
		>
			<p className="mark-kind">A question for you</p>
			<p>{question.question}</p>
			<p className="quiet">Suggestion: {question.suggestion}</p>
			<textarea
				aria-label="Your answer"
				rows={2}
				value={answer}
				onChange={(e) => setAnswer(e.target.value)}
			/>
			<p className="actions">
				{answer.trim() ? (
					<button type="submit" disabled={busy}>
						Answer
					</button>
				) : (
					<button type="button" disabled={busy} onClick={() => send("Do as you suggest.")}>
						Do as you suggest
					</button>
				)}
				<button type="button" className="bare" disabled={busy} onClick={() => send("")}>
					Leave the text as it is
				</button>
			</p>
			<Problem>{problem}</Problem>
		</form>
	);
}

function Composer(props: { essayId: number; versionId: number; draft: Draft; close: () => void }) {
	const { essayId, versionId, draft, close } = props;
	const { run, busy, problem } = useAct();
	const [kind, setKind] = useState(draft.kind);
	const [comment, setComment] = useState("");
	const [markdown, setMarkdown] = useState<string | null>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	const { quote, prefix, suffix } = draft.anchor;

	useEffect(() => {
		field.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		if (kind !== "rewrite" || markdown !== null) return;
		fetchSource({ data: { essayId, quote, prefix, suffix } }).then((r) => {
			if (r.error === undefined) setMarkdown(r.markdown);
			else setMarkdown("");
		});
	}, [kind, markdown, essayId, quote, prefix, suffix]);

	const save = async () => {
		const passage = { essayId, versionId, quote, prefix, suffix, comment };
		const saved =
			kind === "rewrite"
				? await run(() => rewrite({ data: { ...passage, replacement: markdown ?? "" } }))
				: await run(() => addComment({ data: { ...passage, kind } }));
		if (saved) close();
	};
	const keys = (event: KeyboardEvent) => {
		if (event.key === "Escape") close();
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
	};
	return (
		<form
			className={`mark composer kind-${kind}`}
			data-composer
			onKeyDown={keys}
			onSubmit={(e) => {
				e.preventDefault();
				save();
			}}
		>
			<select
				aria-label="Kind of comment"
				value={kind}
				onChange={(e) => setKind(e.target.value as Draft["kind"])}
			>
				{COMMENT_KINDS.map((k) => (
					<option key={k} value={k}>
						{KIND[k]}
					</option>
				))}
				{quote && <option value="rewrite">Rewrite it yourself</option>}
			</select>
			{kind === "rewrite" && (
				<textarea
					lang="sv"
					aria-label="The paragraph"
					className="source"
					rows={9}
					value={markdown ?? "Loading the paragraph"}
					disabled={markdown === null}
					onChange={(e) => setMarkdown(e.target.value)}
				/>
			)}
			<textarea
				ref={field}
				aria-label="Comment"
				rows={kind === "rewrite" ? 2 : 4}
				placeholder={kind === "rewrite" ? "Why (may be left empty)" : HINT[kind]}
				value={comment}
				onChange={(e) => setComment(e.target.value)}
			/>
			<p className="actions">
				<button type="submit" className="do" disabled={busy || (kind === "rewrite" && !markdown)}>
					{kind === "rewrite" ? "Use my version" : "Save comment"}
				</button>
				<button type="button" className="bare" onClick={close}>
					Cancel
				</button>
			</p>
			<Problem>{problem}</Problem>
		</form>
	);
}

/** Ends the sheet: what can be done once the text has been read. */
function Finish({ essay, versionId }: { essay: EssayPage; versionId: number }) {
	const { run, busy, problem } = useAct();
	const seconds = useReadingTime();
	const [general, setGeneral] = useState("");
	const open = essay.comments.filter((c) => c.status === "open").length;
	const data = { essayId: essay.id };
	return (
		<footer className="finish" lang="en" data-skip>
			<textarea
				aria-label="Comment on the whole text"
				rows={3}
				placeholder="Something about the whole text: order, tone, what is missing"
				value={general}
				onChange={(e) => setGeneral(e.target.value)}
			/>
			{general.trim() && (
				<button
					type="button"
					disabled={busy}
					onClick={async () => {
						const saved = await run(() =>
							addComment({
								data: {
									...data,
									versionId,
									kind: "structure",
									comment: general,
									quote: "",
									prefix: "",
									suffix: "",
								},
							}),
						);
						if (saved) setGeneral("");
					}}
				>
					Save comment
				</button>
			)}
			<p className="actions">
				{open > 0 ? (
					<>
						<button
							type="button"
							className="do"
							disabled={busy}
							onClick={() => run(() => sendComments({ data }))}
						>
							Send {open} {open === 1 ? "comment" : "comments"}
						</button>
						{essay.state !== "published" && (
							<button type="button" disabled={busy} onClick={() => run(() => writeAgain({ data }))}>
								Write the essay again
							</button>
						)}
					</>
				) : (
					essay.state === "reading" && (
						<button
							type="button"
							className="do"
							disabled={busy}
							onClick={() =>
								run(() => finishReading({ data: { ...data, versionId, seconds: seconds() } }))
							}
						>
							I have read it and it is good
						</button>
					)
				)}
			</p>
			{open > 0 && essay.state !== "published" && (
				<p className="quiet">
					Sending changes the passages you marked, in a few minutes. Writing again starts the whole
					text over from your comments and takes about an hour.
				</p>
			)}
			<Problem>{problem}</Problem>
		</footer>
	);
}

/** Seconds with the page in front of the reader. */
function useReadingTime(): () => number {
	const spent = useRef(0);
	useEffect(() => {
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") spent.current += 1;
		}, 1000);
		return () => clearInterval(timer);
	}, []);
	return () => spent.current;
}

/** Two ways into the same essay, before it is read. Who wrote which is told on no page. */
export function Openings({ essay }: { essay: EssayPage }) {
	const { run, busy, problem } = useAct();
	const [reason, setReason] = useState("");
	const versionId = essay.text?.versionId ?? 0;
	const pick = (which: "first" | "second" | "neither") =>
		run(() => pickOpening({ data: { essayId: essay.id, versionId, pick: which, reason } }));
	return (
		<section className="openings">
			<h2>Which one would you read on from?</h2>
			<label>
				Why, if you like. Write it before you choose.
				<input value={reason} onChange={(e) => setReason(e.target.value)} />
			</label>
			<div className="two">
				{(["first", "second"] as const).map((which, i) => (
					<div key={which}>
						<article
							className="sheet prose"
							lang="sv"
							// biome-ignore lint/security/noDangerouslySetInnerHtml: rendered on the server with raw HTML escaped
							dangerouslySetInnerHTML={{ __html: essay.openings?.[i] ?? "" }}
						/>
						<button type="button" className="do" disabled={busy} onClick={() => pick(which)}>
							This one
						</button>
					</div>
				))}
			</div>
			<button type="button" className="bare" disabled={busy} onClick={() => pick("neither")}>
				It makes no difference
			</button>
			<Problem>{problem}</Problem>
		</section>
	);
}
