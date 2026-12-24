import { createFileRoute, Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Problem, useAct } from "../components/ui.tsx";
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

export const Route = createFileRoute("/_desk/lessons")({
	loader: () => fetchLessons(),
	component: Lessons,
});

type Rule = LessonsView["proposed"][number];
const CHECK = {
	code: "Checked by code on every draft",
	model: "Checked by a model on every draft",
	guidance: "Read by the writer, not checked",
} as const;

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function Lessons() {
	const view = Route.useLoaderData();
	const waiting = view.proposed.length + view.proposedPositions.length;
	return (
		<div className="lessons">
			<header className="page-head">
				<h1>Lessons</h1>
				<p className="quiet">
					In force: {count(view.active.length, "rule")} and{" "}
					{count(view.positions.length, "position")}, from {count(view.cases, "comment")}.
				</p>
			</header>

			{waiting > 0 && (
				<section>
					<h2>This is what I learned</h2>
					<OldLessons
						count={
							[...view.proposed, ...view.proposedPositions].filter((x) => x.essayId === null).length
						}
					/>
					{view.proposed.map((r) => (
						<Proposed key={r.id} rule={r} />
					))}
					{view.proposedPositions.map((p) => (
						<Position key={p.id} position={p} />
					))}
				</section>
			)}

			{view.repeats.length > 0 && (
				<>
					<Repeats rows={view.repeats} />
					<Tally openings={view.openings} />
				</>
			)}

			<section>
				<h2>Rules in force</h2>
				{CommentKind.options.map((kind) => {
					const own = view.active.filter((r) => r.kind === kind);
					return own.length === 0 ? null : (
						<div key={kind}>
							<h3 className={`kind kind-${kind}`}>{KIND[kind]}</h3>
							<ul className="rules">
								{own.map((r) => (
									<InForce key={r.id} rule={r} />
								))}
							</ul>
						</div>
					);
				})}
				{view.active.length === 0 && (
					<p>None yet. They come from your comments, or you can write one.</p>
				)}
				<NewRule />
			</section>

			{view.positions.length > 0 && (
				<section>
					<h2>Settled positions</h2>
					<ul className="rules">
						{view.positions.map((p) => (
							<li key={p.id}>
								<strong>{p.topic}</strong> {p.position} <span className="quiet">{p.reason}</span>
							</li>
						))}
					</ul>
				</section>
			)}

			{view.waiting.length > 0 && (
				<details>
					<summary>{view.waiting.length} wait until a second essay shows the same fault</summary>
					<ul className="rules">
						{view.waiting.map((r) => (
							<InForce key={r.id} rule={r} />
						))}
					</ul>
				</details>
			)}
			{view.off.length > 0 && (
				<details>
					<summary>{view.off.length} no longer used</summary>
					<ul className="rules">
						{view.off.map((r) => (
							<li key={r.id}>{r.rule}</li>
						))}
					</ul>
				</details>
			)}
		</div>
	);
}

export const KIND = {
	swedish: "Swedish",
	position: "Position",
	fact: "Fact",
	structure: "Structure",
	good: "Good",
} as const;

function Cases({ rule }: { rule: Rule }) {
	return (
		<ul className="cases">
			{rule.cases.slice(0, 4).map((c) => (
				<li key={c.id}>
					{c.before && c.after ? (
						<>
							<del>{c.before}</del> <ins>{c.after}</ins>
						</>
					) : (
						<q>{c.quote}</q>
					)}
					{c.comment && <span> {c.comment}</span>}
				</li>
			))}
			{rule.cases.length > 4 && <li className="quiet">and {rule.cases.length - 4} more</li>}
		</ul>
	);
}

/** What was said before the desk existed. One press is enough once it has been read. */
function OldLessons({ count: n }: { count: number }) {
	const { run, busy, problem } = useAct();
	if (n < 2) return null;
	return (
		<>
			<p>
				{n} of these come from before the desk: your comments in earlier sessions, in the words you
				used. Read them, change or refuse the ones that are wrong, and take the rest together.{" "}
				<button type="button" disabled={busy} onClick={() => run(() => acceptAll())}>
					Use the rest
				</button>
			</p>
			<Problem>{problem}</Problem>
		</>
	);
}

function Proposed({ rule }: { rule: Rule }) {
	const { run, busy, problem } = useAct();
	const [text, setText] = useState(rule.rule);
	const conflict =
		rule.replay && (rule.replay.missed.length > 0 || rule.replay.falseAlarms.length > 0);
	const say = (scope: "here" | "type" | "always" | "refuse") =>
		run(() => answerRule({ data: { id: rule.id, scope, rule: text, anyway: Boolean(conflict) } }));
	const suggested = (scope: Rule["scope"]) => (rule.scope === scope ? "do" : undefined);
	return (
		<article className={`proposed kind-${rule.kind}`}>
			<textarea
				lang="sv"
				aria-label="The rule"
				rows={2}
				value={text}
				onChange={(e) => setText(e.target.value)}
			/>
			{rule.exceptions && <p className="quiet">Except: {rule.exceptions}</p>}
			<Cases rule={rule} />
			<p className="quiet">{CHECK[rule.check]}.</p>
			{conflict && rule.replay && (
				<p className="problem">
					Tried on old comments, this rule
					{rule.replay.missed.length > 0 &&
						` misses ${rule.replay.missed.length} of the passages it came from`}
					{rule.replay.missed.length > 0 && rule.replay.falseAlarms.length > 0 && " and"}
					{rule.replay.falseAlarms.length > 0 &&
						` strikes at ${rule.replay.falseAlarms.length} passages you marked as good`}
					. Choose again to use it anyway, or change the wording.
				</p>
			)}
			<p className="actions">
				<button
					type="button"
					className={suggested("always")}
					disabled={busy}
					onClick={() => say("always")}
				>
					Always
				</button>
				{rule.essayType && (
					<button
						type="button"
						className={suggested("type")}
						disabled={busy}
						onClick={() => say("type")}
					>
						In every {ESSAY_TYPE_LABELS[rule.essayType].toLowerCase()}
					</button>
				)}
				{rule.essayId !== null && (
					<button
						type="button"
						className={suggested("here")}
						disabled={busy}
						onClick={() => say("here")}
					>
						Only in that essay
					</button>
				)}
				<button type="button" className="bare" disabled={busy} onClick={() => say("refuse")}>
					Not a rule
				</button>
			</p>
			<Problem>{problem}</Problem>
		</article>
	);
}

function Position({ position }: { position: LessonsView["proposedPositions"][number] }) {
	const { run, busy, problem } = useAct();
	const [text, setText] = useState(position.position);
	const say = (keep: boolean) =>
		run(() => answerPosition({ data: { id: position.id, keep, position: text } }));
	return (
		<article className="proposed kind-position">
			<h3>{position.topic}</h3>
			<textarea
				lang="sv"
				aria-label="The position"
				rows={3}
				value={text}
				onChange={(e) => setText(e.target.value)}
			/>
			<p className="quiet">{position.reason}</p>
			<p className="actions">
				<button type="button" className="do" disabled={busy} onClick={() => say(true)}>
					This is our position
				</button>
				<button type="button" className="bare" disabled={busy} onClick={() => say(false)}>
					No
				</button>
			</p>
			<Problem>{problem}</Problem>
		</article>
	);
}

function InForce({ rule }: { rule: Rule }) {
	const { run, busy } = useAct();
	return (
		<li>
			<details>
				<summary lang="sv">{rule.rule}</summary>
				{rule.why && <p>{rule.why}</p>}
				{rule.exceptions && <p>Except: {rule.exceptions}</p>}
				<Cases rule={rule} />
				<p className="quiet">
					{CHECK[rule.check]}.{" "}
					{rule.hits > 0 &&
						`Has caught ${rule.hits} ${rule.hits === 1 ? "passage" : "passages"} before you saw them. `}
					<button
						type="button"
						className="bare"
						disabled={busy}
						onClick={() => run(() => retireRule({ data: { id: rule.id } }))}
					>
						Stop using it
					</button>
				</p>
			</details>
		</li>
	);
}

/** Whose openings the owner has picked blind. Shown once there is something to see. */
function Tally({ openings }: { openings: LessonsView["openings"] }) {
	if (openings.length < 3) return null;
	const astra = openings.filter((by) => by === "astra").length;
	return (
		<p className="quiet">
			Of {openings.length} openings chosen blind, {openings.length - astra} were Claude’s and{" "}
			{astra} Astra’s.
		</p>
	);
}

function Repeats({ rows }: { rows: LessonsView["repeats"] }) {
	return (
		<section>
			<h2>Things you had to say twice</h2>
			<table>
				<thead>
					<tr>
						<th scope="col">Essay</th>
						<th scope="col">Comments</th>
						<th scope="col">Already a rule</th>
						<th scope="col">Marked good</th>
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr key={r.essayId}>
							<th scope="row">
								<Link to="/essays/$id" params={{ id: String(r.essayId) }}>
									{r.title}
								</Link>
							</th>
							<td>{r.comments}</td>
							<td>{r.repeats}</td>
							<td>{r.good}</td>
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

function NewRule() {
	const { run, busy, problem } = useAct();
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const form = event.currentTarget;
		const data = new FormData(form);
		const saved = await run(() =>
			addRule({
				data: {
					rule: String(data.get("rule")),
					kind: CommentKind.parse(data.get("kind")),
					pattern: String(data.get("pattern")),
				},
			}),
		);
		if (saved) form.reset();
	};
	return (
		<details className="own">
			<summary>Write a rule</summary>
			<form onSubmit={submit}>
				<label>
					The rule, in Swedish
					<textarea name="rule" rows={2} required lang="sv" />
				</label>
				<label>
					About
					<select name="kind" defaultValue="swedish">
						{CommentKind.options.map((k) => (
							<option key={k} value={k}>
								{KIND[k]}
							</option>
						))}
					</select>
				</label>
				<label>
					Words that always break it, as a regular expression (may be left empty)
					<input name="pattern" spellCheck={false} />
				</label>
				<button type="submit" className="do" disabled={busy}>
					Save the rule
				</button>
				<Problem>{problem}</Problem>
			</form>
		</details>
	);
}
