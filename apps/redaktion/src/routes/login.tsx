import { createFileRoute } from "@tanstack/react-router";
import { lock, passwordMatches, sessionCookie, Throttle } from "../server/session.ts";

const throttle = new Throttle();
const back = (to: string, cookie?: string) =>
	new Response(null, {
		status: 303,
		headers: { location: to, ...(cookie ? { "set-cookie": cookie } : {}) },
	});

export const Route = createFileRoute("/login")({
	validateSearch: (search: Record<string, unknown>): { again?: "wrong" | "wait" } =>
		search.again === "wrong" || search.again === "wait" ? { again: search.again } : {},
	server: {
		handlers: {
			POST: async ({ request }) => {
				const door = lock();
				if (!door) return back("/");
				if (throttle.closed()) return back("/login?again=wait");
				const form = await request.formData();
				if (!passwordMatches(String(form.get("password") ?? ""), door.hash)) {
					throttle.miss();
					return back("/login?again=wrong");
				}
				return back("/", sessionCookie(door.secret));
			},
		},
	},
	component: Login,
});

function Login() {
	const { again } = Route.useSearch();
	return (
		<main className="state">
			<h1>Redaktionen</h1>
			<form method="post" action="/login" className="login">
				<label htmlFor="password">Password</label>
				<input
					id="password"
					name="password"
					type="password"
					autoComplete="current-password"
					required
				/>
				<button type="submit" className="do">
					Log in
				</button>
			</form>
			{again === "wrong" && <p className="problem">That is not the password.</p>}
			{again === "wait" && (
				<p className="problem">Too many wrong passwords. Try again in fifteen minutes.</p>
			)}
		</main>
	);
}
