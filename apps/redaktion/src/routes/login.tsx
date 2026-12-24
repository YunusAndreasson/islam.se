import { createFileRoute } from "@tanstack/react-router";
import { Button } from "../components/ui/button.tsx";
import { Field, FieldError, FieldLabel } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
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
				<Field data-invalid={again ? true : undefined}>
					<FieldLabel htmlFor="password">Password</FieldLabel>
					<Input
						id="password"
						name="password"
						type="password"
						autoComplete="current-password"
						aria-invalid={again ? true : undefined}
						required
					/>
					{again && <FieldError>{problem[again]}</FieldError>}
				</Field>
				<Button type="submit">Log in</Button>
			</form>
		</main>
	);
}
