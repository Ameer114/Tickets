-- Safe non-destructive migration: store GitHub OAuth & Web Push VAPID secrets encrypted in Neon DB
ALTER TABLE "PlatformVcsConfig"
  ADD COLUMN IF NOT EXISTS "oauthClientId" TEXT,
  ADD COLUMN IF NOT EXISTS "oauthClientSecretEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "vapidPublicKey" TEXT,
  ADD COLUMN IF NOT EXISTS "vapidPrivateKeyEncrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "vapidSubject" TEXT;
