CREATE TABLE `channel_posts` (
	`day` text NOT NULL,
	`slot` text NOT NULL,
	`item_id` text NOT NULL,
	`status` text DEFAULT 'planned' NOT NULL,
	`edit` text,
	`preview_chat_id` integer,
	`preview_message_id` integer,
	`reminded_at` integer,
	`channel_message_id` integer,
	`published_at` integer,
	`error` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`day`, `slot`)
);
--> statement-breakpoint
CREATE INDEX `channel_posts_item_idx` ON `channel_posts` (`item_id`);