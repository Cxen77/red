-- Platform totals that outlive workspace deletion (hosted only; see daily-totals.ts).
CREATE TABLE "DailyTotal" (
    "day" DATE NOT NULL,
    "users" INTEGER NOT NULL,
    "workspaces" INTEGER NOT NULL,
    "paidWorkspaces" INTEGER NOT NULL,
    "mrrCents" INTEGER NOT NULL,
    "activeWorkspaces" INTEGER NOT NULL,
    "signups" INTEGER NOT NULL,
    "newWorkspaces" INTEGER NOT NULL,
    "firstPayments" INTEGER NOT NULL,
    "incidents" INTEGER NOT NULL,
    "fixesOpened" INTEGER NOT NULL,
    "fixesMerged" INTEGER NOT NULL,
    "fixesVerified" INTEGER NOT NULL,
    "fixesRecurred" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyTotal_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "WeeklyCohort" (
    "kind" TEXT NOT NULL,
    "cohortWeek" DATE NOT NULL,
    "weekOf" DATE NOT NULL,
    "workspaces" INTEGER NOT NULL,
    "paid" INTEGER NOT NULL,
    "active" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyCohort_pkey" PRIMARY KEY ("kind","cohortWeek","weekOf")
);
