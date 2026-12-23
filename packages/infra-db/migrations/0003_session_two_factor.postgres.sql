-- Server-owned session flag: workspace access requires a completed TOTP or backup-code check.
ALTER TABLE "session"
  ADD COLUMN IF NOT EXISTS "twoFactorVerified" boolean NOT NULL DEFAULT false;
