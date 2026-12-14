-- Un code d'invitation désigne un seul cercle. Plusieurs NULL restent permis
-- (index unique PostgreSQL). Un doublon hérité de l'ancienne API (code choisi
-- librement) ne menait déjà qu'à l'un des cercles : le plus ancien garde le
-- code, les autres en reçoivent un nouveau (8 caractères hexadécimaux, hors
-- de l'espace des codes générés à 6 caractères).
UPDATE "public"."Circle" AS c
SET code = upper(substr(md5(random()::text || c.id), 1, 8))
WHERE c.code IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "public"."Circle" AS o
    WHERE o.code = c.code AND (o."createdAt", o.id) < (c."createdAt", c.id)
  );

CREATE UNIQUE INDEX "Circle_code_key" ON "public"."Circle"("code");
