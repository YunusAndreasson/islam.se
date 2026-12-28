// Byte ranges for sound and PDFs. Workers' static files ignore `Range`, and Safari plays no
// sound without a 206. On Pages the zone's cache answered these.

/** Cloudflare's stream with a known length: the answer gets a Content-Length. */
declare const FixedLengthStream: new (
	length: number,
) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };

const CHUNK = 256 * 1024;

type Range = { start: number; end: number } | "unsatisfiable" | null;

/** The one range a header asks for, or null when the whole file is the answer: no range,
 *  another unit, a malformed one, or several at once, which RFC 9110 lets a server ignore. */
export function parseRange(header: string | null, size: number): Range {
	const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "") ?? [];
	if (first === undefined || last === undefined || first + last === "") return null;
	if (first === "") {
		const length = Math.min(Number(last), size);
		return length > 0 ? { start: size - length, end: size - 1 } : "unsatisfiable";
	}
	const start = Number(first);
	if (last !== "" && Number(last) < start) return null;
	if (start >= size) return "unsatisfiable";
	return { start, end: last === "" ? size - 1 : Math.min(Number(last), size - 1) };
}

/** Copy `length` bytes from `start`, reading past what comes before. The files run to 23 MB
 *  and a Worker has 128 MB for every request it is serving, so nothing is held but a chunk. */
async function copy(
	source: ReadableStream<Uint8Array>,
	target: WritableStream<Uint8Array>,
	start: number,
	length: number,
): Promise<void> {
	const reader = source.getReader({ mode: "byob" });
	const writer = target.getWriter();
	let skip = start;
	let left = length;
	let buffer = new ArrayBuffer(CHUNK);
	try {
		while (left > 0) {
			const { done, value } = await reader.read(new Uint8Array(buffer));
			if (done) break;
			if (skip >= value.byteLength) {
				skip -= value.byteLength;
				buffer = value.buffer;
				continue;
			}
			const part = value.subarray(skip, skip + left);
			skip = 0;
			left -= part.byteLength;
			await writer.write(part);
			buffer = new ArrayBuffer(CHUNK);
		}
		await writer.close();
	} catch (error) {
		// The listener moved on to another place in the recording, or closed the page.
		await writer.abort(error).catch(() => undefined);
	} finally {
		await reader.cancel().catch(() => undefined);
	}
}

/** Answer a byte range from a whole file. A file without a known size is returned as it is.
 * @param size the file's length, which the asset server does not tell */
export function byteRange(request: Request, file: Response, size: number | undefined): Response {
	if (size === undefined || file.status !== 200) return file;
	const headers = new Headers(file.headers);
	headers.set("accept-ranges", "bytes");

	// If-Range: the reader has a part of a file, and wants more only if it is still the same.
	const condition = request.headers.get("if-range");
	const same = !condition || condition === file.headers.get("etag");
	const range = same ? parseRange(request.headers.get("range"), size) : null;
	if (!range) return new Response(file.body, { status: 200, headers });

	if (range === "unsatisfiable") {
		file.body?.cancel().catch(() => undefined);
		headers.delete("content-type");
		headers.set("content-range", `bytes */${size}`);
		return new Response(null, { status: 416, headers });
	}

	const length = range.end - range.start + 1;
	headers.set("content-range", `bytes ${range.start}-${range.end}/${size}`);
	headers.set("content-length", String(length));
	if (!file.body) return new Response(null, { status: 206, headers });
	const { readable, writable } = new FixedLengthStream(length);
	void copy(file.body, writable, range.start, length);
	return new Response(readable, { status: 206, headers });
}
