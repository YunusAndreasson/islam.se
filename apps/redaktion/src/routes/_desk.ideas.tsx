import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Job } from "../components/jobs.tsx";
import { EssayLinks, Problem, useAct } from "../components/ui.tsx";
import { ESSAY_TYPE_LABELS, ESSAY_TYPES, EssayType } from "../desk/contracts.ts";
import type { IdeaView } from "../desk/view.ts";
import { answerIdea, fetchIdeas, moreIdeas, ownIdea } from "../server/desk.ts";

export const Route = createFileRoute("/_desk/ideas")({
	loader: () => fetchIdeas(),
	component: Ideas,
});

const WHY_HERE: Record<string, string> = {
	wild: "Wild card, drawn from outside the ranking",
	split: "The two judges disagreed on this one",
};

function Ideas() {
	const { board, maybe, reserve, job } = Route.useLoaderData();
	const { run, busy, problem } = useAct();
	return (
		<div className="ideas">
			<header className="page-head">
				<h1>Ideas</h1>
				{job ? (
					<Job job={job} />
				) : (
					<button type="button" disabled={busy} onClick={() => run(() => moreIdeas())}>
						Find new ideas
					</button>
				)}
				<Problem>{problem}</Problem>
			</header>
			{board.length === 0 && !job && (
				<p>
					The board is empty. A new round takes about an hour, and the page changes by itself when
					it is done.
				</p>
			)}
			<div className="board">
				{board.map((idea) => (
					<Idea key={idea.id} idea={idea} />
				))}
			</div>
			<OwnIdea />
			{maybe.length > 0 && (
				<section>
					<h2>Perhaps later</h2>
					<div className="board">
						{maybe.map((idea) => (
							<Idea key={idea.id} idea={idea} />
						))}
					</div>
				</section>
			)}
			{reserve.length > 0 && (
				<details>
					<summary>{reserve.length} that did not make the board</summary>
					<ul className="reserve">
						{reserve.map((idea) => (
							<Reserve key={idea.id} idea={idea} />
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

function Idea({ idea }: { idea: IdeaView }) {
	const { run, busy, problem } = useAct();
	const navigate = useNavigate();
	const [reason, setReason] = useState(idea.ownerNote);
	const say = async (answer: "take" | "maybe" | "no") => {
		const result = await run(() => answerIdea({ data: { id: idea.id, answer, reason } }));
		if (result?.essayId)
			await navigate({ to: "/essays/$id", params: { id: String(result.essayId) } });
	};
	return (
		<article className="idea">
			{idea.slot && WHY_HERE[idea.slot] && <p className="why-here">{WHY_HERE[idea.slot]}</p>}
			<h2>{idea.title}</h2>
			<p className="claim">{idea.claim}</p>
			<dl>
				<dt>Starts from</dt>
				<dd>
					{idea.seedText} <Where at={idea.seedWhere} />
				</dd>
				<dt>What is new</dt>
				<dd>{idea.whyNew}</dd>
				<dt>What it challenges</dt>
				<dd>{idea.challenges}</dd>
				<dt>Who will object</dt>
				<dd>{idea.whoObjects}</dd>
				<dt>In the tradition</dt>
				<dd>{idea.standing}</dd>
				{idea.touches.length > 0 && (
					<>
						<dt>Touches</dt>
						<dd>
							<EssayLinks to={idea.touches} />
						</dd>
					</>
				)}
				<dt>Kind</dt>
				<dd>{ESSAY_TYPE_LABELS[idea.type]}</dd>
			</dl>
			<textarea
				aria-label={`What you think of ${idea.title}`}
				placeholder="Why, or what you would change"
				rows={2}
				value={reason}
				onChange={(e) => setReason(e.target.value)}
			/>
			<p className="actions">
				<button type="button" className="do" disabled={busy} onClick={() => say("take")}>
					{idea.prepared ? "Yes, show the angles" : "Yes, find angles"}
				</button>
				{idea.status !== "maybe" && (
					<button type="button" disabled={busy} onClick={() => say("maybe")}>
						Perhaps later
					</button>
				)}
				<button type="button" disabled={busy} onClick={() => say("no")}>
					No
				</button>
			</p>
			<Problem>{problem}</Problem>
		</article>
	);
}

const Where = ({ at }: { at: string }) =>
	/^https?:\/\//.test(at) ? (
		<a href={at} target="_blank" rel="noreferrer">
			{new URL(at).hostname.replace(/^www\./, "")}
		</a>
	) : (
		<span className="quiet">({at})</span>
	);

function Reserve({ idea }: { idea: IdeaView }) {
	const { run, busy } = useAct();
	return (
		<li>
			<strong>{idea.title}</strong> {idea.claim}{" "}
			<button
				type="button"
				className="bare"
				disabled={busy}
				onClick={() =>
					run(() => answerIdea({ data: { id: idea.id, answer: "board", reason: "" } }))
				}
			>
				Put it on the board
			</button>
		</li>
	);
}

function OwnIdea() {
	const { run, busy, problem } = useAct();
	const navigate = useNavigate();
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const result = await run(() =>
			ownIdea({
				data: {
					title: String(form.get("title")),
					text: String(form.get("text")),
					type: EssayType.parse(form.get("type")),
				},
			}),
		);
		if (result) await navigate({ to: "/essays/$id", params: { id: String(result.essayId) } });
	};
	return (
		<details className="own">
			<summary>Start from your own idea</summary>
			<form onSubmit={submit}>
				<label>
					What you call it
					<input name="title" required maxLength={200} />
				</label>
				<label>
					What it should say, and what it starts from
					<textarea name="text" rows={5} required />
				</label>
				<label>
					Kind of essay
					<select name="type" defaultValue="granskning">
						{ESSAY_TYPES.map((t) => (
							<option key={t} value={t}>
								{ESSAY_TYPE_LABELS[t]}
							</option>
						))}
					</select>
				</label>
				<button type="submit" className="do" disabled={busy}>
					Find angles
				</button>
				<Problem>{problem}</Problem>
			</form>
		</details>
	);
}
