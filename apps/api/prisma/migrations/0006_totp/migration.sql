ALTER TABLE "users" ADD COLUMN "totp_secret" text, ADD COLUMN "totp_enabled" boolean NOT NULL DEFAULT false, ADD COLUMN "totp_step" integer NOT NULL DEFAULT 0, ADD COLUMN "totp_failures" integer NOT NULL DEFAULT 0, ADD COLUMN "totp_locked_until" timestamptz(6);
ALTER TABLE "refresh_tokens" ADD COLUMN "mfa" boolean NOT NULL DEFAULT false;
