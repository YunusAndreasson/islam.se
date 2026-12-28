#!/usr/bin/env node
// Publishes dist/ on Cloudflare as the Worker in workers/site, checks that the served site is
// this build, and goes back to the version before it if it is not. Run by `pnpm ship` and,
// without a terminal, by scripts/deploy-bonetider-daily.sh.
//
//   node scripts/ship.mjs                 publish to islam.se
//   node scripts/ship.mjs --beside        publish to workers.dev only; islam.se is not touched
//   node scripts/ship.mjs --dry-run       everything but the upload, against Cloudflare's own
//                                         server on this machine; needs no login
//   node scripts/ship.mjs --check         is islam.se serving this build? Changes nothing
//   node scripts/ship.mjs --live-commit   print the commit the live version was built from
//
// Which of the first two is allowed depends on workers/site/cloudflare.config.ts, and every
// other shape of that file is refused. --secrets-file FILE goes to `cf deploy`: the very first
// publish needs it, because Cloudflare has no secrets for a Worker that does not exist yet.
//
// Logs in as `cf` does, or with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const WEB = join(import.meta.dirname, "..");
const DIST = join(WEB, "dist");
const SITE = join(WEB, "workers/site");
const BIN = join(SITE, "node_modules/.bin");
const OUTPUT = join(SITE, ".cloudflare/output");
const CONFIG = "workers/site/cloudflare.config.ts";
// Constants, never arguments: the one Worker this may replace and the one domain it serves.
const WORKER = "islam-se-site";
const DOMAIN = "islam.se";
// A route, never a custom domain: that wants the domain's DNS record gone first, and for up to
// half an hour some readers would be told that islam.se does not exist.
const ROUTE = { type: "fetch", pattern: `${DOMAIN}/*`, zone: DOMAIN };

class Refusal extends Error {}
const refuse = (message) => {
	throw new Refusal(message);
};
const log = (step, detail) => console.log(`[${step}] ${detail}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── The guard ──────────────────────────────────────────────────────────────────────────

const isPlain = (value) =>
	value !== null &&
	typeof value === "object" &&
	!Array.isArray(value) &&
	typeof value.then !== "function";

/** "beside" or "live", or a refusal. A deploy detaches a domain the config leaves out, claims
 *  any it names, and takes over the name it gives, so nothing is accepted that is not known. */
export function shapeOf(config) {
	// A function could answer cf with another name or domain than it answers here.
	if (!(isPlain(config) && isPlain(config.worker))) {
		refuse(`${CONFIG} must export one plain object with a plain \`worker\`, never a function.`);
	}
	const { worker } = config;
	const known = [
		"name",
		"entrypoint",
		"compatibilityDate",
		"assets",
		"env",
		"triggers",
		"workersDev",
		"previewUrls",
	];
	const extra = [
		...Object.keys(config).filter((key) => key !== "worker"),
		...Object.keys(worker).filter((key) => !known.includes(key)),
	];
	if (extra.length > 0) {
		refuse(`${CONFIG} also sets ${extra.join(", ")}. Decide what it may do, then allow it here.`);
	}
	if (worker.name !== WORKER) {
		refuse(`${CONFIG} names "${worker.name}". Only ${WORKER} may be published from here.`);
	}
	if (worker.triggers === undefined && worker.workersDev === true && worker.previewUrls === false) {
		return "beside";
	}
	if (
		JSON.stringify(worker.triggers) === JSON.stringify([ROUTE]) &&
		worker.workersDev === false &&
		worker.previewUrls === false
	) {
		return "live";
	}
	return refuse(
		`${CONFIG} must have one of two shapes. Beside the live site: no \`triggers\`, workersDev true, previewUrls false. ` +
			`Live: the one route ${ROUTE.pattern}, workersDev false, previewUrls false.`,
	);
}

async function guard() {
	let config;
	try {
		config = (await import(pathToFileURL(join(WEB, CONFIG)).href)).default;
	} catch (error) {
		refuse(`${CONFIG} does not load: ${String(error?.message ?? error).split("\n")[0]}`);
	}
	const shape = shapeOf(config);
	for (const file of ["index.html", "404.html", "_headers", "_redirects"]) {
		if (!existsSync(join(DIST, file))) refuse(`dist/${file} is missing. Build the site first.`);
	}
	log(
		"guard",
		`${CONFIG} names ${WORKER}, ${shape === "live" ? `on ${DOMAIN}` : "beside the live site"}`,
	);
	return shape;
}

// ── cf ─────────────────────────────────────────────────────────────────────────────────

/** Runs in workers/site: anywhere with Astro in package.json, cf would build the site again. */
const cf = (args, options = {}) =>
	spawnSync(join(BIN, "cf"), args, {
		cwd: SITE,
		encoding: "utf8",
		stdio: ["ignore", "inherit", "inherit"],
		...options,
	});

/** `cf deploy` of what `cf build` wrote, and cf's own record of what it did, or null if it
 *  failed. cf shares wrangler's deploy code and writes the record to the file this variable
 *  names. Its docs do not list the variable, so the rehearsal proves it before every upload. */
function deploy(args, env = {}) {
	const folder = mkdtempSync(join(tmpdir(), "islam-se-ship-"));
	const record = join(folder, "record.ndjson");
	try {
		const { status } = cf(["deploy", "--prebuilt", ...args], {
			env: { ...process.env, ...env, WRANGLER_OUTPUT_FILE_PATH: record },
		});
		if (status !== 0) return null;
		const lines = existsSync(record)
			? readFileSync(record, "utf8").split("\n").filter(Boolean)
			: [];
		return lines.map((line) => JSON.parse(line)).findLast((line) => line.type === "deploy") ?? {};
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Builds the upload and runs the deploy dry, with a made-up token and an address where nobody
 *  answers, so that nothing can be sent even if the flag were ignored. */
function rehearse() {
	if (cf(["build"]).status !== 0) refuse("cf build failed.");
	const plan = deploy(["--dry-run"], {
		CLOUDFLARE_API_BASE_URL: "http://127.0.0.1:9",
		CLOUDFLARE_API_TOKEN: "rehearsal",
		CLOUDFLARE_ACCOUNT_ID: "rehearsal",
	});
	if (!plan) refuse("cf deploy --dry-run failed.");
	if (plan.worker_name !== WORKER) {
		refuse(`cf would deploy "${plan.worker_name}". Look for a variable that renames the Worker.`);
	}
	log("rehearsal", "cf accepts the config, the code and the files; nothing sent");
}

/** The deployment that takes the traffic now: its version and its message, "<commit>: …".
 *  Null while the Worker does not exist. */
function current() {
	const { status, stdout, stderr } = cf(["workers", "deployments", "list", "--worker", WORKER], {
		stdio: ["ignore", "pipe", "pipe"],
	});
	if (status !== 0) {
		// 10007: no such Worker.
		if (/"code":\s*10007\b/.test(stdout + stderr)) return null;
		refuse(`cf workers deployments list failed:\n${stderr || stdout}`);
	}
	const [newest] = JSON.parse(stdout).deployments ?? [];
	const version = newest?.versions?.find(({ percentage }) => percentage === 100)?.version_id;
	if (!version)
		refuse(`${WORKER} is not serving one version at 100%. Look in the dashboard first.`);
	return { version, message: newest.annotations?.["workers/message"] ?? "" };
}

const rollbackArgs = ({ version, message }) => [
	"workers",
	"deployments",
	"create",
	"--worker",
	WORKER,
	"--body",
	JSON.stringify({
		strategy: "percentage",
		versions: [{ version_id: version, percentage: 100 }],
		// The commit stays first: --live-commit reads it here.
		annotations: { "workers/message": `${message} (rolled back to)`.slice(0, 100) },
	}),
];

/** True only when Cloudflare answers with that version, alone and at 100%. The answer is not
 *  printed, since it holds the account's address. */
function rollBack(previous) {
	const { status, stdout } = cf(rollbackArgs(previous), { stdio: ["ignore", "pipe", "inherit"] });
	if (status !== 0) return false;
	try {
		const { versions } = JSON.parse(stdout);
		return (
			versions.length === 1 &&
			versions[0].version_id === previous.version &&
			versions[0].percentage === 100
		);
	} catch {
		return false;
	}
}

// ── The check of the served site ───────────────────────────────────────────────────────

const built = (file) => readFileSync(join(DIST, file));

/** One file of each kind the check needs. A publish without one of them is not this site. */
function samples() {
	const first = (folder, extension) => {
		const file = readdirSync(join(DIST, folder), { recursive: true, encoding: "utf8" })
			.sort()
			.find((name) => name.endsWith(extension));
		return file ? join(folder, file) : refuse(`dist/${folder} holds no ${extension} file.`);
	};
	const [from, to] = built("_redirects").toString().split("\n")[0].split(" ");
	return {
		script: first("_astro", ".js"),
		sound: first("audio", ".mp3"),
		document: first("bonetider", ".pdf"),
		moved: { from, to },
	};
}

/** The served site against dist/, as a list of what is wrong. */
async function check(origin, { indexed }) {
	const { script, sound, document, moved } = samples();
	const problems = [];
	const expect = (ok, problem) => {
		if (!ok) problems.push(problem);
	};
	const ask = async (path, init = {}) => {
		const answer = await fetch(origin + path, { redirect: "manual", ...init });
		const body = Buffer.from(await answer.arrayBuffer());
		return { status: answer.status, body, header: (name) => answer.headers.get(name) ?? "" };
	};
	// Cloudflare puts a script of its own just before </body> on islam.se.
	const isPage = (body, file) => {
		const html = built(file);
		return body
			.subarray(0, html.lastIndexOf("</body>"))
			.equals(html.subarray(0, html.lastIndexOf("</body>")));
	};

	const front = await ask("/");
	expect(
		front.status === 200 && isPage(front.body, "index.html"),
		`/ (${front.status}) is not this build's front page`,
	);
	expect(front.header("vary").toLowerCase().includes("accept"), "/ does not vary on Accept");
	expect(front.header("strict-transport-security") !== "", "/ has none of the headers in _headers");

	const kept = front.header("x-robots-tag").includes("noindex");
	expect(
		kept !== indexed,
		indexed ? "/ tells search engines to leave" : "/ may be indexed on workers.dev",
	);

	const slashless = await ask("/bonetider");
	expect(
		slashless.status === 308 && slashless.header("location") === "/bonetider/",
		`/bonetider answers ${slashless.status}, not a 308 to /bonetider/`,
	);
	const old = await ask(moved.from);
	expect(
		old.status === 301 && old.header("location") === moved.to,
		`${moved.from} answers ${old.status}, not a 301 to ${moved.to}`,
	);

	for (const path of ["/finns-inte-alls", "/_astro/finns-inte-alls.js"]) {
		const missing = await ask(path);
		expect(
			missing.status === 404 && isPage(missing.body, "404.html"),
			`${path} (${missing.status}) is not the 404 page`,
		);
		expect(
			missing.header("cache-control") === "no-store",
			`the 404 for ${path} may be kept by a browser`,
		);
	}
	for (const path of ["/_headers", "/_redirects"]) {
		expect((await ask(path)).status === 404, `${path} is served`);
	}

	const code = await ask(`/${script}`);
	expect(
		code.status === 200 && code.body.equals(built(script)),
		`/${script} (${code.status}) is not this build's file`,
	);
	expect(code.header("cache-control").includes("immutable"), `/${script} is not cached for good`);

	const markdown = await ask("/", { headers: { accept: "text/markdown" } });
	expect(
		markdown.header("content-type") === "text/markdown; charset=utf-8" &&
			markdown.body.equals(built("index.md")),
		"/ has no Markdown for the ones that ask for it",
	);
	const text = await ask("/llms.txt");
	expect(
		text.header("content-type").toLowerCase() === "text/plain; charset=utf-8",
		"/llms.txt does not say that it is UTF-8",
	);

	for (const file of [sound, document]) {
		const { size } = statSync(join(DIST, file));
		const start = Math.floor(size / 2);
		const part = await ask(`/${file}`, { headers: { range: `bytes=${start}-${start + 99}` } });
		expect(
			part.status === 206 &&
				part.header("content-range") === `bytes ${start}-${start + 99}/${size}` &&
				part.body.equals(built(file).subarray(start, start + 100)),
			`/${file} (${part.status}) does not answer a byte range, which Safari needs`,
		);
		const past = await ask(`/${file}`, { headers: { range: `bytes=${size}-` } });
		expect(past.status === 416, `/${file} answers ${past.status} to a range past its end, not 416`);
	}

	const news = await ask("/nyheter/");
	expect(
		news.status === 200 && news.body.includes("nyheter-lista"),
		`/nyheter/ (${news.status}) is not the news page`,
	);

	// An empty report. It is refused after the secrets are looked for and before anything is
	// stored or sent, so any other answer means that one of them is missing.
	for (const [path, error] of [
		["/api/rattelse", "bad_page"],
		["/api/moske-rattelse", "bad_mosque"],
	]) {
		const refused = await ask(path, { method: "POST", body: "{}" });
		expect(
			refused.status === 400 && refused.body.includes(error),
			`${path} answers ${refused.status} ${refused.body.toString().slice(0, 80)}, not ${error}`,
		);
	}
	return problems;
}

/** A new version takes seconds to reach every location, and a new domain minutes. */
async function smoke(origin, options, wait) {
	const deadline = Date.now() + wait;
	for (;;) {
		let problems;
		try {
			problems = await check(origin, options);
		} catch (error) {
			if (error instanceof Refusal) throw error;
			problems = [`the request failed: ${error.cause?.message ?? error.message}`];
		}
		if (problems.length === 0 || Date.now() >= deadline) return problems;
		await sleep(5000);
	}
}

// ── What the script can do ─────────────────────────────────────────────────────────────

const freePort = () =>
	new Promise((resolve, reject) => {
		const server = createServer().once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
	});

async function dryRun() {
	rehearse();
	const port = await freePort();
	const state = mkdtempSync(join(tmpdir(), "islam-se-ship-"));
	const server = spawn(
		join(BIN, "wrangler"),
		[
			"dev",
			"--experimental-new-config",
			...[
				"--ip",
				"127.0.0.1",
				"--port",
				String(port),
				"--inspector-port",
				String(await freePort()),
			],
			// The host the code and _headers see.
			...["--local-upstream", DOMAIN, "--persist-to", state],
			...["--show-interactive-dev-session=false", "--log-level", "error"],
		],
		{
			cwd: SITE,
			stdio: ["ignore", "ignore", "inherit"],
			env: { ...process.env, IP_SALT: "dry-run", TURNSTILE_SECRET: "dry-run" },
		},
	);
	const origin = `http://127.0.0.1:${port}`;
	try {
		const deadline = Date.now() + 120_000;
		while (!(await fetch(origin).catch(() => null))) {
			if (server.exitCode !== null) refuse(`The local server stopped with ${server.exitCode}.`);
			if (Date.now() > deadline) refuse("The local server did not answer within two minutes.");
			await sleep(500);
		}
		const problems = await smoke(origin, { indexed: true }, 0);
		if (problems.length > 0)
			refuse(`The local server does not serve this build:\n  ${problems.join("\n  ")}`);
		log("check", `${origin} serves this build as ${DOMAIN} would`);
	} finally {
		server.kill("SIGTERM");
		await new Promise((resolve) =>
			server.exitCode === null ? server.once("exit", resolve) : resolve(),
		);
		rmSync(state, { recursive: true, force: true });
	}
}

function commitMessage() {
	const git = (...args) => spawnSync("git", args, { cwd: WEB, encoding: "utf8" }).stdout.trim();
	return `${git("rev-parse", "--short=12", "HEAD")}: ${git("log", "-1", "--format=%s")}`.slice(
		0,
		100,
	);
}

async function publish(shape, secretsFile) {
	rehearse();
	const previous = current();
	log("now", previous ? `${WORKER} serves ${previous.version}` : `${WORKER} does not exist yet`);
	if (!(previous || secretsFile)) {
		// cf finds this out too, but only after it has uploaded every file.
		refuse(
			"The first publish has to bring the secrets: --secrets-file FILE, with " +
				'{"IP_SALT": "…", "TURNSTILE_SECRET": "…"}. Delete the file afterwards.',
		);
	}

	const message = commitMessage();
	const done = deploy([
		"--message",
		message,
		...(secretsFile ? ["--secrets-file", secretsFile] : []),
	]);
	if (!done) refuse("cf deploy failed. The version before it should still be serving.");
	if (!done.version_id || done.worker_name !== WORKER) {
		refuse(`cf reported "${done.worker_name}", version ${done.version_id}. Look at what is live.`);
	}
	const targets = (done.targets ?? []).map((target) => target.replace(/^(?!https:)/, "https://"));
	log("upload", `version ${done.version_id}, ${message}, on ${targets.join(", ") || "no address"}`);

	const [target] = targets;
	const host = target && new URL(target.replace(/[ *].*$/, "")).hostname;
	const expected = shape === "live" ? host === DOMAIN : host?.endsWith(".workers.dev");
	const problems =
		targets.length === 1 && expected
			? await smoke(`https://${host}`, { indexed: shape === "live" }, previous ? 180_000 : 900_000)
			: [`the version went to ${targets.join(", ") || "no address"}`];
	if (problems.length === 0) {
		log("check", `https://${host} serves this build`);
		return;
	}
	const failure = `The new version does not serve this build:\n  ${problems.join("\n  ")}\n`;
	if (!previous) refuse(`${failure}There is no earlier version to go back to, so it stays up.`);
	if (rollBack(previous)) refuse(`${failure}${WORKER} is back on ${previous.version}.`);
	const byHand = rollbackArgs(previous).map((arg) => (/^[\w-]+$/.test(arg) ? arg : `'${arg}'`));
	refuse(
		`${failure}THE ROLLBACK FAILED: ${WORKER} may still serve the new version. ` +
			`Run in apps/web/workers/site: pnpm exec cf ${byHand.join(" ")}`,
	);
}

async function main() {
	const { values } = parseArgs({
		options: {
			beside: { type: "boolean", default: false },
			check: { type: "boolean", default: false },
			"dry-run": { type: "boolean", default: false },
			"live-commit": { type: "boolean", default: false },
			"secrets-file": { type: "string" },
		},
	});
	if (values["live-commit"]) {
		const [, commit] = /^([0-9a-f]{12}): /.exec(current()?.message ?? "") ?? [];
		if (!commit) refuse(`${WORKER} does not say which commit it was built from.`);
		console.log(commit);
		return;
	}
	const shape = await guard();
	if (values.check) {
		const problems = await smoke(`https://${DOMAIN}`, { indexed: true }, 0);
		if (problems.length > 0)
			refuse(`${DOMAIN} does not serve this build:\n  ${problems.join("\n  ")}`);
		log("check", `https://${DOMAIN} serves this build`);
		return;
	}
	try {
		if (values["dry-run"]) return await dryRun();
		if (values.beside !== (shape === "beside")) {
			refuse(
				shape === "beside"
					? `This publishes to workers.dev and leaves ${DOMAIN} as it is. If you want that, add --beside.`
					: `--beside is for the time before ${DOMAIN} is in ${CONFIG}. This would publish to ${DOMAIN}.`,
			);
		}
		await publish(shape, values["secrets-file"]);
	} finally {
		// A second copy of all of dist/, 1.4 GB.
		rmSync(OUTPUT, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	main().catch((error) => {
		// Only a refusal is written for the reader; anything else is a bug and keeps its trace.
		console.error(error instanceof Refusal ? `\n${error.message}` : error);
		process.exitCode = 1;
	});
}
