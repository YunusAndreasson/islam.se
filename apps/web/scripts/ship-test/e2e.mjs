#!/usr/bin/env node
// Proves on this machine what scripts/ship.mjs promises, with the real cf: what it refuses,
// what it sends, and that a site which fails the check goes back to the version before.
// Cloudflare is a stand-in with a made-up account, so nothing leaves the machine. It also
// bundles the Worker, with a site of a dozen small files. Run by `pnpm check:edge`.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { fakeCloudflare } from "./fake-cloudflare.mjs";
import { makeFixture } from "./fixture.mjs";

const PREVIOUS = "11111111-2222-4333-8444-555555555555";
const CONFIG = "workers/site/cloudflare.config.ts";
const HOST = "islam-se-site.example.workers.dev";

const { root, edit } = makeFixture();
const site = join(root, "workers/site");
const state = { exists: true, secrets: ["IP_SALT", "TURNSTILE_SECRET"], deployments: [] };
const api = await fakeCloudflare(state);
const gitDir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], {
	cwd: import.meta.dirname,
	encoding: "utf8",
}).stdout.trim();
const failures = [];

const deployment = (message) => ({
	id: "id",
	strategy: "percentage",
	versions: [{ version_id: PREVIOUS, percentage: 100 }],
	annotations: message ? { "workers/message": message } : {},
});

async function ship(args, env = {}) {
	api.calls.length = 0;
	const child = spawn(
		process.execPath,
		["--import", join(import.meta.dirname, "fake-network.mjs"), "scripts/ship.mjs", ...args],
		{
			cwd: root,
			// A failed check is tried again for up to 15 minutes. Here nothing takes that long.
			timeout: 120_000,
			env: {
				PATH: process.env.PATH,
				TMPDIR: root,
				// No login to find, and no other account to reach.
				HOME: join(root, "empty-home"),
				CLOUDFLARE_API_BASE_URL: api.url,
				CLOUDFLARE_API_TOKEN: "made-up",
				CLOUDFLARE_ACCOUNT_ID: "fake",
				WRANGLER_SEND_METRICS: "false",
				GIT_DIR: gitDir,
				...env,
			},
		},
	);
	let output = "";
	for (const stream of [child.stdout, child.stderr]) {
		stream.on("data", (chunk) => {
			output += chunk;
		});
	}
	const [status] = await once(child, "close");
	return { status, output };
}

const writes = () => api.calls.filter(({ name }) => !name.startsWith("GET "));
const sent = (ending) => writes().find(({ name }) => name.endsWith(ending))?.body;

function check(what, ok, { output } = {}) {
	console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
	if (!ok)
		failures.push(
			`${what}\n${output ?? ""}\n${writes()
				.map(({ name }) => name)
				.join("\n")}`,
		);
}

/** The served site, for the public host it stands in for. */
async function serve(host) {
	const probe = createServer().listen(0, "127.0.0.1");
	await once(probe, "listening");
	const { port } = probe.address();
	probe.close();
	const server = spawn(
		join(site, "node_modules/.bin/wrangler"),
		[
			"dev",
			"--experimental-new-config",
			...["--ip", "127.0.0.1", "--port", String(port), "--inspector-port", "0"],
			...["--local-upstream", host, "--persist-to", join(root, `state-${host}`)],
			...["--show-interactive-dev-session=false", "--log-level", "error"],
		],
		{ cwd: site, stdio: "ignore" },
	);
	const origin = `http://127.0.0.1:${port}`;
	for (let i = 0; i < 120 && !(await fetch(origin).catch(() => null)); i++) {
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	return { origin, server };
}

// What it refuses, before anything is built or sent.
const SHAPE = "\t\tworkersDev: true,\n\t\tpreviewUrls: false,\n";
const route = (pattern) => `{ type: "fetch", pattern: "${pattern}", zone: "islam.se" }`;
// What the repo's own config says. The test starts from the shape it had beside the live site.
const LIVE = `\t\ttriggers: [triggers.fetch({ pattern: "islam.se/*", zone: "islam.se" })],
\t\tworkersDev: false,
\t\tpreviewUrls: false,
`;
edit(CONFIG, LIVE, SHAPE);
const refusals = [
	["another Worker's name", 'name: "islam-se-site"', 'name: "islam-se"', /names "islam-se"/],
	["another domain", SHAPE, LIVE.replace("islam.se/*", "zuhd.news/*"), /one of two shapes/],
	[
		"a second route",
		SHAPE,
		LIVE.replace("]", `, ${route("www.islam.se/*")}]`),
		/one of two shapes/,
	],
	[
		"a part of the site",
		SHAPE,
		LIVE.replace("islam.se/*", "islam.se/koran/*"),
		/one of two shapes/,
	],
	["no route and no workers.dev", SHAPE, SHAPE.replace("true", "false"), /one of two shapes/],
	[
		"the domain beside workers.dev",
		SHAPE,
		`\t\ttriggers: [${route("islam.se/*")}],\n${SHAPE}`,
		/one of two shapes/,
	],
	["a custom domain", SHAPE, `${SHAPE}\t\tdomains: ["islam.se"],\n`, /also sets domains/],
	["an empty list of routes", SHAPE, `${SHAPE}\t\ttriggers: [],\n`, /one of two shapes/],
	["another account", "\tworker: {", '\taccountId: "x",\n\tworker: {', /also sets accountId/],
	["a function", "export default defineConfig({", "export default () => ({", /never a function/],
];
for (const [what, from, to, message] of refusals) {
	const undo = edit(CONFIG, from, to);
	const run = await ship(["--dry-run"]);
	check(
		`Refuses ${what}`,
		run.status === 1 &&
			message.test(run.output) &&
			!run.output.includes("[rehearsal]") &&
			api.calls.length === 0,
		run,
	);
	undo();
}
let run = await ship([]);
check(
	"Beside the live site, it wants --beside",
	run.status === 1 && /add --beside/.test(run.output) && api.calls.length === 0,
	run,
);
run = await ship(["--beside"], { CLOUDFLARE_CI_OVERRIDE_WORKER_NAME: "islam-se" });
check(
	"A variable that renames the Worker stops it",
	run.status === 1 && /would deploy "islam-se"/.test(run.output) && api.calls.length === 0,
	run,
);

const beside = await serve(HOST);
const live = await serve("islam.se");
const EDGE = JSON.stringify({ [HOST]: beside.origin, "islam.se": live.origin });

// The first publish, beside the live site.
state.exists = false;
run = await ship(["--beside"], { EDGE });
check(
	"The first publish asks for the secrets before it sends a file",
	run.status === 1 && /--secrets-file/.test(run.output) && writes().length === 0,
	run,
);
writeFileSync(join(root, "secrets.json"), '{"IP_SALT":"a","TURNSTILE_SECRET":"b"}');
run = await ship(["--beside", "--secrets-file", join(root, "secrets.json")], { EDGE });
check(
	"The first publish goes to workers.dev and is checked there",
	run.status === 0 && run.output.includes(`[check] https://${HOST} serves this build`),
	run,
);
check(
	"It touches no domain",
	writes().every(
		({ name }) => name.includes("/islam-se-site") || name.endsWith("/assets/upload"),
	) && !writes().some(({ name }) => /domains|routes/.test(name)),
	run,
);

// Live.
state.exists = true;
state.deployments = [deployment("0123456789ab: Before")];
const undo = edit(CONFIG, SHAPE, LIVE);
run = await ship(["--beside"], { EDGE });
check(
	"--beside never publishes to the domain",
	run.status === 1 && /--beside is for the time before/.test(run.output) && api.calls.length === 0,
	run,
);
run = await ship([], { EDGE });
check(
	"A publish goes to islam.se and is checked there",
	run.status === 0 && run.output.includes("[check] https://islam.se serves this build"),
	run,
);
check(
	"It takes that route alone, and touches no custom domain",
	sent("/routes") === '[{"pattern":"islam.se/*","zone_name":"islam.se"}]' &&
		!writes().some(({ name }) => name.includes("domains")),
	run,
);
const message = JSON.parse(sent("/deployments") ?? "{}").annotations?.["workers/message"] ?? "";
check("The version says which commit it is", /^[0-9a-f]{12}: ./.test(message), run);
check(
	"The secrets are kept",
	sent("/versions")?.includes('{"name":"IP_SALT","type":"inherit"}'),
	run,
);

run = await ship([], { EDGE, BROKEN: "1" });
const last = JSON.parse(writes().at(-1).body);
check(
	"A site that fails the check goes back to the version before",
	run.status === 1 &&
		run.output.includes(`islam-se-site is back on ${PREVIOUS}`) &&
		last.versions.length === 1 &&
		last.versions[0].version_id === PREVIOUS &&
		last.versions[0].percentage === 100,
	run,
);
check(
	"And still says which commit that is",
	last.annotations["workers/message"].startsWith("0123456789ab: Before"),
	run,
);

state.refuseRollback = true;
run = await ship([], { EDGE, BROKEN: "1" });
check(
	"A rollback that fails is shouted, with the command to run",
	run.status === 1 &&
		/THE ROLLBACK FAILED[\s\S]*cf workers deployments create --worker islam-se-site/.test(
			run.output,
		),
	run,
);
state.refuseRollback = false;
undo();

run = await ship(["--live-commit"]);
check(
	"--live-commit prints the commit alone",
	run.status === 0 && run.output === "0123456789ab\n",
	run,
);
state.deployments = [deployment("")];
run = await ship(["--live-commit"]);
check(
	"--live-commit fails when no commit is named",
	run.status === 1 && /does not say which commit/.test(run.output),
	run,
);

run = await ship(["--check"], { EDGE });
check(
	"--check looks at islam.se and asks Cloudflare nothing",
	run.status === 0 &&
		run.output.includes("[check] https://islam.se serves this build") &&
		api.calls.length === 0,
	run,
);
run = await ship(["--check"], { EDGE, BROKEN: "1" });
check(
	"--check fails when islam.se is not this build",
	run.status === 1 && /islam\.se does not serve this build/.test(run.output),
	run,
);

run = await ship(["--dry-run"]);
check(
	"A dry run serves the build here and asks Cloudflare nothing",
	run.status === 0 && /\[check\]/.test(run.output) && api.calls.length === 0,
	run,
);

api.server.close();
for (const { server } of [beside, live]) {
	server.kill("SIGTERM");
	if (server.exitCode === null) await once(server, "exit");
}
rmSync(root, { recursive: true, force: true });
console.log(failures.length === 0 ? "\nship.mjs: all passed" : `\n${failures.join("\n\n")}`);
process.exit(failures.length === 0 ? 0 : 1);
