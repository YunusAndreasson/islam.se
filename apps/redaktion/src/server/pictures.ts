import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { dataDir, db } from "../db/client.ts";
import { covers } from "../db/schema.ts";

export function coverPicture(id: number): Response {
	const cover = Number.isInteger(id)
		? db().select().from(covers).where(eq(covers.id, id)).get()
		: undefined;
	// The worker names files after the row. Anything else in the column is not a picture of ours.
	const path =
		cover?.file && /^\d+\.webp$/.test(cover.file)
			? join(dataDir(), "covers", String(cover.essayId), cover.file)
			: null;
	if (!(path && existsSync(path))) return new Response("No picture here.", { status: 404 });
	return new Response(readFileSync(path), {
		headers: {
			"content-type": "image/webp",
			"cache-control": "private, max-age=31536000, immutable",
		},
	});
}
