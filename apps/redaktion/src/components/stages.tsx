import { useState } from "react";
import { setQuotes } from "../desk/anchor.ts";
import { CATEGORIES } from "../desk/article.ts";
import { ESSAY_TYPE_LABELS } from "../desk/contracts.ts";
import { diffWords } from "../desk/diff.ts";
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
import { EssayLinks, Linked, Problem, useAct } from "./ui.tsx";

type Props = { essay: EssayPage };

// ─── The approach ────────────────────────────────────────────────────────────

export function Angles({ essay }: Props) {
	const latest = Math.max(0, ...essay.angles.map((a) => a.round));
	const now = essay.angles.filter((a) => a.round === latest);
	const before = essay.angles.filter((a) => a.round !== latest);
	const working = essay.busy.some((j) => j.kind === "angles");
	return (
		<div className="angles-page">
			{essay.idea && (
				<section className="from-idea">
					<p className="claim">{essay.idea.claim}</p>
					<p className="quiet">
						{essay.idea.seedText !== essay.idea.claim && `Starts from: ${essay.idea.seedText} `}
						{essay.idea.standing && `In the tradition: ${essay.idea.standing}`}
					</p>
				</section>
			)}
			<div className="angles">
				{now.map((a) => (
					<Angle key={a.id} essay={essay} angle={a} disabled={working} />
				))}
			</div>
			<Talk essay={essay} working={working} />
			<Material essay={essay} />
			{before.length > 0 && (
				<details>
					<summary>Angles from earlier rounds</summary>
					<div className="angles">
						{before.map((a) => (
							<Angle key={a.id} essay={essay} angle={a} disabled={working} />
						))}
					</div>
				</details>
			)}
		</div>
	);
}

function Angle({
	essay,
	angle,
	disabled,
}: Props & { angle: EssayPage["angles"][number]; disabled: boolean }) {
	const { run, busy, problem } = useAct();
	const [note, setNote] = useState("");
	return (
		<article className="angle">
			<h2>{angle.name}</h2>
			<p>{angle.claim}</p>
			<div className="opening" lang="sv">
				{angle.opening.split(/\n\s*\n/).map((p) => (
					<p key={p}>{setQuotes(p)}</p>
				))}
			</div>
			<dl>
				<dt>Hardest objection</dt>
				<dd>{angle.objection}</dd>
				<dt>Leaves out</dt>
				<dd>{angle.leavesOut}</dd>
				<dt>Would rest on</dt>
				<dd>
					<ul className="plain">
						{angle.sources.map((s) => (
							<li key={s}>
								<Linked text={s} />
							</li>
						))}
					</ul>
				</dd>
				{angle.buildsOn.length > 0 && (
					<>
						<dt>Builds on</dt>
						<dd>
							<EssayLinks to={angle.buildsOn} />
						</dd>
					</>
				)}
				<dt>Kind</dt>
				<dd>{ESSAY_TYPE_LABELS[angle.type]}</dd>
			</dl>
			<textarea
				rows={2}
				aria-label={`What to keep in mind with ${angle.name}`}
				placeholder="Anything to change while writing it"
				value={note}
				onChange={(e) => setNote(e.target.value)}
			/>
			<button
				type="button"
				className="do"
				disabled={busy || disabled}
				onClick={() =>
					run(() => chooseAngle({ data: { essayId: essay.id, angleId: angle.id, note } }))
				}
			>
				Check the evidence for this one
			</button>
			<Problem>{problem}</Problem>
		</article>
	);
}

function Talk({ essay, working }: Props & { working: boolean }) {
	const { run, busy, problem } = useAct();
	const [text, setText] = useState("");
	return (
		<section className="talk">
			<h2>About the approach</h2>
			<ol>
				{essay.messages.map((m) => (
					<li key={m.id} className={m.author}>
						{m.text}
					</li>
				))}
			</ol>
			<textarea
				rows={3}
				aria-label="Comment on the angles"
				placeholder="What you like, what you would combine, what is missing"
				value={text}
				onChange={(e) => setText(e.target.value)}
			/>
			<button
				type="button"
				disabled={busy || working || !text.trim()}
				onClick={async () => {
					if (await run(() => commentOnAngles({ data: { essayId: essay.id, text } }))) setText("");
				}}
			>
				Ask for new angles
			</button>
			<Problem>{problem}</Problem>
		</section>
	);
}

function Material({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const [kind, setKind] = useState<"interview" | "briefing">("interview");
	const [text, setText] = useState("");
	return (
		<details className="own" open={essay.sources.length > 0}>
			<summary>
				{essay.sources.length > 0
					? "Your own material is added"
					: "Add your own material: an interview or notes"}
			</summary>
			<p className="quiet">
				The writer treats it as a checked source. Leave out names of people who have not agreed to
				be quoted.
			</p>
			<label>
				What it is
				<select
					value={kind}
					onChange={(e) => setKind(e.target.value === "briefing" ? "briefing" : "interview")}
				>
					<option value="interview">An interview</option>
					<option value="briefing">Notes or a document</option>
				</select>
			</label>
			<label>
				The text
				<textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
			</label>
			<button
				type="button"
				disabled={busy || !text.trim()}
				onClick={async () => {
					if (await run(() => addSource({ data: { essayId: essay.id, kind, text } }))) setText("");
				}}
			>
				Add it
			</button>
			<Problem>{problem}</Problem>
		</details>
	);
}

// ─── Evidence ────────────────────────────────────────────────────────────────

const VERDICT = {
	holds: "The claim holds",
	"holds-with-changes": "The claim holds if it is changed",
	"does-not-hold": "The claim does not hold",
} as const;

/** How the desk understood the angle and the comments, so a mistake shows before the research. */
function Brief({ essay }: Props) {
	const brief = essay.assignment;
	if (!brief) return null;
	return (
		<div className="brief" lang="sv">
			{brief.thesis.split(/\n\s*\n/).map((p) => (
				<p key={p}>{setQuotes(p)}</p>
			))}
			{brief.requirements && (
				<ul>
					{brief.requirements.split("\n").map((r) => (
						<li key={r}>{setQuotes(r)}</li>
					))}
				</ul>
			)}
		</div>
	);
}

export function Evidence({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const [note, setNote] = useState("");
	const page = essay.evidence;
	if (!page) return <Brief essay={essay} />;
	const say = (answer: "go" | "go-changed" | "change") =>
		run(() => answerEvidence({ data: { essayId: essay.id, answer, note } }));
	return (
		<div className="evidence">
			<section>
				<h2>{VERDICT[page.verdict]}</h2>
				<p>{page.summary}</p>
				{page.proposedChange && (
					<p>
						<strong>Proposed change.</strong> {page.proposedChange}
					</p>
				)}
				<details className="own">
					<summary>
						{essay.assignment?.afterEvidence
							? "The brief the writer got"
							: "The brief it was checked against"}
					</summary>
					<Brief essay={essay} />
				</details>
			</section>
			<section className="opponent">
				<h2>What an opponent would say</h2>
				{page.opponent.split(/\n\s*\n/).map((p) => (
					<p key={p}>{p}</p>
				))}
			</section>
			<section>
				<h2>Best finds</h2>
				<ul className="finds">
					{page.finds.map((f) => (
						<li key={f.what}>
							<p>
								<Linked text={f.what} />
							</p>
							<p className="quiet">
								{f.why} <Linked text={f.source} />
							</p>
						</li>
					))}
				</ul>
			</section>
			{page.weakSpots.length > 0 && (
				<section>
					<h2>Weak spots</h2>
					<ul>
						{page.weakSpots.map((w) => (
							<li key={w}>
								<Linked text={w} />
							</li>
						))}
					</ul>
				</section>
			)}
			{page.interview && (
				<section>
					<h2>Someone to talk to</h2>
					<p>
						<strong>{page.interview.who.replace(/\.$/, "")}.</strong> {page.interview.why}
					</p>
					<ol lang="sv">
						{page.interview.questions.map((q) => (
							<li key={q}>{setQuotes(q)}</li>
						))}
					</ol>
					{essay.state === "evidence-ready" && <Material essay={essay} />}
				</section>
			)}
			{essay.state === "evidence-ready" && (
				<section className="answer">
					<textarea
						rows={3}
						aria-label="Comment on the evidence"
						placeholder="What the writer should know"
						value={note}
						onChange={(e) => setNote(e.target.value)}
					/>
					<p className="actions">
						{page.proposedChange && (
							<button
								type="button"
								className="do"
								disabled={busy}
								onClick={() => say("go-changed")}
							>
								Write it with the change
							</button>
						)}
						<button
							type="button"
							className={page.proposedChange ? undefined : "do"}
							disabled={busy}
							onClick={() => say("go")}
						>
							{page.proposedChange ? "Write it as it was" : "Write it"}
						</button>
						<button type="button" disabled={busy} onClick={() => say("change")}>
							Back to the angles
						</button>
					</p>
					<Problem>{problem}</Problem>
				</section>
			)}
		</div>
	);
}

// ─── Changes ─────────────────────────────────────────────────────────────────

const PIECE = { same: "span", gone: "del", new: "ins" } as const;
const Proof = ({ before, after }: { before: string; after: string }) => (
	<p className="proof" lang="sv">
		{diffWords(before, after).map((piece, i) => {
			const Tag = PIECE[piece.kind];
			// biome-ignore lint/suspicious/noArrayIndexKey: the pieces never move; their place is their name.
			return <Tag key={i}>{piece.text}</Tag>;
		})}
	</p>
);

export function Changes({ essay, told }: Props & { told: (notice: string) => void }) {
	const { run, busy, problem } = useAct();
	const proposed = essay.patches.filter((p) => p.status === "proposed");
	const blocked = essay.patches.filter((p) => p.status === "blocked" && p.caseId !== null);
	const [refused, setRefused] = useState<Record<number, string>>({});
	const comments = new Map([...essay.answered, ...essay.comments].map((c) => [c.id, c]));
	const silent = essay.answered.filter((c) => !proposed.some((p) => p.caseId === c.id));
	const sisters = proposed.filter((p) => p.caseId === null);
	const item = (p: (typeof proposed)[number]) => {
		const no = refused[p.id];
		return (
			<div className={`change ${no === undefined ? "" : "refused"}`} key={p.id}>
				<Proof before={p.original} after={p.replacement} />
				<p className="quiet">
					{p.reason}{" "}
					{p.meaningChanged && <strong>The sentence now says something else than before.</strong>}
				</p>
				<label className="take">
					<input
						type="checkbox"
						checked={no === undefined}
						onChange={(e) => {
							const { [p.id]: _, ...rest } = refused;
							setRefused(e.target.checked ? rest : { ...rest, [p.id]: "" });
						}}
					/>
					Take this change
				</label>
				{no !== undefined && (
					<textarea
						rows={2}
						aria-label="What is wrong with the change"
						placeholder="What is still wrong (empty means keep the old wording)"
						value={no}
						onChange={(e) => setRefused({ ...refused, [p.id]: e.target.value })}
					/>
				)}
			</div>
		);
	};
	const taken = proposed.length - Object.keys(refused).length;
	return (
		<div className="changes">
			{essay.answered
				.filter((c) => !silent.includes(c))
				.map((c) => (
					<section key={c.id} className={`answered kind-${c.kind}`}>
						<p className="said lines">{c.comment}</p>
						<p>{c.reply}</p>
						{proposed.filter((p) => p.caseId === c.id).map(item)}
					</section>
				))}
			{silent.length > 0 && (
				<section>
					<h2>Answered without a change</h2>
					{silent.map((c) => (
						<div key={c.id} className={`answered kind-${c.kind}`}>
							<p className="said lines">{c.comment}</p>
							<p>{c.reply}</p>
						</div>
					))}
				</section>
			)}
			{sisters.length > 0 && (
				<section>
					<h2>The same faults elsewhere in the text</h2>
					{sisters.map(item)}
				</section>
			)}
			{blocked.length > 0 && (
				<section>
					<h2>Stopped by the guards</h2>
					{blocked.map((p) => (
						<div key={p.id} className="change refused">
							<Proof before={p.original} after={p.replacement} />
							<p className="quiet">
								{comments.get(p.caseId ?? 0)?.comment} Not offered because: {p.blockedFor}
							</p>
						</div>
					))}
				</section>
			)}
			<p className="actions sticky">
				<button
					type="button"
					className="do"
					disabled={busy}
					onClick={async () => {
						const result = await run(() =>
							answerPatches({
								data: {
									essayId: essay.id,
									answers: proposed.map((p) => ({
										id: p.id,
										take: refused[p.id] === undefined,
										comment: refused[p.id] ?? "",
									})),
								},
							}),
						);
						if (result)
							told(
								result.refused.length
									? `${result.refused.length} of the changes could not be made (${result.refused.join("; ")}). Their comments are open again.`
									: "",
							);
					}}
				>
					{proposed.length === 0
						? "Back to the text"
						: `Make ${taken} ${taken === 1 ? "change" : "changes"} and go back to the text`}
				</button>
			</p>
			<Problem>{problem}</Problem>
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
	const [reason, setReason] = useState("");
	const shown = essay.covers.filter((c) => c.status !== "refused");
	return (
		<div className="covers">
			{shown.map((c) => (
				<Cover key={c.id} cover={c} picked={c.id === essay.coverId} />
			))}
			<section className="answer">
				<textarea
					rows={2}
					aria-label="What is wrong with the pictures"
					placeholder="If none of them will do, say why"
					value={reason}
					onChange={(e) => setReason(e.target.value)}
				/>
				<button
					type="button"
					disabled={busy || essay.busy.some((j) => j.kind === "cover")}
					onClick={async () => {
						if (await run(() => newCovers({ data: { essayId: essay.id, reason } }))) setReason("");
					}}
				>
					Make two new ones
				</button>
				<Problem>{problem}</Problem>
			</section>
		</div>
	);
}

type Fault = NonNullable<EssayPage["covers"][number]["check"]>["problems"][number];
const Faults = ({ of }: { of: Fault[] }) =>
	of.length > 0 && (
		<ul className="problems">
			{of.map((p) => (
				<li key={p.what + p.detail}>
					<strong>{FAULT[p.what]}.</strong> {p.detail}
				</li>
			))}
		</ul>
	);

function Cover({ cover, picked }: { cover: EssayPage["covers"][number]; picked: boolean }) {
	const { run, busy, problem } = useAct();
	const [alt, setAlt] = useState(cover.alt);
	const [caption, setCaption] = useState(cover.caption);
	const [change, setChange] = useState("");
	if (cover.status === "making") return <p className="quiet">Being made: {cover.idea}</p>;
	if (cover.status === "failed")
		return (
			<p className="error-text">
				This picture failed: {cover.idea} {cover.error}
			</p>
		);
	const source = `/api/cover/${cover.id}`;
	const faults = cover.check?.problems ?? [];
	const small = faults.filter((p) => !p.serious);
	return (
		<figure className={picked ? "cover picked" : "cover"}>
			<img src={source} alt={cover.alt} width={1536} height={1024} />
			<div className="crop">
				<img src={source} alt="" />
				<p className="quiet">As the front page cuts it</p>
			</div>
			<figcaption>
				<p>{cover.idea}</p>
				<Faults of={faults.filter((p) => p.serious)} />
				{small.length > 0 && (
					<details className="remarks">
						<summary>
							{small.length === 1 ? "One small remark" : `${small.length} small remarks`}
						</summary>
						<Faults of={small} />
					</details>
				)}
				<label>
					Change something
					<input
						value={change}
						onChange={(e) => setChange(e.target.value)}
						placeholder="Remove the lamp"
					/>
				</label>
				{change.trim() && (
					<button
						type="button"
						disabled={busy}
						onClick={async () => {
							if (await run(() => changeCover({ data: { id: cover.id, change } }))) setChange("");
						}}
					>
						Make the change
					</button>
				)}
				<label>
					What it shows, for those who cannot see it
					<textarea lang="sv" rows={2} value={alt} onChange={(e) => setAlt(e.target.value)} />
				</label>
				<label>
					Caption
					<input lang="sv" value={caption} onChange={(e) => setCaption(e.target.value)} />
				</label>
				<button
					type="button"
					className={picked ? undefined : "do"}
					disabled={busy || !alt.trim() || !caption.trim()}
					onClick={() => run(() => pickCover({ data: { id: cover.id, alt, caption } }))}
				>
					{picked ? "Save the words" : "Use this picture"}
				</button>
				<Problem>{problem}</Problem>
			</figcaption>
		</figure>
	);
}

// ─── Publishing ──────────────────────────────────────────────────────────────

/** What the desk changed after the last review. Shown so that nothing is done in silence. */
/** What came of each comment, when the whole essay was written again from them. */
export function Replies({ essay }: Props) {
	if (essay.rewrittenFrom.length === 0) return null;
	return (
		<details className="under-head" open>
			<summary>Written again from your comments</summary>
			{essay.rewrittenFrom.map((c) => (
				<div className="change" key={c.id}>
					<p>
						{c.quote && <span className="quiet">»{c.quote}« </span>}
						{c.comment}
					</p>
					<p className="quiet">{c.reply}</p>
				</div>
			))}
		</details>
	);
}

export function Settled({ essay }: Props) {
	if (essay.settled.length === 0) return null;
	const made = essay.settled.filter((p) => !p.blockedFor).length;
	return (
		<details className="under-head">
			<summary>
				{made === 1 ? "One change after the last review" : `${made} changes after the last review`}
				{made < essay.settled.length && `, ${essay.settled.length - made} stopped by the guards`}
			</summary>
			{essay.settled.map((p) => (
				<div className={p.blockedFor ? "change refused" : "change"} key={p.id}>
					<Proof before={p.original} after={p.replacement} />
					<p className="quiet">
						{p.reason}
						{p.blockedFor && ` Not made because: ${p.blockedFor}.`}
					</p>
				</div>
			))}
		</details>
	);
}

export function Checks({ essay }: Props) {
	if (essay.checks.length === 0)
		return <p className="quiet">The checks have not run on this version yet.</p>;
	const failed = essay.checks.filter((c) => !c.ok);
	const passed = essay.checks.filter((c) => c.ok);
	return (
		<div className="checks">
			{failed.map((c) => (
				<details key={c.id} open={c.blocking}>
					<summary className={c.blocking ? "error-text" : undefined}>
						{c.name}
						{c.blocking && ", must be fixed"}
					</summary>
					<pre>{c.detail}</pre>
				</details>
			))}
			{passed.length > 0 && (
				<p className="quiet">Passed: {passed.map((c) => c.name).join(", ")}.</p>
			)}
		</div>
	);
}

/** A month later: what is worth going on with. */
export function LookBack({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const [text, setText] = useState("");
	return (
		<section className="look-back">
			<h2>A month has passed</h2>
			<p>
				Read it once more. What did readers write, what did it leave open, and is there a next essay
				in it?
			</p>
			<textarea
				rows={4}
				value={text}
				aria-label="What the next essay would be about"
				placeholder="What the next essay would be about"
				onChange={(e) => setText(e.target.value)}
			/>
			<p className="actions">
				<button
					type="button"
					disabled={busy || !text.trim()}
					onClick={() => run(() => lookBack({ data: { essayId: essay.id, text: text.trim() } }))}
				>
					Start a follow-up
				</button>
				<button
					type="button"
					className="bare"
					disabled={busy}
					onClick={() => run(() => lookBack({ data: { essayId: essay.id, text: "" } }))}
				>
					Nothing to add
				</button>
			</p>
			<Problem>{problem}</Problem>
		</section>
	);
}

export function Publish({ essay }: Props) {
	const { run, busy, problem } = useAct();
	const text = essay.text;
	const [title, setTitle] = useState(text?.title ?? "");
	const [description, setDescription] = useState(text?.description ?? "");
	const [category, setCategory] = useState(essay.category);
	const [slug, setSlug] = useState(essay.slug);
	if (!text) return null;
	const changed =
		title !== text.title || description !== text.description || category !== essay.category;
	const out = essay.publishedAt !== null;
	return (
		<div className="publish">
			<section>
				<label>
					Title
					<input lang="sv" value={title} onChange={(e) => setTitle(e.target.value)} />
				</label>
				<label>
					Description
					<textarea
						lang="sv"
						rows={4}
						value={description}
						onChange={(e) => setDescription(e.target.value)}
					/>
				</label>
				<label>
					Subject
					<select value={category} onChange={(e) => setCategory(e.target.value)}>
						<option value="">Choose a subject</option>
						{CATEGORIES.map((c) => (
							<option key={c}>{c}</option>
						))}
					</select>
				</label>
				{changed && (
					<button
						type="button"
						disabled={busy}
						onClick={() =>
							run(() =>
								saveDetails({
									data: {
										essayId: essay.id,
										title,
										description,
										category: CATEGORIES.find((c) => c === category) ?? "",
									},
								}),
							)
						}
					>
						Save
					</button>
				)}
				{!out && (
					<label>
						Address
						<span className="address">
							islam.se/
							<input value={slug} spellCheck={false} onChange={(e) => setSlug(e.target.value)} />
						</span>
					</label>
				)}
			</section>
			<section>
				<h2>Checks</h2>
				<Checks essay={essay} />
			</section>
			{essay.pending && (essay.pending.commits.length > 0 || essay.pending.blocked) && (
				<section>
					<h2>What else goes live with it</h2>
					{essay.pending.blocked && <p className="problem">{essay.pending.blocked}</p>}
					<ul>
						{[...new Set(essay.pending.commits)].map((c) => (
							<li key={c}>{c}</li>
						))}
					</ul>
				</section>
			)}
			{essay.publication && essay.publication.status !== "live" && (
				<p className={essay.publication.status === "failed" ? "problem" : "quiet"}>
					{essay.publication.message}
				</p>
			)}
			{out && (
				<p>
					<a href={`https://islam.se/${essay.slug}/`}>islam.se/{essay.slug}</a>
					{essay.asPublished && !changed
						? " is live, as you see it here."
						: " has an earlier version."}
				</p>
			)}
			<button
				type="button"
				className="do"
				hidden={essay.asPublished && !changed}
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
			</button>
			{changed && (
				<p className="quiet">Save your changes first. The checks run again on the new text.</p>
			)}
			<Problem>{problem}</Problem>
		</div>
	);
}
