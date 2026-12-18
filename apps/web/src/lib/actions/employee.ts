"use server";

/**
 * Server actions for Employee CRUD with AES-256-GCM SIN encryption.
 *
 * Every action is tenant-scoped: companyId is injected from the session
 * via requireCompany(). No raw queries — all go through the Prisma client.
 */

import { requireCompany } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { encrypt } from "@/lib/encryption";
import { assertValidSin } from "@/lib/sin";
import { compEmployeeCapBlock, isCompedAccountant } from "@/lib/plan-access";
import { syncComboEmployeeQuantity } from "@/lib/combo-trueup";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

/**
 * Free partner Accountant comp cap (lib/plan-access.ts): a comped
 * company may have at most COMP_EMPLOYEE_CAP active employees.
 * Paying/trial companies are uncapped and skip the count query.
 * Throws with the user-facing message when the add/reactivation
 * would exceed the cap. (The New Employee page pre-checks the same
 * rule so the message is visible before the form is filled in;
 * production server-action errors are redacted.)
 */
async function assertCompEmployeeCap(companyId: string): Promise<void> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      plan: true,
      trialEndsAt: true,
      maxFreePayRuns: true,
      subscriptionStatus: true,
    },
  });
  if (!company || !isCompedAccountant(company)) return;
  const activeCount = await prisma.employee.count({
    where: { companyId, active: true },
  });
  const block = compEmployeeCapBlock(company, activeCount);
  if (block) throw new Error(block);
}

function parseT4Codes(formData:FormData){const d=(formData.get("t4DentalBenefitsCode") as string||"").trim();const e=(formData.get("t4EmploymentCode") as string||"").trim();const dental=d?Number(d):null;const employment=e?Number(e):null;if(dental!==null&&(!Number.isInteger(dental)||dental<1||dental>5))throw new Error("T4 dental code (Box 45) must be 1–5 or blank for company default.");if(employment!==null&&(!Number.isInteger(employment)||employment<11||employment>17))throw new Error("T4 employment code (Box 29) must be 11–17 or blank if not applicable.");return{t4DentalBenefitsCode:dental,t4EmploymentCode:employment};}
export async function createEmployee(formData: FormData) {
  const { companyId } = await requireCompany();

  const firstName = formData.get("firstName") as string;
  const lastName = formData.get("lastName") as string;
  const sin = formData.get("sin") as string;
  const dateOfBirth = formData.get("dateOfBirth") as string;
  const email = formData.get("email") as string;
  const phone = formData.get("phone") as string;
  const addressLine1 = formData.get("addressLine1") as string;
  const city = formData.get("city") as string;
  const province = formData.get("province") as string;
  const postalCode = formData.get("postalCode") as string;
  const payGroupId = formData.get("payGroupId") as string;
  const payType = formData.get("payType") as string;
  const payRate = formData.get("payRate") as string;
  const bankTransit = formData.get("bankTransit") as string;
  const bankInstitution = formData.get("bankInstitution") as string;
  const bankAccount = formData.get("bankAccount") as string;

  if (!firstName || !lastName || !sin) {
    throw new Error("First name, last name, and SIN are required.");
  }

  // SIN validation: 9 digits + Luhn check digit (Dec 18, 2026).
  const sinDigits = assertValidSin(sin);

  // Verify pay group belongs to the company
  if (payGroupId) {
    const pg = await prisma.payGroup.findUnique({ where: { id: payGroupId } });
    if (!pg || pg.companyId !== companyId) {
      throw new Error("Invalid pay group.");
    }
  }

  // New employees start active — enforce the comp cap before insert.
  await assertCompEmployeeCap(companyId);

  const employee = await prisma.employee.create({
    data: {
      companyId,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      sinEncrypted: encrypt(sinDigits),
      email: email || null,
      phone: phone || null,
      addressLine1: addressLine1?.trim() || null,
      city: city?.trim() || null,
      province: province?.trim() || null,
      postalCode: postalCode?.trim() || null,
      dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
      payType: payType || null,
      payRate: payRate ? parseFloat(payRate) : null,
      // Wave 1: persist the pay-group assignment (previously validated
      // above and then discarded — the run loader now scopes by it).
      payGroupId: payGroupId || null,
      // Wave 3 B6: per-employee province of employment (null = the pay
      // group's default province applies at run time).
      provinceOfEmployment: ((formData.get("provinceOfEmployment") as string) || "").trim() || null,
      ...parseT4Codes(formData),
      // Wave 1 PR E: employment facts + vacation policy (schema PR A).
      startDate: (formData.get("startDate") as string)
        ? new Date(formData.get("startDate") as string)
        : null,
      jobTitle: ((formData.get("jobTitle") as string) || "").trim() || null,
      department: ((formData.get("department") as string) || "").trim() || null,
      vacationMode: ["ACCRUE", "PAYOUT", "NONE"].includes(formData.get("vacationMode") as string)
        ? (formData.get("vacationMode") as string)
        : "PAYOUT",
      vacationRatePct: formData.get("vacationRatePct")
        ? parseFloat(formData.get("vacationRatePct") as string)
        : null,
      bankEncrypted: (bankTransit || bankInstitution || bankAccount)
        ? encrypt(JSON.stringify({ transit: bankTransit, institution: bankInstitution, account: bankAccount }))
        : null,
    },
  });

  // Default TD1 profiles (current + prior year, so prior-year T4
  // Box 28 exempt codes work for migrated employees) carrying the
  // EI/CPP-exempt flags from the add-employee form.
  const eiExempt = formData.get("eiExempt") === "true";
  const cppExempt = formData.get("cppExempt") === "true";
  const thisYear = new Date().getFullYear();
  for (const year of [thisYear - 1, thisYear]) {
    await prisma.tD1Profile.create({
      data: { employeeId: employee.id, year, eiExempt, cppExempt },
    });
  }

  // Create YTD ledger for 2026
  await prisma.ytdLedger.create({
    data: {
      employeeId: employee.id,
      year: 2026,
    },
  });

  // Combo true-up (failure-isolated, combo-only): per-employee
  // quantity follows active headcount, floored at 2.
  await syncComboEmployeeQuantity(companyId);

  revalidatePath("/employees");
  redirect("/employees");
}

export async function updateEmployee(formData: FormData) {
  const { companyId } = await requireCompany();

  const id = formData.get("id") as string;
  const firstName = formData.get("firstName") as string;
  const lastName = formData.get("lastName") as string;
  const email = formData.get("email") as string;
  const phone = formData.get("phone") as string;
  const addressLine1 = formData.get("addressLine1") as string;
  const city = formData.get("city") as string;
  const province = formData.get("province") as string;
  const postalCode = formData.get("postalCode") as string;

  if (!id || !firstName || !lastName) {
    throw new Error("First name and last name are required.");
  }

  // Verify ownership through company scoping
  const employee = await prisma.employee.findUnique({ where: { id } });
  if (!employee || employee.companyId !== companyId) {
    throw new Error("Employee not found.");
  }

  // Handle SIN update if provided
  const sin = formData.get("sin") as string;
  const updateData: Record<string, unknown> = {
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    email: email || null,
    phone: phone || null,
    addressLine1: addressLine1?.trim() || null,
    city: city?.trim() || null,
    province: province?.trim() || null,
    postalCode: postalCode?.trim() || null,
  };

  // Only touch `active` when the form actually carries the field. The
  // edit form does not render one, and reading a missing field as
  // false silently deactivated the employee on every save (pre-Wave-1
  // bug). Reactivation clears the termination date (PR E).
  if (formData.has("active")) {
    updateData.active = formData.get("active") === "true";
    if (updateData.active) updateData.terminationDate = null;
  }

  // Reactivating an inactive employee counts against the comp cap
  // exactly like adding a new one.
  if (updateData.active === true && employee.active === false) {
    await assertCompEmployeeCap(companyId);
  }

  // Wave 1 PR E+F — employment facts, vacation policy, pay terms,
  // date of birth, pay group and bank details are editable here too
  // (all were create-only before). Fields are applied only when the
  // submitting form carries them, so partial forms can't wipe data.
  if (formData.has("startDate")) {
    const v = formData.get("startDate") as string;
    updateData.startDate = v ? new Date(v) : null;
  }
  if (formData.has("jobTitle")) {
    updateData.jobTitle = ((formData.get("jobTitle") as string) || "").trim() || null;
  }
  if (formData.has("department")) {
    updateData.department = ((formData.get("department") as string) || "").trim() || null;
  }
  if (["ACCRUE", "PAYOUT", "NONE"].includes(formData.get("vacationMode") as string)) {
    updateData.vacationMode = formData.get("vacationMode") as string;
  }
  if (formData.has("vacationRatePct")) {
    const v = formData.get("vacationRatePct") as string;
    updateData.vacationRatePct = v ? parseFloat(v) : null;
  }
  if (formData.has("payType")) {
    updateData.payType = (formData.get("payType") as string) || null;
  }
  if (formData.has("payRate")) {
    const v = parseFloat(formData.get("payRate") as string);
    if (Number.isFinite(v)) updateData.payRate = v;
  }
  if (formData.has("dateOfBirth")) {
    const v = formData.get("dateOfBirth") as string;
    updateData.dateOfBirth = v ? new Date(v) : null;
  }
  if (formData.has("payGroupId")) {
    updateData.payGroupId = (formData.get("payGroupId") as string) || null;
  }
  // Wave 3 B6: province of employment override (blank = pay-group default).
  if(formData.has("t4DentalBenefitsCode")||formData.has("t4EmploymentCode"))Object.assign(updateData,parseT4Codes(formData));
  if (formData.has("provinceOfEmployment")) {
    updateData.provinceOfEmployment = ((formData.get("provinceOfEmployment") as string) || "").trim() || null;
  }
  const bankTransit = (formData.get("bankTransit") as string) || "";
  const bankInstitution = (formData.get("bankInstitution") as string) || "";
  const bankAccount = (formData.get("bankAccount") as string) || "";
  if (bankTransit || bankInstitution || bankAccount) {
    updateData.bankEncrypted = encrypt(
      JSON.stringify({ transit: bankTransit, institution: bankInstitution, account: bankAccount }),
    );
  }

  if (sin && sin.trim()) {
    // Never throw here: production redacts server-action errors into
    // a crash page. Send the user back to the form with a clear flag.
    let sinDigits: string;
    try { sinDigits = assertValidSin(sin); }
    catch { redirect(`/employees/${id}/edit?error=sin-invalid`); }
    updateData.sinEncrypted = encrypt(sinDigits!);
  }

  await prisma.employee.update({
    where: { id },
    data: updateData,
  });

  // TD1 + EI/CPP-exempt persistence (Dec 15, 2026): the edit form always
  // renders these fields; previously updateEmployee silently discarded
  // them, so exempt flags could never be set from the UI. Marker field
  // federalClaim distinguishes the edit form from other callers.
  if (formData.has("federalClaim")) {
    const td1Data = {
      federalClaim: formData.get("federalClaim") ? parseFloat(formData.get("federalClaim") as string) : null,
      provincialClaim: formData.get("provincialClaim") ? parseFloat(formData.get("provincialClaim") as string) : null,
      extraTaxPerPeriod: formData.get("extraTaxPerPeriod") ? parseFloat(formData.get("extraTaxPerPeriod") as string) : null,
      cppExempt: formData.get("cppExempt") === "true",
      eiExempt: formData.get("eiExempt") === "true",
    };
    const thisYear = new Date().getFullYear();
    for (const year of [thisYear - 1, thisYear]) {
      await prisma.tD1Profile.upsert({
        where: { employeeId_year: { employeeId: id, year } },
        create: { employeeId: id, year, ...td1Data },
        update: td1Data,
      });
    }
  }

  // Combo true-up only when this save actually flipped active status.
  if (
    updateData.active !== undefined &&
    updateData.active !== employee.active
  ) {
    await syncComboEmployeeQuantity(companyId);
  }

  revalidatePath("/employees");
  redirect("/employees");
}

export async function terminateEmployee(formData: FormData) {
  const { companyId } = await requireCompany();

  const id = formData.get("id") as string;
  if (!id) throw new Error("Employee ID is required.");

  const employee = await prisma.employee.findUnique({ where: { id } });
  if (!employee || employee.companyId !== companyId) {
    throw new Error("Employee not found.");
  }

  await prisma.employee.update({
    where: { id },
    // Wave 1 PR E: termination is a dated event, not just a flag —
    // ROE and final-pay work (Wave 2) key off terminationDate.
    data: { active: false, terminationDate: new Date() },
  });

  await syncComboEmployeeQuantity(companyId);

  revalidatePath("/app/employees");
}

export async function updateTD1Profile(formData: FormData) {
  const { companyId } = await requireCompany();

  const employeeId = formData.get("employeeId") as string;
  const year = parseInt(formData.get("year") as string);
  const federalClaim = formData.get("federalClaim") as string;
  const provincialClaim = formData.get("provincialClaim") as string;
  const extraTaxPerPeriod = formData.get("extraTaxPerPeriod") as string;
  const cppExempt = formData.get("cppExempt") === "true";
  const eiExempt = formData.get("eiExempt") === "true";

  if (!employeeId || !year) throw new Error("Employee and year are required.");

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee || employee.companyId !== companyId) {
    throw new Error("Employee not found.");
  }

  await prisma.tD1Profile.upsert({
    where: { employeeId_year: { employeeId, year } },
    create: {
      employeeId,
      year,
      federalClaim: federalClaim ? parseFloat(federalClaim) : null,
      provincialClaim: provincialClaim ? parseFloat(provincialClaim) : null,
      extraTaxPerPeriod: extraTaxPerPeriod ? parseFloat(extraTaxPerPeriod) : null,
      cppExempt,
      eiExempt,
    },
    update: {
      federalClaim: federalClaim ? parseFloat(federalClaim) : null,
      provincialClaim: provincialClaim ? parseFloat(provincialClaim) : null,
      extraTaxPerPeriod: extraTaxPerPeriod ? parseFloat(extraTaxPerPeriod) : null,
      cppExempt,
      eiExempt,
    },
  });

  revalidatePath(`/app/employees/${employeeId}`);
}

export async function getEmployees() {
  const { companyId } = await requireCompany();

  return prisma.employee.findMany({
    where: { companyId },
    orderBy: { lastName: "asc" },
    include: {
      td1Profiles: { where: { year: 2026 }, take: 1 },
    },
  });
}

export async function deleteEmployee(formData: FormData) {
  "use server";
  const { companyId } = await requireCompany();
  const id = formData.get("id") as string;
  if (!id) throw new Error("Employee ID is required.");
  const employee = await prisma.employee.findUnique({ where: { id } });
  if (!employee || employee.companyId !== companyId) throw new Error("Employee not found.");
  const wasActive = employee.active;
  await prisma.employee.delete({ where: { id } });
  if (wasActive) await syncComboEmployeeQuantity(companyId);
  revalidatePath("/employees");
}

export async function getEmployee(id: string) {
  const { companyId } = await requireCompany();

  const employee = await prisma.employee.findUnique({
    where: { id },
    include: {
      td1Profiles: true,
      ytdLedgers: { where: { year: 2026 }, take: 1 },
    },
  });

  if (!employee || employee.companyId !== companyId) {
    throw new Error("Employee not found.");
  }

  return employee;
}
