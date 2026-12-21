CREATE TABLE `bot_lessons` (
	`id` text PRIMARY KEY NOT NULL,
	`telegram_id` integer NOT NULL,
	`chat_id` integer NOT NULL,
	`scene` text NOT NULL,
	`level` text NOT NULL,
	`lang` text NOT NULL,
	`source` text NOT NULL,
	`step` integer DEFAULT 0 NOT NULL,
	`phase` text DEFAULT 'INTRO' NOT NULL,
	`option_order` text,
	`draft` text,
	`answers` text NOT NULL,
	`score` integer DEFAULT 0 NOT NULL,
	`media` text,
	`rev` integer DEFAULT 0 NOT NULL,
	`xp` integer DEFAULT 0 NOT NULL,
	`started_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX `bot_lessons_tg_idx` ON `bot_lessons` (`telegram_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `bot_lessons_started_idx` ON `bot_lessons` (`started_at`);