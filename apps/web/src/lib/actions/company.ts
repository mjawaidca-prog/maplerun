"use server";

/**
 * Server actions for Company and Membership management.
 */

import { requireSession, requireCompany, requireRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { normalizeBusinessNumber } from "@/lib/company-bn";

export async function createCompany(formData: FormData) {
  const user = await requireSession();

  const name = formData.get("name") as string;
  const slug = formData.get("slug") as string;
  const defaultProvince = formData.get("defaultProvince") as string;
  const payFrequency = formData.get("payFrequency") as string;

  if (!name || !slug || !defaultProvince || !payFrequency) {
    throw new Error("All fields are required.");
  }

  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/i.test(slug)) {
    throw new Error("Slug must be alphanumeric with optional hyphens.");
  }

  // Check slug uniqueness
  const existing = await prisma.company.findUnique({ where: { slug } });
  if (existing) {
    throw new Error("That slug is already taken. Choose another.");
  }

  const company = await prisma.company.create({
    data: {
      name,
      slug,
    },
  });

  // Create the owner membership
  await prisma.membership.create({
    data: {
      userId: user.id,
      companyId: company.id,
      role: "OWNER",
    },
  });

  // Create a default pay group
  await prisma.payGroup.create({
    data: {
      companyId: company.id,
      name: "Default",
      frequency: payFrequency.toUpperCase() as "WEEKLY" | "BIWEEKLY" | "SEMIMONTHLY" | "MONTHLY",
      defaultProvince,
    },
  });

  revalidatePath("/app");
  redirect("/app");
}

export async function updateCompany(formData: FormData) {
  const user = await requireCompany();
  requireRole(user, "OWNER", "ADMIN");
  const { companyId } = user;

  const name = (formData.get("name") as string | null)?.trim();
  if (!name) throw new Error("Company name is required.");

  // BN may be a 9-digit business number or the full BN15 payroll
  // account (123456789RP0001) that T4 XML requires. Blank clears it.
  const businessNumber = normalizeBusinessNumber(
    formData.get("businessNumber") as string | null,
  );
  if (businessNumber === undefined) {
    throw new Error(
      "Enter a 9-digit business number or the full payroll account (e.g. 123456789RP0001).",
    );
  }

  const dentalRaw=formData.get("t4DentalBenefitsCode");
  const t4DentalBenefitsCode=dentalRaw===null?undefined:Number(dentalRaw);
  if(t4DentalBenefitsCode!==undefined&&(!Number.isInteger(t4DentalBenefitsCode)||t4DentalBenefitsCode<1||t4DentalBenefitsCode>5))throw new Error("T4 dental code (Box 45) must be 1–5.");
  await prisma.company.update({
    where: { id: companyId },
    data: { name, businessNumber, ...(t4DentalBenefitsCode===undefined?{}:{t4DentalBenefitsCode}) },
  });

  revalidatePath("/company");
}

/**
 * Wave 3 B5 — payroll settings: the pay-stub email opt-in. When on,
 * finalize emails each employee (who has an address on file) a notice
 * pointing at the portal sign-in. Default off.
 */
export async function updatePayrollSettings(formData: FormData) {
  const user = await requireCompany();
  requireRole(user, "OWNER", "ADMIN");
  const { companyId } = user;

  await prisma.company.update({
    where: { id: companyId },
    data: { stubEmailOnFinalize: formData.get("stubEmailOnFinalize") === "on" },
  });

  revalidatePath("/company");
}

export async function getCompany() {
  const { companyId } = await requireCompany();

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    include: {
      memberships: {
        include: { user: { select: { id: true, name: true, email: true } } },
      },
      payGroups: true,
    },
  });

  if (!company) throw new Error("Company not found.");
  return company;
}
