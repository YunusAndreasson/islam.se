import assert from "node:assert/strict";
import test from "node:test";
import { build, encode } from "./smhi.mjs";
import worker from "./worker.mjs";

const now = Date.UTC(2026, 11, 12, 23);
const hour = 3600000;
const iso = (i) => new Date(now + i * hour).toISOString();
const time = Array.from({ length: 48 }, (_, i) => iso(i + 1));
function sample(path) {
	if (path === "times.json") return { time };
	if (path.includes("multipoint.json"))
		return {
			coordinates: [
				[0, 0],
				[18.07, 59.33],
				[20.22, 67.85],
			],
		};
	const field = path.split("/parameter/")[1].split("/")[0];
	const i = time.findIndex((t) => path.includes(t.replace(/[-:]|\.000/g, "")));
	return {
		createdTime: iso(0),
		referenceTime: iso(0),
		timeSeries: [
			{
				time: time[i],
				intervalParametersStartTime: iso(i),
				data: { [field]: [7, 1, 3] },
			},
		],
	};
}

test("national snapshot keeps the same indexes for all fields across midnight", async () => {
	const { grid, id, forecast } = await build(sample, now);
	assert.equal(JSON.parse(grid).points.length, 2);
	const f = JSON.parse(forecast);
	assert.equal(f.id, id);
	assert.equal(f.start, now);
	assert.equal(f.blocks.length, 288);
	assert.deepEqual([...Buffer.from(f.blocks[0], "base64")], [130, 134]);
	assert.deepEqual([...Buffer.from(f.blocks[287], "base64")], [10, 30]);
	assert.equal(encode(0, -9), 110);
	assert.equal(encode(2, -9), 255);
	assert.equal(encode(1, 28), 255);
	for (let field = 0; field < 6; field++) assert.equal(encode(field, 9999), 255);
});

test("rejects mixed runs, truncated grids and non-hourly time steps", async () => {
	for (const change of [
		(d) => (d.referenceTime = iso(-1)),
		(d) => d.timeSeries[0].data.wind_speed.pop(),
		(d) => (d.timeSeries[0].intervalParametersStartTime = iso(-2)),
	]) {
		await assert.rejects(
			build((path) => {
				const d = sample(path);
				if (path.includes("/wind_speed/")) change(d);
				return d;
			}, now),
			/Mixed SMHI/,
		);
	}
	await assert.rejects(build(sample, now + 7 * hour), /window/);
});

test("only national files are served and conditional requests have no body", async () => {
	const getWithMetadata = async (file) => ({ metadata: { etag: "forecast" }, value: file });
	const read = (file, query = "", headers = {}) =>
		worker.fetch(new Request("https://islam.se/api/weather/v1/" + file + query, { headers }), {
			WEATHER: { getWithMetadata },
		});
	assert.equal((await read("sweden", "?lat=59")).status, 400);
	assert.equal((await read("stockholm")).status, 404);
	assert.equal(await (await read("sweden")).text(), "sweden");
	assert.equal((await read("sweden", "", { "if-none-match": 'W/"forecast"' })).status, 304);
});
