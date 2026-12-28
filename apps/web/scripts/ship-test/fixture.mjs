// A copy of the Worker and of ship.mjs in a folder of its own, with a site of a dozen small
// files, so that the test needs no build and cannot touch the real one.
import {
	copyFileSync,
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const WEB = join(import.meta.dirname, "../..");

export function makeFixture() {
	const root = mkdtempSync(join(tmpdir(), "islam-se-ship-test-"));
	const write = (file, content) => {
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), content);
	};
	const page = (title) => `<!doctype html><html><body><h1>${title}</h1></body></html>`;

	mkdirSync(join(root, "scripts"));
	copyFileSync(join(WEB, "scripts/ship.mjs"), join(root, "scripts/ship.mjs"));
	for (const entry of ["package.json", "cloudflare.config.ts", "wrangler.config.ts", "src"]) {
		cpSync(join(WEB, "workers/site", entry), join(root, "workers/site", entry), {
			recursive: true,
		});
	}
	symlinkSync(join(WEB, "workers/site/node_modules"), join(root, "workers/site/node_modules"));
	mkdirSync(join(root, "empty-home"));
	// Beside this file wrangler reads no secret from the environment, so all of them are here.
	// Nobody answers at the news feed's address, and the page is served without it.
	write(
		"workers/site/.dev.vars",
		"IP_SALT=test\nTURNSTILE_SECRET=test\nNYHETER_FEED=http://127.0.0.1:9/\n",
	);

	write("dist/index.html", page("Start"));
	write("dist/index.md", "# Start\n");
	write("dist/404.html", page("Finns inte"));
	write("dist/bonetider/index.html", page("Bönetider"));
	write("dist/nyheter/index.html", page('<ol id="nyheter-lista"></ol>'));
	write("dist/llms.txt", "Böner och svar\n");
	write("dist/_astro/a.js", "export {};\n");
	write("dist/audio/a.mp3", Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251)));
	write("dist/bonetider/lund/ramadan.pdf", Buffer.from("0123456789".repeat(100)));
	write("dist/_redirects", "/amnen /essaer/ 301\n");
	copyFileSync(join(WEB, "public/_headers"), join(root, "dist/_headers"));

	/** Change a file of the copy, and get a function that changes it back. */
	const edit = (file, from, to) => {
		const text = readFileSync(join(root, file), "utf8");
		if (!text.includes(from)) throw new Error(`${file} does not hold: ${from}`);
		writeFileSync(join(root, file), text.replace(from, to));
		return () => writeFileSync(join(root, file), text);
	};
	return { root, write, edit };
}
