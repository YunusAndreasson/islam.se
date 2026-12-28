import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import {
	createExtraction,
	ExtractionRefusedError,
	RATE_LIMIT_ATTEMPTS,
	replyText,
} from "./reply.js";

function reply(
	content: unknown[],
	stop_reason: Anthropic.StopReason = "end_turn",
	category?: string,
): Anthropic.Message {
	return {
		id: "msg_test",
		type: "message",
		role: "assistant",
		model: "claude-haiku-5-5",
		content,
		stop_reason,
		stop_details: category === undefined ? null : { type: "refusal", category, explanation: null },
		stop_sequence: null,
		usage: { input_tokens: 1, output_tokens: 1 },
	} as Anthropic.Message;
}

const json = '{"quotes":[{"text":"…"}]}';

describe("replyText", () => {
	// Regression: the extractors read response.content[0] as the answer. Haiku 5.5 thinks
	// by default and its replies open with a thinking block (empty text, a signature), so
	// every chunk threw »Unexpected response type« after the model bump.
	it("skips the thinking blocks a Haiku 5.5 reply opens with", () => {
		const message = reply([
			{ type: "thinking", thinking: "", signature: "sig" },
			{ type: "text", text: json, citations: null },
		]);
		expect(replyText(message), "the answer is the text block, wherever it sits").toBe(json);
	});

	it("joins the answer when it comes in several text blocks", () => {
		const message = reply([
			{ type: "text", text: '{"quotes":', citations: null },
			{ type: "text", text: "[]}", citations: null },
		]);
		expect(replyText(message), "a split answer must reach the JSON parser whole").toBe(
			'{"quotes":[]}',
		);
	});

	it("names a refusal and its category instead of parsing an empty answer", () => {
		const message = reply([], "refusal", "general_harms");
		expect(() => replyText(message), "a declined chunk has no quotes; say why").toThrow(
			ExtractionRefusedError,
		);
		expect(() => replyText(message)).toThrow(/general_harms/);
	});

	it("refuses an answer cut off at max_tokens", () => {
		const message = reply(
			[{ type: "text", text: '{"quotes":[{"text":"half', citations: null }],
			"max_tokens",
		);
		expect(
			() => replyText(message),
			"half a JSON array would parse to a silently short list of quotes",
		).toThrow(/max_tokens/);
	});

	it("throws when the reply is only thinking", () => {
		const message = reply([{ type: "thinking", thinking: "", signature: "sig" }]);
		expect(
			() => replyText(message),
			"no text block means no answer, not an empty quote list",
		).toThrow(/no answer text/);
	});
});

describe("createExtraction", () => {
	const rateLimited = () =>
		new Anthropic.RateLimitError(429, undefined, "rate limited", new Headers());

	/** A client whose first `failures` calls throw what `fail` makes, then answers. */
	function client(failures: number, fail: () => Error) {
		let calls = 0;
		const answer = reply([{ type: "text", text: json }]);
		const fake = {
			messages: {
				create: async () => {
					calls++;
					if (calls <= failures) throw fail();
					return answer;
				},
			},
		} as unknown as Pick<Anthropic, "messages">;
		return { fake, answer, calls: () => calls };
	}

	it("waits out a rate limit in doubling minutes, then returns the answer", async () => {
		const waits: number[] = [];
		const { fake, answer, calls } = client(3, rateLimited);
		const result = await createExtraction(fake, "system", "user", undefined, async (ms) => {
			waits.push(ms);
		});
		expect(result, "the reply after the rate limit lifts is the one returned").toBe(answer);
		expect(waits, "a batch run's rate limit needs minutes: 1, 2, 4").toEqual([
			60_000, 120_000, 240_000,
		]);
		expect(calls()).toBe(4);
	});

	it("gives up after the last attempt and throws the rate limit", async () => {
		const { fake, calls } = client(Number.POSITIVE_INFINITY, rateLimited);
		await expect(
			createExtraction(fake, "s", "u", undefined, () => Promise.resolve()),
		).rejects.toBeInstanceOf(Anthropic.RateLimitError);
		expect(calls(), "a run must not wait forever on a chunk").toBe(RATE_LIMIT_ATTEMPTS);
	});

	it("throws any other error at once, without waiting", async () => {
		const waits: number[] = [];
		const { fake, calls } = client(1, () => new Error("bad request"));
		await expect(
			createExtraction(fake, "s", "u", undefined, async (ms) => {
				waits.push(ms);
			}),
		).rejects.toThrow("bad request");
		expect(waits, "only a rate limit is worth minutes of waiting").toEqual([]);
		expect(calls()).toBe(1);
	});
});
