import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * One password, kept as a scrypt hash in /etc/redaktion/web.env. The session is a signed
 * date in a cookie, so nothing about logging in is stored in the database: the user that
 * runs the models can write there, and must not be able to let itself in.
 */

const COOKIE = "redaktion";
const DAYS = 30;

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")): string {
	return `${salt}:${scryptSync(password, salt, 32).toString("hex")}`;
}

function equal(a: string, b: string): boolean {
	const [x, y] = [Buffer.from(a), Buffer.from(b)];
	return x.length === y.length && timingSafeEqual(x, y);
}

export function passwordMatches(password: string, stored: string): boolean {
	const [salt, hash] = stored.split(":");
	if (!(salt && hash)) return false;
	return equal(hashPassword(password, salt).split(":")[1] ?? "", hash);
}

const sign = (value: string, secret: string) =>
	createHmac("sha256", secret).update(value).digest("base64url");

export function sessionCookie(secret: string, now = Date.now()): string {
	const until = String(now + DAYS * 86_400_000);
	return `${COOKIE}=${until}.${sign(until, secret)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86_400}`;
}

export function hasSession(cookieHeader: string | null, secret: string, now = Date.now()): boolean {
	const value = cookieHeader
		?.split(/;\s*/)
		.find((c) => c.startsWith(`${COOKIE}=`))
		?.slice(COOKIE.length + 1);
	const [until, mark] = value?.split(".") ?? [];
	return Boolean(until && mark && Number(until) > now && equal(mark, sign(until, secret)));
}

/** Where to go after the login: a page of our own, whatever the address asks for. */
export function pageAsked(to: unknown): string {
	if (typeof to !== "string" || !to.startsWith("/")) return "/";
	const here = "http://desk.invalid";
	const url = URL.canParse(to, here) ? new URL(to, here) : null;
	if (url?.origin !== here || url.pathname.startsWith("//") || url.pathname === "/login")
		return "/";
	return url.pathname + url.search;
}

/** Ten wrong passwords in a quarter of an hour close the door for the rest of it. */
export class Throttle {
	private misses: number[] = [];
	private readonly max = 10;
	private readonly window = 15 * 60_000;
	closed(now = Date.now()): boolean {
		this.misses = this.misses.filter((at) => now - at < this.window);
		return this.misses.length >= this.max;
	}
	miss(now = Date.now()): void {
		this.misses.push(now);
	}
}

export interface Lock {
	hash: string;
	secret: string;
}

/** The lock from the environment. Without one the desk opens only on a developer's machine. */
export function lock(env: Record<string, string | undefined> = process.env): Lock | null {
	const hash = env.REDAKTION_PASSWORD_HASH;
	const secret = env.REDAKTION_SECRET;
	if (hash && secret && secret.length >= 32) return { hash, secret };
	if (env.NODE_ENV === "production")
		throw new Error("REDAKTION_PASSWORD_HASH and REDAKTION_SECRET are not set.");
	return null;
}
