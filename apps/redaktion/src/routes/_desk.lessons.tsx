import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, BookMarked, Plus, TriangleAlert } from "lucide-react";
import { type ReactNode, type SubmitEvent, useEffect, useState } from "react";
import { useAct, useDraft, useFollowed, useWalk } from "../components/act.ts";
import { Choice, Dot, Facts, GroupHead, KIND, Page, Proof, Split } from "../components/parts.tsx";
import { Alert, AlertDescription } from "../components/ui/alert.tsx";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "../components/ui/dialog.tsx";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "../components/ui/empty.tsx";
import {
	Field,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
} from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "../components/ui/table.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { CommentKind, ESSAY_TYPE_LABELS } from "../desk/contracts.ts";
import type { LessonsView } from "../desk/view.ts";
import {
	acceptAll,
	addRule,
	answerPosition,
	answerRule,
	fetchLessons,
	retireRule,
} from "../server/desk.ts";

type Rule = LessonsView["proposed"][number];
type Settled = LessonsView["positions"][number];
/** A rule or a position, in the one list. */
type Lesson =
	| { key: string; group: string; rule: Rule; position?: undefined }
	| { key: string; group: string; rule?: undefined; position: Settled };

const VIEWS = { new: "To confirm", used: "In force", rest: "Set aside", twice: "Said twice" };
type View = keyof typeof VIEWS;
const isView = (view: unknown): view is View => typeof view === "string" && view in VIEWS;

export const Route = createFileRoute("/_desk/lessons")({
	validateSearch: (
		search: Record<string, unknown>,
	): { view?: View; at?: string; write?: true } => ({
		...(isView(search.view) ? { view: search.view } : {}),
		...(typeof search.at === "string" ? { at: search.at } : {}),
		...(search.write === true ? { write: true } : {}),
	}),
	loader: () => fetchLessons(),
	head: () => ({ meta: [{ title: "Lessons – Redaktionen" }] }),
	component: Lessons,
});

const KINDS = CommentKind.options.map((value) => ({
	value,
	label: (
		<>
			<Dot kind={value} />
			{KIND[value]}
		</>
	),
}));
const CHECK = {
	code: "Checked by code on every draft",
	model: "Checked by a model on every draft",
	guidance: "Read by the writer, not checked",
} as const;

const ofRules = (group: string, rules: Rule[]): Lesson[] =>
	rules.map((rule) => ({ key: `r${rule.id}`, group, rule }));
const ofPositions = (group: string, positions: Settled[]): Lesson[] =>
	positions.map((position) => ({ key: `p${position.id}`, group, position }));

function listed(data: LessonsView, view: View): Lesson[] {
	if (view === "new")
		return [
			...ofRules("Rules", data.proposed),
			...ofPositions("Positions", data.proposedPositions),
		];
	if (view === "used")
		return [
			...CommentKind.options.flatMap((kind) =>
				ofRules(
					KIND[kind],
					data.active.filter((r) => r.kind === kind),
				),
			),
			...ofPositions("Settled positions", data.positions),
		];
	return view === "rest"
		? [
				...ofRules("Until a second essay shows the same fault", data.waiting),
				...ofRules("No longer used", data.off),
			]
		: [];
}

const says = ({ rule, position }: Lesson, words: string): boolean =>
	(rule ? rule.rule : `${position.topic} ${position.position}`)
		.toLowerCase()
		.includes(words.trim().toLowerCase());

function Lessons() {
	const data = Route.useLoaderData();
	const search = Route.useSearch();
	const navigate = useNavigate({ from: Route.fullPath });
	const waiting = data.proposed.length + data.proposedPositions.length;
	// An address typed by hand reaches the component as it was typed.
	const view = isView(search.view) ? search.view : waiting > 0 ? "new" : "used";
	const everything = listed(data, view);
	const [wanted, setWanted] = useState("");
	const all = everything.filter((l) => says(l, wanted));
	const [held, setHeld] = useState(search.at);
	const asked = all.findIndex((l) => l.key === search.at);
	const at =
		asked >= 0
			? asked
			: Math.max(
					0,
					all.findIndex((l) => l.key === held),
				);
	const lesson = all[at];
	const now = lesson?.key;
	useEffect(() => setHeld(now), [now]);
	const go = (key?: string) =>
		navigate({
			search: { ...(search.view ? { view } : {}), ...(key ? { at: key } : {}) },
			replace: true,
		});
	useWalk("[data-lesson]", (by) => {
		const next = all[at + by];
		if (next) void go(next.key);
	});
	useFollowed(`[data-lesson="${now}"]`);
	const onwards = () =>
		go(matchMedia("(width >= 64rem)").matches ? (all[at + 1] ?? all[at - 1])?.key : undefined);
	const old = [...data.proposed, ...data.proposedPositions].filter((x) => x.essayId === null);
	const counts = {
		new: waiting,
		used: data.active.length + data.positions.length,
		rest: data.waiting.length + data.off.length,
		twice: data.repeats.length,
	};
	return (
		<Page
			title="Lessons"
			views={<Views now={view} counts={counts} />}
			actions={
				<Link
					to="/lessons"
					search={{ ...search, write: true }}
					className={buttonVariants({ variant: "outline", size: "sm" })}
				>
					<Plus /> <span className="max-sm:sr-only">Write a rule</span>
				</Link>
			}
		>
			{view === "twice" ? (
				<Repeats data={data} />
			) : everything.length > 0 ? (
				<Split
					open={asked >= 0}
					list={
						<>
							{everything.length > 12 && (
								<div className="border-b p-2">
									<Input
										type="search"
										aria-label="Find a lesson"
										placeholder="Find a lesson"
										value={wanted}
										onChange={(e) => setWanted(e.target.value)}
									/>
								</div>
							)}
							{all.length === 0 && (
								<p className="px-4 py-3 text-muted-foreground">No lesson says that.</p>
							)}
							{view === "new" && old.length > 1 && <OldLessons count={old.length} />}
							{[...new Set(all.map((l) => l.group))].map((group) => {
								const own = all.filter((l) => l.group === group);
								return (
									<section key={group}>
										<GroupHead count={own.length}>{group}</GroupHead>
										{own.map((l) => (
											<Row key={l.key} lesson={l} current={l === lesson} view={search.view} />
										))}
									</section>
								);
							})}
						</>
					}
				>
					{lesson && (
						<article
							key={lesson.key}
							className="wrap-anywhere mx-auto flex min-h-[calc(100svh-3rem)] max-w-3xl flex-col px-4 sm:px-8"
						>
							<Link
								to="/lessons"
								search={search.view ? { view } : {}}
								className="flex w-fit items-center gap-1.5 pt-6 text-muted-foreground lg:hidden"
							>
								<ArrowLeft className="size-4" /> All lessons
							</Link>
							{lesson.rule ? (
								<OneRule rule={lesson.rule} asks={view === "new"} onwards={onwards} />
							) : (
								<OnePosition position={lesson.position} asks={view === "new"} onwards={onwards} />
							)}
						</article>
					)}
				</Split>
			) : (
				<Empty className="min-h-[70svh]">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<BookMarked />
						</EmptyMedia>
						<EmptyTitle>
							{view === "new" ? "Every lesson is answered" : "Nothing here yet"}
						</EmptyTitle>
						<EmptyDescription>
							Lessons come from your comments on an essay, or you can write one.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			)}
			<NewRule
				open={search.write === true}
				close={() => navigate({ search: { ...search, write: undefined }, replace: true })}
			/>
		</Page>
	);
}

const Views = ({ now, counts }: { now: View; counts: Record<View, number> }) => (
	<nav
		aria-label="Lessons"
		className="no-scrollbar ms-1 flex min-w-0 flex-1 basis-0 gap-0.5 overflow-x-auto"
	>
		{(Object.keys(VIEWS) as View[])
			.filter((v) => counts[v] > 0 || v === now)
			.map((v) => (
				<Link
					key={v}
					to="/lessons"
					search={{ view: v }}
					aria-current={v === now ? "page" : undefined}
					className={buttonVariants({ variant: v === now ? "secondary" : "ghost", size: "sm" })}
				>
					{VIEWS[v]}
					<span className="font-normal text-muted-foreground tabular-nums">{counts[v]}</span>
				</Link>
			))}
	</nav>
);

const Row = (props: { lesson: Lesson; current: boolean; view?: View }) => {
	const { rule, position, key } = props.lesson;
	return (
		<Link
			to="/lessons"
			search={{ ...(props.view ? { view: props.view } : {}), at: key }}
			data-lesson={key}
			data-current={props.current}
			className="flex gap-2.5 border-b px-4 py-2.5 leading-snug hover:bg-muted/60 focus-visible:-outline-offset-2 lg:data-[current=true]:bg-accent"
		>
			<span className="flex h-5 items-center">
				<Dot kind={rule ? rule.kind : "position"} />
			</span>
			<span className="line-clamp-3 text-pretty" lang="sv">
				{rule ? rule.rule : <strong className="font-medium">{position.topic}</strong>}
			</span>
		</Link>
	);
};

/** What was said before the desk existed. One press is enough once it has been read. */
function OldLessons({ count }: { count: number }) {
	const { run, busy, problem } = useAct();
	const [open, setOpen] = useState(false);
	const all = async () => {
		if (await run(() => acceptAll(), ["The lessons are in force"])) setOpen(false);
	};
	return (
		<div className="grid gap-2.5 border-b px-4 py-3 leading-snug">
			<p className="text-muted-foreground">
				{count} of these come from before the desk, in the words you used. Read them, change or
				refuse the ones that are wrong, and take the rest together.
			</p>
			<Button variant="outline" size="sm" className="w-fit" onClick={() => setOpen(true)}>
				Use the rest
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Use {count} lessons from now on?</DialogTitle>
						<DialogDescription>
							Every new essay is written and checked by them. You can stop using any of them later.
						</DialogDescription>
					</DialogHeader>
					<FieldError>{problem}</FieldError>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setOpen(false)}>
							Read on first
						</Button>
						<Button disabled={busy} onClick={all}>
							Use them
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

const Cases = ({ rule }: { rule: Rule }) => (
	<section className="grid gap-3">
		<h3 className="font-medium text-muted-foreground">Where it comes from</h3>
		{rule.cases.slice(0, 6).map((c) => (
			<div key={c.id} className="grid gap-1.5">
				{c.before && c.after ? (
					<Proof before={c.before} after={c.after} />
				) : (
					c.quote && <Proof before={c.quote} after={c.quote} />
				)}
				{c.comment && <p className="leading-relaxed">{c.comment}</p>}
			</div>
		))}
		{rule.cases.length > 6 && (
			<p className="text-muted-foreground">and {rule.cases.length - 6} more</p>
		)}
	</section>
);

const Bar = ({ children, problem }: { children: ReactNode; problem: string }) => (
	<div className="sticky bottom-0 bg-background">
		<div className="flex flex-wrap items-center justify-end gap-2 border-t py-3">{children}</div>
		<FieldError className="pb-3">{problem}</FieldError>
	</div>
);

interface OneProps {
	asks: boolean;
	onwards: () => Promise<void>;
}
function OneRule({ rule, asks, onwards }: OneProps & { rule: Rule }) {
	const { run, busy, problem } = useAct();
	const [text, setText, forget] = useDraft(`rule-${rule.id}`, rule.rule);
	const missed = rule.replay?.missed.length ?? 0;
	const struck = rule.replay?.falseAlarms.length ?? 0;
	const conflict = missed > 0 || struck > 0;
	const say = async (scope: "here" | "type" | "always" | "refuse") => {
		const data = { id: rule.id, scope, rule: text, anyway: conflict };
		if (!(await run(() => answerRule({ data })))) return;
		forget();
		await onwards();
	};
	const look = (scope: Rule["scope"]) => (rule.scope === scope ? "default" : "outline");
	return (
		<>
			<div className="grid flex-1 content-start gap-6 py-6 sm:py-10">
				<div className="grid gap-3" data-kind={rule.kind}>
					<p className="flex items-center gap-2 font-medium text-pencil">
						<Dot kind={rule.kind} /> {KIND[rule.kind]}
					</p>
					{asks ? (
						<Textarea
							lang="sv"
							aria-label="The rule"
							rows={2}
							className="font-read text-lg! leading-relaxed"
							value={text}
							onChange={(e) => setText(e.target.value)}
						/>
					) : (
						<p lang="sv" className="text-pretty font-read text-xl leading-relaxed">
							{rule.rule}
						</p>
					)}
				</div>
				{asks && conflict && (
					<Alert>
						<TriangleAlert className="text-waits" />
						<AlertDescription className="text-foreground">
							Tried on old comments, this rule
							{missed > 0 && ` misses ${missed} of the passages it came from`}
							{missed > 0 && struck > 0 && " and"}
							{struck > 0 && ` strikes at ${struck} passages you marked as good`}. Choose below to
							use it anyway, or change the wording.
						</AlertDescription>
					</Alert>
				)}
				<Facts
					of={[
						["Why", rule.why],
						["Except", rule.exceptions],
						[
							"Holds for",
							rule.essayType && !asks && rule.scope === "type" && ESSAY_TYPE_LABELS[rule.essayType],
						],
						["How", CHECK[rule.check]],
						[
							"Has caught",
							rule.hits > 0 &&
								`${rule.hits} ${rule.hits === 1 ? "passage" : "passages"} before you saw them`,
						],
					]}
				/>
				{rule.cases.length > 0 && <Cases rule={rule} />}
			</div>
			{asks && (
				<Bar problem={problem}>
					<Button variant="ghost" className="me-auto" disabled={busy} onClick={() => say("refuse")}>
						Not a rule
					</Button>
					{rule.essayId !== null && (
						<Button variant={look("here")} disabled={busy} onClick={() => say("here")}>
							Only in that essay
						</Button>
					)}
					{rule.essayType && (
						<Button variant={look("type")} disabled={busy} onClick={() => say("type")}>
							In every {ESSAY_TYPE_LABELS[rule.essayType].toLowerCase()}
						</Button>
					)}
					<Button variant={look("always")} disabled={busy} onClick={() => say("always")}>
						Always
					</Button>
				</Bar>
			)}
			{!asks && rule.status !== "retired" && rule.status !== "refused" && (
				<Bar problem={problem}>
					<Button
						variant="ghost"
						disabled={busy}
						onClick={async () => {
							if (await run(() => retireRule({ data: { id: rule.id } }), ["No longer used"]))
								await onwards();
						}}
					>
						Stop using it
					</Button>
				</Bar>
			)}
		</>
	);
}

function OnePosition({ position, asks, onwards }: OneProps & { position: Settled }) {
	const { run, busy, problem } = useAct();
	const [text, setText, forget] = useDraft(`position-${position.id}`, position.position);
	const say = async (keep: boolean) => {
		const data = { id: position.id, keep, position: text };
		if (!(await run(() => answerPosition({ data })))) return;
		forget();
		await onwards();
	};
	return (
		<>
			<div className="grid flex-1 content-start gap-6 py-6 sm:py-10">
				<div className="grid gap-3">
					<p data-kind="position" className="flex items-center gap-2 font-medium text-pencil">
						<Dot kind="position" /> Position
					</p>
					<h2 className="font-semibold text-xl">{position.topic}</h2>
					{asks ? (
						<Textarea
							lang="sv"
							aria-label="The position"
							rows={3}
							className="font-read text-lg! leading-relaxed"
							value={text}
							onChange={(e) => setText(e.target.value)}
						/>
					) : (
						<p lang="sv" className="font-read text-lg leading-relaxed">
							{position.position}
						</p>
					)}
				</div>
				<Facts of={[["Why", position.reason]]} />
			</div>
			{asks && (
				<Bar problem={problem}>
					<Button variant="ghost" className="me-auto" disabled={busy} onClick={() => say(false)}>
						No
					</Button>
					<Button disabled={busy} onClick={() => say(true)}>
						This is our position
					</Button>
				</Bar>
			)}
		</>
	);
}

/** How often the owner has had to say a thing the desk already knew. */
function Repeats({ data }: { data: LessonsView }) {
	const astra = data.openings.filter((by) => by === "astra").length;
	return (
		<div className="grid max-w-4xl gap-5 p-4 sm:p-6">
			<p className="max-w-2xl text-pretty text-muted-foreground leading-relaxed">
				A comment that repeats a rule in force is one the desk should have caught by itself. This
				number should fall.
			</p>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Essay</TableHead>
						<TableHead className="text-end">Comments</TableHead>
						<TableHead className="text-end">Already a rule</TableHead>
						<TableHead className="text-end">Marked good</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{data.repeats.map((r) => (
						<TableRow key={r.essayId}>
							<TableCell className="font-medium">
								<Link
									to="/essays/$id"
									params={{ id: String(r.essayId) }}
									className="hover:underline pointer-coarse:-my-2 pointer-coarse:inline-block pointer-coarse:py-2"
								>
									{r.title}
								</Link>
							</TableCell>
							<TableCell className="text-end tabular-nums">{r.comments}</TableCell>
							<TableCell className="text-end tabular-nums">{r.repeats}</TableCell>
							<TableCell className="text-end tabular-nums">{r.good}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{data.openings.length >= 3 && (
				<p className="text-muted-foreground">
					Of {data.openings.length} openings chosen blind, {data.openings.length - astra} were
					Claude’s and {astra} Astra’s.
				</p>
			)}
		</div>
	);
}

function NewRule({ open, close }: { open: boolean; close: () => void }) {
	const { run, busy, problem } = useAct();
	const [rule, setRule, forget] = useDraft("own-rule", "");
	const submit = async (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const saved = await run(
			() =>
				addRule({
					data: {
						rule,
						kind: CommentKind.parse(data.get("kind")),
						pattern: String(data.get("pattern")),
					},
				}),
			["The rule is in force"],
		);
		if (!saved) return;
		setRule("");
		forget();
		close();
	};
	return (
		<Dialog open={open} onOpenChange={(to) => !to && close()}>
			<DialogContent className="sm:max-w-xl">
				<form onSubmit={submit} className="grid gap-5">
					<DialogHeader>
						<DialogTitle>Write a rule</DialogTitle>
						<DialogDescription>It applies from the next draft on.</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="rule">The rule, in Swedish</FieldLabel>
							<Textarea
								id="rule"
								rows={3}
								required
								lang="sv"
								value={rule}
								onChange={(e) => setRule(e.target.value)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="rule-kind">About</FieldLabel>
							<Choice id="rule-kind" name="kind" first="swedish" options={KINDS} />
						</Field>
						<Field>
							<FieldLabel htmlFor="rule-pattern">Words that always break it</FieldLabel>
							<Input id="rule-pattern" name="pattern" spellCheck={false} />
							<FieldDescription>
								A regular expression. With one, code checks the rule; without, a model does.
							</FieldDescription>
						</Field>
						<FieldError>{problem}</FieldError>
					</FieldGroup>
					<DialogFooter>
						<Button variant="ghost" onClick={close}>
							Cancel
						</Button>
						<Button type="submit" disabled={busy}>
							Save the rule
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
