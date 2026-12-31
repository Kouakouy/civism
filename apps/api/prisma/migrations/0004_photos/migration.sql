CREATE TABLE "report_photos" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "report_id" uuid NOT NULL REFERENCES "reports"("id") ON DELETE RESTRICT ON UPDATE CASCADE);
CREATE INDEX "report_photos_report_id_idx" ON "report_photos"("report_id");
