-- Prior-year opening balances + recorded remittance payments (additive).
CREATE TABLE "OpeningBalance" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "grossPay" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cpp" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cpp2" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ei" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "incomeTax" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pensionableEarnings" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "insurableEarnings" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "employerCpp" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "employerCpp2" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "employerEi" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cppExempt" BOOLEAN NOT NULL DEFAULT false,
    "eiExempt" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "history" JSONB,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OpeningBalance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OpeningBalance_employeeId_year_key" ON "OpeningBalance"("employeeId", "year");
CREATE INDEX "OpeningBalance_employeeId_idx" ON "OpeningBalance"("employeeId");
ALTER TABLE "OpeningBalance" ADD CONSTRAINT "OpeningBalance_employeeId_fkey"
    FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "RemittancePayment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RemittancePayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RemittancePayment_companyId_year_idx" ON "RemittancePayment"("companyId", "year");
ALTER TABLE "RemittancePayment" ADD CONSTRAINT "RemittancePayment_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
