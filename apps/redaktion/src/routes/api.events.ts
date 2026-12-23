import { createFileRoute } from "@tanstack/react-router";
import { eventStream } from "../server/live.ts";

export const Route = createFileRoute("/api/events")({
	server: { handlers: { GET: ({ request }) => eventStream(request.signal) } },
});
