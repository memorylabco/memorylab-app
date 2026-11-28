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
      }
    ]
  },
  "migrations": {
    "m0000": "CREATE TABLE `content` (\n\t`user_id` text NOT NULL,\n\t`id` text NOT NULL,\n\t`document` text NOT NULL,\n\t`content_type` text NOT NULL,\n\t`deleted` integer NOT NULL,\n\t`archived` integer NOT NULL,\n\t`topic_id` text,\n\t`next_review_date` text,\n\t`title_lower` text NOT NULL,\n\t`content_lower` text NOT NULL,\n\t`pending_push` integer NOT NULL,\n\tPRIMARY KEY(`user_id`, `id`)\n);\n--> statement-breakpoint\nCREATE INDEX `content_by_type` ON `content` (`user_id`,`content_type`);--> statement-breakpoint\nCREATE INDEX `content_by_topic` ON `content` (`user_id`,`topic_id`);--> statement-breakpoint\nCREATE INDEX `content_by_review` ON `content` (`user_id`,`next_review_date`);",
    "m0001": "CREATE TABLE `sync_checkpoints` (\n\t`user_id` text PRIMARY KEY NOT NULL,\n\t`checkpoint` text NOT NULL\n);\n",
    "m0002": "ALTER TABLE `content` ADD `front_lower` text;--> statement-breakpoint\nALTER TABLE `content` ADD `back_lower` text;--> statement-breakpoint\nALTER TABLE `content` ADD `cloze_lower` text;"
  }
};
