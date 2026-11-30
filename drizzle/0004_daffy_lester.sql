ALTER TABLE "posts" ADD COLUMN "media_url" text;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "media_type" varchar(16);--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "media_url" text;--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "media_type" varchar(16);