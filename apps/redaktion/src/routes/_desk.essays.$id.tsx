import { createFileRoute, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { Job } from "../components/jobs.tsx";
import { Openings, ReadingRoom } from "../components/reading.tsx";
import {
	Angles,
	Changes,
	Checks,
	Covers,
	Evidence,
	LookBack,
	Publish,
	Replies,
	Settled,
} from "../components/stages.tsx";
import { clock, Problem, useAct } from "../components/ui.tsx";
import { ESSAY_TYPE_LABELS, STEPS } from "../desk/contracts.ts";
import { dropEssay, type EssayPage, fetchEssay } from "../server/desk.ts";

export const Route = createFileRoute("/_desk/essays/$id")({
	loader: async ({ params }) => {
		const id = Number(params.id);
		if (!Number.isInteger(id) || id < 1) throw notFound();
		const view = await fetchEssay({ data: { id } });
		if (!view) throw notFound();
		return view;
	},
	component: Essay,
});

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

function Essay() {
	const essay = Route.useLoaderData();
	const [open, setOpen] = useState<{ step: number; state: string } | null>(null);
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
	return (
		<div className="essay">
			<header className="page-head">
				{/* The sheet in the reading room carries the title itself. */}
				{(step !== 3 || essay.state === "revising") && <h1>{essay.title}</h1>}
				<p className="quiet">{ESSAY_TYPE_LABELS[essay.type]}</p>
				<ol className="steps">
					{STEPS.map((name, i) => (
						<li key={name}>
							<button
								type="button"
								aria-current={i === step ? "step" : undefined}
								data-at={i < essay.step ? "done" : i === essay.step ? "now" : "later"}
								disabled={!has[i]}
								onClick={() => setOpen({ step: i, state: essay.state })}
							>
								{name}
							</button>
						</li>
					))}
				</ol>
				{[...essay.failed, ...essay.busy].map((j) => (
					<Job key={j.id} job={j} />
				))}
			</header>
			{essay.state === "dropped" && <p>You dropped this essay. Nothing is deleted.</p>}
			{essay.lookBack && <LookBack essay={essay} />}
			{step === 0 && <Angles essay={essay} />}
			{step === 1 && <Evidence essay={essay} />}
			{step === 2 && <Log essay={essay} />}
			{step === 3 && <Read essay={essay} />}
			{step === 4 && <Covers essay={essay} />}
			{step === 5 && <Publish key={essay.text?.versionId} essay={essay} />}
			{!["published", "publishing", "dropped"].includes(essay.state) && <Drop essay={essay} />}
		</div>
	);
}

function Read({ essay }: { essay: EssayPage }) {
	const [text, setText] = useState(false);
	const [notice, setNotice] = useState("");
	const working = essay.busy.some((j) => j.kind === "revise");
	const answers = essay.state === "revising" && !working;
	if (essay.state === "reading" && essay.openings) return <Openings essay={essay} />;
	if (answers && !text)
		return (
			<>
				<p>
					<button type="button" className="bare" onClick={() => setText(true)}>
						See the whole text
					</button>
				</p>
				<Changes essay={essay} told={setNotice} />
			</>
		);
	return (
		<>
			{answers ? (
				<p>
					<button type="button" className="bare" onClick={() => setText(false)}>
						Back to the changes
					</button>
				</p>
			) : (
				<details className="under-head">
					<summary>
						{essay.checks.some((c) => !c.ok && c.blocking)
							? "The checks found something that must be fixed"
							: "What the checks say"}
					</summary>
					<Checks essay={essay} />
				</details>
			)}
			{essay.state === "reading" && <Replies essay={essay} />}
			{essay.state === "reading" && <Settled essay={essay} />}
			<Problem>{notice}</Problem>
			<ReadingRoom
				key={essay.text?.versionId}
				essay={essay}
				editable={["reading", "cover", "ready", "published"].includes(essay.state)}
			/>
		</>
	);
}

function Log({ essay }: { essay: EssayPage }) {
	return (
		<ol className="log">
			{essay.log.map((l) => (
				<li key={l.at + l.stage}>
					<time dateTime={l.at}>{clock(l.at)}</time>
					<span>
						<strong>{l.stage}</strong> {l.text}
					</span>
				</li>
			))}
		</ol>
	);
}

function Drop({ essay }: { essay: EssayPage }) {
	const { run, busy, problem } = useAct();
	const [reason, setReason] = useState("");
	return (
		<details className="own drop">
			<summary>Drop this essay</summary>
			<label>
				Why
				<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
			</label>
			<button
				type="button"
				disabled={busy}
				onClick={() => run(() => dropEssay({ data: { essayId: essay.id, reason } }))}
			>
				Drop it
			</button>
			<Problem>{problem}</Problem>
		</details>
	);
}
