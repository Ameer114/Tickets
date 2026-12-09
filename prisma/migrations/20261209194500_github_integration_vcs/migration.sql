-- CreateEnum
CREATE TYPE "ProvisioningStatus" AS ENUM ('NOT_CONFIGURED', 'PENDING', 'ACTIVE', 'FAILED', 'REVOKED');

-- CreateEnum
CREATE TYPE "VcsConnectionStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'EXPIRED', 'ERROR');

-- CreateEnum
CREATE TYPE "VcsJobType" AS ENUM ('PROVISION_REPO', 'PROVISION_BRANCH', 'GRANT_BRANCH_ACCESS', 'REVOKE_BRANCH_ACCESS');

-- CreateEnum
CREATE TYPE "VcsJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'REPO_PROVISIONED';
ALTER TYPE "NotificationType" ADD VALUE 'REPO_PROVISIONING_FAILED';
ALTER TYPE "NotificationType" ADD VALUE 'BRANCH_PROVISIONED';
ALTER TYPE "NotificationType" ADD VALUE 'BRANCH_PROVISIONING_FAILED';
ALTER TYPE "NotificationType" ADD VALUE 'BRANCH_ACCESS_GRANTED';
ALTER TYPE "NotificationType" ADD VALUE 'BRANCH_ACCESS_FAILED';
ALTER TYPE "NotificationType" ADD VALUE 'BRANCH_ACCESS_REVOKED';
ALTER TYPE "NotificationType" ADD VALUE 'TICKET_COMPLETED';

-- DropForeignKey
ALTER TABLE "VcsRepository" DROP CONSTRAINT "VcsRepository_connectionId_fkey";

-- DropForeignKey
ALTER TABLE "VcsWebhookEvent" DROP CONSTRAINT "VcsWebhookEvent_connectionId_fkey";

-- DropIndex
DROP INDEX "VcsWebhookEvent_connectionId_deliveryId_key";

-- AlterTable
ALTER TABLE "TicketBranch" ADD COLUMN     "assignedDeveloperId" TEXT,
ADD COLUMN     "createdByUserId" TEXT,
ADD COLUMN     "githubRulesetId" TEXT,
ADD COLUMN     "lastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "permissionError" TEXT,
ADD COLUMN     "permissionGrantedAt" TIMESTAMP(3),
ADD COLUMN     "permissionRevokedAt" TIMESTAMP(3),
ADD COLUMN     "permissionStatus" "ProvisioningStatus" NOT NULL DEFAULT 'NOT_CONFIGURED',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "VcsBranch" ADD COLUMN     "baseBranch" TEXT,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "provisioningStatus" "ProvisioningStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "url" TEXT;

-- AlterTable
ALTER TABLE "VcsConnection" ADD COLUMN     "avatarUrl" TEXT,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "status" "VcsConnectionStatus" NOT NULL DEFAULT 'CONNECTED';

-- AlterTable
ALTER TABLE "VcsPullRequest" ADD COLUMN     "lastSyncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "reviewState" "ReviewState" NOT NULL DEFAULT 'PENDING';

-- AlterTable
ALTER TABLE "VcsRepository" ADD COLUMN     "branchNamingPattern" TEXT NOT NULL DEFAULT '{key}-{slug}',
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastSyncedAt" TIMESTAMP(3),
ADD COLUMN     "owner" TEXT,
ADD COLUMN     "platformConfigId" TEXT,
ADD COLUMN     "provisioningStatus" "ProvisioningStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "visibility" TEXT NOT NULL DEFAULT 'private',
ALTER COLUMN "connectionId" DROP NOT NULL,
ALTER COLUMN "externalRepoId" DROP NOT NULL,
ALTER COLUMN "htmlUrl" DROP NOT NULL,
ALTER COLUMN "defaultBranch" SET DEFAULT 'main',
ALTER COLUMN "isPrivate" SET DEFAULT true;

-- AlterTable
ALTER TABLE "VcsWebhookEvent" ADD COLUMN     "platformConfigId" TEXT,
ADD COLUMN     "provider" "VcsProvider" NOT NULL DEFAULT 'GITHUB',
ALTER COLUMN "connectionId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PlatformVcsConfig" (
    "id" TEXT NOT NULL,
    "provider" "VcsProvider" NOT NULL DEFAULT 'GITHUB',
    "appId" TEXT,
    "appSlug" TEXT,
    "installationId" TEXT,
    "organization" TEXT,
    "privateKeyEncrypted" TEXT,
    "webhookSecretEncrypted" TEXT,
    "defaultVisibility" TEXT NOT NULL DEFAULT 'private',
    "allowVisibilityChoice" BOOLEAN NOT NULL DEFAULT false,
    "defaultBaseBranch" TEXT NOT NULL DEFAULT 'main',
    "status" "VcsConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "lastVerifiedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "configuredById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformVcsConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VcsCommit" (
    "id" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "branchId" TEXT,
    "ticketId" TEXT,
    "sha" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "authorLogin" TEXT,
    "authorEmail" TEXT,
    "url" TEXT NOT NULL,
    "committedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VcsCommit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VcsSyncJob" (
    "id" TEXT NOT NULL,
    "type" "VcsJobType" NOT NULL,
    "status" "VcsJobStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "projectId" TEXT,
    "ticketId" TEXT,
    "targetUserId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextRetryAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VcsSyncJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlatformVcsConfig_provider_key" ON "PlatformVcsConfig"("provider");

-- CreateIndex
CREATE INDEX "VcsCommit_ticketId_committedAt_idx" ON "VcsCommit"("ticketId", "committedAt");

-- CreateIndex
CREATE INDEX "VcsCommit_branchId_idx" ON "VcsCommit"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "VcsCommit_repositoryId_sha_key" ON "VcsCommit"("repositoryId", "sha");

-- CreateIndex
CREATE UNIQUE INDEX "VcsSyncJob_idempotencyKey_key" ON "VcsSyncJob"("idempotencyKey");

-- CreateIndex
CREATE INDEX "VcsSyncJob_status_nextRetryAt_idx" ON "VcsSyncJob"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "VcsSyncJob_projectId_idx" ON "VcsSyncJob"("projectId");

-- CreateIndex
CREATE INDEX "VcsSyncJob_ticketId_idx" ON "VcsSyncJob"("ticketId");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- CreateIndex
CREATE INDEX "TicketBranch_assignedDeveloperId_idx" ON "TicketBranch"("assignedDeveloperId");

-- CreateIndex
CREATE UNIQUE INDEX "VcsRepository_projectId_key" ON "VcsRepository"("projectId");

-- CreateIndex
CREATE INDEX "VcsRepository_fullName_idx" ON "VcsRepository"("fullName");

-- CreateIndex
CREATE UNIQUE INDEX "VcsWebhookEvent_provider_deliveryId_key" ON "VcsWebhookEvent"("provider", "deliveryId");

-- AddForeignKey
ALTER TABLE "PlatformVcsConfig" ADD CONSTRAINT "PlatformVcsConfig_configuredById_fkey" FOREIGN KEY ("configuredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsRepository" ADD CONSTRAINT "VcsRepository_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "VcsConnection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsRepository" ADD CONSTRAINT "VcsRepository_platformConfigId_fkey" FOREIGN KEY ("platformConfigId") REFERENCES "PlatformVcsConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsCommit" ADD CONSTRAINT "VcsCommit_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "VcsRepository"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsCommit" ADD CONSTRAINT "VcsCommit_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "VcsBranch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsCommit" ADD CONSTRAINT "VcsCommit_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsWebhookEvent" ADD CONSTRAINT "VcsWebhookEvent_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "VcsConnection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VcsWebhookEvent" ADD CONSTRAINT "VcsWebhookEvent_platformConfigId_fkey" FOREIGN KEY ("platformConfigId") REFERENCES "PlatformVcsConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
