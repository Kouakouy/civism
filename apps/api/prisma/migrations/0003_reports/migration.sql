ALTER TABLE "users" ADD COLUMN "role" text NOT NULL DEFAULT 'CITIZEN'
  CHECK ("role" IN ('CITIZEN','AGENT','SUPERVISOR','ADMIN'));

CREATE TABLE "reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "reference" text NOT NULL UNIQUE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "category_id" uuid NOT NULL REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "assignee_id" uuid REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  "idempotency_key" uuid NOT NULL,
  "description" text NOT NULL,
  "status" text NOT NULL DEFAULT 'SUBMITTED' CHECK ("status" IN
    ('SUBMITTED','UNDER_REVIEW','NEEDS_INFORMATION','ACCEPTED','ASSIGNED','IN_PROGRESS',
     'RESOLUTION_PROPOSED','RESOLVED','REJECTED','CLOSED','REOPENED')),
  "latitude" double precision NOT NULL CHECK ("latitude" BETWEEN -90 AND 90),
  "longitude" double precision NOT NULL CHECK ("longitude" BETWEEN -180 AND 180),
  "accuracy_meters" double precision,
  "location" geography(Point, 4326) GENERATED ALWAYS AS
    (ST_SetSRID(ST_MakePoint("longitude", "latitude"), 4326)::geography) STORED,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "reports_user_id_idempotency_key_key" ON "reports"("user_id","idempotency_key");
CREATE INDEX "reports_status_created_at_idx" ON "reports"("status","created_at");
CREATE INDEX "reports_location_gix" ON "reports" USING GIST (("location"::geometry));

CREATE TABLE "report_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "report_id" uuid NOT NULL REFERENCES "reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actor_id" uuid NOT NULL,
  "from_status" text,
  "to_status" text NOT NULL,
  "public_message" text,
  "internal_note" text,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "report_history_report_id_created_at_idx" ON "report_history"("report_id","created_at");
