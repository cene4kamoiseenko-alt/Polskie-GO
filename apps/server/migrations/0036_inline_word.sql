CREATE TABLE `bot_inline_stats` (
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`word` text DEFAULT '' NOT NULL,
	`n` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `kind`, `word`)
);
