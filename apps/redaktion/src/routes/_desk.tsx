import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { useLive } from "../components/act.ts";
import { DeskSidebar, Palette, usePalette } from "../components/shell.tsx";
import { SidebarInset, SidebarProvider } from "../components/ui/sidebar.tsx";
import { last } from "../desk/seen.ts";
import { fetchToday } from "../server/desk.ts";

export const Route = createFileRoute("/_desk")({
	loader: async () => {
		try {
			return await fetchToday();
		} catch (error) {
			if (last.seen) return last.seen;
			throw error;
		}
	},
	component: Desk,
});

function Desk() {
	const today = Route.useLoaderData();
	const { open, setOpen } = usePalette();
	useLive();
	useEffect(() => {
		last.seen = today;
	}, [today]);
	return (
		<SidebarProvider defaultOpen={today.menu}>
			<a
				href="#page"
				className="sr-only z-50 rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
			>
				Skip to the page
			</a>
			<OnItsWay />
			<DeskSidebar today={today} search={() => setOpen(true)} />
			<SidebarInset id="page" tabIndex={-1} className="min-w-0 outline-none">
				<Outlet />
			</SidebarInset>
			<Palette today={today} open={open} setOpen={setOpen} />
		</SidebarProvider>
	);
}

/** A line along the top while the next page is fetched, for when that takes a while. */
function OnItsWay() {
	const going = useRouterState({
		select: (s) => s.status === "pending" && s.location.pathname !== s.resolvedLocation?.pathname,
	});
	return going ? <div role="progressbar" aria-label="Loading the page" className="going" /> : null;
}
