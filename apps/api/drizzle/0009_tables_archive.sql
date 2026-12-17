DROP INDEX `tables_location_name_unique`;--> statement-breakpoint
ALTER TABLE `tables` ADD `archived_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tables_location_name_unique` ON `tables` (`location_id`,`name`) WHERE "tables"."archived_at" is null;