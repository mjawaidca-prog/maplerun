"use server";

/**
 * Prior-year opening balances + recorded remittance payments (Dec 15, 2026).
 * Tenant-scoped via requireCompany(); employee ownership verified before
 * every write. Opening-balance edits append prior values to `history`.
 */
import { prisma } from "@/lib/prisma";
import { requireCompany } from "@/lib/session";
import { validateOpeningBalance } from "@/lib/filings/prior-year";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

const AMOUNT_FIELDS = [
  "grossPay", "cpp", "cpp2", "ei", "incomeTax",
  "pensionableEarnings", "insurableEarnings",
  "employerCpp", "employerCpp2", "employerEi",
] as const;

function num(formData: FormData, key: string): number {
  const raw = ((formData.get(key) as string) || "").replace(/[$,]/g, "").trim();
  return raw === "" ? 0 : Number(raw);
}

export async function saveOpeningBalance(formData: FormData) {
  const { companyId, id: userId } = await requireCompany();
  const employeeId = formData.get("employeeId") as string;
  const year = Number(formData.get("year"));
  const amounts: Record<string, number> = {};
  for (const f of AMOUNT_FIELDS) amounts[f] = num(formData, f);
  const error = validateOpeningBalance({ year, amounts });
  if (error) throw new Error(error);

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee || employee.companyId !== companyId) throw new Error("Employee not found.");

  const data = {
    grossPay: amounts.grossPay, cpp: amounts.cpp, cpp2: amounts.cpp2, ei: amounts.ei,
    incomeTax: amounts.incomeTax,
    pensionableEarnings: amounts.pensionableEarnings || amounts.grossPay,
    insurableEarnings: amounts.insurableEarnings,
    employerCpp: amounts.employerCpp, employerCpp2: amounts.employerCpp2,
    employerEi: amounts.employerEi,
    cppExempt: formData.get("cppExempt") === "true",
    eiExempt: formData.get("eiExempt") === "true",
    note: ((formData.get("note") as string) || "").trim() || null,
  };

  const existing = await prisma.openingBalance.findUnique({
    where: { employeeId_year: { employeeId, year } },
  });
  if (existing) {
    const history = Array.isArray(existing.history) ? existing.history : [];
    history.push({
      at: new Date().toISOString(), byUserId: userId,
      previous: {
        grossPay: existing.grossPay, cpp: existing.cpp, cpp2: existing.cpp2,
        ei: existing.ei, incomeTax: existing.incomeTax,
        pensionableEarnings: existing.pensionableEarnings,
        insurableEarnings: existing.insurableEarnings,
        employerCpp: existing.employerCpp, employerCpp2: existing.employerCpp2,
        employerEi: existing.employerEi,
        cppExempt: existing.cppExempt, eiExempt: existing.eiExempt,
      },
    });
    await prisma.openingBalance.update({
      where: { id: existing.id },
      data: { ...data, history, updatedById: userId },
    });
  } else {
    await prisma.openingBalance.create({
      data: { employeeId, year, ...data, createdById: userId, updatedById: userId },
    });
  }
  revalidatePath("/reports/t4");
  redirect(`/reports/t4/opening-balances?year=${year}&saved=1`);
}

export async function recordRemittancePayment(formData: FormData) {
  const { companyId, id: userId } = await requireCompany();
  const year = Number(formData.get("year"));
  const amount = num(formData, "amount");
  const paidAtRaw = formData.get("paidAt") as string;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("Enter a valid tax year.");
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a payment amount above zero.");
  const paidAt = paidAtRaw ? new Date(paidAtRaw) : new Date();
  if (Number.isNaN(paidAt.getTime())) throw new Error("Enter a valid payment date.");

  await prisma.remittancePayment.create({
    data: {
      companyId, year, amount, paidAt,
      reference: ((formData.get("reference") as string) || "").trim() || null,
      note: ((formData.get("note") as string) || "").trim() || null,
      createdById: userId,
    },
  });
  revalidatePath("/reports/t4");
  revalidatePath("/reports/remittance");
  redirect(`/reports/t4?year=${year}&payment=recorded`);
}
