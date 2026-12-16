ALTER TABLE `locations` ADD `printer_name` text;--> statement-breakpoint
ALTER TABLE `locations` ADD `auto_print` integer DEFAULT false NOT NULL;