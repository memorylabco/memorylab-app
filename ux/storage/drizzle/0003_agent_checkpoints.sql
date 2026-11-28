CREATE TABLE `agent_checkpoint_writes` (
	`user_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`checkpoint_id` text NOT NULL,
	`task_id` text NOT NULL,
	`idx` integer NOT NULL,
	`channel` text NOT NULL,
	`type` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`user_id`, `thread_id`, `checkpoint_id`, `task_id`, `idx`)
);
--> statement-breakpoint
CREATE TABLE `agent_checkpoints` (
	`user_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`namespace` text NOT NULL,
	`checkpoint_id` text NOT NULL,
	`checkpoint` text NOT NULL,
	`metadata` text NOT NULL,
	PRIMARY KEY(`user_id`, `thread_id`, `namespace`)
);
