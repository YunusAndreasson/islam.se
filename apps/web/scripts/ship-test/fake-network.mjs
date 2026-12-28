// Loaded into ship.mjs by the test: the two public addresses are servers on this machine,
// and nothing else can be fetched. With BROKEN set every answer is a 500 and time flies, so
// that the script gives up at once instead of after three minutes.
const edge = JSON.parse(process.env.EDGE ?? "{}");
const network = globalThis.fetch;

globalThis.fetch = (address, init) => {
	const url = new URL(address);
	if (url.hostname === "127.0.0.1") return network(url, init);
	const origin = edge[url.host];
	if (!origin) throw new Error(`The test may not reach ${url.host}`);
	if (process.env.BROKEN) return Promise.resolve(new Response("broken", { status: 500 }));
	return network(origin + url.pathname + url.search, init);
};

if (process.env.BROKEN) {
	const { now } = Date;
	let ahead = 0;
	Date.now = () => {
		ahead += 60_000;
		return now() + ahead;
	};
	globalThis.setTimeout = (callback) => setImmediate(callback);
}
