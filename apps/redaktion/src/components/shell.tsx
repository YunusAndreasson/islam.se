import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { BookMarked, Inbox, Lightbulb, PenLine, Plus, Search } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { TodayView } from "../desk/view.ts";
import { clock, day, Since, StepRing, type Tone } from "./parts.tsx";
import {
	Command,
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandShortcut,
} from "./ui/command.tsx";
import { Kbd } from "./ui/kbd.tsx";
import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarGroupAction,
	SidebarGroupContent,
	SidebarGroupLabel,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from "./ui/sidebar.tsx";

type Listed = TodayView["waiting"][number] & { tone: Tone };

/** Every essay under way, the newest first, so that none moves about while one works. */
function underWay(today: TodayView): Listed[] {
	const stopped = new Set(today.failed.map((j) => j.essayId));
	const tone = (id: number, waits: boolean): Tone =>
		stopped.has(id) ? "stopped" : waits ? "waits" : "works";
	return [
		...today.waiting.map((e) => ({ ...e, tone: tone(e.id, true) })),
		...today.working.map((e) => ({ ...e, tone: tone(e.id, false) })),
	].sort((a, b) => b.id - a.id);
}

export function DeskSidebar({ today, search }: { today: TodayView; search: () => void }) {
	const here = useLocation({ select: (l) => l.pathname });
	const { setOpenMobile } = useSidebar();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new page closes the menu on a phone.
	useEffect(() => setOpenMobile(false), [here, setOpenMobile]);
	const essays = underWay(today);
	const pages = [
		{ to: "/", name: "Today", icon: Inbox, count: today.waiting.length + today.failed.length },
		{ to: "/ideas", name: "Ideas", icon: Lightbulb, count: today.board },
		{ to: "/lessons", name: "Lessons", icon: BookMarked, count: today.lessons },
	] as const;
	return (
		<Sidebar collapsible="icon">
			<nav aria-label="The desk" className="flex min-h-0 flex-1 flex-col">
				<SidebarHeader>
					<SidebarMenu className="gap-1">
						<SidebarMenuItem>
							<SidebarMenuButton render={<Link to="/" />} className="font-semibold">
								<img src="/favicon.svg" alt="" className="size-4 shrink-0 scale-125 rounded-sm" />
								<span>Redaktionen</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton
								variant="outline"
								tooltip="Search"
								onClick={search}
								className="text-muted-foreground"
							>
								<Search />
								<span className="flex-1">Search</span>
								<Kbd className="group-data-[collapsible=icon]:hidden pointer-coarse:hidden">
									Ctrl K
								</Kbd>
							</SidebarMenuButton>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarHeader>
				<SidebarContent>
					<SidebarGroup className="pt-0">
						<SidebarMenu className="gap-px">
							{pages.map((p) => (
								<SidebarMenuItem key={p.to}>
									<SidebarMenuButton
										render={<Link to={p.to} />}
										isActive={here === p.to}
										tooltip={p.name}
									>
										<p.icon />
										<span>{p.name}</span>
									</SidebarMenuButton>
									{p.count > 0 && <SidebarMenuBadge>{p.count}</SidebarMenuBadge>}
								</SidebarMenuItem>
							))}
						</SidebarMenu>
					</SidebarGroup>
					<SidebarGroup>
						<SidebarGroupLabel>Essays</SidebarGroupLabel>
						<SidebarGroupAction
							render={
								<Link to="/ideas" search={{ own: true }} aria-label="Start from your own idea" />
							}
							title="Start from your own idea"
						>
							<Plus />
						</SidebarGroupAction>
						<SidebarGroupContent>
							<SidebarMenu className="gap-px">
								{essays.map((e) => (
									<EssayLink key={e.id} id={e.id} title={e.title} here={here}>
										<StepRing step={e.step} tone={e.tone} />
									</EssayLink>
								))}
								{essays.length === 0 && (
									<li className="px-2 py-1 text-muted-foreground group-data-[collapsible=icon]:hidden">
										None under way
									</li>
								)}
							</SidebarMenu>
						</SidebarGroupContent>
					</SidebarGroup>
					{today.published.length > 0 && (
						<SidebarGroup>
							<SidebarGroupLabel>Published</SidebarGroupLabel>
							<SidebarGroupContent>
								<SidebarMenu className="gap-px">
									{today.published
										.filter((p) => !essays.some((e) => e.id === p.id))
										.map((e) => (
											<EssayLink key={e.id} id={e.id} title={e.title} here={here}>
												<StepRing step={6} tone="done" />
											</EssayLink>
										))}
								</SidebarMenu>
							</SidebarGroupContent>
						</SidebarGroup>
					)}
				</SidebarContent>
				<Working today={today} />
			</nav>
		</Sidebar>
	);
}

function EssayLink(props: { id: number; title: string; here: string; children: ReactNode }) {
	const id = String(props.id);
	return (
		<SidebarMenuItem>
			<SidebarMenuButton
				render={<Link to="/essays/$id" params={{ id }} />}
				isActive={props.here === `/essays/${id}`}
				tooltip={props.title}
			>
				{props.children}
				<span>{props.title}</span>
			</SidebarMenuButton>
		</SidebarMenuItem>
	);
}

/** What the desk is doing this minute, on every page. */
function Working({ today }: { today: TodayView }) {
	const job = today.jobs.find((j) => j.status === "running") ?? today.jobs[0];
	if (!job) return null;
	const rest = today.jobs.length - 1;
	return (
		<SidebarFooter className="border-t p-3 group-data-[collapsible=icon]:hidden" aria-live="polite">
			<div className="grid gap-0.5 leading-snug">
				<p className="flex justify-between gap-2">
					<span className="truncate font-medium text-foreground">{job.label}</span>
					{job.status === "running" && <Since at={job.startedAt} />}
				</p>
				<p className="truncate text-muted-foreground text-xs">
					{job.status === "waiting"
						? `Goes on by itself at ${clock(job.notBefore)}`
						: job.title || job.stage}
					{rest > 0 && `, ${rest} more in line`}
				</p>
			</div>
		</SidebarFooter>
	);
}

export function Palette(props: {
	today: TodayView;
	open: boolean;
	setOpen: (open: boolean) => void;
}) {
	const { today, open, setOpen } = props;
	const navigate = useNavigate();
	useEffect(() => {
		const press = (event: KeyboardEvent) => {
			if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
			event.preventDefault();
			setOpen(!open);
		};
		document.addEventListener("keydown", press);
		return () => document.removeEventListener("keydown", press);
	}, [open, setOpen]);
	const go = (to: () => void) => () => {
		setOpen(false);
		to();
	};
	const essay = (id: number) =>
		go(() => navigate({ to: "/essays/$id", params: { id: String(id) } }));
	const essays = underWay(today);
	return (
		<CommandDialog
			open={open}
			onOpenChange={setOpen}
			title="Search"
			description="Go to an essay or a page, or start something"
			className="sm:max-w-xl"
		>
			<Command>
				<CommandInput placeholder="Go to an essay or a page, or start something" />
				<CommandList className="max-h-96">
					<CommandEmpty>Nothing by that name.</CommandEmpty>
					<CommandGroup heading="Essays">
						{essays.map((e) => (
							<CommandItem key={e.id} value={`${e.title} ${e.id}`} onSelect={essay(e.id)}>
								<StepRing step={e.step} tone={e.tone} />
								<span className="truncate">{e.title}</span>
								<CommandShortcut className="tracking-normal">{e.next ?? "In work"}</CommandShortcut>
							</CommandItem>
						))}
						{today.published
							.filter((p) => !essays.some((e) => e.id === p.id))
							.map((e) => (
								<CommandItem key={e.id} value={`${e.title} ${e.id}`} onSelect={essay(e.id)}>
									<StepRing step={6} tone="done" />
									<span className="truncate">{e.title}</span>
									<CommandShortcut className="tracking-normal">{day(e.at)}</CommandShortcut>
								</CommandItem>
							))}
					</CommandGroup>
					{today.dropped.length > 0 && (
						<CommandGroup heading="Dropped">
							{today.dropped.map((e) => (
								<CommandItem key={e.id} value={`${e.title} ${e.id}`} onSelect={essay(e.id)}>
									<StepRing step={0} tone="off" />
									<span className="truncate">{e.title}</span>
								</CommandItem>
							))}
						</CommandGroup>
					)}
					<CommandGroup heading="Go to">
						<CommandItem onSelect={go(() => navigate({ to: "/" }))}>
							<Inbox /> Today
						</CommandItem>
						<CommandItem onSelect={go(() => navigate({ to: "/ideas" }))}>
							<Lightbulb /> Ideas
						</CommandItem>
						<CommandItem onSelect={go(() => navigate({ to: "/lessons" }))}>
							<BookMarked /> Lessons
						</CommandItem>
					</CommandGroup>
					<CommandGroup heading="Start">
						<CommandItem onSelect={go(() => navigate({ to: "/ideas", search: { own: true } }))}>
							<PenLine /> Start from your own idea
						</CommandItem>
						<CommandItem onSelect={go(() => navigate({ to: "/lessons", search: { write: true } }))}>
							<Plus /> Write a rule
						</CommandItem>
					</CommandGroup>
				</CommandList>
			</Command>
		</CommandDialog>
	);
}

export function usePalette() {
	const [open, setOpen] = useState(false);
	return { open, setOpen };
}
