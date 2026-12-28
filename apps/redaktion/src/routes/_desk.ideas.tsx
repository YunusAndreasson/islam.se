import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, Lightbulb, Plus, Sparkles } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";
import { useAct, useDraft, useFollowed, useKeys, useWalk } from "../components/act.ts";
import { Job } from "../components/jobs.tsx";
import {
	Choice,
	EssayLinks,
	Facts,
	GroupHead,
	Linked,
	Page,
	Split,
	Write,
} from "../components/parts.tsx";
import { Badge } from "../components/ui/badge.tsx";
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
import { Field, FieldError, FieldGroup, FieldLabel } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { ESSAY_TYPE_LABELS, ESSAY_TYPES, EssayType } from "../desk/contracts.ts";
import type { IdeaView } from "../desk/view.ts";
import { answerIdea, fetchIdeas, moreIdeas, ownIdea, takeBackAnswer } from "../server/desk.ts";

const TYPES = ESSAY_TYPES.map((value) => ({ value, label: ESSAY_TYPE_LABELS[value] }));

export const Route = createFileRoute("/_desk/ideas")({
	validateSearch: (search: Record<string, unknown>): { id?: number; own?: true } => ({
		...(Number.isInteger(search.id) ? { id: Number(search.id) } : {}),
		...(search.own === true ? { own: true } : {}),
	}),
	loader: () => fetchIdeas(),
	head: () => ({ meta: [{ title: "Ideas – Redaktionen" }] }),
	component: Ideas,
});

const WHY_HERE: Record<string, string> = {
	wild: "Wild card, drawn from outside the ranking",
	split: "The two judges disagreed on this one",
};

function Ideas() {
	const { board, maybe, reserve, job } = Route.useLoaderData();
	const { id, own } = Route.useSearch();
	const { run, busy, problem } = useAct();
	const navigate = useNavigate({ from: Route.fullPath });
	const all = [...board, ...maybe, ...reserve];
	// The idea in hand stays in hand when a new round puts others above it.
	const [held, setHeld] = useState(id);
	const asked = all.findIndex((i) => i.id === id);
	const at =
		asked >= 0
			? asked
			: Math.max(
					0,
					all.findIndex((i) => i.id === held),
				);
	const idea = all[at];
	const now = idea?.id;
	useEffect(() => setHeld(now), [now]);
	useWalk("[data-idea]", (by) => {
		const next = all[at + by];
		if (next) void navigate({ search: { id: next.id }, replace: true });
	});
	useFollowed(`[data-idea="${now}"]`);
	/** On to the next idea once one is answered. A phone goes back to the list. */
	const onwards = () => {
		const next = matchMedia("(width >= 64rem)").matches ? (all[at + 1] ?? all[at - 1]) : undefined;
		return navigate({ search: next ? { id: next.id } : {}, replace: true });
	};
	return (
		<Page
			title="Ideas"
			actions={
				<>
					<Link
						to="/ideas"
						search={{ own: true }}
						className={buttonVariants({ variant: "ghost", size: "sm" })}
					>
						<Plus /> Your own
					</Link>
					<Button
						size="sm"
						variant="outline"
						disabled={busy || job !== null}
						onClick={() => run(() => moreIdeas(), ["The desk is looking for new ideas"])}
					>
						<Sparkles /> Find new ideas
					</Button>
				</>
			}
		>
			<FieldError className="border-b px-4 py-2.5">{problem}</FieldError>
			{job && (
				<div className="border-b">
					<Job job={job} />
				</div>
			)}
			{idea ? (
				<Split
					open={asked >= 0}
					list={
						<>
							<Group name="On the board" ideas={board} current={idea.id} />
							<Group name="Perhaps later" ideas={maybe} current={idea.id} />
							<Group name="Did not make the board" ideas={reserve} current={idea.id} />
						</>
					}
				>
					<Idea key={idea.id} idea={idea} onwards={onwards} />
				</Split>
			) : (
				!job && (
					<Empty className="min-h-[70svh]">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<Lightbulb />
							</EmptyMedia>
							<EmptyTitle>The board is empty</EmptyTitle>
							<EmptyDescription>
								A new round takes about an hour, and the page changes by itself when it is done.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				)
			)}
			<OwnIdea
				open={own === true}
				close={() => navigate({ search: id === undefined ? {} : { id }, replace: true })}
			/>
		</Page>
	);
}

function Group(props: { name: string; ideas: IdeaView[]; current: number }) {
	if (props.ideas.length === 0) return null;
	return (
		<section>
			<GroupHead count={props.ideas.length}>{props.name}</GroupHead>
			{props.ideas.map((idea) => (
				<Link
					key={idea.id}
					to="/ideas"
					search={{ id: idea.id }}
					data-idea={idea.id}
					data-current={idea.id === props.current}
					className="wrap-anywhere grid gap-0.5 border-b px-4 py-2.5 hover:bg-muted/60 focus-visible:-outline-offset-2 lg:data-[current=true]:bg-accent"
				>
					<span className="text-pretty font-medium leading-snug">{idea.title}</span>
					<span className="line-clamp-2 text-muted-foreground leading-snug">{idea.claim}</span>
				</Link>
			))}
		</section>
	);
}

function Idea({ idea, onwards }: { idea: IdeaView; onwards: () => Promise<void> }) {
	const { run, undo, busy, problem } = useAct();
	const navigate = useNavigate();
	const [reason, setReason, forget] = useDraft(`idea-${idea.id}`, idea.ownerNote);
	const from = idea.status === "maybe" || idea.status === "reserve" ? idea.status : "board";
	const say = async (answer: "take" | "maybe" | "no") => {
		if (busy) return;
		const result = await run(
			() => answerIdea({ data: { id: idea.id, answer, reason } }),
			[
				{ take: "The idea is taken", maybe: "Kept for later", no: "Taken off the board" }[answer],
				undo(async () => {
					const back = await takeBackAnswer({ data: { id: idea.id, to: from } });
					if (!back.error) await navigate({ to: "/ideas", search: { id: idea.id } });
					return back;
				}),
			],
		);
		if (!result) return;
		forget();
		if (result.essayId)
			await navigate({ to: "/essays/$id", params: { id: String(result.essayId) } });
		else await onwards();
	};
	useKeys({
		y: () => say("take"),
		n: () => say("no"),
		...(idea.status === "maybe" ? {} : { l: () => say("maybe") }),
	});
	return (
		<article className="wrap-anywhere mx-auto flex min-h-[calc(100svh-3rem)] max-w-3xl flex-col px-4 sm:px-8">
			<div className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6 py-6 sm:py-10">
				<Link
					to="/ideas"
					className="flex w-fit items-center gap-1.5 text-muted-foreground lg:hidden"
				>
					<ArrowLeft className="size-4" /> All ideas
				</Link>
				<div className="grid gap-3">
					<div className="flex flex-wrap gap-1.5">
						<Badge variant="outline">{ESSAY_TYPE_LABELS[idea.type]}</Badge>
						{idea.slot && WHY_HERE[idea.slot] && (
							<Badge variant="secondary">{WHY_HERE[idea.slot]}</Badge>
						)}
						{idea.prepared && <Badge variant="secondary">Angles are ready</Badge>}
					</div>
					<h2 className="font-display font-medium text-3xl leading-tight tracking-tight">
						{idea.title}
					</h2>
					<p className="text-pretty font-read text-lg leading-relaxed">{idea.claim}</p>
				</div>
				<Facts
					of={[
						[
							"Starts from",
							<>
								{idea.seedText}{" "}
								<span className="text-muted-foreground">
									(<Linked text={idea.seedWhere} />)
								</span>
							</>,
						],
						["What is new", idea.whyNew],
						["What it challenges", idea.challenges],
						["Who will object", idea.whoObjects],
						["In the tradition", idea.standing],
						["Touches", idea.touches.length > 0 && <EssayLinks to={idea.touches} />],
					]}
				/>
			</div>
			<div className="sticky bottom-0 bg-linear-to-t from-75% from-background to-transparent pt-8 pb-4">
				<Write
					label={`What you think of ${idea.title}`}
					placeholder="Why, or what you would change"
					rows={1}
					box="shadow-sm"
					className="min-h-10"
					value={reason}
					onChange={setReason}
					onSubmit={() => say("take")}
				>
					<Button size="sm" variant="ghost" disabled={busy} onClick={() => say("no")}>
						No <Kbd className="max-sm:hidden">N</Kbd>
					</Button>
					{idea.status !== "maybe" && (
						<Button size="sm" variant="ghost" disabled={busy} onClick={() => say("maybe")}>
							Perhaps later <Kbd className="max-sm:hidden">L</Kbd>
						</Button>
					)}
					<Button size="sm" disabled={busy} onClick={() => say("take")}>
						{idea.prepared ? "Yes, show the angles" : "Yes, find angles"}
						<Kbd className="bg-primary-foreground/15 text-primary-foreground max-sm:hidden">Y</Kbd>
					</Button>
				</Write>
				<FieldError className="mt-2">{problem}</FieldError>
			</div>
		</article>
	);
}

function OwnIdea({ open, close }: { open: boolean; close: () => void }) {
	const { run, busy, problem } = useAct();
	const navigate = useNavigate();
	const [title, setTitle, forgetTitle] = useDraft("own-title", "");
	const [text, setText, forgetText] = useDraft("own-text", "");
	const submit = async (event: SubmitEvent<HTMLFormElement>) => {
		event.preventDefault();
		const type = EssayType.parse(new FormData(event.currentTarget).get("type"));
		const result = await run(() => ownIdea({ data: { title, text, type } }));
		if (!result) return;
		forgetTitle();
		forgetText();
		await navigate({ to: "/essays/$id", params: { id: String(result.essayId) } });
	};
	return (
		<Dialog open={open} onOpenChange={(to) => !to && close()}>
			<DialogContent className="sm:max-w-xl">
				<form onSubmit={submit} className="grid gap-5">
					<DialogHeader>
						<DialogTitle>Start from your own idea</DialogTitle>
						<DialogDescription>
							It skips the board. The desk comes back with three angles.
						</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel htmlFor="own-title">What you call it</FieldLabel>
							<Input
								id="own-title"
								required
								maxLength={200}
								value={title}
								onChange={(e) => setTitle(e.target.value)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="own-text">
								What it should say, and what it starts from
							</FieldLabel>
							<Textarea
								id="own-text"
								rows={6}
								required
								className="max-h-[50svh]"
								value={text}
								onChange={(e) => setText(e.target.value)}
							/>
						</Field>
						<Field>
							<FieldLabel htmlFor="own-type">Kind of essay</FieldLabel>
							<Choice id="own-type" name="type" first="granskning" options={TYPES} />
						</Field>
						<FieldError>{problem}</FieldError>
					</FieldGroup>
					<DialogFooter>
						<Button variant="ghost" onClick={close}>
							Cancel
						</Button>
						<Button type="submit" disabled={busy}>
							Find angles
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
