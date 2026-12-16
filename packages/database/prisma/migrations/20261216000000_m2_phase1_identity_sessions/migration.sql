-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('PLATFORM_ADMIN', 'SUPPORT_AGENT', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('LOGIN_OR_REGISTER');

-- CreateEnum
CREATE TYPE "OtpDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('ACTIVE', 'REVOKED', 'COMPROMISED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone_e164" VARCHAR(20) NOT NULL,
    "email" VARCHAR(254),
    "full_name" VARCHAR(120),
    "platform_role" "PlatformRole" NOT NULL DEFAULT 'CUSTOMER',
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "token_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_phone_e164_chk" CHECK ("phone_e164" ~ '^\+[1-9][0-9]{6,14}$'),
    CONSTRAINT "users_email_normalized_chk" CHECK ("email" IS NULL OR "email" = LOWER(TRIM("email"))),
    CONSTRAINT "users_token_version_chk" CHECK ("token_version" >= 1)
);

-- CreateTable
CREATE TABLE "otp_challenges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "phone_e164" VARCHAR(20) NOT NULL,
    "purpose" "OtpPurpose" NOT NULL DEFAULT 'LOGIN_OR_REGISTER',
    "otp_hash" VARCHAR(128) NOT NULL,
    "otp_salt" VARCHAR(64) NOT NULL,
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "delivery_status" "OtpDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "delivery_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_delivery_error" TEXT,
    "provider_message_id" VARCHAR(128),
    "sent_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "invalidated_at" TIMESTAMPTZ(6),
    "request_ip" VARCHAR(64),
    "device_fingerprint_hash" VARCHAR(128),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "otp_challenges_attempts_chk" CHECK ("attempt_count" >= 0 AND "attempt_count" <= "max_attempts"),
    CONSTRAINT "otp_challenges_delivery_attempts_chk" CHECK ("delivery_attempts" >= 0),
    CONSTRAINT "otp_challenges_expires_chk" CHECK ("expires_at" > "created_at"),
    CONSTRAINT "otp_challenges_terminal_state_chk" CHECK (NOT ("consumed_at" IS NOT NULL AND "invalidated_at" IS NOT NULL))
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "device_name" VARCHAR(120),
    "device_type" VARCHAR(32),
    "ip_address" VARCHAR(64),
    "user_agent_hash" VARCHAR(128),
    "status" "SessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" VARCHAR(64),
    "last_active_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_sessions_expires_chk" CHECK ("expires_at" > "created_at")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "generation" INTEGER NOT NULL,
    "replaced_by_id" UUID,
    "used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "refresh_tokens_generation_chk" CHECK ("generation" >= 1),
    CONSTRAINT "refresh_tokens_expires_chk" CHECK ("expires_at" > "created_at"),
    CONSTRAINT "refresh_tokens_no_self_replace_chk" CHECK ("replaced_by_id" IS NULL OR "replaced_by_id" <> "id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_e164_key" ON "users"("phone_e164");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_lower_key" ON "users"(LOWER("email")) WHERE "email" IS NOT NULL;

-- CreateIndex
CREATE INDEX "users_status_idx" ON "users"("status");

-- CreateIndex
CREATE UNIQUE INDEX "otp_challenges_active_phone_purpose_key" ON "otp_challenges"("phone_e164", "purpose") WHERE "consumed_at" IS NULL AND "invalidated_at" IS NULL;

-- CreateIndex
CREATE INDEX "otp_challenges_phone_e164_purpose_created_at_idx" ON "otp_challenges"("phone_e164", "purpose", "created_at" DESC);

-- CreateIndex
CREATE INDEX "otp_challenges_active_expires_at_idx" ON "otp_challenges"("expires_at") WHERE "consumed_at" IS NULL AND "invalidated_at" IS NULL;

-- CreateIndex
CREATE INDEX "user_sessions_user_id_status_expires_at_idx" ON "user_sessions"("user_id", "status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_user_id_id_key" ON "user_sessions"("user_id", "id");

-- CreateIndex
CREATE INDEX "user_sessions_active_expires_at_idx" ON "user_sessions"("expires_at") WHERE "status" = 'ACTIVE';

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_session_id_used_at_revoked_at_idx" ON "refresh_tokens"("session_id", "used_at", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_session_id_generation_key" ON "refresh_tokens"("session_id", "generation");

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_session_id_fkey" FOREIGN KEY ("user_id", "session_id") REFERENCES "user_sessions"("user_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "refresh_tokens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Foundation hardening: append-only immutability on audit_logs & partial worker/idempotency indexes
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; % is not permitted', TG_OP USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_append_only_trg
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE INDEX "idempotency_records_in_progress_locked_at_idx" ON "idempotency_records"("locked_at") WHERE "status" = 'IN_PROGRESS';
CREATE INDEX "outbox_events_pending_available_at_idx" ON "outbox_events"("available_at") WHERE "status" IN ('PENDING', 'FAILED');
