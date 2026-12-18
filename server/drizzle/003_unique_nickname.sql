DROP INDEX `users_nickname_folded_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `users_nickname_folded_key` ON `users` (`nickname_folded`);