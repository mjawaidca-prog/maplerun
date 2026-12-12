-- LedgerPro + Nexvar Pay combo (Dec 12, 2026): entitlement flags on
-- Company. Combo is plan="growth" + combo=true (comboPartner=true for
-- the $35/mo partner-firm price), never a fourth plan tier.
-- Additive only: two columns with defaults; no existing row changes
-- meaning. Apply manually to the Neon production database BEFORE
-- deploying the combo code (the Prisma client selects these columns).
ALTER TABLE "Company" ADD COLUMN "combo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Company" ADD COLUMN "comboPartner" BOOLEAN NOT NULL DEFAULT false;
