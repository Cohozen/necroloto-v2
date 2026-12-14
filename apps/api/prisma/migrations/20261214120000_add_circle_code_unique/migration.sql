-- Un code d'invitation désigne un seul cercle. Plusieurs NULL restent permis
-- (index unique PostgreSQL). Un doublon hérité de l'ancienne API (code choisi
-- librement) ne menait déjà qu'à l'un des cercles : le plus ancien garde le
-- code, les autres en reçoivent un nouveau, au format généré par l'API
-- (6 caractères de CODE_CHARS, le seul que le formulaire « Rejoindre » accepte).
UPDATE "public"."Circle" AS c
SET code = (
    SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
    -- Correlated on c.id so PostgreSQL draws a new code per row.
    FROM generate_series(1, 6) WHERE c.id IS NOT NULL
)
WHERE c.code IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "public"."Circle" AS o
    WHERE o.code = c.code AND (o."createdAt", o.id) < (c."createdAt", c.id)
  );

CREATE UNIQUE INDEX "Circle_code_key" ON "public"."Circle"("code");
