import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.ts";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

/** The desk's private folder. It must lie outside the public repository on the server. */
export function dataDir(): string {
	return resolve(process.env.REDAKTION_DATA ?? join(process.cwd(), ".data"));
}

export function openDb(path = join(dataDir(), "redaktion.db")): Db {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
	const sqlite = new Database(path);
	sqlite.pragma("journal_mode = WAL");
	sqlite.pragma("busy_timeout = 10000");
	sqlite.pragma("foreign_keys = ON");
	return drizzle(sqlite, { schema });
}

export function migrateDb(db: Db, folder?: string): void {
	const here = dirname(fileURLToPath(import.meta.url));
	migrate(db, { migrationsFolder: folder ?? join(here, "../../drizzle") });
}

let shared: Db | undefined;
/** The web server's one connection, opened on the first request. */
export function db(): Db {
	shared ??= openDb();
	return shared;
}
