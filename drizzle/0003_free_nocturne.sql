ALTER TABLE "posts" ADD COLUMN "kind" varchar(16) DEFAULT 'post' NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "motion" varchar(16) DEFAULT 'fade' NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "gradient_key" varchar(32);--> statement-breakpoint
CREATE INDEX "posts_kind_idx" ON "posts" USING btree ("kind");