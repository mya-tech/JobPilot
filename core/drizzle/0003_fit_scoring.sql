ALTER TABLE `jobs` ADD `scored_hash` text;--> statement-breakpoint
ALTER TABLE `jobs` ADD `added_by_me` integer DEFAULT false NOT NULL;