import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { migrateDb, openDb } from "./db/client.ts";
import { positions, rules } from "./db/schema.ts";
import { importLessons } from "./desk/import.ts";
import { describeRule, repeatRate } from "./desk/lessons.ts";
import { enqueue, PRIORITY } from "./desk/queue.ts";
import { hashPassword } from "./server/session.ts";

/**
 * The desk from a shell: what has to be done once, and a way for a Claude session on the
 * laptop to read the same rules the desk follows.
 */

const HELP = `node src/cli.ts <command>

  migrate            bring the database up to date
  password           read a password from standard input, print its hash for web.env
  import <file>      old comments, rules and positions, as proposals (private file)
  rules              the rules and positions in force, as the writers read them
  repeats            how often the owner had to say something twice
  ideas              ask for a new board of ideas now
  backup <file>      a consistent copy of the database`;

const { positionals } = parseArgs({ allowPositionals: true });
const [command, arg] = positionals;

if (command === "password") {
	const input = createInterface({ input: process.stdin });
	const password = (await input[Symbol.asyncIterator]().next()).value ?? "";
	input.close();
	if (password.length < 12) {
		console.error("At least twelve characters.");
		process.exit(1);
	}
	console.log(hashPassword(password));
	process.exit(0);
}
if (!command || command === "help") {
	console.log(HELP);
	process.exit(command ? 0 : 1);
}

const db = openDb();
const need = (what: string): string => {
	if (!arg) {
		console.error(`${command} needs ${what}.`);
		process.exit(1);
	}
	return arg;
};
switch (command) {
	case "migrate":
		migrateDb(db);
		console.log("The database is up to date.");
		break;
	case "import": {
		const n = importLessons(db, JSON.parse(readFileSync(need("a file"), "utf8")));
		if (n.cases) enqueue(db, "embed", { priority: PRIORITY.normal });
		console.log(`${n.cases} cases, ${n.rules} rules and ${n.positions} positions added.`);
		break;
	}
	case "rules": {
		const active = db
			.select()
			.from(rules)
			.where(eq(rules.status, "active"))
			.orderBy(rules.id)
			.all();
		const general = active.filter((r) => r.scope !== "here");
		console.log(
			[
				"# Regler",
				...general.map((r) => describeRule(r) + (r.scope === "type" ? ` (${r.essayType})` : "")),
			].join("\n"),
		);
		const settled = db
			.select()
			.from(positions)
			.where(eq(positions.status, "active"))
			.orderBy(positions.id)
			.all();
		console.log(
			["\n# Ståndpunkter", ...settled.map((p) => `- ${p.topic}: ${p.position} (${p.reason})`)].join(
				"\n",
			),
		);
		break;
	}
	case "repeats":
		console.table(repeatRate(db));
		break;
	case "ideas":
		console.log(`Job ${enqueue(db, "ideas", { priority: PRIORITY.normal }).id} is in the queue.`);
		break;
	case "backup":
		await db.$client.backup(need("a file name"));
		console.log("Copied.");
		break;
	default:
		console.error(HELP);
		process.exit(1);
}
db.$client.close();
