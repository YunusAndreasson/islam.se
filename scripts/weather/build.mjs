import { mkdir, writeFile } from "node:fs/promises";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { build } from "./smhi.mjs";

if (import.meta.main) {
	const dir = process.argv[2];
	if (!dir) throw new Error("Pass an output directory");
	const { grid, id, forecast } = await build();
	await mkdir(dir, { recursive: true });
	await writeFile(dir + "/grid-" + id, grid);
	await writeFile(dir + "/sweden", forecast);
	console.log(
		"Grid",
		id,
		"gzip bytes",
		gzipSync(grid).length,
		"forecast gzip bytes",
		gzipSync(forecast).length,
		"Brotli bytes",
		brotliCompressSync(forecast).length,
	);
}
