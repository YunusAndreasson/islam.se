import { afterEach, describe, expect, it, vi } from "vitest";
import { shareOrCopy } from "./clipboard";

afterEach(() => vi.unstubAllGlobals());

const link = { title: "Vad är hajj?", url: "https://islam.se/svar/vad-ar-hajj/" };

function browser({ share, copies = true }: { share?: () => Promise<void>; copies?: boolean }) {
	const writeText = vi.fn(async () => {
		if (!copies) throw new DOMException("", "NotAllowedError");
	});
	vi.stubGlobal("navigator", { ...(share ? { share } : {}), clipboard: { writeText } });
	return writeText;
}

const refuse = (name: string) => () => Promise.reject(new DOMException("", name));

describe("shareOrCopy", () => {
	it("leaves the clipboard alone once the sheet has opened, sent or dismissed", async () => {
		for (const share of [() => Promise.resolve(), refuse("AbortError")]) {
			const writeText = browser({ share });
			expect(await shareOrCopy(link)).toBe("shared");
			expect(writeText).not.toHaveBeenCalled();
		}
	});

	it("copies the address where there is no sheet, or it refuses to open", async () => {
		for (const share of [undefined, refuse("NotAllowedError"), refuse("DataError")]) {
			const writeText = browser(share ? { share } : {});
			expect(await shareOrCopy(link)).toBe("copied");
			expect(writeText).toHaveBeenCalledWith(link.url);
		}
	});

	it("never claims a copy that did not happen", async () => {
		browser({ copies: false });
		expect(await shareOrCopy(link)).toBe("failed");
	});
});
