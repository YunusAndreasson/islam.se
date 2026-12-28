import { cn } from "cn";
import {
	ChevronRight,
	CircleCheck,
	CircleX,
	FilePlus,
	ImageIcon,
	MessageSquare,
	TriangleAlert,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { setQuotes } from "../desk/anchor.ts";
import { CATEGORIES, slugify } from "../desk/article.ts";
import { ESSAY_TYPE_LABELS } from "../desk/contracts.ts";
import {
	addSource,
	answerEvidence,
	answerPatches,
	changeCover,
	chooseAngle,
	commentOnAngles,
	type EssayPage,
	lookBack,
	newCovers,
	pickCover,
	publish,
	saveDetails,
} from "../server/desk.ts";
import { useAct, useDraft } from "./act.ts";
import {
	Choice,
	Dot,
	Drawer,
	EssayLinks,
	Facts,
	KIND,
	Linked,
	Proof,
	paragraphs,
	Section,
	WAITING,
	Write,
} from "./parts.tsx";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert.tsx";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "./ui/card.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible.tsx";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "./ui/dialog.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty.tsx";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
	InputGroupText,
} from "./ui/input-group.tsx";
import { Textarea } from "./ui/textarea.tsx";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group.tsx";

type Props = { essay: EssayPage };

const Fold = (props: { title: ReactNode; open?: boolean; children: ReactNode }) => (
	<Collapsible defaultOpen={props.open} className="grid gap-3">
		<CollapsibleTrigger className="group flex w-fit items-center gap-1 rounded-sm text-start text-muted-foreground hover:text-foreground pointer-coarse:-my-2 pointer-coarse:py-2">
			<ChevronRight className="size-4 transition-transform group-data-panel-open:rotate-90" />
			{props.title}
		</CollapsibleTrigger>
		<CollapsibleContent>{props.children}</CollapsibleContent>
	</Collapsible>
);

// ─── The approach ────────────────────────────────────────────────────────────

export function Angles({ essay, addMaterial }: Props & { addMaterial: () => void }) {
	const latest = Math.max(0, ...essay.angles.map((a) => a.round));
	const now = essay.angles.filter((a) => a.round === latest);
	const before = essay.angles.filter((a) => a.round !== latest);
	const working = essay.busy.some((j) => j.kind === "angles");
	return (
		<div className={cn("grid gap-8", now.length < 2 && "mx-auto max-w-3xl")}>
			{essay.idea && (
				<header className="grid max-w-3xl gap-2">
					<p className="text-pretty font-read text-lg leading-relaxed">{essay.idea.claim}</p>
					<Fold title="Where the idea comes from">
						<Facts
							of={[
								["Starts from", essay.idea.seedText !== essay.idea.claim && essay.idea.seedText],
								["What is new", essay.idea.whyNew],
								["Who will object", essay.idea.whoObjects],
								["In the tradition", essay.idea.standing],
							]}
						/>
					</Fold>
				</header>
			)}
			<Compared essay={essay} angles={now} disabled={working} />
			<Talk essay={essay} working={working} addMaterial={addMaterial} />
			{before.length > 0 && (
				<Fold title={`${before.length} angles from earlier rounds`}>
					<Compared essay={essay} angles={before} disabled={working} />
				</Fold>
			)}
		</div>
	);
}

/** Side by side, with the same part of each on the same line. */
const Compared = (props: Props & { angles: EssayPage["angles"]; disabled: boolean }) => (
	<div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] gap-4">
		{props.angles.map((a) => (
			<Angle key={a.id} essay={props.essay} angle={a} disabled={props.disabled} />
		))}
	</div>
);

function Angle(props: Props & { angle: EssayPage["angles"][number]; disabled: boolean }) {
	const { essay, angle, disabled } = props;
	const { run, busy, problem } = useAct();
	const [note, setNote, forget] = useDraft(`angle-${angle.id}`, "");
	const choose = async () => {
		if (disabled) return;
		const data = { essayId: essay.id, angleId: angle.id, note };
		if (await run(() => chooseAngle({ data }))) forget();
	};
	const chosen = essay.angleId === angle.id;
	return (
		<Card
			className="row-span-4 grid max-w-3xl grid-rows-subgrid gap-4 data-[chosen=true]:ring-2 data-[chosen=true]:ring-foreground"
			data-chosen={chosen}
		>
			<CardHeader className="content-start gap-2">
				<CardTitle className="text-balance font-semibold">{angle.name}</CardTitle>
				<p className="leading-relaxed">{angle.claim}</p>
				<div className="flex gap-1.5">
					<Badge variant="outline">{ESSAY_TYPE_LABELS[angle.type]}</Badge>
					{chosen && <Badge>Chosen</Badge>}
				</div>
			</CardHeader>
			<div
				lang="sv"
				className="mx-4 grid content-start gap-2.5 rounded-md bg-paper px-5 py-4 font-read text-base text-paper-ink leading-relaxed hyphens-auto"
			>
				{paragraphs(angle.opening).map((p) => (
					<p key={p}>{setQuotes(p)}</p>
				))}
			</div>
			<CardContent>
				<Facts
					stacked
					of={[
						["Hardest objection", angle.objection],
						["Leaves out", angle.leavesOut],
						[
							"Would rest on",
							<ul key="sources" className="grid gap-1">
								{angle.sources.map((s) => (
									<li key={s}>
										<Linked text={s} />
									</li>
								))}
							</ul>,
						],
						["Builds on", angle.buildsOn.length > 0 && <EssayLinks to={angle.buildsOn} />],
					]}
				/>
			</CardContent>
			<CardFooter className="block self-end">
				{essay.state === "angles" && (
					<Write
						label={`What to keep in mind with ${angle.name}`}
						placeholder="Anything to change while writing it"
						rows={1}
						className="min-h-10"
						value={note}
						onChange={setNote}
						onSubmit={choose}
					>
						<Button size="sm" disabled={busy || disabled} onClick={choose}>
							Check the evidence for this one
						</Button>
					</Write>
				)}
				<FieldError className="mt-2">{problem}</FieldError>
			</CardFooter>
		</Card>
	);
}

function Talk({
	essay,
	working,
	addMaterial,
}: Props & { working: boolean; addMaterial: () => void }) {
	const { run, busy, problem } = useAct();
	const [text, setText] = useDraft(`angles-${essay.id}`, "");
	const open = essay.state === "angles";
	if (!open && essay.messages.length === 0) return null;
	const send = async () => {
		if (!text.trim() || working) return;
		if (await run(() => commentOnAngles({ data: { essayId: essay.id, text } }))) setText("");
	};
	return (
		<Section title="About the approach" className="max-w-3xl">
			{essay.messages.length > 0 && (
				<ol className="grid gap-4 py-1">
					{essay.messages.map((m) => (
						<li key={m.id} className="grid gap-0.5">
							<span
								className={m.author === "owner" ? "font-medium" : "font-medium text-waits-text"}
							>
								{m.author === "owner" ? "You" : "The desk"}
							</span>
							<p className="whitespace-pre-line leading-relaxed">{m.text}</p>
						</li>
					))}
				</ol>
			)}
			{open && (
				<Write
					label="Comment on the angles"
					placeholder="What you like, what you would combine, what is missing"
					rows={2}
					value={text}
					onChange={setText}
					onSubmit={send}
				>
					<Button size="sm" variant="ghost" className="me-auto" onClick={addMaterial}>
						<FilePlus />
						{essay.sources.length > 0 ? "Your material is added" : "Add your own material"}
					</Button>
					<Button
						size="sm"
						variant="outline"
						disabled={busy || working || !text.trim()}
						onClick={send}
					>
						Ask for new angles
					</Button>
				</Write>
			)}
			<FieldError>{problem}</FieldError>
		</Section>
	);
}

const MATERIAL = [
	{ value: "interview", label: "An interview" },
	{ value: "briefing", label: "Notes or a document" },
] as const;

export function Material({ essay, open, close }: Props & { open: boolean; close: () => void }) {
	const { run, busy, problem } = useAct();
	const [kind, setKind] = useState<"interview" | "briefing">("interview");
	const [text, setText] = useDraft(`material-${essay.id}`, "");
	return (
		<Dialog open={open} onOpenChange={(to) => !to && close()}>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Add your own material</DialogTitle>
					<DialogDescription>
						The writer treats it as a checked source. Leave out names of people who have not agreed
						to be quoted.
					</DialogDescription>
				</DialogHeader>
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="material-kind">What it is</FieldLabel>
						<Choice id="material-kind" value={kind} options={MATERIAL} onChange={setKind} />
						{essay.sources.includes(`${kind}.md`) && (
							<FieldDescription>
								There is one already. What you add now takes its place.
							</FieldDescription>
						)}
					</Field>
					<Field>
						<FieldLabel htmlFor="material-text">The text</FieldLabel>
						<Textarea
							id="material-text"
							rows={9}
							className="max-h-[50svh]"
							value={text}
							onChange={(e) => setText(e.target.value)}
						/>
					</Field>
					<FieldError>{problem}</FieldError>
				</FieldGroup>
				<DialogFooter>
					<Button variant="ghost" onClick={close}>
						Cancel
					</Button>
					<Button
						disabled={busy || !text.trim()}
						onClick={async () => {
							const saved = await run(
								() => addSource({ data: { essayId: essay.id, kind, text } }),
								["Your material is added"],
							);
							if (!saved) return;
							setText("");
							close();
						}}
					>
						Add it
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

// ─── Evidence ────────────────────────────────────────────────────────────────

const VERDICT = {
	holds: { says: "The claim holds", Icon: CircleCheck, tone: "text-good" },
	"holds-with-changes": {
		says: "The claim holds if it is changed",
		Icon: TriangleAlert,
		tone: "text-waits",
	},
	"does-not-hold": { says: "The claim does not hold", Icon: CircleX, tone: "text-destructive" },
} as const;

/** How the desk understood the angle and the comments, so a mistake shows before the research. */
function Brief({ essay }: Props) {
	const brief = essay.assignment;
	if (!brief) return null;
	return (
		<div lang="sv" className="grid max-w-3xl gap-3 font-read text-base leading-relaxed">
			{paragraphs(brief.thesis).map((p) => (
				<p key={p}>{setQuotes(p)}</p>
			))}
			{brief.requirements && (
				<ul className="grid list-disc gap-1.5 ps-5">
					{brief.requirements.split("\n").map((r) => (
						<li key={r}>{setQuotes(r)}</li>
					))}
				</ul>
			)}
		</div>
	);
}

export function Evidence({ essay, addMaterial }: Props & { addMaterial: () => void }) {
	const { run, busy, problem } = useAct();
	const [note, setNote, forget] = useDraft(`evidence-${essay.id}`, "");
	const page = essay.evidence;
	if (!page)
		return (
			<Section title="The brief it is checked against" className="mx-auto max-w-3xl">
				<Brief essay={essay} />
			</Section>
		);
	const say = async (answer: "go" | "go-changed" | "change") => {
		if (await run(() => answerEvidence({ data: { essayId: essay.id, answer, note } }))) forget();
	};
	const { says, Icon, tone } = VERDICT[page.verdict];
	const asks = essay.state === "evidence-ready";
	return (
		<div className="mx-auto grid max-w-3xl gap-9">
			<header className="grid gap-3">
				<h2 className="flex items-center gap-2 font-semibold text-xl">
					<Icon className={`size-5 shrink-0 ${tone}`} />
					{says}
				</h2>
				<p className="text-base leading-relaxed">{page.summary}</p>
				{page.proposedChange && (
					<Alert className="mt-1 px-4 py-3">
						<AlertTitle>Proposed change</AlertTitle>
						<AlertDescription className="text-foreground leading-relaxed">
							{page.proposedChange}
						</AlertDescription>
					</Alert>
				)}
				<Fold
					title={
						essay.assignment?.afterEvidence
							? "The brief the writer got"
							: "The brief it was checked against"
					}
				>
					<Brief essay={essay} />
				</Fold>
			</header>
			<Section title="What an opponent would say">
				<div className="grid gap-3 border-s-2 ps-5 font-read text-base leading-relaxed">
					{paragraphs(page.opponent).map((p) => (
						<p key={p}>{p}</p>
					))}
				</div>
			</Section>
			<Section title="Best finds">
				<ul className="divide-y rounded-lg border">
					{page.finds.map((f) => (
						<li key={f.what} className="grid gap-1 px-4 py-3 leading-relaxed">
							<p>
								<Linked text={f.what} />
							</p>
							<p className="text-muted-foreground [overflow-wrap:anywhere]">
								{f.why} <Linked text={f.source} />
							</p>
						</li>
					))}
				</ul>
			</Section>
			{page.weakSpots.length > 0 && (
				<Section title="Weak spots">
					<ul className="grid list-disc gap-1.5 ps-5 leading-relaxed">
						{page.weakSpots.map((w) => (
							<li key={w}>
								<Linked text={w} />
							</li>
						))}
					</ul>
				</Section>
			)}
			{page.interview && (
				<Section title="Someone to talk to">
					<p className="leading-relaxed">
						<strong className="font-semibold">{page.interview.who.replace(/\.$/, "")}.</strong>{" "}
						{page.interview.why}
					</p>
					<ol
						lang="sv"
						className="grid list-decimal gap-1.5 ps-5 font-read text-base leading-relaxed"
					>
						{page.interview.questions.map((q) => (
							<li key={q}>{setQuotes(q)}</li>
						))}
					</ol>
					{asks && (
						<Button variant="outline" size="sm" className="w-fit" onClick={addMaterial}>
							<FilePlus />
							{essay.sources.length > 0 ? "Your material is added" : "Add the interview"}
						</Button>
					)}
				</Section>
			)}
			{asks && (
				<div className="sticky bottom-0 -mb-4 bg-linear-to-t from-75% from-background to-transparent pt-8 pb-4 sm:-mb-6">
					<Write
						label="Comment on the evidence"
						placeholder="What the writer should know"
						rows={1}
						box="shadow-md"
						className="min-h-10"
						value={note}
						onChange={setNote}
						onSubmit={() => say(page.proposedChange ? "go-changed" : "go")}
					>
						<Button size="sm" variant="ghost" disabled={busy} onClick={() => say("change")}>
							Back to the angles
						</Button>
						{page.proposedChange && (
							<Button size="sm" variant="ghost" disabled={busy} onClick={() => say("go")}>
								Write it as it was
							</Button>
						)}
						<Button
							size="sm"
							disabled={busy}
							onClick={() => say(page.proposedChange ? "go-changed" : "go")}
						>
							{page.proposedChange ? "Write it with the change" : "Write it"}
						</Button>
					</Write>
					<FieldError className="mt-2">{problem}</FieldError>
				</div>
			)}
		</div>
	);
}

// ─── Changes ─────────────────────────────────────────────────────────────────

type Case = EssayPage["answered"][number];
const Said = ({ of, children }: { of: Case; children?: ReactNode }) => (
	<Card className="gap-3">
		<CardHeader>
			<p data-kind={of.kind} className="flex items-center gap-2 font-medium text-pencil">
				<Dot kind={of.kind} />
				{KIND[of.kind]}
			</p>
			<p className="whitespace-pre-line font-medium leading-relaxed">{of.comment}</p>
			<p className="text-muted-foreground leading-relaxed">{of.reply}</p>
		</CardHeader>
		{children}
	</Card>
);

type ChangesProps = Props & { told: (notice: string) => void; aside: ReactNode };
export function Changes({ essay, told, aside }: ChangesProps) {
	const { run, busy, problem } = useAct();
	const proposed = essay.patches.filter((p) => p.status === "proposed");
	const blocked = essay.patches.filter((p) => p.status === "blocked" && p.caseId !== null);
	const [refused, setRefused, forget] = useDraft<Record<number, string>>(
		`changes-${essay.id}-${essay.text?.versionId}`,
		{},
	);
	const comments = new Map([...essay.answered, ...essay.comments].map((c) => [c.id, c]));
	const silent = essay.answered.filter((c) => !proposed.some((p) => p.caseId === c.id));
	const sisters = proposed.filter((p) => p.caseId === null);
	const item = (p: (typeof proposed)[number]) => {
		const no = refused[p.id];
		return (
			<CardContent key={p.id} className="grid gap-2.5">
				<Proof before={p.original} after={p.replacement} dim={no !== undefined} />
				<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<p className="min-w-0 flex-1 basis-56 text-muted-foreground">
						{p.reason}{" "}
						{p.meaningChanged && (
							<strong className="font-medium text-foreground">
								The sentence now says something else than before.
							</strong>
						)}
					</p>
					<ToggleGroup
						size="sm"
						variant="outline"
						spacing={0}
						aria-label="This change"
						value={[no === undefined ? "take" : "keep"]}
						onValueChange={([to]) => {
							if (!to) return;
							const { [p.id]: _, ...rest } = refused;
							setRefused(to === "take" ? rest : { ...rest, [p.id]: "" });
						}}
					>
						<ToggleGroupItem
							value="take"
							className="aria-pressed:bg-good/12 aria-pressed:text-good dark:aria-pressed:bg-good/15"
						>
							Take it
						</ToggleGroupItem>
						<ToggleGroupItem
							value="keep"
							className="aria-pressed:bg-destructive/10 aria-pressed:text-destructive"
						>
							No
						</ToggleGroupItem>
					</ToggleGroup>
				</div>
				{no !== undefined && (
					<Write
						label="What is wrong with the change"
						placeholder="What is still wrong (empty means keep the old wording)"
						rows={2}
						value={no}
						onChange={(text) => setRefused({ ...refused, [p.id]: text })}
					/>
				)}
			</CardContent>
		);
	};
	const taken = proposed.filter((p) => refused[p.id] === undefined).length;
	const send = async () => {
		const answers = proposed.map((p) => ({
			id: p.id,
			take: refused[p.id] === undefined,
			comment: refused[p.id] ?? "",
		}));
		const result = await run(() => answerPatches({ data: { essayId: essay.id, answers } }));
		if (!result) return;
		forget();
		told(
			result.refused.length
				? `${result.refused.length} of the changes could not be made (${result.refused.join("; ")}). Their comments are open again.`
				: "",
		);
	};
	return (
		<div className="mx-auto grid max-w-3xl gap-6">
			<div className="flex items-center justify-between gap-4">
				<h2 className="font-semibold text-xl">What came of your comments</h2>
				{aside}
			</div>
			{essay.answered
				.filter((c) => !silent.includes(c))
				.map((c) => (
					<Said key={c.id} of={c}>
						{proposed.filter((p) => p.caseId === c.id).map(item)}
					</Said>
				))}
			{silent.length > 0 && (
				<Section title="Answered without a change">
					{silent.map((c) => (
						<Said key={c.id} of={c} />
					))}
				</Section>
			)}
			{sisters.length > 0 && (
				<Section title="The same faults elsewhere in the text">
					<Card>{sisters.map(item)}</Card>
				</Section>
			)}
			{blocked.length > 0 && (
				<Section title="Stopped by the guards">
					<Card>
						{blocked.map((p) => (
							<CardContent key={p.id} className="grid gap-2.5">
								<Proof before={p.original} after={p.replacement} dim />
								<p className="text-muted-foreground">
									{comments.get(p.caseId ?? 0)?.comment} Not offered because: {p.blockedFor}
								</p>
							</CardContent>
						))}
					</Card>
				</Section>
			)}
			<div className="sticky bottom-4 flex flex-wrap items-center justify-end gap-3 justify-self-end rounded-xl border bg-popover p-2 shadow-lg sm:ps-4">
				{proposed.length > 0 && (
					<span className="text-muted-foreground max-sm:hidden">
						{taken} of {proposed.length} taken
					</span>
				)}
				<Button disabled={busy} onClick={send}>
					{proposed.length === 0
						? "Back to the text"
						: `Make ${taken} ${taken === 1 ? "change" : "changes"} and go back to the text`}
				</Button>
				<FieldError className="basis-full">{problem}</FieldError>
			</div>
		</div>
	);
}

// ─── Cover ───────────────────────────────────────────────────────────────────

const FAULT: Record<string, string> = {
	"womans-hair": "Uncovered hair",
	cross: "A cross",
	"text-or-script": "Writing in the picture",
	"hands-or-anatomy": "Hands or bodies",
	"wrong-rite": "The rite is wrong",
	staged: "Looks staged",
	"mark-in-corner": "A mark in a corner",
	"looks-like-prophet-or-companion": "Could be taken for a prophet or a Companion",
	other: "Other",
};

export function Covers({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const [reason, setReason] = useDraft(`covers-${essay.id}`, "");
	const shown = essay.covers.filter((c) => c.status !== "refused");
	const making = essay.busy.some((j) => j.kind === "cover");
	const send = async () => {
		if (making) return;
		if (await run(() => newCovers({ data: { essayId: essay.id, reason } }))) setReason("");
	};
	return (
		<div className="mx-auto grid max-w-6xl gap-6">
			{shown.length === 0 && (
				<Empty className="min-h-72">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<ImageIcon />
						</EmptyMedia>
						<EmptyTitle>{making ? "Two covers are being made" : "No covers yet"}</EmptyTitle>
						<EmptyDescription>It takes about ten minutes.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			)}
			<div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] items-start gap-5">
				{shown.map((c) => (
					<Cover key={c.id} cover={c} picked={c.id === essay.coverId} />
				))}
			</div>
			<div className="max-w-2xl">
				<Write
					label="What is wrong with the pictures"
					placeholder="If none of them will do, say why"
					rows={2}
					value={reason}
					onChange={setReason}
					onSubmit={send}
				>
					<Button size="sm" variant="outline" disabled={busy || making} onClick={send}>
						Make two new ones
					</Button>
				</Write>
				<FieldError className="mt-2">{problem}</FieldError>
			</div>
		</div>
	);
}

type Fault = NonNullable<EssayPage["covers"][number]["check"]>["problems"][number];
const Faults = ({ of }: { of: Fault[] }) => (
	<ul className="grid gap-1 leading-relaxed">
		{of.map((p) => (
			<li key={p.what + p.detail}>
				<strong className="font-medium">{FAULT[p.what]}.</strong> {p.detail}
			</li>
		))}
	</ul>
);

function Cover({ cover, picked }: { cover: EssayPage["covers"][number]; picked: boolean }) {
	const { run, busy, problem } = useAct();
	const [alt, setAlt, forgetAlt] = useDraft(`alt-${cover.id}`, cover.alt);
	const [caption, setCaption, forgetCaption] = useDraft(`caption-${cover.id}`, cover.caption);
	const [change, setChange] = useDraft(`change-${cover.id}`, "");
	if (cover.status === "making" || cover.status === "failed")
		return (
			<Card>
				<CardContent className="grid gap-1 leading-relaxed">
					<p className={cover.status === "failed" ? "font-medium text-destructive" : "font-medium"}>
						{cover.status === "failed" ? "This picture failed" : "Being made"}
					</p>
					<p className="text-muted-foreground">
						{cover.idea} {cover.error}
					</p>
				</CardContent>
			</Card>
		);
	const source = `/api/cover/${cover.id}`;
	const faults = cover.check?.problems ?? [];
	const serious = faults.filter((p) => p.serious);
	const small = faults.filter((p) => !p.serious);
	const id = (name: string) => `${name}-${cover.id}`;
	const alter = async () => {
		if (change.trim() && (await run(() => changeCover({ data: { id: cover.id, change } }))))
			setChange("");
	};
	const pick = async () => {
		if (!(await run(() => pickCover({ data: { id: cover.id, alt, caption } })))) return;
		forgetAlt();
		forgetCaption();
	};
	return (
		<Card
			data-picked={picked}
			className="data-[picked=true]:ring-2 data-[picked=true]:ring-foreground"
		>
			<img src={source} alt={cover.alt} width={1536} height={1024} className="h-auto w-full" />
			<CardContent className="grid gap-5">
				<div className="grid items-start gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
					<figure className="grid gap-1">
						<img src={source} alt="" className="aspect-5/2 w-full rounded-sm object-cover" />
						<figcaption className="text-muted-foreground text-xs">
							As the front page cuts it
						</figcaption>
					</figure>
					<p className="leading-relaxed">{cover.idea}</p>
				</div>
				{serious.length > 0 && (
					<Alert variant="destructive">
						<TriangleAlert />
						<AlertDescription>
							<Faults of={serious} />
						</AlertDescription>
					</Alert>
				)}
				{small.length > 0 && (
					<Fold title={small.length === 1 ? "One small remark" : `${small.length} small remarks`}>
						<Faults of={small} />
					</Fold>
				)}
				<InputGroup className={WAITING}>
					<InputGroupInput
						aria-label="Change something"
						placeholder="What to change in it"
						value={change}
						onChange={(e) => setChange(e.target.value)}
						onKeyDown={(e) => e.key === "Enter" && alter()}
					/>
					<InputGroupAddon align="inline-end">
						<InputGroupButton disabled={busy || !change.trim()} onClick={alter}>
							Make the change
						</InputGroupButton>
					</InputGroupAddon>
				</InputGroup>
				<FieldGroup className="gap-4">
					<Field>
						<FieldLabel htmlFor={id("caption")}>Caption</FieldLabel>
						<Input
							id={id("caption")}
							lang="sv"
							value={caption}
							onChange={(e) => setCaption(e.target.value)}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor={id("alt")}>What it shows, for those who cannot see it</FieldLabel>
						<Textarea
							id={id("alt")}
							lang="sv"
							rows={2}
							value={alt}
							onChange={(e) => setAlt(e.target.value)}
						/>
					</Field>
				</FieldGroup>
			</CardContent>
			<CardFooter className="justify-between gap-3">
				<FieldError>{problem}</FieldError>
				<Button
					className="ms-auto"
					variant={picked ? "outline" : "default"}
					disabled={busy || !alt.trim() || !caption.trim()}
					onClick={pick}
				>
					{picked ? "Save the words" : "Use this picture"}
				</Button>
			</CardFooter>
		</Card>
	);
}

// ─── What was done without the owner ─────────────────────────────────────────

/** What came of each comment, when the whole essay was written again from them. */
export function Replies({ essay }: Props) {
	const n = essay.rewrittenFrom.length;
	if (n === 0) return null;
	return (
		<Drawer
			title="Written again from your comments"
			description="Each comment, and what the writer did with it."
			trigger={
				<Button variant="outline" size="sm" className="bg-background">
					<MessageSquare /> What came of {n === 1 ? "your comment" : `your ${n} comments`}
				</Button>
			}
		>
			{essay.rewrittenFrom.map((c) => (
				<div className="grid gap-1.5 leading-relaxed" key={c.id}>
					{c.quote && (
						<p lang="sv" className="font-read text-muted-foreground">
							»{c.quote}«
						</p>
					)}
					<p className="font-medium">{c.comment}</p>
					<p>{c.reply}</p>
				</div>
			))}
		</Drawer>
	);
}

/** What the desk changed after the last review. Shown so that nothing is done in silence. */
export function Settled({ essay }: Props) {
	if (essay.settled.length === 0) return null;
	const made = essay.settled.filter((p) => !p.blockedFor).length;
	const stopped = essay.settled.length - made;
	return (
		<Drawer
			title={
				made === 1 ? "One change after the last review" : `${made} changes after the last review`
			}
			description={stopped > 0 ? `${stopped} more stopped by the guards.` : undefined}
			trigger={
				<Button variant="outline" size="sm" className="bg-background">
					{made} late {made === 1 ? "change" : "changes"}
				</Button>
			}
		>
			{essay.settled.map((p) => (
				<div className="grid gap-2" key={p.id}>
					<Proof before={p.original} after={p.replacement} dim={Boolean(p.blockedFor)} />
					<p className="text-muted-foreground leading-relaxed">
						{p.reason}
						{p.blockedFor && ` Not made because: ${p.blockedFor}.`}
					</p>
				</div>
			))}
		</Drawer>
	);
}

/** The checks' answer in a word, with the rest behind it. */
export function CheckState({ essay }: Props) {
	const must = essay.checks.filter((c) => !c.ok && c.blocking).length;
	const remarks = essay.checks.filter((c) => !(c.ok || c.blocking)).length;
	return (
		<Drawer
			title="Checks"
			trigger={
				<Button variant="outline" size="sm" className="bg-background">
					{must > 0 ? (
						<CircleX className="text-destructive" />
					) : (
						<CircleCheck className={essay.checks.length ? "text-good" : "opacity-40"} />
					)}
					{must > 0
						? `${must} must be fixed`
						: essay.checks.length === 0
							? "Checks have not run"
							: remarks > 0
								? `Checks passed, ${remarks} ${remarks === 1 ? "remark" : "remarks"}`
								: "Checks passed"}
				</Button>
			}
		>
			<Checks essay={essay} />
		</Drawer>
	);
}

function Checks({ essay }: Props) {
	if (essay.checks.length === 0)
		return <p className="text-muted-foreground">The checks have not run on this version yet.</p>;
	const order = (c: EssayPage["checks"][number]) => (c.ok ? 2 : c.blocking ? 0 : 1);
	return (
		<ul className="grid gap-2.5">
			{[...essay.checks]
				.sort((a, b) => order(a) - order(b))
				.map((c) => (
					<li key={c.id} className="flex gap-2">
						{c.ok ? (
							<CircleCheck className="mt-0.5 size-4 shrink-0 text-good" />
						) : (
							<TriangleAlert
								className={`mt-0.5 size-4 shrink-0 ${c.blocking ? "text-destructive" : "text-waits"}`}
							/>
						)}
						<div className="grid min-w-0 flex-1 gap-2">
							<span className={!c.ok && c.blocking ? "font-medium text-destructive" : undefined}>
								{c.name}
								{!c.ok && c.blocking && ", must be fixed"}
							</span>
							{!c.ok && (
								<Fold title="What it found" open={c.blocking}>
									<pre className="whitespace-pre-wrap rounded-md bg-muted p-3 text-xs leading-relaxed [overflow-wrap:anywhere]">
										{c.detail}
									</pre>
								</Fold>
							)}
						</div>
					</li>
				))}
		</ul>
	);
}

/** A month later: what is worth going on with. */
export function LookBack({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const [text, setText, forget] = useDraft(`look-back-${essay.id}`, "");
	const say = async (words: string) => {
		if (await run(() => lookBack({ data: { essayId: essay.id, text: words.trim() } }))) forget();
	};
	return (
		<Card className="mx-auto mb-6 max-w-3xl">
			<CardHeader>
				<CardTitle>A month has passed</CardTitle>
				<p className="text-muted-foreground leading-relaxed">
					Read it once more. What did readers write, what did it leave open, and is there a next
					essay in it?
				</p>
			</CardHeader>
			<CardContent>
				<Write
					label="What the next essay would be about"
					placeholder="What the next essay would be about"
					rows={3}
					value={text}
					onChange={setText}
				>
					<Button size="sm" variant="ghost" disabled={busy} onClick={() => say("")}>
						Nothing to add
					</Button>
					<Button size="sm" disabled={busy || !text.trim()} onClick={() => say(text)}>
						Start a follow-up
					</Button>
				</Write>
				<FieldError className="mt-2">{problem}</FieldError>
			</CardContent>
		</Card>
	);
}

// ─── Publishing ──────────────────────────────────────────────────────────────

const SUBJECTS = CATEGORIES.map((c) => ({ value: c, label: c }));

/** The essay as its card on the front page. */
const Front = (props: {
	coverId: number | null;
	title: string;
	description: string;
	category: string;
}) => (
	<figure lang="sv" className="overflow-hidden rounded-xl bg-paper text-paper-ink">
		{props.coverId && (
			<img src={`/api/cover/${props.coverId}`} alt="" className="aspect-5/2 w-full object-cover" />
		)}
		<figcaption className="grid gap-2 p-5 sm:p-7">
			{props.category && <span className="text-paper-quiet text-sm">{props.category}</span>}
			<span className="text-balance font-display font-medium text-3xl leading-tight">
				{props.title}
			</span>
			<span className="font-read text-base text-paper-quiet leading-relaxed">
				{props.description}
			</span>
		</figcaption>
	</figure>
);

export function Publish({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const text = essay.text;
	const asSaved = {
		title: text?.title ?? "",
		description: text?.description ?? "",
		category: essay.category,
	};
	const [details, setDetails, forget] = useDraft(`details-${text?.versionId}`, asSaved);
	const { title, description, category } = details;
	const [slug, setSlug] = useState(essay.slug);
	if (!text) return null;
	const changed = JSON.stringify(details) !== JSON.stringify(asSaved);
	const blank = !(title.trim() && description.trim());
	const out = essay.publishedAt !== null;
	const others = [...new Set(essay.pending?.commits ?? [])];
	const save = async () => {
		const subject = CATEGORIES.find((c) => c === category) ?? "";
		const saved = await run(
			() => saveDetails({ data: { essayId: essay.id, title, description, category: subject } }),
			["Saved. The checks run again."],
		);
		if (saved) forget();
	};
	return (
		<div className="mx-auto grid max-w-5xl items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
			<div className="grid gap-6">
				<Front coverId={essay.coverId} {...details} />
				<FieldGroup>
					<Field>
						<FieldLabel htmlFor="title">Title</FieldLabel>
						<Input
							id="title"
							lang="sv"
							maxLength={200}
							value={title}
							onChange={(e) => setDetails({ ...details, title: e.target.value })}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="description">Description</FieldLabel>
						<Textarea
							id="description"
							lang="sv"
							rows={4}
							maxLength={1000}
							value={description}
							onChange={(e) => setDetails({ ...details, description: e.target.value })}
						/>
					</Field>
					<div className="grid gap-5 sm:grid-cols-2">
						<Field>
							<FieldLabel htmlFor="subject">Subject</FieldLabel>
							<Choice
								id="subject"
								placeholder="Choose a subject"
								options={SUBJECTS}
								value={category as (typeof CATEGORIES)[number]}
								onChange={(to) => setDetails({ ...details, category: to })}
							/>
						</Field>
						{!out && (
							<Field>
								<FieldLabel htmlFor="address">Address</FieldLabel>
								<InputGroup>
									<InputGroupAddon>
										<InputGroupText>islam.se/</InputGroupText>
									</InputGroupAddon>
									<InputGroupInput
										id="address"
										className="ps-0!"
										value={slug}
										spellCheck={false}
										onChange={(e) => setSlug(e.target.value)}
										// The address as it will be, before anyone can press publish.
										onBlur={() => setSlug(slugify(slug) || essay.slug)}
									/>
								</InputGroup>
							</Field>
						)}
					</div>
					{changed && (
						<div className="flex gap-2">
							<Button variant="outline" disabled={busy || blank} onClick={save}>
								Save
							</Button>
							<Button variant="ghost" disabled={busy} onClick={() => setDetails(asSaved)}>
								As it was
							</Button>
						</div>
					)}
				</FieldGroup>
			</div>
			<Card className="lg:sticky lg:top-28">
				<CardHeader>
					<CardTitle>{out ? "Published" : "Ready to publish"}</CardTitle>
					{out && (
						<p className="text-muted-foreground leading-relaxed">
							<a href={`https://islam.se/${essay.slug}/`} className="link">
								islam.se/{essay.slug}
							</a>
							{essay.asPublished && !changed
								? " is live, as you see it here."
								: " has an earlier version."}
						</p>
					)}
				</CardHeader>
				<CardContent className="grid gap-5">
					<Checks essay={essay} />
					{essay.pending?.blocked && (
						<Alert variant="destructive">
							<AlertDescription>{essay.pending.blocked}</AlertDescription>
						</Alert>
					)}
					{others.length > 0 && (
						<Fold
							title={`${others.length} other ${others.length === 1 ? "change goes" : "changes go"} live with it`}
						>
							<ul className="grid list-disc gap-1 ps-5 text-muted-foreground leading-relaxed">
								{others.map((c) => (
									<li key={c}>{c}</li>
								))}
							</ul>
						</Fold>
					)}
					{essay.publication && essay.publication.status !== "live" && (
						<p
							className={
								essay.publication.status === "failed" ? "text-destructive" : "text-muted-foreground"
							}
						>
							{essay.publication.message}
						</p>
					)}
				</CardContent>
				{!(essay.asPublished && !changed) && (
					<CardFooter className="grid gap-2">
						<Button
							size="lg"
							disabled={busy || changed || essay.state === "publishing"}
							onClick={() =>
								run(() =>
									publish({
										data: { essayId: essay.id, versionId: text.versionId, mark: text.mark, slug },
									}),
								)
							}
						>
							{essay.state === "publishing"
								? "Publishing"
								: out
									? "Publish the correction"
									: "Publish on islam.se now"}
						</Button>
						{changed && (
							<p className="text-muted-foreground">
								{blank
									? "The essay needs a title and a description."
									: "Save your changes first. The checks run again on the new text."}
							</p>
						)}
						<FieldError>{problem}</FieldError>
					</CardFooter>
				)}
			</Card>
		</div>
	);
}
