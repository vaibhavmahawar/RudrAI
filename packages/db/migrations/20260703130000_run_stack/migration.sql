-- Preview/Run stage: the run's chosen target-stack id (the "stack tag"). NULL ⇒ Auto.
ALTER TABLE "Run" ADD COLUMN "stack" TEXT;
