ALTER TABLE `channel_posts` ADD `publish_at` integer;--> statement-breakpoint
CREATE INDEX `channel_posts_publish_at_idx` ON `channel_posts` (`publish_at`);