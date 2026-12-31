// Départements de tout le pays (geoBoundaries). Usage : node data/import-departements.mjs > data/departements.sql
const meta = await (await fetch('https://www.geoboundaries.org/api/current/gbOpen/CIV/ADM3/')).json();
const geo = await (await fetch(meta.gjDownloadURL)).json();
const q = (s) => s.replaceAll("'", "''");
console.log(`-- Source : geoBoundaries, licence ${meta.boundaryLicense}`);
for (const f of geo.features) {
  console.log(`INSERT INTO territories (name, boundary) VALUES ('Département ${q(f.properties.shapeName)}', ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON('${q(JSON.stringify(f.geometry))}'),4326)),3))) ON CONFLICT (name) DO UPDATE SET boundary = EXCLUDED.boundary;`);
}
