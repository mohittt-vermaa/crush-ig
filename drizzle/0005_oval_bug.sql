CREATE TABLE "feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"category" varchar(24) DEFAULT 'general' NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbox_confessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" text NOT NULL,
	"sender_user_id" text,
	"reply_token_hash" text,
	"body" text NOT NULL,
	"reaction" varchar(8),
	"is_read" boolean DEFAULT false NOT NULL,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inbox_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"confession_id" uuid NOT NULL,
	"author_role" varchar(8) NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "link_slug" varchar(32);--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "link_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "notification_prefs" jsonb DEFAULT '{"inbox":true,"replies":true,"claims":true}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_confessions" ADD CONSTRAINT "inbox_confessions_recipient_id_user_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_confessions" ADD CONSTRAINT "inbox_confessions_sender_user_id_user_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox_replies" ADD CONSTRAINT "inbox_replies_confession_id_inbox_confessions_id_fk" FOREIGN KEY ("confession_id") REFERENCES "public"."inbox_confessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feedback_user_idx" ON "feedback" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "inbox_confessions_recipient_created_idx" ON "inbox_confessions" USING btree ("recipient_id","created_at");--> statement-breakpoint
CREATE INDEX "inbox_confessions_reply_token_idx" ON "inbox_confessions" USING btree ("reply_token_hash");--> statement-breakpoint
CREATE INDEX "inbox_replies_confession_idx" ON "inbox_replies" USING btree ("confession_id");--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_link_slug_unique" UNIQUE("link_slug");--> statement-breakpoint
-- Backfill personal-link slugs for existing profiles: slugified alias
-- (max 27 chars) + '-' + 4 hex chars from the profile id (unique in practice).
UPDATE "profiles" SET "link_slug" = left(trim(both '-' from lower(regexp_replace("alias", '[^a-zA-Z0-9]+', '-', 'g'))), 27) || '-' || substr(md5("id"::text), 1, 4) WHERE "link_slug" IS NULL;
