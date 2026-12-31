-- Simulation plans are kept apart from real transactions and bills.
CREATE TABLE "Simulation" (
    "id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "source" TEXT,
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "startMonth" TEXT NOT NULL,
    "installmentCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" UUID NOT NULL,

    CONSTRAINT "Simulation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Simulation_userId_startMonth_idx" ON "Simulation"("userId", "startMonth");

ALTER TABLE "Simulation"
ADD CONSTRAINT "Simulation_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
