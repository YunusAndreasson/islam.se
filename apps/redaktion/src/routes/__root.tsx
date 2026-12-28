/// <reference types="vite/client" />
import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Toaster } from "../components/ui/sonner.tsx";
import { TooltipProvider } from "../components/ui/tooltip.tsx";
import css from "../styles/app.css?url";

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{ name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
			{ title: "Redaktionen" },
			{ name: "robots", content: "noindex, nofollow" },
			{ name: "color-scheme", content: "light dark" },
		],
		links: [
			{ rel: "stylesheet", href: css },
			{ rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
		],
	}),
	shellComponent: Document,
	component: () => <Outlet />,
});

function Document({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<HeadContent />
			</head>
			<body>
				<TooltipProvider delay={400}>{children}</TooltipProvider>
				<Toaster position="top-center" offset={60} />
				<Scripts />
			</body>
		</html>
	);
}
