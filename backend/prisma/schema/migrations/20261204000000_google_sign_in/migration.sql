-- Module 01 — Identity: "Continue with Google" (Work 195, module-01 F-LOG-03).
--
-- `user_external_identities`: a Google account (its stable `sub`, never the e-mail address)
-- linked to one PharmaLink account. One link per provider per account, and a Google account
-- belongs to at most one PharmaLink account. Deleting a user removes its links.
--
-- Additive (ADR-003).

-- CreateTable
CREATE TABLE "user_external_identities" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_external_identities_provider_subject_key" ON "user_external_identities"("provider", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "user_external_identities_userId_provider_key" ON "user_external_identities"("userId", "provider");

-- AddForeignKey
ALTER TABLE "user_external_identities" ADD CONSTRAINT "user_external_identities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
