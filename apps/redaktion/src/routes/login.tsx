import { createFileRoute } from "@tanstack/react-router";
import { Button } from "../components/ui/button.tsx";
import { Field, FieldError, FieldLabel } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { lock, pageAsked, passwordMatches, sessionCookie, Throttle } from "../server/session.ts";

const throttle = new Throttle();
type Search = { again?: "wrong" | "wait"; to?: string };
const login = (again: Search["again"], to: string) =>
	`/login?${new URLSearchParams({ again: again ?? "", ...(to === "/" ? {} : { to }) })}`;
const back = (to: string, cookie?: string) =>
	new Response(null, {
		status: 303,
		headers: { location: to, ...(cookie ? { "set-cookie": cookie } : {}) },
	});

export const Route = createFileRoute("/login")({
	validateSearch: (search: Record<string, unknown>): Search => ({
		...(search.again === "wrong" || search.again === "wait" ? { again: search.again } : {}),
		...(typeof search.to === "string" ? { to: search.to } : {}),
	}),
	head: () => ({ meta: [{ title: "Log in – Redaktionen" }] }),
	server: {
		handlers: {
			POST: async ({ request }) => {
				const door = lock();
				const form = await request.formData();
				const to = pageAsked(form.get("to"));
				if (!door) return back(to);
				if (throttle.closed()) return back(login("wait", to));
				if (!passwordMatches(String(form.get("password") ?? ""), door.hash)) {
					throttle.miss();
					return back(login("wrong", to));
				}
				return back(to, sessionCookie(door.secret));
			},
		},
	},
	component: Login,
});

function Login() {
	const { again, to } = Route.useSearch();
	const problem = {
		wrong: "That is not the password.",
		wait: "Too many wrong passwords. Try again in fifteen minutes.",
	};
	return (
		<main className="grid min-h-svh place-items-center bg-canvas p-4">
			<form
				method="post"
				action="/login"
				className="grid w-full max-w-xs gap-6 rounded-xl border bg-background p-6 shadow-sm"
			>
				<h1 className="flex items-center gap-2.5 font-semibold text-base">
					<img src="/favicon.svg" alt="" className="size-6 rounded-sm" />
					Redaktionen
				</h1>
				{to && <input type="hidden" name="to" value={to} />}
				<Field data-invalid={again ? true : undefined}>
					<FieldLabel htmlFor="password">Password</FieldLabel>
					<Input
						id="password"
						name="password"
						type="password"
						autoComplete="current-password"
						aria-invalid={again ? true : undefined}
						autoFocus
						required
					/>
					{again && <FieldError>{problem[again]}</FieldError>}
				</Field>
				<Button type="submit">Log in</Button>
			</form>
		</main>
	);
}
