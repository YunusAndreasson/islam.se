import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { Job } from "../components/jobs.tsx";
import { day } from "../components/ui.tsx";
import { ESSAY_TYPE_LABELS, STEPS } from "../desk/contracts.ts";
import type { TodayView } from "../desk/view.ts";

export const Route = createFileRoute("/_desk/")({ component: Today });
const desk = getRouteApi("/_desk");

function Today() {
	const today = desk.useLoaderData();
	const nothing = today.waiting.length === 0 && today.board === 0 && today.lessons === 0;
	return (
		<div className="today">
			<section aria-labelledby="waiting">
				<h1 id="waiting">{nothing ? "Nothing waits for you" : "Waiting for you"}</h1>
				{nothing && (
					<p>
						{today.jobs.length > 0
							? "The desk is working. This page changes by itself when it needs you."
							: "Ask for new ideas, or start from one of your own, under "}
						{today.jobs.length === 0 && <Link to="/ideas">Ideas</Link>}
						{today.jobs.length === 0 && "."}
					</p>
				)}
				<ul className="waiting">
					{today.waiting.map((e) => (
						<li key={e.id}>
							<Link to="/essays/$id" params={{ id: String(e.id) }}>
								<span className="next">
									{e.next}
									{e.next === "Read the essay" && e.minutes ? `, ${e.minutes} minutes` : ""}
								</span>
								<span className="title">{e.title}</span>
								<Strip step={e.step} />
							</Link>
						</li>
					))}
					{today.board > 0 && (
						<li>
							<Link to="/ideas">
								<span className="next">Answer the ideas</span>
								<span className="title">
									{today.board} {today.board === 1 ? "idea" : "ideas"} on the board
								</span>
							</Link>
						</li>
					)}
					{today.lessons > 0 && (
						<li>
							<Link to="/lessons">
								<span className="next">Confirm the lessons</span>
								<span className="title">
									{today.lessons} {today.lessons === 1 ? "lesson" : "lessons"} from what you have
									said
								</span>
							</Link>
						</li>
					)}
				</ul>
			</section>

			<aside>
				{today.failed.length > 0 && (
					<section>
						<h2>Stopped</h2>
						{today.failed.map((j) => (
							<Job key={j.id} job={j} named />
						))}
					</section>
				)}
				<section>
					<h2>The desk is working on</h2>
					{today.jobs.length === 0 && <p className="quiet">Nothing right now.</p>}
					{today.jobs.map((j) => (
						<Job key={j.id} job={j} named />
					))}
					<Unattended essays={today.working} jobs={today.jobs} />
				</section>
				{today.published.length > 0 && (
					<section>
						<h2>Published from here</h2>
						<ul className="plain">
							{today.published.map((e) => (
								<li key={e.id}>
									<Link to="/essays/$id" params={{ id: String(e.id) }}>
										{e.title}
									</Link>{" "}
									<span className="quiet">{day(e.at)}</span>
								</li>
							))}
						</ul>
					</section>
				)}
			</aside>
		</div>
	);
}

/** Essays under way with no job in the list above, so that none is out of sight. */
function Unattended({ essays, jobs }: { essays: TodayView["working"]; jobs: TodayView["jobs"] }) {
	const rest = essays.filter((e) => !jobs.some((j) => j.essayId === e.id));
	return (
		<ul className="plain">
			{rest.map((e) => (
				<li key={e.id}>
					<Link to="/essays/$id" params={{ id: String(e.id) }}>
						{e.title}
					</Link>{" "}
					<span className="quiet">{ESSAY_TYPE_LABELS[e.type]}</span>
				</li>
			))}
		</ul>
	);
}

/** How far an essay has come, in the six steps every essay takes. */
export function Strip({ step }: { step: number }) {
	const label = STEPS[step] ?? "Published";
	return (
		<span
			className="strip"
			role="img"
			aria-label={`Step ${Math.min(step + 1, STEPS.length)} of ${STEPS.length}: ${label}`}
		>
			{STEPS.map((name, i) => (
				<i key={name} data-at={i < step ? "done" : i === step ? "now" : "later"} />
			))}
		</span>
	);
}
