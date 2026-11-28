CREATE TABLE `content` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`document` text NOT NULL,
	`content_type` text NOT NULL,
	`deleted` integer NOT NULL,
	`archived` integer NOT NULL,
	`topic_id` text,
	`next_review_date` text,
	`title_lower` text NOT NULL,
	`content_lower` text NOT NULL,
	`pending_push` integer NOT NULL,
	PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `content_by_type` ON `content` (`user_id`,`content_type`);--> statement-breakpoint
CREATE INDEX `content_by_topic` ON `content` (`user_id`,`topic_id`);--> statement-breakpoint
CREATE INDEX `content_by_review` ON `content` (`user_id`,`next_review_date`);