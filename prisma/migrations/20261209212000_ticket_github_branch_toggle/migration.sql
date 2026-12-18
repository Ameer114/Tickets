-- Add per-ticket opt-in/out toggle for GitHub branch provisioning
ALTER TABLE "Ticket"
  ADD COLUMN IF NOT EXISTS "githubBranchEnabled" BOOLEAN NOT NULL DEFAULT true;
