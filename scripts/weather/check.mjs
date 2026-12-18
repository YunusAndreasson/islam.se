import assert from "node:assert/strict";
import test from "node:test";
import { build, DAYS, delta, encode, HOURS, nextMidnight, PLANES, sky } from "./smhi.mjs";
import worker from "./worker.mjs";

const now = Date.UTC(2026, 11, 12, 23);
const hour = 3600000;
const iso = (i) => new Date(now + i * hour).toISOString();
// Hourly for 64 hours, two three-hour steps, then six-hourly to ten days, as SMHI publishes.
const offsets = [
	...Array.from({ length: 64 }, (_, i) => i + 1),
	67,
	70,
	...Array.from({ length: 29 }, (_, i) => 73 + 6 * i),
];
const time = offsets.map(iso);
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
				intervalParametersStartTime: iso(offsets[i] - 1),
				data: { [field]: [7, 1, 3] },
			},
		],
	};
}
const bytes = (block) => [...Buffer.from(block, "base64")];

test("national snapshot keeps the same indexes for all fields across midnight", async () => {
	const { grid, id, forecast } = await build(sample, now);
	assert.equal(JSON.parse(grid).points.length, 2);
	const f = JSON.parse(forecast);
	assert.equal(f.v, 2);
	assert.equal(f.id, id);
	assert.equal(f.start, now);
	assert.equal(f.blocks.length, HOURS * PLANES);
	// Temperature is difference-coded: the value first, then no change.
	assert.deepEqual(bytes(f.blocks[0]), [130, 134]);
	assert.deepEqual(bytes(f.blocks[PLANES]), [0, 0]);
	// Symbols are not.
	assert.deepEqual(bytes(f.blocks[(HOURS - 1) * PLANES + 1]), [1, 3]);
	// Direction 1° and 3° are both north, and the cloud cover rides in the same byte.
	assert.deepEqual(bytes(f.blocks[6]), [1, 3]);
	assert.equal(encode(0, -9), 110);
	assert.equal(encode(2, -9), 255);
	assert.equal(encode(1, 28), 255);
	for (let field = 0; field < 6; field++) assert.equal(encode(field, 9999), 255);
});

test("the outlook covers whole Stockholm days after the run's own", async () => {
	const { forecast } = await build(sample, now);
	const { daily } = JSON.parse(forecast);
	// 23:00 UTC on 12 December is midnight in Stockholm, so the run's day is the 13th.
	assert.equal(daily.first, Date.UTC(2026, 11, 13, 23));
	assert.equal(daily.blocks.length, DAYS * 4);
	for (let d = 0; d < DAYS; d++) {
		assert.deepEqual(bytes(daily.blocks[d * 4]), [130, 134], "low, day " + d);
		assert.deepEqual(bytes(daily.blocks[d * 4 + 1]), [130, 134], "high, day " + d);
		assert.deepEqual(bytes(daily.blocks[d * 4 + 2]), [1, 3], "symbol, day " + d);
		assert.deepEqual(bytes(daily.blocks[d * 4 + 3]), [1, 3], "risk, day " + d);
	}
	// Beyond the hourly window only every third hour is fetched.
	const fetched = [];
	await build((path) => {
		if (path.includes("/parameter/air_temperature/")) fetched.push(path);
		return sample(path);
	}, now);
	assert.ok(fetched.length < HOURS + 45, "outlook steps: " + (fetched.length - HOURS));
});

test("the day's symbol and risk describe the waking day, and agree with each other", async () => {
	// Which outlook day a step falls in, and the Stockholm hour its interval closes.
	// The outlook begins the day after the run's own, so hours 25–48 are its day 0.
	const local = (i) => ({
		day: Math.floor((offsets[i] - 1) / 24) - 1,
		hour: ((offsets[i] - 1) % 24) + 1,
	});
	const wet = ({ day, hour }) =>
		// Day 0: rain at three in the morning only. Day 1: one afternoon, which past the
		// hourly window is a single three-hour step of the five.
		// Day 2: thunder in one six-hour step of a dry day.
		(day === 0 && hour === 3) ||
		(day === 1 && hour >= 15 && hour <= 18) ||
		(day === 2 && hour === 7);
	const varied = (path) => {
		const reply = sample(path);
		if (!reply.timeSeries) return reply;
		const field = path.split("/parameter/")[1].split("/")[0];
		const at = local(time.indexOf(reply.timeSeries[0].time));
		const code = wet(at) ? (at.day === 2 ? 21 : 19) : 6;
		if (field === "symbol_code") reply.timeSeries[0].data[field] = [7, code, code];
		if (field === "probability_of_precipitation")
			reply.timeSeries[0].data[field] = [7, wet(at) ? 72 : 10, wet(at) ? 72 : 10];
		return reply;
	};
	const { daily } = JSON.parse((await build(varied, now)).forecast);
	// Rain while the country sleeps names neither the day nor its risk.
	assert.deepEqual(bytes(daily.blocks[2]), [6, 6]);
	assert.deepEqual(bytes(daily.blocks[3]), [10, 10]);
	// A wet afternoon does both.
	assert.deepEqual(bytes(daily.blocks[4 + 2]), [19, 19]);
	assert.deepEqual(bytes(daily.blocks[4 + 3]), [72, 72]);
	// Thunder is named however brief.
	assert.deepEqual(bytes(daily.blocks[8 + 2]), [21, 21]);
});

test("a day without a midday step is left empty", async () => {
	const short = { time: time.slice(0, HOURS + 2) };
	const { forecast } = await build((path) => (path === "times.json" ? short : sample(path)), now);
	const { daily } = JSON.parse(forecast);
	assert.deepEqual(bytes(daily.blocks[0]), [130, 134]);
	assert.deepEqual(bytes(daily.blocks[(DAYS - 1) * 4 + 2]), [255, 255]);
});

test("difference coding survives missing readings and wraps below zero", () => {
	const planes = [
		[10, 255, 200],
		[8, 20, 255],
		[255, 21, 3],
	].map((p) => Buffer.from(p));
	const coded = delta(planes).map((p) => [...p]);
	assert.deepEqual(coded, [
		[10, 255, 200],
		[253, 20, 255],
		[255, 1, 58],
	]);
	const last = [0, 0, 0];
	const decoded = coded.map((plane) =>
		plane.map((d, i) => {
			if (d === 255) return 255;
			last[i] = (last[i] + d) % 255;
			return last[i];
		}),
	);
	assert.deepEqual(
		decoded,
		planes.map((p) => [...p]),
	);
});

test("wind direction and cloud cover share a byte", () => {
	assert.equal(sky(0, 0), 0);
	assert.equal(sky(359, 8), 8);
	assert.equal(sky(180, 4), 8 * 9 + 4);
	assert.equal(sky(9999, 3), 16 * 9 + 3);
	assert.equal(sky(90, 9999), 255);
});

test("Stockholm midnights follow daylight saving", () => {
	assert.equal(nextMidnight(Date.UTC(2026, 11, 13, 10)), Date.UTC(2026, 11, 13, 23));
	// 29 March 2026 is 23 hours long.
	const spring = nextMidnight(Date.UTC(2026, 2, 28, 12));
	assert.equal(spring, Date.UTC(2026, 2, 28, 23));
	assert.equal(nextMidnight(spring), Date.UTC(2026, 2, 29, 22));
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
		worker.fetch(new Request("https://islam.se/api/weather/v2/" + file + query, { headers }), {
			WEATHER: { getWithMetadata },
		});
	assert.equal((await read("sweden", "?lat=59")).status, 400);
	assert.equal((await read("stockholm")).status, 404);
	assert.equal(await (await read("sweden")).text(), "v2-sweden");
	assert.equal(await (await read("grid-" + "a".repeat(20))).text(), "grid-" + "a".repeat(20));
	assert.equal((await read("sweden", "", { "if-none-match": 'W/"forecast"' })).status, 304);
	const old = await worker.fetch(new Request("https://islam.se/api/weather/v1/sweden"), {
		WEATHER: { getWithMetadata },
	});
	assert.equal(old.status, 404);
});
