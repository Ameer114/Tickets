-- Add per-project opt-in toggle for GitHub repository & branch automation
ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "githubSyncEnabled" BOOLEAN NOT NULL DEFAULT false;
