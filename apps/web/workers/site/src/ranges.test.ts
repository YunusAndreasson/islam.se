import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { byteRange, parseRange } from "./ranges";

// Node has no FixedLengthStream; a plain pass-through carries the same bytes.
class PassThrough extends TransformStream {
	constructor(_length: number) {
		super();
	}
}
beforeEach(() => vi.stubGlobal("FixedLengthStream", PassThrough));
afterEach(() => vi.unstubAllGlobals());

const SIZE = 700_000;
const BYTES = Uint8Array.from({ length: SIZE }, (_, i) => (i * 7) % 251);

function ask(range?: string, extra: Record<string, string> = {}, method = "GET") {
	const file = new Response(method === "HEAD" ? null : BYTES, {
		headers: { "content-type": "audio/mpeg", etag: '"a"' },
	});
	const headers = { ...(range ? { range } : {}), ...extra };
	return byteRange(new Request("https://islam.se/audio/x.mp3", { method, headers }), file, SIZE);
}

describe("parseRange", () => {
	it.each([
		["bytes=0-1", { start: 0, end: 1 }],
		["bytes=5-", { start: 5, end: 99 }],
		["bytes=5-500", { start: 5, end: 99 }],
		["bytes=-10", { start: 90, end: 99 }],
		["bytes=-500", { start: 0, end: 99 }],
		["bytes=99-99", { start: 99, end: 99 }],
		["bytes=100-", "unsatisfiable"],
		["bytes=-0", "unsatisfiable"],
		["bytes=5-4", null],
		["bytes=-", null],
		["bytes=0-1,5-6", null],
		["items=0-1", null],
		[null, null],
	])("%s", (header, expected) => {
		expect(parseRange(header, 100)).toEqual(expected);
	});
});

describe("byteRange", () => {
	it.each([
		["bytes=0-1", 0, 2],
		["bytes=300000-600000", 300_000, 600_001],
		["bytes=650000-", 650_000, SIZE],
		["bytes=-5", SIZE - 5, SIZE],
		["bytes=0-", 0, SIZE],
	])("sends exactly the bytes of %s", async (range, from, to) => {
		const response = ask(range);
		expect(response.status).toBe(206);
		expect(response.headers.get("content-range")).toBe(`bytes ${from}-${to - 1}/${SIZE}`);
		expect(response.headers.get("content-length")).toBe(String(to - from));
		expect(response.headers.get("content-type")).toBe("audio/mpeg");
		const body = new Uint8Array(await response.arrayBuffer());
		expect(Buffer.compare(body, BYTES.subarray(from, to))).toBe(0);
	});

	it("sends the whole file and says that ranges work", async () => {
		const response = ask();
		expect(response.status).toBe(200);
		expect(response.headers.get("accept-ranges")).toBe("bytes");
		expect((await response.arrayBuffer()).byteLength).toBe(SIZE);
	});

	it("answers a range past the end with 416 and the length", async () => {
		const response = ask("bytes=700000-");
		expect(response.status).toBe(416);
		expect(response.headers.get("content-range")).toBe(`bytes */${SIZE}`);
	});

	// A recording published again keeps its address: two halves of two files must not meet.
	it("sends the whole file when the reader's part is of an older one", () => {
		expect(ask("bytes=5-9", { "if-range": '"b"' }).status).toBe(200);
		expect(ask("bytes=5-9", { "if-range": '"a"' }).status).toBe(206);
	});

	it("answers HEAD with the headers alone", async () => {
		const response = ask("bytes=0-1", {}, "HEAD");
		expect(response.status).toBe(206);
		expect(await response.text()).toBe("");
	});

	it("leaves a 304 and a file of unknown length alone", () => {
		const unchanged = new Response(null, { status: 304 });
		const request = new Request("https://islam.se/x.pdf", { headers: { range: "bytes=0-1" } });
		expect(byteRange(request, unchanged, 10)).toBe(unchanged);
		const file = new Response("x");
		expect(byteRange(request, file, undefined)).toBe(file);
	});
});
