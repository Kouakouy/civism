-- geojson = géométrie Polygon ou MultiPolygon officielle (EPSG:4326)
-- psql ... -v name=Abobo -v geojson="$(cat abobo.geojson)" < scripts/import-territory.sql
INSERT INTO territories (name, boundary)
VALUES (:'name', ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(:'geojson'), 4326)))
ON CONFLICT (name) DO UPDATE SET boundary = EXCLUDED.boundary;
UPDATE reports r SET territory_id = (SELECT t.id FROM territories t
  WHERE ST_Covers(t.boundary, r.location::geometry) ORDER BY ST_Area(t.boundary) LIMIT 1);
