import { cn } from "cn";
import {
	type ComponentProps,
	type KeyboardEvent,
	type ReactElement,
	type ReactNode,
	useEffect,
	useState,
} from "react";
import type { CommentKind } from "../desk/contracts.ts";
import { STEPS } from "../desk/contracts.ts";
import { diffWords } from "../desk/diff.ts";
import { splitLinks } from "../desk/links.ts";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "./ui/input-group.tsx";
import { Kbd } from "./ui/kbd.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
} from "./ui/sheet.tsx";
import { SidebarTrigger } from "./ui/sidebar.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip.tsx";

export const KIND: Record<CommentKind, string> = {
	swedish: "Swedish",
	position: "Position",
	fact: "Fact",
	structure: "Structure",
	good: "Good",
};

// ─── The frame of a page ─────────────────────────────────────────────────────

interface PageProps {
	title: ReactNode;
	/** Views of the same page, beside its name. */
	views?: ReactNode;
	actions?: ReactNode;
	/** A second line in the bar. */
	below?: ReactNode;
	className?: string;
	children: ReactNode;
}
export const Page = ({ title, views, actions, below, className, children }: PageProps) => (
	<>
		<header className="sticky top-0 z-20 border-b bg-background">
			<div className="flex h-12 items-center gap-2 px-3">
				<SidebarTrigger />
				<h1 className="flex min-w-0 items-center gap-2 truncate font-medium">{title}</h1>
				{views}
				<div className="ms-auto flex shrink-0 items-center gap-1.5">{actions}</div>
			</div>
			{below}
		</header>
		<div className={cn("flex-1", className)}>{children}</div>
	</>
);

/** A list to go through on the left, and the one in hand on the right. A phone shows one at a time. */
export const Split = (props: { list: ReactNode; open: boolean; children: ReactNode }) => (
	<div className="flex min-h-[calc(100svh-3rem)]">
		<div
			className={cn(
				"w-full shrink-0 lg:sticky lg:top-12 lg:h-[calc(100svh-3rem)] lg:w-88 lg:overflow-y-auto lg:border-e",
				props.open && "max-lg:hidden",
			)}
		>
			{props.list}
		</div>
		<div className={cn("min-w-0 flex-1", !props.open && "max-lg:hidden")}>{props.children}</div>
	</div>
);

export const GroupHead = ({ children, count }: { children: ReactNode; count?: number }) => (
	<h2 className="flex h-9 items-center gap-2 border-b bg-muted/60 px-4 font-medium">
		{children}
		{count !== undefined && (
			<span className="font-normal text-muted-foreground tabular-nums">{count}</span>
		)}
	</h2>
);

export const Section = (props: { title: ReactNode; className?: string; children: ReactNode }) => (
	<section className={cn("grid content-start gap-3", props.className)}>
		<h2 className="font-semibold text-base">{props.title}</h2>
		{props.children}
	</section>
);

/** Something to look at beside the page without leaving it. */
export function Drawer(props: {
	trigger: ReactElement;
	title: string;
	description?: string;
	children: ReactNode;
}) {
	return (
		<Sheet>
			<SheetTrigger render={props.trigger} />
			<SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
				<SheetHeader className="border-b">
					<SheetTitle>{props.title}</SheetTitle>
					<SheetDescription className={props.description ? undefined : "sr-only"}>
						{props.description ?? props.title}
					</SheetDescription>
				</SheetHeader>
				<div className="grid gap-5 p-4">{props.children}</div>
			</SheetContent>
		</Sheet>
	);
}

export const Hint = (props: { label: string; keys?: string; children: ReactElement }) => (
	<Tooltip>
		<TooltipTrigger render={props.children} />
		<TooltipContent>
			{props.label}
			{props.keys && <Kbd>{props.keys}</Kbd>}
		</TooltipContent>
	</Tooltip>
);

// ─── Where an essay stands ───────────────────────────────────────────────────

export type Tone = "waits" | "works" | "stopped" | "done" | "off";
const TONE: Record<Tone, string> = {
	waits: "text-waits",
	works: "text-muted-foreground",
	stopped: "text-destructive",
	done: "text-good",
	off: "text-muted-foreground/60",
};
const ROUND = 2 * Math.PI * 2;

/** How far an essay has come, as a filling ring. Its colour says whose turn it is. */
export function StepRing({ step, tone }: { step: number; tone: Tone }) {
	const name =
		tone === "done" ? "Published" : tone === "off" ? "Dropped" : (STEPS[step] ?? "Published");
	const whose = { waits: "waits for you", works: "in work", stopped: "stopped", done: "", off: "" }[
		tone
	];
	return (
		<svg
			viewBox="0 0 16 16"
			className={cn("size-4 shrink-0", TONE[tone])}
			role="img"
			aria-label={[name, whose].filter(Boolean).join(", ")}
		>
			{tone === "done" ? (
				<>
					<circle cx="8" cy="8" r="7" fill="currentColor" />
					<path
						d="m5 8.2 2.1 2.1L11 6.2"
						fill="none"
						stroke="var(--background)"
						strokeWidth="1.6"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</>
			) : (
				<>
					<circle
						cx="8"
						cy="8"
						r="6.25"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeDasharray={tone === "works" ? "2.6 2.31" : undefined}
						className={
							tone === "works"
								? "origin-center animate-spin [animation-duration:9s] motion-reduce:animate-none"
								: undefined
						}
					/>
					<circle
						cx="8"
						cy="8"
						r="2"
						fill="none"
						stroke="currentColor"
						strokeWidth="4"
						strokeDasharray={`${(ROUND * (step + 1)) / (STEPS.length + 1)} ${ROUND}`}
						transform="rotate(-90 8 8)"
					/>
				</>
			)}
		</svg>
	);
}

export const Dot = ({ kind }: { kind?: string }) => (
	<span data-kind={kind} className="size-2 shrink-0 rounded-full bg-pencil" aria-hidden="true" />
);

export function Since({ at }: { at: string | null }) {
	const [now, setNow] = useState<number | null>(null);
	useEffect(() => {
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	if (!at || now === null) return null;
	const min = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
	return (
		<span className="shrink-0 text-muted-foreground">
			{min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`}
		</span>
	);
}

const inStockholm = (at: string | null, options: Intl.DateTimeFormatOptions) =>
	at
		? new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "Europe/Stockholm" }).format(
				new Date(at),
			)
		: "";
export const day = (at: string | null) => inStockholm(at, { day: "numeric", month: "long" });
export const clock = (at: string | null) => inStockholm(at, { hour: "2-digit", minute: "2-digit" });

// ─── Text ────────────────────────────────────────────────────────────────────

/** Text with its web addresses as short links, bare ones and Markdown's. Percent-encoded
 *  Arabic would otherwise run over a whole card. */
export const Linked = ({ text }: { text: string }) =>
	splitLinks(text).map((part, i) =>
		typeof part === "string" ? (
			part
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: the text never changes under us.
			<a key={i} href={part.url} target="_blank" rel="noreferrer" className="link">
				{part.name}
			</a>
		),
	);

export const EssayLinks = ({ to }: { to: Array<{ slug: string; how: string }> }) => (
	<ul className="grid gap-1.5">
		{to.map((t) => (
			<li key={t.slug + t.how}>
				<a
					href={`https://islam.se/${t.slug}/`}
					target="_blank"
					rel="noreferrer"
					className="link font-medium"
				>
					{t.slug}
				</a>
				: {t.how}
			</li>
		))}
	</ul>
);

export const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim());

/** Names on the left, what they say on the right. Empty ones are left out. */
export const Facts = ({ of, stacked }: { of: Array<[string, ReactNode]>; stacked?: boolean }) => (
	<dl
		className={cn(
			"grid gap-x-6 gap-y-3 leading-relaxed [overflow-wrap:anywhere]",
			stacked ? "[&>dd]:-mt-2.5" : "sm:grid-cols-[8.5rem_minmax(0,1fr)] max-sm:[&>dd]:-mt-2.5",
		)}
	>
		{of
			.filter(([, what]) => what)
			.flatMap(([name, what]) => [
				<dt key={name} className="text-muted-foreground">
					{name}
				</dt>,
				<dd key={`${name}:`} className="min-w-0">
					{what}
				</dd>,
			])}
	</dl>
);

const PIECE = { same: "span", gone: "del", new: "ins" } as const;
/** Before and after as a proofreader would mark it. */
export const Proof = (props: { before: string; after: string; dim?: boolean }) => (
	<p
		lang="sv"
		className={cn(
			"whitespace-pre-wrap rounded-md bg-paper px-4 py-3 font-read text-base text-paper-ink leading-relaxed [overflow-wrap:anywhere]",
			props.dim && "opacity-55",
		)}
	>
		{diffWords(props.before, props.after).map((piece, i) => {
			const Tag = PIECE[piece.kind];
			// biome-ignore lint/suspicious/noArrayIndexKey: the pieces never move; their place is their name.
			return <Tag key={i}>{piece.text}</Tag>;
		})}
	</p>
);

// ─── Controls ────────────────────────────────────────────────────────────────

interface ChoiceProps<T extends string> {
	id?: string;
	label?: string;
	name?: string;
	value?: T;
	first?: T;
	placeholder?: string;
	size?: "sm" | "default";
	options: ReadonlyArray<{ value: T; label: ReactNode }>;
	onChange?: (value: T) => void;
	className?: string;
}
export const Choice = <T extends string>(props: ChoiceProps<T>) => (
	<Select
		name={props.name}
		items={props.options}
		value={props.value}
		defaultValue={props.first}
		onValueChange={(value) => value !== null && props.onChange?.(value as T)}
	>
		<SelectTrigger
			id={props.id}
			aria-label={props.label}
			size={props.size}
			className={props.className}
		>
			<SelectValue placeholder={props.placeholder} />
		</SelectTrigger>
		<SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
			{props.options.map((o) => (
				<SelectItem key={o.value} value={o.value}>
					{o.label}
				</SelectItem>
			))}
		</SelectContent>
	</Select>
);

/** A button that waits for text must not grey out the box it waits for. */
export const WAITING =
	"has-disabled:[&:not(:has([popover]_:disabled))]:bg-background has-disabled:[&:not(:has([popover]_:disabled))]:opacity-100 dark:has-disabled:[&:not(:has([popover]_:disabled))]:bg-input/20";

interface WriteProps extends Omit<ComponentProps<"textarea">, "onChange" | "onSubmit"> {
	label: string;
	value: string;
	onChange: (value: string) => void;
	/** Ctrl or ⌘ with Enter. */
	onSubmit?: () => void;
	/** A line above the text. */
	head?: ReactNode;
	box?: string;
}
/** Where the owner writes: one box with its buttons inside, the same on every page. */
export function Write(props: WriteProps) {
	const { label, onChange, onSubmit, head, box, children, className, ...field } = props;
	const keys = (event: KeyboardEvent) => {
		if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
		event.preventDefault();
		if (!event.repeat) onSubmit?.();
	};
	return (
		<InputGroup className={cn("bg-background dark:bg-input/20", WAITING, box)}>
			{head && (
				<InputGroupAddon align="block-start" className="cursor-default">
					{head}
				</InputGroupAddon>
			)}
			<InputGroupTextarea
				aria-label={label}
				className={cn("max-h-112 overflow-y-auto", className)}
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={keys}
				{...field}
			/>
			{children && (
				<InputGroupAddon align="block-end" className="cursor-default flex-wrap justify-end gap-1.5">
					{children}
				</InputGroupAddon>
			)}
		</InputGroup>
	);
}
