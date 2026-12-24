import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { buttonVariants } from "./ui/button.tsx";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "./ui/empty.tsx";

const State = ({ title, children }: { title: string; children?: ReactNode }) => (
	<Empty className="min-h-[70svh]">
		<EmptyHeader>
			<EmptyTitle className="text-lg">{title}</EmptyTitle>
			{children && <EmptyDescription>{children}</EmptyDescription>}
		</EmptyHeader>
		<EmptyContent>
			<Link to="/" className={buttonVariants({ variant: "outline" })}>
				Back to today
			</Link>
		</EmptyContent>
	</Empty>
);

export const PageError = ({ error }: { error: unknown }) => (
	<State title="The page could not be shown">
		{(error instanceof Error && error.message) ||
			"The server gave no reason. Its log has one: journalctl -u redaktion-web."}
	</State>
);

export const NotFound = () => <State title="There is nothing at this address" />;
