import { readFileSync } from "node:fs";
import sharp from "sharp";
import { expect, it } from "vitest";

const web = new URL("../public/", import.meta.url);
const mobile = new URL("../../mobile/", import.meta.url);
const config = JSON.parse(readFileSync(new URL("app.json", mobile), "utf8")).expo;
const adaptive = config.android.adaptiveIcon;
const blue = "2a557fff";
const gold = "e1b761ff";

async function raster(url: URL, size: number, alpha: boolean) {
	const image = sharp(readFileSync(url));
	expect(await image.metadata()).toMatchObject({ width: size, height: size, hasAlpha: alpha });
	const data = await image.ensureAlpha().raw().toBuffer();
	return (x: number, y: number) => {
		const offset = 4 * (y * size + x);
		return data.toString("hex", offset, offset + 4);
	};
}

it("keeps install tiles separate from the transparent tab favicon", () => {
	const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", web), "utf8"));
	expect(manifest.icons).toEqual([
		{ src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
		{ src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
		{ src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
	]);
	expect(config.ios.icon.light).toBe(config.icon);
	expect(config.ios.icon.dark).toBe(config.icon);
	expect(adaptive.backgroundColor).toBe("#2a557f");
});

it.each([
	[new URL(config.icon, mobile), 1024, 1],
	[new URL("apple-touch-icon.png", web), 180, 1],
	[new URL("icon-192.png", web), 192, 1],
	[new URL("icon-512.png", web), 512, 1],
	[new URL("icon-maskable-512.png", web), 512, 0.8],
] as const)("centers the gold disc on an opaque tile %s", async (url, size, viewport) => {
	const pixel = await raster(url, size, false);
	const c = size / 2;
	const r = Math.round(c * viewport * 0.54);
	expect(pixel(0, 0)).toBe(blue);
	expect(pixel(c, c)).toBe(gold);
	for (const sign of [-1, 1]) {
		for (const [offset, color] of [
			[r - 2, gold],
			[r + 2, blue],
		] as const) {
			expect(pixel(c + sign * offset, c)).toBe(color);
			expect(pixel(c, c + sign * offset)).toBe(color);
		}
	}
});

it("keeps adaptive, themed and tinted layers transparent outside the mark", async () => {
	const foreground = await raster(new URL(adaptive.foregroundImage, mobile), 1024, true);
	const mono = await raster(new URL(adaptive.monochromeImage, mobile), 1024, true);
	const tinted = await raster(new URL(config.ios.icon.tinted, mobile), 1024, true);
	const notification = await raster(
		new URL(
			config.plugins.find((plugin: string[]) => plugin[0] === "expo-notifications")[1].icon,
			mobile,
		),
		512,
		true,
	);
	for (const layer of [foreground, mono, tinted, notification]) {
		expect(layer(0, 0).slice(-2)).toBe("00");
	}
	expect(foreground(512 + 182, 512)).toBe(gold);
	expect(foreground(512 + 186, 512)).toBe(blue);
	expect(mono(512, 512).slice(-2)).toBe("00");
	expect(mono(732, 512)).toBe("ffffffff");
	expect(notification(256, 256).slice(-2)).toBe("00");
	expect(notification(426, 256)).toBe("ffffffff");
	expect(tinted(512, 512)).toBe("ebebebff");
	expect(tinted(842, 512)).toBe("8f8f8fff");
});
