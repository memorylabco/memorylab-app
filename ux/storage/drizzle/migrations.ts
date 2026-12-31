// Written by scripts/bundle-migrations.mjs from meta/_journal.json and the SQL files beside it.
export default {
  "journal": {
    "entries": [
      {
        "idx": 0,
        "when": 1795433513959,
        "tag": "0000_content",
        "breakpoints": true
      },
      {
        "idx": 1,
        "when": 1795498419164,
        "tag": "0001_sync_checkpoints",
        "breakpoints": true
      },
      {
        "idx": 2,
        "when": 1795644278441,
        "tag": "0002_card_search",
        "breakpoints": true
      },
      {
        "idx": 3,
        "when": 1795830647587,
        "tag": "0003_agent_checkpoints",
        "breakpoints": true
      },
      {
        "idx": 4,
        "when": 1795852574860,
        "tag": "0004_frame_counts",
        "breakpoints": true
      },
      {
        "idx": 5,
        "when": 1798709178563,
        "tag": "0005_escaped_search",
        "breakpoints": true
      },
      {
        "idx": 6,
        "when": 1798710132525,
        "tag": "0006_tag_search",
        "breakpoints": true
      },
      {
        "idx": 7,
        "when": 1798732192941,
        "tag": "0007_uncleared_removals",
        "breakpoints": true
      }
    ]
  },
  "migrations": {
    "m0000": "CREATE TABLE `content` (\n\t`user_id` text NOT NULL,\n\t`id` text NOT NULL,\n\t`document` text NOT NULL,\n\t`content_type` text NOT NULL,\n\t`deleted` integer NOT NULL,\n\t`archived` integer NOT NULL,\n\t`topic_id` text,\n\t`next_review_date` text,\n\t`title_lower` text NOT NULL,\n\t`content_lower` text NOT NULL,\n\t`pending_push` integer NOT NULL,\n\tPRIMARY KEY(`user_id`, `id`)\n);\n--> statement-breakpoint\nCREATE INDEX `content_by_type` ON `content` (`user_id`,`content_type`);--> statement-breakpoint\nCREATE INDEX `content_by_topic` ON `content` (`user_id`,`topic_id`);--> statement-breakpoint\nCREATE INDEX `content_by_review` ON `content` (`user_id`,`next_review_date`);",
    "m0001": "CREATE TABLE `sync_checkpoints` (\n\t`user_id` text PRIMARY KEY NOT NULL,\n\t`checkpoint` text NOT NULL\n);\n",
    "m0002": "ALTER TABLE `content` ADD `front_lower` text;--> statement-breakpoint\nALTER TABLE `content` ADD `back_lower` text;--> statement-breakpoint\nALTER TABLE `content` ADD `cloze_lower` text;",
    "m0003": "CREATE TABLE `agent_checkpoint_writes` (\n\t`user_id` text NOT NULL,\n\t`thread_id` text NOT NULL,\n\t`checkpoint_id` text NOT NULL,\n\t`task_id` text NOT NULL,\n\t`idx` integer NOT NULL,\n\t`channel` text NOT NULL,\n\t`type` text NOT NULL,\n\t`value` text NOT NULL,\n\tPRIMARY KEY(`user_id`, `thread_id`, `checkpoint_id`, `task_id`, `idx`)\n);\n--> statement-breakpoint\nCREATE TABLE `agent_checkpoints` (\n\t`user_id` text NOT NULL,\n\t`thread_id` text NOT NULL,\n\t`namespace` text NOT NULL,\n\t`checkpoint_id` text NOT NULL,\n\t`checkpoint` text NOT NULL,\n\t`metadata` text NOT NULL,\n\tPRIMARY KEY(`user_id`, `thread_id`, `namespace`)\n);\n",
    "m0004": "CREATE INDEX `content_counts` ON `content` (`user_id`,`content_type`,`deleted`,`archived`,`topic_id`,`next_review_date`);--> statement-breakpoint\nCREATE INDEX `content_by_push` ON `content` (`user_id`,`pending_push`);",
    "m0005": "UPDATE `content` SET `front_lower` = NULL WHERE instr(`content_lower` || coalesce(`front_lower`, '') || coalesce(`back_lower`, '') || coalesce(`cloze_lower`, ''), '\\') > 0;\n",
    "m0006": "ALTER TABLE `content` ADD `tags_lower` text;",
    "m0007": "CREATE TABLE `uncleared_removals` (\n\t`at` integer NOT NULL\n);\n--> statement-breakpoint\nINSERT INTO `uncleared_removals` (`at`) VALUES (0);\n"
  }
};
