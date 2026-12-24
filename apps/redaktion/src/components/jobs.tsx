import { CircleAlert } from "lucide-react";
import type { JobView } from "../desk/view.ts";
import { cancelJob, retryJob } from "../server/desk.ts";
import { useAct } from "./act.ts";
import { clock, Since } from "./parts.tsx";
import { Alert, AlertDescription, AlertTitle } from "./ui/alert.tsx";
import { Button } from "./ui/button.tsx";
import { FieldError } from "./ui/field.tsx";
import { Spinner } from "./ui/spinner.tsx";

const WAITS = {
	network: "The network was away.",
	limit: "The usage limit is reached.",
};

/** The last word from the worker. */
function word(job: JobView): string {
	if (job.status === "queued") return "In the queue.";
	if (job.status !== "waiting") return job.stage;
	const why = job.stage.startsWith("The network") ? WAITS.network : WAITS.limit;
	return `${why} It goes on by itself at ${clock(job.notBefore)}.`;
}

/** One thing the desk is doing, or what stopped it. */
export function Job({ job, named = false }: { job: JobView; named?: boolean }) {
	const { run, busy, problem } = useAct();
	const name = named && job.title ? `${job.label}: ${job.title}` : job.label;
	if (job.status !== "failed")
		return (
			<div className="flex min-h-11 items-center gap-3 px-4 py-2.5">
				<Spinner className={job.status === "running" ? "" : "animate-none opacity-40"} />
				<p className="min-w-0 flex-1 truncate">
					<span className="font-medium">{name}</span>{" "}
					<span className="text-muted-foreground">{word(job)}</span>
				</p>
				{job.status === "running" && <Since at={job.startedAt} />}
			</div>
		);
	return (
		<Alert variant="destructive" className="rounded-none border-0 px-4 py-3">
			<CircleAlert />
			<AlertTitle>{name} stopped</AlertTitle>
			<AlertDescription className="[overflow-wrap:anywhere]">{job.error}</AlertDescription>
			<div className="col-start-2 mt-2 flex gap-2">
				<Button
					size="sm"
					variant="outline"
					className="text-foreground"
					disabled={busy}
					onClick={() => run(() => retryJob({ data: { id: job.id } }))}
				>
					Try again
				</Button>
				<Button
					size="sm"
					variant="ghost"
					className="text-foreground"
					disabled={busy}
					onClick={() => run(() => cancelJob({ data: { id: job.id } }))}
				>
					Let it go
				</Button>
			</div>
			<FieldError>{problem}</FieldError>
		</Alert>
	);
}
