UPDATE users SET territory_id = (SELECT id FROM territories WHERE name = :'name') WHERE phone = :'phone';
