/**
 * sync-verses: the Arabic and the recitation for every verse the site quotes.
 *
 * Run by hand (`pnpm sync-verses`) when a text quotes a new verse; the build warns when one
 * is missing. It writes src/data/quran-verses.json and public/audio/quran/alnufais/*.mp3,
 * both committed, and removes what no text quotes any longer. `astro build` and `pnpm ship`
 * read only those two: nothing here is reached at build, deploy or run time.
 *
 *   - Which verses: `quotedVerses` from the plugin that sets the players, run over the same
 *     markdown, so what is fetched is what the pages ask for.
 *   - Text: Tanzil's Uthmani text, word for word, through the quran.com API.
 *   - Recitation: Ahmad al-Nufais's murattal, one ready-made file per ayah. Until 2026-12-25
 *     each ayah was cut here from the sura's master at the start of its first word in QUL's
 *     export. Those word times run four seconds late through most of sura 2, so Āyat al-Kursī
 *     began in the middle and ran into the next ayah.
 *   - Word timing: QUL, recitation 461, vendored at scripts/data/qul-alnufais-segments.json
 *     (downloaded once; QUL gates it behind a free login). lib/word-timing.ts mends it and
 *     sets it on the clip's own clock. A verse it cannot fit plays without the light, and
 *     the summary names it.
 *
 * Needs ffmpeg. What is fetched is kept in node_modules/.cache/quran, so a second run is quick.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { type Segment, wordLengths } from "../src/lib/arabic";
import { parseVerseKey } from "../src/lib/verse-citation";
import type { RecitedVerse } from "../src/lib/verse-player";
import type { HastNode } from "../src/plugins/hast";
import { quotedVerses } from "../src/plugins/rehype-quran-verse";
import { cleanTiming, FRAME_MS, setOnClip, voiceStarts } from "./lib/word-timing";

const RECITER = "Ahmad al-Nufais";
const CLIPS = "https://audio-cdn.tarteel.ai/quran/alnufais";
const TEXT = "https://api.quran.com/api/v4/quran/verses/uthmani?chapter_number=";

const web = fileURLToPath(new URL("../", import.meta.url));
const mapPath = join(web, "src/data/quran-verses.json");
// A folder of its own: the clips are cached for 30 days by name (public/_headers), and an
// old cut under a new clip's name would play against the new word times.
const audioUrl = "/audio/quran/alnufais";
const audioDir = join(web, "public", audioUrl);
const cacheDir = join(web, "node_modules/.cache/quran");
const texts = ["articles", "fordjupning", "svar"].map((dir) => join(web, "../../data", dir));

const run = promisify(execFile);

async function filesIn(dir: string, extension: string): Promise<string[]> {
	const names = await readdir(dir, { recursive: true });
	return names.filter((name) => name.endsWith(extension)).map((name) => join(dir, name));
}

/** Every verse key a page asks a player for. */
async function quotedKeys(): Promise<string[]> {
	const markdown = unified().use(remarkParse).use(remarkGfm).use(remarkRehype);
	const keys = new Set<string>();
	for (const path of (await Promise.all(texts.map((dir) => filesIn(dir, ".md")))).flat()) {
		const body = (await readFile(path, "utf8")).replace(/^---\n[\s\S]*?\n---\n/, "");
		const tree = await markdown.run(markdown.parse(body));
		for (const { ayahKey } of quotedVerses(tree as HastNode)) keys.add(ayahKey);
	}
	for (const path of await filesIn(join(web, "src/pages"), ".astro")) {
		const page = await readFile(path, "utf8");
		for (const [, key] of page.matchAll(/<QuranVerse\s[^>]*?ayah="([^"]+)"/g)) {
			if (key) keys.add(key);
		}
	}
	const order = (key: string): number => {
		const { surah, from, to } = parseVerseKey(key);
		return (surah * 1000 + from) * 1000 + to;
	};
	return [...keys].sort((a, b) => order(a) - order(b));
}

/** Runs `work` over the items, a few at a time. */
async function each<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
	const queue = [...items];
	const next = async (): Promise<void> => {
		for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
	};
	await Promise.all(Array.from({ length: 6 }, next));
}

/** The file at `url`, from the cache where it has been fetched before. */
async function cached(url: string, name: string): Promise<string> {
	const path = join(cacheDir, name);
	if (!existsSync(path)) {
		const response = await fetch(url);
		if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
		await writeFile(path, Buffer.from(await response.arrayBuffer()));
	}
	return path;
}

async function fetchText(surah: number): Promise<[key: string, text: string][]> {
	const path = await cached(`${TEXT}${surah}`, `uthmani-${surah}.json`);
	const { verses } = JSON.parse(await readFile(path, "utf8")) as {
		verses: { verse_key: string; text_uthmani: string }[];
	};
	return verses.map((v) => [v.verse_key, v.text_uthmani.trim()]);
}

const RATE = 8000;
const FRAME = (RATE * FRAME_MS) / 1000;

/** How loud the clip is, frame by frame, on the logarithmic scale the ear hears by. */
async function loudness(path: string): Promise<Float32Array> {
	const { stdout } = await run(
		"ffmpeg",
		["-v", "error", "-i", path, "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"],
		{ encoding: "buffer", maxBuffer: 1 << 28 },
	);
	const samples = new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length >> 1);
	return Float32Array.from({ length: Math.floor(samples.length / FRAME) }, (_, i) => {
		let sum = 0;
		for (const sample of samples.subarray(i * FRAME, (i + 1) * FRAME)) sum += sample * sample;
		return Math.log10(1 + Math.sqrt(sum / FRAME));
	});
}

interface Ayah {
	text: string;
	clip: string;
	duration: number;
	/** Null where the timing does not fit. */
	segments: Segment[] | null;
	words: number;
}

type Export = Record<string, { segments: Segment[] }>;

async function fetchAyah(key: string, text: string, timing: Export): Promise<Ayah> {
	const { surah, from } = parseVerseKey(key);
	const name = `${String(surah).padStart(3, "0")}${String(from).padStart(3, "0")}.mp3`;
	const clip = await cached(`${CLIPS}/${name}`, name);
	const letters = wordLengths(text);
	const loud = await loudness(clip);
	const duration = loud.length * FRAME_MS;
	const raw = timing[key]?.segments ?? [];
	// The export numbers the words as the Uthmani text sets them. Two ayahs differ.
	const agrees = raw.length > 0 && Math.max(...raw.map(([word]) => word)) === letters.length;
	const segments = agrees ? setOnClip(cleanTiming(raw, letters), voiceStarts(loud), duration) : [];
	return {
		text,
		clip,
		duration,
		segments: segments.length > 0 ? segments : null,
		words: letters.length,
	};
}

/** The verse's own file: the ready-made clip, or a range's clips in one. */
async function writeAudio(name: string, clips: readonly string[]): Promise<void> {
	const out = join(audioDir, name);
	const [only] = clips;
	if (only && clips.length === 1) return copyFile(only, out);
	if (existsSync(out)) return;
	const inputs = clips.flatMap((clip) => ["-i", clip]);
	const concat = `concat=n=${clips.length}:v=0:a=1`;
	await run("ffmpeg", ["-v", "error", ...inputs, "-filter_complex", concat, "-b:a", "128k", out]);
}

async function recite(key: string, ayahs: readonly Ayah[]): Promise<RecitedVerse> {
	const { surah, from, to } = parseVerseKey(key);
	const number = (n: number): string => String(n).padStart(3, "0");
	const name = `${number(surah)}${number(from)}${to > from ? `-${number(to)}` : ""}.mp3`;
	await writeAudio(
		name,
		ayahs.map(({ clip }) => clip),
	);
	const segments: Segment[] = [];
	let time = 0;
	let words = 0;
	for (const ayah of ayahs) {
		for (const [word, start, end] of ayah.segments ?? []) {
			segments.push([word + words, start + time, end + time]);
		}
		time += ayah.duration;
		words += ayah.words;
	}
	return {
		textArabic: ayahs.map(({ text }) => text).join("\n"),
		audioFile: `${audioUrl}/${name}`,
		// One ayah without its light would leave the word before it lit all through.
		segments: ayahs.every((ayah) => ayah.segments) ? segments : [],
		reciter: RECITER,
	};
}

/** Astro keeps each text's finished HTML, keyed by the markdown alone, and Vite the plugin
 *  with the map it read. Neither knows that the map has changed. */
async function clearCaches(): Promise<void> {
	for (const cache of [
		".astro/data-store.json",
		"node_modules/.astro/data-store.json",
		"node_modules/.vite",
	]) {
		await rm(join(web, cache), { recursive: true, force: true });
	}
}

async function main(): Promise<void> {
	const timing = JSON.parse(
		await readFile(join(web, "scripts/data/qul-alnufais-segments.json"), "utf8"),
	) as Export;
	await mkdir(cacheDir, { recursive: true });
	await mkdir(audioDir, { recursive: true });

	const keys = await quotedKeys();
	const ayahsOf = (key: string): string[] => {
		const { surah, from, to } = parseVerseKey(key);
		return Array.from({ length: to - from + 1 }, (_, i) => `${surah}:${from + i}`);
	};
	const text = new Map<string, string>();
	await each([...new Set(keys.map((key) => parseVerseKey(key).surah))], async (surah) => {
		for (const [key, ayah] of await fetchText(surah)) text.set(key, ayah);
	});
	const ayahs = new Map<string, Ayah>();
	await each([...new Set(keys.flatMap(ayahsOf))], async (key) => {
		const ayah = text.get(key);
		if (!ayah) throw new Error(`There is no ${key} in the Quran: check the text that cites it.`);
		ayahs.set(key, await fetchAyah(key, ayah, timing));
	});

	const map: Record<string, RecitedVerse> = {};
	for (const key of keys) {
		map[key] = await recite(
			key,
			ayahsOf(key).flatMap((ayah) => ayahs.get(ayah) ?? []),
		);
	}
	await writeFile(mapPath, `${JSON.stringify(map, null, "\t")}\n`);

	const used = new Set(Object.values(map).map((verse) => verse.audioFile.split("/").at(-1)));
	const unused = (await readdir(audioDir)).filter((name) => !used.has(name));
	for (const name of unused) await rm(join(audioDir, name));
	await clearCaches();

	const unlit = keys.filter((key) => map[key]?.segments.length === 0);
	console.log(
		`${keys.length} quoted verses, ${unused.length} recordings no longer quoted removed.`,
	);
	console.log(`${unlit.length} play without the word light: ${unlit.join(", ")}`);
	console.log("Restart the dev server, and commit src/data/quran-verses.json with the audio.");
}

await main();
