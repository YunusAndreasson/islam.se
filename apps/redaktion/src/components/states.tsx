import { Link, useRouter } from "@tanstack/react-router";
import { type ReactNode, useEffect } from "react";
import { inWords, troubleOf } from "../desk/trouble.ts";
import { Button, buttonVariants } from "./ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty.tsx";

const State = (props: { title: string; children?: ReactNode; action?: ReactNode }) => (
	<Empty className="min-h-[70svh]">
		<EmptyHeader>
			<EmptyTitle className="text-lg">
				<h1>{props.title}</h1>
			</EmptyTitle>
			{props.children && <EmptyDescription>{props.children}</EmptyDescription>}
		</EmptyHeader>
		<EmptyContent className="flex-row justify-center">
			{props.action}
			<Link to="/" className={buttonVariants({ variant: "outline" })}>
				Back to today
			</Link>
		</EmptyContent>
	</Empty>
);

export function PageError({ error }: { error: unknown }) {
	const router = useRouter();
	const trouble = troubleOf(error);
	useEffect(() => {
		if (trouble !== "line") return;
		const timer = setInterval(() => router.invalidate(), 4000);
		return () => clearInterval(timer);
	}, [trouble, router]);
	if (trouble === "line")
		return (
			<State title="The desk cannot be reached">
				The page opens by itself when the line is back. What you have written is kept.
			</State>
		);
	if (trouble === "session")
		return (
			<State
				title="You have been logged out"
				action={
					<a
						href={`/login?to=${encodeURIComponent(router.state.location.href)}`}
						className={buttonVariants()}
					>
						Log in
					</a>
				}
			>
				What you have written is kept.
			</State>
		);
	return (
		<State
			title="The page could not be shown"
			action={<Button onClick={() => router.invalidate()}>Try again</Button>}
		>
			{inWords(error)}
		</State>
	);
}

export const NotFound = () => <State title="There is nothing at this address" />;
