-- Server-owned session flag: workspace access requires a completed TOTP or backup-code check.
ALTER TABLE "session" ADD COLUMN "twoFactorVerified" integer NOT NULL DEFAULT 0;
