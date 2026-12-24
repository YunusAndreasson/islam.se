import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router";
import { ArrowRight, BookMarked, CheckCheck, Lightbulb } from "lucide-react";
import type { ReactNode } from "react";
import { useKeys } from "../components/act.ts";
import { Job } from "../components/jobs.tsx";
import { day, GroupHead, Page, StepRing } from "../components/parts.tsx";
import { buttonVariants } from "../components/ui/button.tsx";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "../components/ui/empty.tsx";
import { ESSAY_TYPE_LABELS } from "../desk/contracts.ts";

export const Route = createFileRoute("/_desk/")({ component: Today });
const desk = getRouteApi("/_desk");

/** J and K walk along the rows, Enter opens one. */
function walk(by: 1 | -1) {
	const rows = [...document.querySelectorAll<HTMLElement>("[data-row]")];
	const at = rows.indexOf(document.activeElement as HTMLElement);
	rows[at === -1 ? 0 : Math.min(rows.length - 1, Math.max(0, at + by))]?.focus();
}

function Today() {
	const today = desk.useLoaderData();
	useKeys({
		j: () => walk(1),
		arrowdown: () => walk(1),
		k: () => walk(-1),
		arrowup: () => walk(-1),
	});
	const asks = today.waiting.length + (today.board > 0 ? 1 : 0) + (today.lessons > 0 ? 1 : 0);
	// Essays under way with no job in the list, so that none is out of sight.
	const quiet = today.working.filter(
		(e) => ![...today.jobs, ...today.failed].some((j) => j.essayId === e.id),
	);
	return (
		<Page title="Today">
			{today.failed.length > 0 && (
				<section>
					<GroupHead count={today.failed.length}>Stopped</GroupHead>
					<div className="divide-y border-b">
						{today.failed.map((j) => (
							<Job key={j.id} job={j} named />
						))}
					</div>
				</section>
			)}
			{asks === 0 ? (
				<Nothing working={today.jobs.length > 0} />
			) : (
				<section>
					<GroupHead>Waiting for you</GroupHead>
					{today.waiting.map((e) => (
						<Link
							key={e.id}
							to="/essays/$id"
							params={{ id: String(e.id) }}
							data-row
							className={ROW}
						>
							<StepRing step={e.step} tone="waits" />
							<Named title={e.title}>{ESSAY_TYPE_LABELS[e.type]}</Named>
							<Next>
								{e.next}
								{e.next === "Read the essay" && e.minutes ? `, ${e.minutes} min` : ""}
							</Next>
						</Link>
					))}
					{today.board > 0 && (
						<Link to="/ideas" data-row className={ROW}>
							<Lightbulb className="size-4 text-waits" />
							<Named
								title={`${today.board} ${today.board === 1 ? "idea" : "ideas"} on the board`}
							/>
							<Next>Answer the ideas</Next>
						</Link>
					)}
					{today.lessons > 0 && (
						<Link to="/lessons" data-row className={ROW}>
							<BookMarked className="size-4 text-waits" />
							<Named
								title={`${today.lessons} ${today.lessons === 1 ? "lesson" : "lessons"} from what you have said`}
							/>
							<Next>Confirm the lessons</Next>
						</Link>
					)}
				</section>
			)}
			{(today.jobs.length > 0 || quiet.length > 0) && (
				<section>
					<GroupHead count={today.jobs.length + quiet.length}>The desk is working on</GroupHead>
					<div className="divide-y border-b">
						{today.jobs.map((j) => (
							<Job key={j.id} job={j} named />
						))}
						{quiet.map((e) => (
							<Link
								key={e.id}
								to="/essays/$id"
								params={{ id: String(e.id) }}
								data-row
								className={ROW}
							>
								<StepRing step={e.step} tone="works" />
								<Named title={e.title}>{ESSAY_TYPE_LABELS[e.type]}</Named>
							</Link>
						))}
					</div>
				</section>
			)}
			{today.published.length > 0 && (
				<section>
					<GroupHead count={today.published.length}>Published from here</GroupHead>
					{today.published.map((e) => (
						<Link
							key={e.id}
							to="/essays/$id"
							params={{ id: String(e.id) }}
							data-row
							className={ROW}
						>
							<StepRing step={6} tone="done" />
							<Named title={e.title} />
							<span className="shrink-0 text-muted-foreground max-sm:col-start-2">{day(e.at)}</span>
						</Link>
					))}
				</section>
			)}
		</Page>
	);
}

const ROW =
	"group flex min-h-12 items-center gap-3 border-b px-4 py-2.5 hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none sm:min-h-11 max-sm:grid max-sm:grid-cols-[1rem_minmax(0,1fr)] max-sm:items-start max-sm:gap-y-0.5 max-sm:*:first:mt-0.5";

const Named = ({ title, children }: { title: string; children?: ReactNode }) => (
	<span className="min-w-0 flex-1 font-medium sm:truncate">
		{title}
		{children && (
			<span className="ms-2.5 font-normal text-muted-foreground max-sm:hidden">{children}</span>
		)}
	</span>
);

const Next = ({ children }: { children: ReactNode }) => (
	<span className="flex shrink-0 items-center gap-1.5 text-waits-text max-sm:col-start-2">
		{children}
		<ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 max-sm:hidden" />
	</span>
);

const Nothing = ({ working }: { working: boolean }) => (
	<Empty className="min-h-80 border-b">
		<EmptyHeader>
			<EmptyMedia variant="icon">
				<CheckCheck />
			</EmptyMedia>
			<EmptyTitle>Nothing waits for you</EmptyTitle>
			<EmptyDescription>
				{working
					? "The desk is working. This page changes by itself when it needs you."
					: "Ask for new ideas, or start from one of your own."}
			</EmptyDescription>
		</EmptyHeader>
		{!working && (
			<EmptyContent>
				<Link to="/ideas" className={buttonVariants({ variant: "outline" })}>
					Go to the ideas
				</Link>
			</EmptyContent>
		)}
	</Empty>
);
