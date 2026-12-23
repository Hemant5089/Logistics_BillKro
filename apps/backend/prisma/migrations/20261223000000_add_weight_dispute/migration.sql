CREATE TYPE "WeightDisputeBatchStatus" AS ENUM ('COMPLETED');
CREATE TYPE "WeightUnit" AS ENUM ('GRAMS', 'KILOGRAMS');

CREATE TABLE "WeightDisputeBatch" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL,
    "eligibleRows" INTEGER NOT NULL,
    "status" "WeightDisputeBatchStatus" NOT NULL DEFAULT 'COMPLETED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WeightDisputeBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WeightDisputeRecord" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "carrierName" TEXT NOT NULL,
    "awb" TEXT NOT NULL,
    "shipmentDate" DATE NOT NULL,
    "deadWeight" DECIMAL(12,3) NOT NULL,
    "volumetricWeight" DECIMAL(12,3) NOT NULL,
    "carrierUpdatedWeight" DECIMAL(12,3) NOT NULL,
    "weightUnit" "WeightUnit" NOT NULL,
    "clientDeclaredWeight" DECIMAL(12,3) NOT NULL,
    "maximumWeight" DECIMAL(12,3) NOT NULL,
    "disputeEligible" BOOLEAN NOT NULL,
    CONSTRAINT "WeightDisputeRecord_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "WeightDisputeRecord_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "WeightDisputeBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "WeightDisputeBatch_createdAt_idx" ON "WeightDisputeBatch"("createdAt");
CREATE UNIQUE INDEX "WeightDisputeRecord_batchId_carrierName_awb_key" ON "WeightDisputeRecord"("batchId", "carrierName", "awb");
CREATE INDEX "WeightDisputeRecord_shipmentDate_disputeEligible_idx" ON "WeightDisputeRecord"("shipmentDate", "disputeEligible");
