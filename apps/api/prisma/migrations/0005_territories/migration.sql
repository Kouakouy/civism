CREATE TABLE "territories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL UNIQUE,
  "boundary" geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX "territories_boundary_gix" ON "territories" USING GIST ("boundary");
ALTER TABLE "users" ADD COLUMN "territory_id" uuid REFERENCES "territories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "reports" ADD COLUMN "territory_id" uuid REFERENCES "territories"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "reports_territory_id_idx" ON "reports"("territory_id");

CREATE FUNCTION set_report_territory() RETURNS trigger AS $$
BEGIN
  SELECT id INTO NEW.territory_id FROM territories
  WHERE ST_Covers(boundary, ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326))
  ORDER BY ST_Area(boundary) LIMIT 1;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER reports_territory BEFORE INSERT ON "reports" FOR EACH ROW EXECUTE FUNCTION set_report_territory();
