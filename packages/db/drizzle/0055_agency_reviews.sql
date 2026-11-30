ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "author_name" varchar(255);
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "is_agent" boolean DEFAULT false NOT NULL;
