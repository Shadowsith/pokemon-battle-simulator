CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`nickname` text NOT NULL,
	`nickname_folded` text NOT NULL,
	`auth_provider` text,
	`auth_provider_id` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`last_login_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_auth_provider_id_key` ON `users` (`auth_provider`,`auth_provider_id`);--> statement-breakpoint
CREATE INDEX `users_nickname_folded_idx` ON `users` (`nickname_folded`);