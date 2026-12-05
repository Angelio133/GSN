-- Exécuté une seule fois, à la création du volume de la base (après le script de l'image PostGIS).
-- L'image installe aussi le géocodeur TIGER (adresses des États-Unis) : inutile ici,
-- et ses tables perturbent les migrations automatiques. On le retire.
DROP EXTENSION IF EXISTS postgis_tiger_geocoder CASCADE;

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- détection de noms proches (doublons)
CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()
