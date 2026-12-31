CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE "categories" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "is_active" boolean NOT NULL DEFAULT true,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

INSERT INTO "categories" ("slug", "name") VALUES
  ('dechets', 'Déchets et insalubrité'),
  ('caniveaux', 'Caniveaux et inondations'),
  ('routes', 'Routes dégradées'),
  ('eclairage', 'Éclairage public'),
  ('eau', 'Fuites d''eau'),
  ('autre', 'Autre anomalie');
