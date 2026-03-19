CREATE TABLE "assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"candidate_name" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"status" text NOT NULL,
	"created_at" text NOT NULL,
	"recording_file_name" text NOT NULL,
	"has_transcript" boolean NOT NULL,
	"result_json" text,
	"error" text,
	"source_type" text DEFAULT 'upload' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" text NOT NULL
);
