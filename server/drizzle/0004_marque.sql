CREATE TABLE "coach_brands" (
	"coach_id" uuid PRIMARY KEY NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"color" text,
	"titles" text DEFAULT 'sport' NOT NULL,
	"background" text DEFAULT 'creme' NOT NULL,
	"logo" "bytea",
	"icon" "bytea",
	"logo_light" boolean DEFAULT false NOT NULL,
	"logo_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "coach_brands" ADD CONSTRAINT "coach_brands_coach_id_users_id_fk" FOREIGN KEY ("coach_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;