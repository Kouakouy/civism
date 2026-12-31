# Civism

Monorepo : `apps/api` (NestJS), puis `apps/dashboard` (Angular) et `apps/mobile` (Flutter).
La documentation de cadrage va dans `docs/`.

## Démarrer (Node 22, Docker)

    cp .env.example .env
    docker compose up -d
    cd apps/api
    cp .env.example .env
    npm install
    npm run db:generate
    npm run db:migrate
    npm run dev

- API : http://localhost:3000/api/v1/health
- OpenAPI (hors production) : http://localhost:3000/api/docs
- Tests (base démarrée et migrée) : `npm test`

## Authentification par SMS (Wassoya)

Routes : `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout`, `GET /me`.
Avant le premier démarrage, remplir `JWT_SECRET` et `OTP_SECRET` dans `apps/api/.env`.
En `SMS_DRIVER=console`, le code s'affiche dans le terminal. Pour de vrais SMS : `SMS_DRIVER=wassoya`
et les trois variables `WASSOYA_*` (l'expéditeur doit être approuvé).

## Signalements et agents

Citoyen : `POST /reports` (en-tête `Idempotency-Key`), `GET /reports/mine`, `GET /reports/:id`.
Agents (`/staff`) : `reports`, `reports/:id`, `reports/:id/transitions`, `reports/:id/assignments`,
`map/reports?bbox=minLon,minLat,maxLon,maxLat`, `agents`.

Donner un rôle (après une première connexion du compte), depuis la racine :

    docker compose exec -T db psql -U civism -d civism \
      -v phone=2250700000000 -v role=SUPERVISOR < apps/api/scripts/set-role.sql

Les tests créent des comptes et des signalements : les lancer sur une base de développement.

## Territoires

Un agent ne voit que les signalements de son territoire (`ADMIN` voit tout). Sans territoire, il ne voit rien.
Importer une limite avec `apps/api/scripts/import-territory.sql`, puis rattacher chaque agent avec
`set-territory.sql` (variables `phone` et `name`).

## Limites administratives

Communes d'Abidjan (13, OpenStreetMap, ODbL) :

    docker compose exec -T db psql -U civism -d civism < data/abidjan-communes.sql

Départements du pays : générer puis importer avec `data/import-departements.mjs` (accès Internet requis).
