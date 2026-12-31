ALTER TABLE "categories" ADD COLUMN "sla_hours" integer NOT NULL DEFAULT 168;
CREATE TABLE "interventions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "report_id" uuid NOT NULL REFERENCES "reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "team" text NOT NULL,
  "planned_at" timestamptz(6) NOT NULL,
  "status" text NOT NULL DEFAULT 'PLANNED' CHECK ("status" IN ('PLANNED','IN_PROGRESS','DONE','CANCELLED'))
);
CREATE INDEX "interventions_report_id_idx" ON "interventions"("report_id");
