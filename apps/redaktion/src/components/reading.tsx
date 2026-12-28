import { cn } from "cn";
import { ChevronDown, Pencil, RotateCcw, Send, Undo2 } from "lucide-react";
import {
	type KeyboardEvent,
	memo,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { type Anchor, find } from "../desk/anchor.ts";
import { COMMENT_KINDS, type CommentKind } from "../desk/contracts.ts";
import { inWords } from "../desk/trouble.ts";
import {
	type Answer,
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
import { isElsewhere, kept, useAct, useDraft } from "./act.ts";
import { Choice, Dot, Hint, KIND, Write } from "./parts.tsx";
import { CheckState, Replies, Settled } from "./stages.tsx";
import { Button } from "./ui/button.tsx";
import { ButtonGroup } from "./ui/button-group.tsx";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { FieldError } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { Kbd } from "./ui/kbd.tsx";

/**
 * The essay as a galley proof: set as the site sets it, with the owner's marks in the
 * margin beside the lines they are about.
 */

const HINT: Record<CommentKind, string> = {
	swedish: "What is wrong with the Swedish?",
	position: "What do you not agree with, and why?",
	fact: "What should be checked?",
	structure: "What should move, go or be added?",
	good: "Why does it work? (may be left empty)",
};
const PENCILS = COMMENT_KINDS.map((value) => ({
	value,
	label: (
		<>
			<Dot kind={value} />
			{KIND[value]}
		</>
	),
}));
const OWN = {
	value: "rewrite" as const,
	label: (
		<>
			<Dot kind="rewrite" />
			Rewrite it yourself
		</>
	),
};

type Comment = EssayPage["comments"][number];
type Question = EssayPage["questions"][number];
/** A comment being written: where it stands, and what is in the box so far. */
interface Draft {
	anchor: Anchor;
	kind: CommentKind | "rewrite";
	range: Range | null;
	comment: string;
	markdown: string | null;
	/** The comment this one takes the place of, and what it said. */
	replaces?: number;
	was?: string;
}
/** What the rest of the page may ask of the box that is open. */
interface Writing {
	/** Something in it would be lost. */
	begun: boolean;
	own: boolean;
	save: () => Promise<boolean>;
}
const noteOf = (essayId: number) => `note-${essayId}`;
const keptNote = (essayId: number) => kept.read(noteOf(essayId)) as Omit<Draft, "range"> | null;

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
				<p>{text.description}</p>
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

/** Light up the passage a note is about while the pointer is on the note. */
function point(range: Range | null): void {
	if (!("highlights" in CSS)) return;
	if (range) CSS.highlights.set("mark-near", new Highlight(range));
	else CSS.highlights.delete("mark-near");
}

interface RoomProps {
	essay: EssayPage;
	editable: boolean;
	aside?: ReactNode;
}
export function ReadingRoom({ essay, editable, aside }: RoomProps) {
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
	const [opened, setOpened] = useState(0);
	const writing = useRef<Writing | null>(null);
	const [lost, setLost] = useState<number[]>([]);
	const comments = useMemo(
		() =>
			essay.comments.filter(
				(c) => c.id !== draft?.replaces && (c.kind !== "good" || c.versionId === text?.versionId),
			),
		[essay.comments, text?.versionId, draft?.replaces],
	);
	const open = useCallback((next: Omit<Draft, "range"> & { range?: Range | null }) => {
		setDraft({ range: null, ...next });
		setOpened((n) => n + 1);
	}, []);
	// A comment that was being written when the page was left is open again.
	useEffect(() => {
		const note = editable ? keptNote(essay.id) : null;
		if (note) open(note);
	}, [editable, essay.id, open]);
	/** Make room for another comment. One that is begun is saved first, never thrown away. */
	const settle = useCallback(async (): Promise<boolean> => {
		const now = writing.current;
		if (!now?.begun) return true;
		if (now.own) {
			toast("Finish the paragraph you are rewriting first, or cancel it.");
			return false;
		}
		if (await now.save()) return true;
		toast.error("The comment you were writing could not be saved. It is still open.");
		return false;
	}, []);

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
			free = at + el.offsetHeight + 8;
		}
		margin.current.dataset.placed = "";
		margin.current.style.minHeight = beside ? `${free}px` : "";
		setLost((old) => (old.join() === missing.join() ? old : missing));
	}, [comments, draft, editable, essay.questions]);

	useLayoutEffect(place);
	// A box grows while it is written in, and the notes under it make way.
	useEffect(() => {
		const sizes = new ResizeObserver(() => place());
		for (const note of margin.current?.children ?? []) sizes.observe(note);
		return () => sizes.disconnect();
	}, [place]);
	useEffect(() => {
		window.addEventListener("resize", place);
		document.fonts.ready.then(place);
		return () => {
			window.removeEventListener("resize", place);
			if ("highlights" in CSS)
				for (const kind of [...COMMENT_KINDS, "draft", "asked"])
					CSS.highlights.delete(`mark-${kind}`);
			point(null);
		};
	}, [place]);

	const near = useCallback(
		(c: Comment | null) =>
			point(c?.quote && sheet.current ? toRange(readSheet(sheet.current), c) : null),
		[],
	);

	/** Bring the passage a note is about into view, and light it up for a moment. */
	const show = useCallback((c: Comment) => {
		const range = c.quote && sheet.current ? toRange(readSheet(sheet.current), c) : null;
		if (!range) return;
		const { top } = range.getBoundingClientRect();
		const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
		scrollTo({ top: scrollY + top - innerHeight / 3, behavior: still ? "instant" : "smooth" });
		point(range);
		setTimeout(() => point(null), 2500);
	}, []);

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

	const unmark = useCallback(() => {
		setSelected(null);
		document.getSelection()?.removeAllRanges();
	}, []);
	const begin = useCallback(
		async (kind: Draft["kind"]) => {
			if (!(selected && (await settle()))) return;
			const { anchor, range } = selected;
			open({ anchor, range, kind, comment: "", markdown: null });
			unmark();
		},
		[selected, settle, open, unmark],
	);
	const change = useCallback(
		async ({ id, kind, comment, quote, prefix, suffix }: Comment) => {
			if (!(await settle())) return;
			open({
				anchor: { quote, prefix, suffix },
				kind,
				comment,
				was: comment,
				markdown: null,
				replaces: id,
			});
		},
		[settle, open],
	);
	useEffect(() => {
		if (!selected) return;
		const key = (event: globalThis.KeyboardEvent) => {
			if (isElsewhere(event)) return;
			const kind = COMMENT_KINDS[Number(event.key) - 1];
			if (kind) void begin(kind);
			else if (event.key === "6") void begin("rewrite");
			else if (event.key === "Escape") unmark();
			else return;
			event.preventDefault();
		};
		document.addEventListener("keydown", key);
		return () => document.removeEventListener("keydown", key);
	}, [selected, begin, unmark]);

	if (!text) return null;
	const unsent = essay.comments.filter((c) => c.status === "open").length;
	return (
		<div className="mx-auto max-w-[67.5rem]">
			<div className="mb-4 flex flex-wrap items-center gap-2">
				<span className="me-auto text-muted-foreground">
					{text.minutes} min, version {text.n}
				</span>
				{essay.state === "reading" && <Replies essay={essay} />}
				{essay.state === "reading" && <Settled essay={essay} />}
				<CheckState essay={essay} />
				{aside}
			</div>
			<div
				className="relative grid gap-6 lg:grid-cols-[minmax(0,46rem)_minmax(15rem,20rem)]"
				ref={room}
			>
				<article
					className="sheet rounded-lg px-[clamp(1.25rem,6vw,5rem)] py-[clamp(1.5rem,5vw,4rem)] shadow-xs ring-1 ring-paper-line max-sm:-mx-4 max-sm:rounded-none"
					lang="sv"
					ref={sheet}
				>
					<Sheet text={text} />
					{editable && <Finish essay={essay} versionId={text.versionId} writing={writing} />}
				</article>
				<aside
					className="grid content-start gap-2 lg:relative lg:data-placed:block"
					ref={margin}
					aria-label="Your comments"
				>
					{editable &&
						essay.questions.map((q) => (
							<Asked key={q.id} question={q} essayId={essay.id} versionId={text.versionId} />
						))}
					{comments.map((c) => (
						<Mark
							key={c.id}
							comment={c}
							lost={lost.includes(c.id)}
							versionId={text.versionId}
							editable={editable}
							near={near}
							show={show}
							change={change}
						/>
					))}
					{draft && (
						<Composer
							key={opened}
							essayId={essay.id}
							versionId={text.versionId}
							draft={draft}
							writing={writing}
							close={() => setDraft(null)}
							reopen={open}
						/>
					)}
				</aside>
				{selected && (
					<div
						className="absolute z-30 flex -translate-x-1/2 -translate-y-[calc(100%+0.5rem)] gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg pointer-coarse:fixed pointer-coarse:inset-x-0! pointer-coarse:top-auto! pointer-coarse:bottom-0 pointer-coarse:grid pointer-coarse:translate-none pointer-coarse:grid-cols-3 pointer-coarse:rounded-none pointer-coarse:border-x-0 pointer-coarse:pb-[max(0.25rem,env(safe-area-inset-bottom))]"
						style={{ left: `clamp(13.5rem, ${selected.x}px, 100% - 13.5rem)`, top: selected.y }}
						role="toolbar"
						aria-label="Comment on this"
					>
						{[...COMMENT_KINDS, "rewrite" as const].map((kind, i) => (
							<Button
								key={kind}
								variant="ghost"
								size="sm"
								className="pointer-coarse:h-11"
								// Taking the focus would clear the selection before the click arrives.
								onPointerDown={(e) => e.preventDefault()}
								onClick={() => begin(kind)}
							>
								<Dot kind={kind} />
								{kind === "rewrite" ? "Rewrite" : KIND[kind]}
								<Kbd className="pointer-coarse:hidden">{i + 1}</Kbd>
							</Button>
						))}
					</div>
				)}
			</div>
			{editable && unsent > 0 && !draft && (
				<SendBar essay={essay} versionId={text.versionId} open={unsent} />
			)}
		</div>
	);
}

/** What the comments lead to, in reach from anywhere in the text. */
function SendBar(props: { essay: EssayPage; versionId: number; open: number }) {
	const { essay, versionId, open } = props;
	const { run, busy, problem } = useAct();
	const data = { essayId: essay.id };
	/** What stands in the box for the whole text goes along, saved or not. */
	const withTheRest = (go: () => Promise<Answer>) => () =>
		run(async () => {
			const words = kept.read(wholeOf(essay.id));
			if (typeof words === "string" && words.trim()) {
				const saved = await addComment({
					data: { ...data, ...WHOLE, versionId, comment: words },
				});
				if (saved.error !== undefined) return saved;
				kept.write(wholeOf(essay.id), null);
			}
			return go();
		});
	const send = withTheRest(() => sendComments({ data }));
	return (
		<div className="pointer-events-none sticky bottom-4 z-10 mt-4 flex lg:max-w-[46rem] lg:justify-center">
			<div className="pointer-events-auto ms-auto rounded-xl border bg-popover p-2 shadow-lg lg:ms-0">
				<ButtonGroup>
					<Button disabled={busy} onClick={send}>
						<Send /> Send {open} {open === 1 ? "comment" : "comments"}
					</Button>
					{essay.state !== "published" && (
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button
										size="icon"
										disabled={busy}
										aria-label="Another way to use the comments"
										className="border-l-primary-foreground/25!"
									/>
								}
							>
								<ChevronDown />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="end" side="top" className="w-80">
								<DropdownMenuItem className="items-start gap-2.5 p-2" onClick={send}>
									<Send className="mt-0.5" />
									<span className="grid gap-0.5">
										<span className="font-medium">Send them</span>
										<span className="text-muted-foreground">
											Changes the passages you marked, in a few minutes.
										</span>
									</span>
								</DropdownMenuItem>
								<DropdownMenuItem
									className="items-start gap-2.5 p-2"
									onClick={withTheRest(() => writeAgain({ data }))}
								>
									<RotateCcw className="mt-0.5" />
									<span className="grid gap-0.5">
										<span className="font-medium">Write the essay again</span>
										<span className="text-muted-foreground">
											Starts the whole text over from your comments, in about an hour.
										</span>
									</span>
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					)}
				</ButtonGroup>
				<FieldError className="px-1 pt-2">{problem}</FieldError>
			</div>
		</div>
	);
}

/** A note in the margin stands beside its line; on a phone the notes follow the text. */
const NOTE =
	"grid gap-1.5 rounded-lg border bg-background p-3 leading-normal shadow-xs [overflow-wrap:anywhere] lg:in-data-placed:absolute lg:inset-x-0";

function Mark(props: {
	comment: Comment;
	lost: boolean;
	versionId: number;
	editable: boolean;
	near: (comment: Comment | null) => void;
	show: (comment: Comment) => void;
	change: (comment: Comment) => void;
}) {
	const { comment, lost, versionId, editable, near, show, change } = props;
	const { run, undo, busy, problem } = useAct();
	const takeBack = () => {
		const { id, essayId, kind, quote, prefix, suffix, comment: words } = comment;
		const again = { essayId: essayId ?? 0, versionId, kind, quote, prefix, suffix, comment: words };
		return run(
			() => withdrawComment({ data: { id } }),
			["Comment taken back", undo(() => addComment({ data: again }))],
		);
	};
	const there = comment.quote && !lost;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the pointer only lights up the passage, which the underline already shows.
		<div
			className={cn(NOTE, "group hover:border-input")}
			data-kind={comment.kind}
			data-comment={comment.id}
			onMouseEnter={() => near(comment)}
			onMouseLeave={() => near(null)}
		>
			<div className="flex h-5 items-center gap-2 font-medium text-pencil">
				<Dot kind={comment.kind} />
				{KIND[comment.kind]}
				{editable && comment.status !== "answered" && (
					<span className="-me-1 ms-auto flex text-muted-foreground opacity-0 focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
						{!lost && (
							<Hint label="Change">
								<Button
									variant="ghost"
									size="icon-xs"
									aria-label="Change"
									disabled={busy}
									onClick={() => change(comment)}
								>
									<Pencil />
								</Button>
							</Hint>
						)}
						<Hint label="Take back">
							<Button
								variant="ghost"
								size="icon-xs"
								aria-label="Take back"
								disabled={busy}
								onClick={takeBack}
							>
								<Undo2 />
							</Button>
						</Hint>
					</span>
				)}
			</div>
			{there && (
				<button
					type="button"
					lang="sv"
					title="Show it in the text"
					className="line-clamp-2 rounded-sm text-start font-read text-muted-foreground hover:text-foreground lg:sr-only lg:focus-visible:not-sr-only pointer-coarse:min-h-6"
					onClick={() => show(comment)}
				>
					»{comment.quote}«
				</button>
			)}
			{comment.comment && <p className="whitespace-pre-line">{comment.comment}</p>}
			{!comment.quote && <p className="text-muted-foreground">About the whole text</p>}
			{lost && (
				<p className="text-muted-foreground">The passage has changed since: {comment.quote}</p>
			)}
			<FieldError>{problem}</FieldError>
		</div>
	);
}

/** Something only the owner can decide, beside the sentence it is about. */
function Asked(props: { question: Question; essayId: number; versionId: number }) {
	const { question, essayId, versionId } = props;
	const { run, busy, problem } = useAct();
	const [answer, setAnswer, forget] = useDraft(`answer-${essayId}-${question.id}`, "");
	const send = async (words: string) => {
		const data = { essayId, versionId, questionId: question.id, answer: words };
		if (await run(() => answerQuestion({ data }))) forget();
	};
	const own = answer.trim();
	return (
		<div className={NOTE} data-kind="asked" data-question={question.id}>
			<p className="flex h-5 items-center gap-2 font-medium text-waits-text">
				<Dot kind="asked" /> A question for you
			</p>
			<p>{question.question}</p>
			<p className="text-muted-foreground">Suggestion: {question.suggestion}</p>
			<Write
				label="Your answer"
				placeholder="Your answer"
				rows={1}
				className="min-h-9"
				value={answer}
				onChange={setAnswer}
				onSubmit={() => own && send(answer)}
			>
				<Button size="sm" variant="ghost" disabled={busy} onClick={() => send("")}>
					Leave the text
				</Button>
				<Button size="sm" disabled={busy} onClick={() => send(own ? answer : "Do as you suggest.")}>
					{own ? "Answer" : "Do as you suggest"}
				</Button>
			</Write>
			<FieldError>{problem}</FieldError>
		</div>
	);
}

function Composer(props: {
	essayId: number;
	versionId: number;
	draft: Draft;
	writing: RefObject<Writing | null>;
	close: () => void;
	reopen: (draft: Omit<Draft, "range">) => void;
}) {
	const { essayId, versionId, draft, writing, close, reopen } = props;
	const { anchor, replaces, was = "" } = draft;
	const { run, busy, problem } = useAct();
	const [kind, setKind] = useState(draft.kind);
	const [comment, setComment] = useState(draft.comment);
	const [markdown, setMarkdown] = useState(draft.markdown);
	const [source, setSource] = useState<string | null>(null);
	const [missing, setMissing] = useState("");
	const field = useRef<HTMLTextAreaElement>(null);
	const { quote, prefix, suffix } = anchor;
	const own = kind === "rewrite";
	const begun = comment.trim() !== was.trim() || (own && markdown !== null && markdown !== source);

	useEffect(() => {
		field.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		if (!own || markdown !== null) return;
		setMissing("");
		fetchSource({ data: { essayId, quote, prefix, suffix } }).then(
			(r) => {
				if (r.error !== undefined) return setMissing(r.error);
				setSource(r.markdown);
				setMarkdown(r.markdown);
			},
			(error) => setMissing(inWords(error)),
		);
	}, [own, markdown, essayId, quote, prefix, suffix]);

	const words = { anchor, kind, comment, markdown: own ? markdown : null, replaces, was };
	const keep = JSON.stringify(begun ? words : null);
	useEffect(() => kept.write(noteOf(essayId), JSON.parse(keep)), [essayId, keep]);
	const leave = () => {
		kept.write(noteOf(essayId), null);
		close();
	};
	const cancel = () => {
		leave();
		if (!begun) return;
		const undo = () => {
			kept.write(noteOf(essayId), words);
			reopen(words);
		};
		toast("Comment not saved", { duration: 10_000, action: { label: "Undo", onClick: undo } });
	};
	const save = async (): Promise<boolean> => {
		if (busy || (own && !markdown)) return false;
		const passage = { essayId, versionId, quote, prefix, suffix, comment };
		const send = async (): Promise<Answer> => {
			if (own) return rewrite({ data: { ...passage, replacement: markdown ?? "" } });
			const added = await addComment({ data: { ...passage, kind } });
			if (added.error !== undefined || replaces === undefined) return added;
			// What was said is never written over, so the changed comment takes the old one's place.
			return withdrawComment({ data: { id: replaces } });
		};
		const saved = await run(async () => {
			const answer = await send();
			// Before the page is loaded again, or the next one would open the saved comment anew.
			if (answer.error === undefined) kept.write(noteOf(essayId), null);
			return answer;
		});
		if (saved) close();
		return saved !== null;
	};
	useEffect(() => {
		writing.current = { begun, own, save };
		return () => {
			writing.current = null;
		};
	});
	const onEscape = (e: KeyboardEvent) => {
		// With the list of kinds open, Escape belongs to the list, which lies outside the box.
		if (e.key === "Escape" && e.currentTarget.contains(e.target as Node)) cancel();
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Escape closes the note from any field in it.
		<div
			data-composer
			className="z-10 grid gap-2 rounded-lg bg-popover shadow-lg max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:max-h-[75dvh] max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:border-t max-lg:p-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:absolute lg:inset-x-0"
			onKeyDown={onEscape}
		>
			{quote && (
				<p lang="sv" className="line-clamp-2 px-1 font-read text-muted-foreground lg:hidden">
					»{quote}«
				</p>
			)}
			{own && (
				<Write
					lang="sv"
					label="The paragraph"
					className="font-read text-base leading-relaxed"
					rows={9}
					value={markdown ?? (missing ? "" : "Loading the paragraph")}
					disabled={markdown === null}
					onChange={setMarkdown}
					onSubmit={save}
				/>
			)}
			<Write
				ref={field}
				label="Comment"
				rows={own ? 2 : 3}
				placeholder={kind === "rewrite" ? "Why (may be left empty)" : HINT[kind]}
				value={comment}
				onChange={setComment}
				onSubmit={save}
				head={
					<Choice
						label="Kind of comment"
						size="sm"
						className="-ms-1 border-0 px-1.5 dark:bg-transparent"
						value={kind}
						onChange={setKind}
						options={quote ? [...PENCILS, OWN] : PENCILS}
					/>
				}
			>
				<Button size="sm" variant="ghost" onClick={cancel}>
					Cancel
				</Button>
				<Hint label={own ? "Use my version" : "Save comment"} keys="Ctrl Enter">
					<Button size="sm" disabled={busy || (own && !markdown)} onClick={save}>
						{own ? "Use my version" : "Save comment"}
					</Button>
				</Hint>
			</Write>
			<FieldError className="px-3 pb-2">{problem || (own && missing)}</FieldError>
		</div>
	);
}

const WHOLE = { kind: "structure" as const, quote: "", prefix: "", suffix: "" };
const wholeOf = (essayId: number) => `whole-${essayId}`;
/** Ends the sheet: what can be done once the text has been read. */
function Finish(props: {
	essay: EssayPage;
	versionId: number;
	writing: RefObject<Writing | null>;
}) {
	const { essay, versionId, writing } = props;
	const { run, busy, problem } = useAct();
	const seconds = useReadingTime();
	const [general, setGeneral] = useDraft(wholeOf(essay.id), "");
	const said = general.trim() !== "";
	const open = essay.comments.filter((c) => c.status === "open").length;
	const data = { essayId: essay.id, versionId };
	const save = async () => {
		if (said && (await run(() => addComment({ data: { ...data, ...WHOLE, comment: general } }))))
			setGeneral("");
	};
	const approve = () => {
		if (writing.current?.begun)
			return toast("You are in the middle of a comment. Save it or cancel it first.");
		return run(() => finishReading({ data: { ...data, seconds: seconds() } }));
	};
	return (
		<footer
			className="mt-14 grid gap-4 border-paper-line border-t pt-8 font-sans text-foreground text-sm"
			lang="en"
			data-skip
		>
			<Write
				label="Comment on the whole text"
				placeholder="Something about the whole text: order, tone, what is missing"
				rows={2}
				value={general}
				onChange={setGeneral}
				onSubmit={save}
			>
				<Button size="sm" variant="outline" disabled={busy || !said} onClick={save}>
					Save comment
				</Button>
			</Write>
			{open === 0 && essay.state === "reading" && (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					<Button size="lg" disabled={busy || said} onClick={approve}>
						I have read it and it is good
					</Button>
					{said && (
						<p className="text-muted-foreground">Save your comment first, or empty the box.</p>
					)}
				</div>
			)}
			<FieldError>{problem}</FieldError>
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
	const [reason, setReason, forget] = useDraft(`opening-${essay.id}`, "");
	const versionId = essay.text?.versionId ?? 0;
	const pick = async (which: "first" | "second" | "neither") => {
		const data = { essayId: essay.id, versionId, pick: which, reason };
		if (await run(() => pickOpening({ data }))) forget();
	};
	return (
		<section className="mx-auto grid max-w-6xl gap-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div className="grid gap-1">
					<h2 className="font-semibold text-xl">Which one would you read on from?</h2>
					<p className="text-muted-foreground">
						Two openings of the same essay, before you read it.
					</p>
				</div>
				<Button
					variant="outline"
					className="bg-background"
					disabled={busy}
					onClick={() => pick("neither")}
				>
					It makes no difference
				</Button>
			</div>
			<Input
				aria-label="Why"
				placeholder="Why, if you like. Write it before you choose."
				className="max-w-2xl bg-background"
				value={reason}
				onChange={(e) => setReason(e.target.value)}
			/>
			<FieldError>{problem}</FieldError>
			<div className="grid gap-5 lg:grid-cols-2">
				{(["first", "second"] as const).map((which, i) => (
					<div
						key={which}
						className="grid grid-rows-[1fr_auto] overflow-hidden rounded-xl border bg-background shadow-xs"
					>
						<article
							className="sheet prose p-[clamp(1.25rem,3vw,2.5rem)] text-[1.1rem]!"
							lang="sv"
							// biome-ignore lint/security/noDangerouslySetInnerHtml: rendered on the server with raw HTML escaped
							dangerouslySetInnerHTML={{ __html: essay.openings?.[i] ?? "" }}
						/>
						<div className="border-t p-3">
							<Button className="w-full" disabled={busy} onClick={() => pick(which)}>
								This one
							</Button>
						</div>
					</div>
				))}
			</div>
		</section>
	);
}
