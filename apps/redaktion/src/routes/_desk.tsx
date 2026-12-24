import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useLive } from "../components/act.ts";
import { DeskSidebar, Palette, usePalette } from "../components/shell.tsx";
import { SidebarInset, SidebarProvider } from "../components/ui/sidebar.tsx";
import { fetchToday } from "../server/desk.ts";

export const Route = createFileRoute("/_desk")({
	loader: () => fetchToday(),
	component: Desk,
});

function Desk() {
	const today = Route.useLoaderData();
	const { open, setOpen } = usePalette();
	useLive();
	return (
		<SidebarProvider defaultOpen={today.menu}>
			<DeskSidebar today={today} search={() => setOpen(true)} />
			<SidebarInset className="min-w-0">
				<Outlet />
			</SidebarInset>
			<Palette today={today} open={open} setOpen={setOpen} />
		</SidebarProvider>
	);
}
