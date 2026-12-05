CREATE TABLE `user_badges` (
	`user_id` text NOT NULL,
	`family` text NOT NULL,
	`level` integer DEFAULT 0 NOT NULL,
	`unlocked_at` integer,
	`retro` integer DEFAULT false NOT NULL,
	`seen` integer DEFAULT true NOT NULL,
	PRIMARY KEY(`user_id`, `family`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "user_badges_level" CHECK("user_badges"."level" BETWEEN 0 AND 4)
);
--> statement-breakpoint
ALTER TABLE `user_profiles` ADD `showcase` text;