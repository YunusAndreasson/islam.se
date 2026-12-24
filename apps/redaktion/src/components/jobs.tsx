import type { JobView } from "../desk/view.ts";
import { cancelJob, retryJob } from "../server/desk.ts";
import { clock, Problem, Since, useAct } from "./ui.tsx";

/** One thing the desk is doing, with the last word from the worker. */
export function Job({ job, named = false }: { job: JobView; named?: boolean }) {
	const { run, busy, problem } = useAct();
	return (
		<div className={`job job-${job.status}`}>
			<p>
				<strong>{job.label}</strong>
				{named && job.title && <> for {job.title}</>}
				{job.status === "running" && <Since at={job.startedAt} />}
			</p>
			{job.status === "running" && job.stage && <p className="quiet">{job.stage}</p>}
			{job.status === "queued" && <p className="quiet">In the queue.</p>}
			{job.status === "waiting" && (
				<p className="quiet">
					{job.stage.startsWith("The network")
						? "The network was away."
						: "The usage limit is reached."}{" "}
					It goes on by itself at {clock(job.notBefore)}.
				</p>
			)}
			{job.status === "failed" && <p className="error-text">{job.error}</p>}
			{job.status === "failed" && (
				<p className="actions">
					<button
						type="button"
						disabled={busy}
						onClick={() => run(() => retryJob({ data: { id: job.id } }))}
					>
						Try again
					</button>
					<button
						type="button"
						className="bare"
						disabled={busy}
						onClick={() => run(() => cancelJob({ data: { id: job.id } }))}
					>
						Let it go
					</button>
				</p>
			)}
			<Problem>{problem}</Problem>
		</div>
	);
}
