CREATE TABLE `application_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`application_id` integer NOT NULL,
	`status` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `application_events_application_id` ON `application_events` (`application_id`);--> statement-breakpoint
CREATE TABLE `applications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer NOT NULL,
	`company_key` text NOT NULL,
	`mode` text,
	`status` text DEFAULT 'prepared' NOT NULL,
	`manual_reason` text,
	`submitted_at` integer,
	`snapshot` text,
	`pdf_path` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `applications_one_sent_per_job` ON `applications` (`job_id`) WHERE status IN ('submitted', 'applied', 'interview', 'offer', 'rejected');--> statement-breakpoint
CREATE INDEX `applications_job_id` ON `applications` (`job_id`);--> statement-breakpoint
CREATE INDEX `applications_status` ON `applications` (`status`);--> statement-breakpoint
CREATE INDEX `applications_company_submitted` ON `applications` (`company_key`,`submitted_at`);--> statement-breakpoint
CREATE TABLE `change_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`before` text,
	`after` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `companies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`company_key` text NOT NULL,
	`ats` text,
	`slug` text,
	`tenant` text,
	`site` text,
	`careers_url` text,
	`boost` real DEFAULT 1 NOT NULL,
	`last_fetched_at` integer,
	`last_error` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_company_key_unique` ON `companies` (`company_key`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`company` text NOT NULL,
	`company_key` text NOT NULL,
	`title` text NOT NULL,
	`location` text,
	`remote` integer DEFAULT false NOT NULL,
	`url` text NOT NULL,
	`apply_url` text,
	`description_text` text NOT NULL,
	`description_html` text,
	`hidden_text` text,
	`language` text,
	`ats` text,
	`posted_at` integer,
	`first_seen_at` integer NOT NULL,
	`duplicate_of_id` integer,
	`status` text DEFAULT 'new' NOT NULL,
	`fit_score` integer,
	`fit_details` text,
	FOREIGN KEY (`duplicate_of_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_source_external_id` ON `jobs` (`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `jobs_company_key` ON `jobs` (`company_key`);--> statement-breakpoint
CREATE INDEX `jobs_first_seen_at` ON `jobs` (`first_seen_at`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`scheduled_for` integer,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`status` text NOT NULL,
	`stats` text,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `runs_kind_scheduled_for` ON `runs` (`kind`,`scheduled_for`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer NOT NULL
);
