-- The worker checks hourly whether this week's cohorts are written.
CREATE INDEX "WeeklyCohort_weekOf_idx" ON "WeeklyCohort"("weekOf");
