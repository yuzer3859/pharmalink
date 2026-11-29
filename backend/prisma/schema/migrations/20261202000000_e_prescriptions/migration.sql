-- Work 178: doctor-issued e-prescriptions enter Module 05 as APPROVED prescriptions (module-12 §7).
ALTER TABLE "prescriptions" ADD COLUMN "issuedByDoctorId" TEXT;
CREATE INDEX "e_prescriptions_sessionId_idx" ON "e_prescriptions" ("sessionId");
