CREATE TABLE `board_searches` (
	`company_key` text PRIMARY KEY NOT NULL,
	`result` text NOT NULL,
	`found_key` text,
	`checked_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `companies` ADD `discovered_at` integer;