import { createFileRoute, getRouteApi, notFound } from "@tanstack/react-router";
import { Check, Ellipsis, ExternalLink, FilePlus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useAct } from "../components/act.ts";
import { Job } from "../components/jobs.tsx";
import { clock, day, Page, StepRing, type Tone, Write } from "../components/parts.tsx";
import { Openings, ReadingRoom } from "../components/reading.tsx";
import {
	Angles,
	Changes,
	Covers,
	Evidence,
	LookBack,
	Material,
	Publish,
} from "../components/stages.tsx";
import { Alert, AlertDescription } from "../components/ui/alert.tsx";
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
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "../components/ui/dropdown-menu.tsx";
import { FieldError } from "../components/ui/field.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs.tsx";
import { ESSAY_TYPE_LABELS, STEPS } from "../desk/contracts.ts";
import { dropEssay, type EssayPage, fetchEssay, takeUp } from "../server/desk.ts";

export const Route = createFileRoute("/_desk/essays/$id")({
	loader: async ({ params }) => {
		const id = Number(params.id);
		if (!Number.isInteger(id) || id < 1) throw notFound();
		const view = await fetchEssay({ data: { id } });
		if (!view) throw notFound();
		return view;
	},
	head: ({ loaderData }) => ({
		meta: [{ title: loaderData ? `${loaderData.title} – Redaktionen` : "Redaktionen" }],
	}),
	component: () => {
		const essay = Route.useLoaderData();
		return <Essay key={essay.id} essay={essay} />;
	},
});
const desk = getRouteApi("/_desk");

/** Which step's page a state opens on. */
const OPENS: Record<EssayPage["state"], number> = {
	prepared: 0,
	angles: 0,
	evidence: 1,
	"evidence-ready": 1,
	writing: 2,
	reading: 3,
	revising: 3,
	cover: 4,
	ready: 5,
	publishing: 5,
	published: 5,
	dropped: 0,
};

function toneOf(essay: EssayPage, waits: boolean): Tone {
	if (essay.state === "published") return "done";
	if (essay.state === "dropped") return "off";
	if (essay.failed.length > 0) return "stopped";
	return waits ? "waits" : "works";
}

function Essay({ essay }: { essay: EssayPage }) {
	const today = desk.useLoaderData();
	const [open, setOpen] = useState<{ step: number; state: string } | null>(null);
	const [asks, setAsks] = useState<"material" | "drop" | null>(null);
	// A tab the owner opened stays open until the essay moves on by itself.
	const step = open?.state === essay.state ? open.step : OPENS[essay.state];
	const has = [
		essay.angles.length > 0 || essay.state === "angles",
		essay.evidence !== null || essay.state === "evidence",
		essay.log.length > 0 && essay.step >= 2,
		essay.text !== null,
		essay.covers.length > 0 || essay.state === "cover",
		["ready", "publishing", "published"].includes(essay.state),
	];
	const tone = toneOf(
		essay,
		today.waiting.some((e) => e.id === essay.id),
	);
	const under = !["published", "publishing", "dropped"].includes(essay.state);
	const jobs = [...essay.failed, ...essay.busy];
	return (
		<Tabs
			value={step}
			onValueChange={(to) => setOpen({ step: Number(to), state: essay.state })}
			className="flex-1 gap-0"
		>
			<Page
				title={
					<>
						<StepRing step={essay.step} tone={tone} />
						<span className="truncate">{essay.title}</span>
					</>
				}
				views={
					<Badge variant="outline" className="ms-1 text-muted-foreground max-md:hidden">
						{ESSAY_TYPE_LABELS[essay.type]}
					</Badge>
				}
				actions={
					<>
						{essay.publishedAt && (
							<a
								href={`https://islam.se/${essay.slug}/`}
								target="_blank"
								rel="noreferrer"
								className={buttonVariants({ variant: "ghost", size: "sm" })}
							>
								On islam.se <ExternalLink />
							</a>
						)}
						{under && (
							<DropdownMenu>
								<DropdownMenuTrigger
									render={
										<Button variant="ghost" size="icon-sm" aria-label="More for this essay" />
									}
								>
									<Ellipsis />
								</DropdownMenuTrigger>
								<DropdownMenuContent align="end" className="w-60">
									{essay.step < 2 && (
										<DropdownMenuItem onClick={() => setAsks("material")}>
											<FilePlus /> Add your own material
										</DropdownMenuItem>
									)}
									<DropdownMenuItem variant="destructive" onClick={() => setAsks("drop")}>
										<Trash2 /> Drop this essay
									</DropdownMenuItem>
								</DropdownMenuContent>
							</DropdownMenu>
						)}
					</>
				}
				below={
					<TabsList
						variant="line"
						className="no-scrollbar h-10! w-full justify-start gap-1 overflow-x-auto px-2 py-0"
					>
						{STEPS.map((name, i) => (
							<TabsTrigger
								key={name}
								value={i}
								disabled={!has[i]}
								className="flex-none px-2 after:bottom-0! disabled:opacity-45"
							>
								{i < essay.step && <Check className="size-3.5 text-muted-foreground" />}
								{i === essay.step && <StepRing step={i} tone={tone} />}
								{name}
							</TabsTrigger>
						))}
					</TabsList>
				}
				className={step === 3 && essay.text ? "bg-canvas" : undefined}
			>
				{jobs.length > 0 && (
					<div className="divide-y border-b bg-background">
						{jobs.map((j) => (
							<Job key={j.id} job={j} />
						))}
					</div>
				)}
				<TabsContent value={step} className="p-4 sm:p-6">
					{essay.state === "dropped" && <Dropped essay={essay} />}
					{essay.lookBack && <LookBack essay={essay} />}
					{step === 0 && <Angles essay={essay} addMaterial={() => setAsks("material")} />}
					{step === 1 && <Evidence essay={essay} addMaterial={() => setAsks("material")} />}
					{step === 2 && <Log essay={essay} />}
					{step === 3 && <Read essay={essay} />}
					{step === 4 && (
						<fieldset disabled={essay.state === "dropped"}>
							<Covers essay={essay} />
						</fieldset>
					)}
					{step === 5 && <Publish key={essay.text?.versionId} essay={essay} />}
				</TabsContent>
			</Page>
			<Material essay={essay} open={asks === "material"} close={() => setAsks(null)} />
			<Drop essay={essay} open={asks === "drop"} close={() => setAsks(null)} />
		</Tabs>
	);
}

function Read({ essay }: { essay: EssayPage }) {
	const [text, setText] = useState(false);
	const [notice, setNotice] = useState("");
	const working = essay.busy.some((j) => j.kind === "revise");
	const answers = essay.state === "revising" && !working;
	if (essay.state === "reading" && essay.openings) return <Openings essay={essay} />;
	const swap = (label: string): ReactNode => (
		<Button variant="outline" size="sm" className="bg-background" onClick={() => setText(!text)}>
			{label}
		</Button>
	);
	if (answers && !text)
		return <Changes essay={essay} told={setNotice} aside={swap("See the whole text")} />;
	return (
		<>
			{notice && (
				<Alert className="mx-auto mb-4 max-w-3xl">
					<AlertDescription>{notice}</AlertDescription>
				</Alert>
			)}
			<ReadingRoom
				key={essay.text?.versionId}
				essay={essay}
				editable={["reading", "cover", "ready", "published"].includes(essay.state)}
				aside={answers && swap("Back to the changes")}
			/>
		</>
	);
}

function Dropped({ essay }: { essay: EssayPage }) {
	const { run, busy, problem } = useAct();
	return (
		<Alert className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center gap-3 px-4 py-3">
			<AlertDescription className="me-auto">
				You dropped this essay. Nothing is deleted.
			</AlertDescription>
			<Button
				size="sm"
				variant="outline"
				disabled={busy}
				onClick={() => run(() => takeUp({ data: { essayId: essay.id } }))}
			>
				Take it up again
			</Button>
			<FieldError className="basis-full">{problem}</FieldError>
		</Alert>
	);
}

/** What the desk has done, the latest first, under the day it was done. */
const Log = ({ essay }: { essay: EssayPage }) => (
	<div className="mx-auto grid max-w-3xl gap-8">
		{[...new Set(essay.log.map((l) => day(l.at)))].map((date, i) => (
			<section key={date} className="grid gap-4">
				<h2 className="font-semibold text-base ps-22">{date}</h2>
				<Steps of={essay.log.filter((l) => day(l.at) === date)} latest={i === 0} />
			</section>
		))}
	</div>
);
const Steps = ({ of, latest }: { of: EssayPage["log"]; latest: boolean }) => (
	<ol className="grid">
		{of.map((l, i) => (
			<li
				key={l.at + l.stage + l.text}
				className="group grid grid-cols-[3rem_0.5rem_minmax(0,1fr)] gap-4 pb-5 leading-relaxed"
			>
				<time dateTime={l.at} className="text-end text-muted-foreground">
					{clock(l.at)}
				</time>
				<span
					aria-hidden="true"
					className="relative mt-[0.4375rem] before:absolute before:inset-x-[calc(50%-0.5px)] before:top-3.5 before:-bottom-6 before:bg-border group-last:before:hidden"
				>
					<span
						className={`block size-2 rounded-full ${latest && i === 0 ? "bg-foreground" : "bg-muted-foreground/40"}`}
					/>
				</span>
				<span className="[overflow-wrap:anywhere]">
					<span className="font-medium">{l.stage}</span>{" "}
					<span className="text-muted-foreground">{l.text}</span>
				</span>
			</li>
		))}
	</ol>
);

function Drop(props: { essay: EssayPage; open: boolean; close: () => void }) {
	const { essay, open, close } = props;
	const { run, undo, busy, problem } = useAct();
	const [reason, setReason] = useState("");
	const drop = async () => {
		const back = undo(() => takeUp({ data: { essayId: essay.id } }));
		const data = { essayId: essay.id, reason };
		if (await run(() => dropEssay({ data }), ["Essay dropped", back])) close();
	};
	return (
		<Dialog open={open} onOpenChange={(to) => !to && close()}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Drop this essay?</DialogTitle>
					<DialogDescription>
						It leaves the desk. Nothing is deleted, Ctrl K finds it again, and your reason counts
						when new ideas are chosen.
					</DialogDescription>
				</DialogHeader>
				<Write
					label="Why"
					placeholder="Why (may be left empty)"
					rows={3}
					value={reason}
					onChange={setReason}
					onSubmit={drop}
				/>
				<FieldError>{problem}</FieldError>
				<DialogFooter>
					<Button variant="ghost" onClick={close}>
						Keep it
					</Button>
					<Button variant="destructive" disabled={busy} onClick={drop}>
						Drop it
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
