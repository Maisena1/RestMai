ALTER TABLE `locations` ADD `prep_target_minutes` integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE `tickets` ADD `ready_at` text;