-- Migrate existing STUDENT records to DEVELOPER before removing STUDENT from ProjectRole
BEGIN;
UPDATE "ProjectMember" SET "role" = 'DEVELOPER' WHERE "role" = 'STUDENT';
UPDATE "ProjectInvitation" SET "role" = 'DEVELOPER' WHERE "role" = 'STUDENT';

-- AlterEnum
CREATE TYPE "ProjectRole_new" AS ENUM ('DEVELOPER', 'TEACHER', 'TEAM_LEAD');
ALTER TABLE "ProjectMember" ALTER COLUMN "role" TYPE "ProjectRole_new" USING ("role"::text::"ProjectRole_new");
ALTER TABLE "ProjectInvitation" ALTER COLUMN "role" TYPE "ProjectRole_new" USING ("role"::text::"ProjectRole_new");
ALTER TYPE "ProjectRole" RENAME TO "ProjectRole_old";
ALTER TYPE "ProjectRole_new" RENAME TO "ProjectRole";
DROP TYPE "public"."ProjectRole_old";
COMMIT;

