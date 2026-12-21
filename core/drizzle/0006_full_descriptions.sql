ALTER TABLE `jobs` ADD `description_url` text;--> statement-breakpoint
-- Careers pages are checked again for the newly supported job boards.
UPDATE `companies` SET `ats` = NULL WHERE `ats` = 'other';--> statement-breakpoint
-- Those searches only tried three job boards: try again with all of them.
DELETE FROM `board_searches` WHERE `result` = 'not_found';
