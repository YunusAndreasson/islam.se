import { Link } from "@tanstack/react-router";

export function PageError({ error }: { error: unknown }) {
	return (
		<main className="state">
			<h1>The page could not be shown</h1>
			<p>
				{(error instanceof Error && error.message) ||
					"The server gave no reason. Its log has one: journalctl -u redaktion-web."}
			</p>
			<p>
				<Link to="/">Back to today</Link>
			</p>
		</main>
	);
}

export function NotFound() {
	return (
		<main className="state">
			<h1>There is nothing at this address</h1>
			<p>
				<Link to="/">Back to today</Link>
			</p>
		</main>
	);
}
