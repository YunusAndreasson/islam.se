import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useLive } from "../components/ui.tsx";
import { fetchToday } from "../server/desk.ts";

export const Route = createFileRoute("/_desk")({
	loader: () => fetchToday(),
	component: Desk,
});

function Desk() {
	const today = Route.useLoaderData();
	useLive();
	const running = today.jobs.find((j) => j.status === "running");
	return (
		<>
			<header className="mast">
				<Link to="/" className="name">
					Redaktionen
				</Link>
				<nav aria-label="Desk">
					<Link to="/" activeOptions={{ exact: true }}>
						Today
					</Link>
					<Link to="/ideas">Ideas{today.board > 0 && <b className="count">{today.board}</b>}</Link>
					<Link to="/lessons">
						Lessons{today.lessons > 0 && <b className="count">{today.lessons}</b>}
					</Link>
				</nav>
				<p className="status" aria-live="polite">
					{running ? running.label : ""}
				</p>
			</header>
			<main>
				<Outlet />
			</main>
		</>
	);
}
