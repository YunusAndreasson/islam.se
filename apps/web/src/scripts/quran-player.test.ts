import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

async function setup(rejectPlay = false) {
	vi.resetModules();
	const attrs = new Map<string, string>();
	const button = Object.assign(new EventTarget(), {
		dataset: { audio: "/verse.mp3", qvReady: "" },
		setAttribute: (key: string, value: string) => attrs.set(key, value),
		removeAttribute: (key: string) => attrs.delete(key),
	});
	const word = { classList: { add: vi.fn(), remove: vi.fn() } };
	const second = { classList: { add: vi.fn(), remove: vi.fn() } };
	let frame: (() => void) | undefined;
	vi.stubGlobal("requestAnimationFrame", (next: () => void) => {
		frame = next;
		return 1;
	});
	const paint = () => {
		const next = frame;
		frame = undefined;
		next?.();
	};
	const arabic = {
		dataset: { segments: "[[1,0,400],[2,450,900],[1,900,1000]]" },
		querySelector: (s: string) => (s.includes('"1"') ? word : second),
		setAttribute: vi.fn(),
		removeAttribute: vi.fn(),
	};
	const fig = { querySelector: (s: string) => (s === ".qv-play" ? button : arabic) };
	vi.stubGlobal("document", new EventTarget());
	let audio: FakeAudio | undefined;
	class FakeAudio extends EventTarget {
		paused = true;
		currentTime = 0;
		constructor() {
			super();
			audio = this;
		}
		play() {
			this.paused = false;
			this.dispatchEvent(new Event("play"));
			return rejectPlay ? Promise.reject(new Error("codec unavailable")) : Promise.resolve();
		}
		pause() {
			this.paused = true;
			this.dispatchEvent(new Event("pause"));
		}
	}
	vi.stubGlobal("Audio", FakeAudio);
	const { initQuranPlayers } = await import("./quran-player");
	initQuranPlayers({ querySelectorAll: () => [fig] } as unknown as ParentNode);
	button.dispatchEvent(new Event("click"));
	await Promise.resolve();
	if (!audio) throw new Error("The play button did not create audio");
	return { audio, attrs, word, second, paint };
}

describe("Quran player state", () => {
	it("returns to idle when playback rejects after the play event", async () => {
		const { attrs } = await setup(true);
		expect(attrs.has("data-playing")).toBe(false);
		expect(attrs.get("aria-pressed")).toBe("false");
	});

	it("clears the playing state and word highlight on a media error", async () => {
		const { audio, attrs, word } = await setup();
		expect(word.classList.add).toHaveBeenCalledWith("is-active");
		audio.dispatchEvent(new Event("error"));
		expect(attrs.get("aria-pressed")).toBe("false");
		expect(word.classList.remove).toHaveBeenCalledWith("is-active");
	});

	it("follows the voice from frame to frame, back to a word he repeats", async () => {
		const { audio, word, second, paint } = await setup();
		expect(word.classList.add).toHaveBeenCalledTimes(1);
		audio.currentTime = 0.42; // the gap after a word belongs to it
		paint();
		expect(word.classList.remove).not.toHaveBeenCalled();
		audio.currentTime = 0.5;
		paint();
		expect(second.classList.add).toHaveBeenCalledWith("is-active");
		audio.currentTime = 0.95;
		paint();
		expect(word.classList.add).toHaveBeenCalledTimes(2);
	});

	it("lets go of the word and stops following when the recitation pauses or ends", async () => {
		const { audio, word, second, paint } = await setup();
		audio.pause();
		expect(word.classList.remove).toHaveBeenCalledWith("is-active");
		audio.dispatchEvent(new Event("ended"));
		audio.currentTime = 0.5;
		paint();
		expect(second.classList.add).not.toHaveBeenCalled();
	});
});
