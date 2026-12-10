CREATE TABLE `bot_blocks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`telegram_id` integer NOT NULL,
	`blocked_at` integer NOT NULL,
	`last_push_kind` text,
	`last_push_at` integer,
	`push_ignored` integer DEFAULT 0 NOT NULL,
	`in_app` integer DEFAULT false NOT NULL,
	`bot_since` integer
);
--> statement-breakpoint
CREATE INDEX `bot_blocks_blocked_at_idx` ON `bot_blocks` (`blocked_at`);--> statement-breakpoint
ALTER TABLE `daily_quiz_people` ADD `push_ignored` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `daily_quiz_people` ADD `last_push_kind` text;