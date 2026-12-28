CREATE TABLE `angles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`round` integer NOT NULL,
	`name` text NOT NULL,
	`claim` text NOT NULL,
	`objection` text NOT NULL,
	`opening` text NOT NULL,
	`type` text NOT NULL,
	`builds_on` text NOT NULL,
	`sources` text NOT NULL,
	`leaves_out` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `angles_essay` ON `angles` (`essay_id`,`round`);--> statement-breakpoint
CREATE TABLE `cases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`essay_id` integer,
	`version_id` integer,
	`slug` text,
	`essay_type` text,
	`kind` text NOT NULL,
	`quote` text NOT NULL,
	`prefix` text DEFAULT '' NOT NULL,
	`suffix` text DEFAULT '' NOT NULL,
	`comment` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`reply` text DEFAULT '' NOT NULL,
	`before` text DEFAULT '' NOT NULL,
	`after` text DEFAULT '' NOT NULL,
	`meaning_changed` integer DEFAULT false NOT NULL,
	`repeats_rule_id` integer,
	`embedding` blob,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cases_essay` ON `cases` (`essay_id`);--> statement-breakpoint
CREATE INDEX `cases_kind` ON `cases` (`kind`,`status`);--> statement-breakpoint
CREATE TABLE `checks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`name` text NOT NULL,
	`ok` integer NOT NULL,
	`blocking` integer NOT NULL,
	`detail` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `checks_version` ON `checks` (`version_id`);--> statement-breakpoint
CREATE TABLE `choices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`essay_id` integer,
	`option` text NOT NULL,
	`taken` integer NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`made_by` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `covers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`parent_id` integer,
	`idea` text NOT NULL,
	`brief` text NOT NULL,
	`alt` text NOT NULL,
	`caption` text NOT NULL,
	`file` text,
	`check_result` text,
	`status` text DEFAULT 'making' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `covers_essay` ON `covers` (`essay_id`);--> statement-breakpoint
CREATE TABLE `essays` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`idea_id` integer,
	`working_title` text NOT NULL,
	`type` text NOT NULL,
	`state` text DEFAULT 'angles' NOT NULL,
	`angle_id` integer,
	`assignment` text,
	`evidence` text,
	`run_dir` text,
	`slug` text,
	`category` text,
	`cover_id` integer,
	`prompt_set` text DEFAULT 'new' NOT NULL,
	`published_at` text,
	`published_commit` text,
	`look_back_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`idea_id`) REFERENCES `ideas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `essays_state` ON `essays` (`state`);--> statement-breakpoint
CREATE TABLE `ideas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`batch` text NOT NULL,
	`direction` text NOT NULL,
	`title` text NOT NULL,
	`claim` text NOT NULL,
	`seed_kind` text NOT NULL,
	`seed_text` text NOT NULL,
	`seed_where` text NOT NULL,
	`why_new` text NOT NULL,
	`who_objects` text NOT NULL,
	`challenges` text NOT NULL,
	`standing` text NOT NULL,
	`type` text NOT NULL,
	`touches` text NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`losses` integer DEFAULT 0 NOT NULL,
	`splits` integer DEFAULT 0 NOT NULL,
	`slot` text,
	`status` text DEFAULT 'unranked' NOT NULL,
	`owner_note` text DEFAULT '' NOT NULL,
	`decided_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ideas_status` ON `ideas` (`status`);--> statement-breakpoint
CREATE INDEX `ideas_batch` ON `ideas` (`batch`);--> statement-breakpoint
CREATE TABLE `job_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer NOT NULL,
	`stage` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `job_events_job` ON `job_events` (`job_id`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`essay_id` integer,
	`payload` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`priority` integer DEFAULT 5 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`not_before` text,
	`stage` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`started_at` text,
	`finished_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `jobs_status` ON `jobs` (`status`,`priority`,`id`);--> statement-breakpoint
CREATE INDEX `jobs_essay` ON `jobs` (`essay_id`);--> statement-breakpoint
CREATE TABLE `messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`round` integer NOT NULL,
	`author` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `messages_essay` ON `messages` (`essay_id`);--> statement-breakpoint
CREATE TABLE `patches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`case_id` integer,
	`rule_id` integer,
	`original` text NOT NULL,
	`replacement` text NOT NULL,
	`reason` text NOT NULL,
	`meaning_changed` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`blocked_for` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `patches_essay` ON `patches` (`essay_id`,`status`);--> statement-breakpoint
CREATE TABLE `positions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`topic` text NOT NULL,
	`position` text NOT NULL,
	`reason` text NOT NULL,
	`status` text NOT NULL,
	`essay_id` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`decided_at` text,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `publications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`request` text NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `readings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`version_id` integer NOT NULL,
	`seconds` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `rule_cases` (
	`rule_id` integer NOT NULL,
	`case_id` integer NOT NULL,
	PRIMARY KEY(`rule_id`, `case_id`),
	FOREIGN KEY (`rule_id`) REFERENCES `rules`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rule` text NOT NULL,
	`exceptions` text DEFAULT '' NOT NULL,
	`why` text DEFAULT '' NOT NULL,
	`kind` text NOT NULL,
	`scope` text NOT NULL,
	`essay_type` text,
	`check_kind` text NOT NULL,
	`pattern` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`replay` text,
	`hits` integer DEFAULT 0 NOT NULL,
	`false_alarms` integer DEFAULT 0 NOT NULL,
	`essay_id` integer,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`decided_at` text,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rules_status` ON `rules` (`status`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`essay_id` integer NOT NULL,
	`n` integer NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`body` text NOT NULL,
	`origin` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`essay_id`) REFERENCES `essays`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `versions_essay` ON `versions` (`essay_id`,`n`);--> statement-breakpoint
CREATE TRIGGER cases_keep_words BEFORE UPDATE OF source, essay_id, version_id, slug, kind, quote, prefix, suffix, comment, created_at ON cases
BEGIN SELECT RAISE(ABORT, 'a case keeps what was said word for word'); END;
--> statement-breakpoint
CREATE TRIGGER cases_keep_rows BEFORE DELETE ON cases
BEGIN SELECT RAISE(ABORT, 'a case is never deleted'); END;
--> statement-breakpoint
CREATE TRIGGER versions_keep_text BEFORE UPDATE ON versions
BEGIN SELECT RAISE(ABORT, 'a version is never changed; add a new one'); END;
