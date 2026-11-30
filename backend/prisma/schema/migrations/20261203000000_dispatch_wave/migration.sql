-- Work 187: when the current round of offers began (the pharmacy's "Notify drivers"); null for the first.
ALTER TABLE "delivery_jobs" ADD COLUMN "dispatchWaveStartedAt" TIMESTAMP(3);
