-- Le compte doit exister (une première connexion par OTP).
-- psql "$DATABASE_URL" -v phone=2250700000000 -v role=SUPERVISOR -f scripts/set-role.sql
UPDATE users SET role = :'role' WHERE phone = :'phone';
