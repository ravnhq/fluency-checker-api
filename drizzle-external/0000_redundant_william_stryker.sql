CREATE TABLE "external_assessments" (
	"id" text PRIMARY KEY NOT NULL,
	"external_reference_id" text,
	"status" text NOT NULL,
	"model" text NOT NULL,
	"pipeline" text NOT NULL,
	"recording_file_name" text NOT NULL,
	"has_transcript" boolean NOT NULL,
	"object_key" text,
	"result_json" text,
	"error" text,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "external_upload_intents" (
	"id" text PRIMARY KEY NOT NULL,
	"object_key" text NOT NULL,
	"content_type" text NOT NULL,
	"file_size" integer NOT NULL,
	"external_reference_id" text,
	"expires_at" text NOT NULL,
	"created_at" text NOT NULL,
	"used_at" text,
	CONSTRAINT "external_upload_intents_object_key_unique" UNIQUE("object_key")
);
