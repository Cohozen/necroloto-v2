-- Un code d'invitation désigne un seul cercle. Plusieurs NULL restent permis
-- (index unique PostgreSQL). Prérequis prod : aucun doublon de code non nul,
-- à vérifier avant le déploiement avec
--   SELECT code, count(*) FROM "Circle" WHERE code IS NOT NULL GROUP BY code HAVING count(*) > 1;
CREATE UNIQUE INDEX "Circle_code_key" ON "public"."Circle"("code");
