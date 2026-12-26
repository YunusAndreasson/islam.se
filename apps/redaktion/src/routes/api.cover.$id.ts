import { createFileRoute } from "@tanstack/react-router";
import { coverPicture } from "../server/pictures.ts";

export const Route = createFileRoute("/api/cover/$id")({
	server: { handlers: { GET: ({ params }) => coverPicture(Number(params.id)) } },
});
