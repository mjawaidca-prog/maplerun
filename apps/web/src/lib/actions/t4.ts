"use server";

/**
 * T4 slip generation — per-employee annual summary from finalized pay runs.
 *
 * CRA T4 boxes:
 *   14 — Employment income (total gross)
 *   16 — Employee CPP contributions
 *   16A — Employee CPP2 contributions
 *   18 — Employee EI premiums
 *   22 — Income tax deducted (federal + provincial)
 *   24 — EI insurable earnings
 *   26 — CPP/QPP pensionable earnings
 *   28 — Exempt (CPP/EI) — always blank for now
 *   29 — Employment code
 *   44 — Union dues — always blank
 *   46 — Charitable donations
 *   50 — RPP or DPSP registration number
 *   52 — Pension adjustment
 *   55 — Employee's PPIP premiums
 *   56 — PPIP insurable earnings
 */

import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/encryption";
import { computeT4Slip, computeT4Summary } from "@/lib/filings/t4-boxes";
import { buildT4Xml, t4XmlFilingWindowWarning, type T4XmlContact } from "@/lib/filings/t4-xml";
import { isValidSin } from "@/lib/sin";

import { requireCompany } from "@/lib/session";
import {
  addOpeningBalance, box28For, emptySlipAmounts, finalizeSlip,
  t4SummaryLines, type T4SummaryLines,
} from "@/lib/filings/prior-year";

export type T4Slip = {
  employeeId: string;
  employeeName: string;
  /** Separate name parts for the T4 slip box (Last | First | Initial). */
  employeeFirstName: string;
  employeeLastName: string;
  employeeAddress: string[];
  sinMasked: string;
  /** False when stored SIN fails Luhn — flagged on T4 page, blocks XML export. */
  sinValid: boolean;
  province: string;
  box14: number; // Employment income
  box16: number; // Employee CPP
  box16A: number; // Employee CPP2
  box18: number; // Employee EI
  box22: number; // Income tax deducted
  box24: number; // EI insurable earnings
  box26: number; // CPP pensionable earnings
  box28: string;
  box45: number;
  box29?: number;
  employerCpp: number;
  employerCpp2: number;
  employerEi: number;
  /** True when the slip includes prior-year opening-balance amounts. */
  hasOpeningBalance: boolean;
  box55: number; // QPIP premiums (QC only)
  box56: number; // QPIP insurable earnings (QC only)
  payPeriods: number;
};

export type T4Report = {
  year: number;
  companyName: string;
  businessNumber: string | null;
  slips: T4Slip[];
  summary: T4SummaryLines;
  remittancePayments: { id: string; amount: number; paidAt: string; reference: string | null }[];
  totals: {
    employees: number;
    box14: number;
    box16: number;
    box16A: number;
    box18: number;
    box22: number;
    box24: number;
    box26: number;
  };
};


function addressLines(e: { addressLine1: string | null; addressLine2: string | null; city: string | null; province: string | null; postalCode: string | null }): string[] {
  const cityLine = [e.city, e.province, e.postalCode].filter(Boolean).join("  ");
  return [e.addressLine1, e.addressLine2, cityLine || null].filter((x): x is string => !!x);
}

export async function getT4Report(year: number): Promise<T4Report> {
  const { companyId } = await requireCompany();

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true, businessNumber: true, t4DentalBenefitsCode: true },
  });

  // Get all finalized pay runs for the year
  const payRuns = await prisma.payRun.findMany({
    where: {
      companyId,
      status: "FINALIZED",
      payDate: { startsWith: String(year) },
    },
    include: {
      items: {
        include: {
          employee: { select: { id: true, firstName: true, lastName: true, province: true, t4DentalBenefitsCode: true, t4EmploymentCode: true, sinEncrypted: true, addressLine1: true, addressLine2: true, city: true, postalCode: true } },
        },
      },
    },
    orderBy: { payDate: "asc" },
  });

  // Aggregate per employee
  const empMap = new Map<string, T4Slip>();

  for (const run of payRuns) {
    for (const item of run.items) {
      let slip = empMap.get(item.employeeId);
      if (!slip) {
        slip = {
          employeeId: item.employeeId,
          employeeName: `${item.employee.firstName} ${item.employee.lastName}`, employeeFirstName: item.employee.firstName, employeeLastName: item.employee.lastName, employeeAddress: addressLines(item.employee),
          sinMasked: "•••-•••-•••", sinValid: isValidSin(item.employee.sinEncrypted ? decrypt(item.employee.sinEncrypted) : null), box45: item.employee.t4DentalBenefitsCode ?? company?.t4DentalBenefitsCode ?? 1, box29: item.employee.t4EmploymentCode ?? undefined,
          province: item.employee.province ?? "ON",
          box14: 0,
          box16: 0,
          box16A: 0,
          box18: 0,
          box22: 0,
          box24: 0,
          box26: 0,
          box28: "",
          employerCpp: 0,
          employerCpp2: 0,
          employerEi: 0,
          hasOpeningBalance: false,
          box55: 0,
          box56: 0,
          payPeriods: 0,
        };
        empMap.set(item.employeeId, slip);
      }

      slip.box14 += item.gross;
      slip.box16 += item.cpp;
      slip.box16A += item.cpp2;
      slip.box18 += item.ei;
      slip.box22 += item.federalTax + item.provincialTax;
      slip.box24 += item.ei > 0 ? item.gross : 0;
      slip.box26 += item.cpp > 0 ? item.gross : 0;
      slip.employerCpp += item.employerCpp;
      slip.employerCpp2 += item.employerCpp2;
      slip.employerEi += item.employerEi;
      slip.payPeriods += 1;
    }
  }

  // Prior-year opening balances (Dec 15, 2026): amounts paid before
  // Nexvar Pay for this tax year merge into the same slips; employees
  // with ONLY an opening balance still get a slip.
  const openingBalances = await prisma.openingBalance.findMany({
    where: { year, employee: { companyId } },
    include: { employee: { select: { id: true, firstName: true, lastName: true, province: true, t4DentalBenefitsCode: true, t4EmploymentCode: true, sinEncrypted: true, addressLine1: true, addressLine2: true, city: true, postalCode: true } } },
  });
  for (const ob of openingBalances) {
    let slip = empMap.get(ob.employeeId);
    if (!slip) {
      slip = {
        employeeId: ob.employeeId,
        employeeName: `${ob.employee.firstName} ${ob.employee.lastName}`, employeeFirstName: ob.employee.firstName, employeeLastName: ob.employee.lastName, employeeAddress: addressLines(ob.employee),
        sinMasked: "•••-•••-•••", sinValid: isValidSin(ob.employee.sinEncrypted ? decrypt(ob.employee.sinEncrypted) : null), box45: ob.employee.t4DentalBenefitsCode ?? company?.t4DentalBenefitsCode ?? 1, box29: ob.employee.t4EmploymentCode ?? undefined,
        province: ob.employee.province ?? "ON",
        box14: 0, box16: 0, box16A: 0, box18: 0, box22: 0, box24: 0, box26: 0,
        box28: "", employerCpp: 0, employerCpp2: 0, employerEi: 0,
        hasOpeningBalance: false, box55: 0, box56: 0, payPeriods: 0,
      };
      empMap.set(ob.employeeId, slip);
    }
    const merged = addOpeningBalance(
      { ...emptySlipAmounts(), box14: slip.box14, box16: slip.box16, box16A: slip.box16A,
        box18: slip.box18, box22: slip.box22, box24: slip.box24, box26: slip.box26,
        box28: slip.box28, employerCpp: slip.employerCpp,
        employerCpp2: slip.employerCpp2, employerEi: slip.employerEi },
      ob,
    );
    Object.assign(slip, merged, { hasOpeningBalance: true });
  }

  // TD1 exempt flags for the year set Box 28 / zero Box 24/26 even when
  // the amounts came only from pay runs.
  const td1s = await prisma.tD1Profile.findMany({
    where: { year, employee: { companyId } },
    select: { employeeId: true, cppExempt: true, eiExempt: true },
  });
  for (const td1 of td1s) {
    const slip = empMap.get(td1.employeeId);
    if (!slip) continue;
    const code = box28For(td1.cppExempt, td1.eiExempt);
    if (code) slip.box28 = code;
    if (td1.eiExempt) slip.box24 = 0;
    if (td1.cppExempt) slip.box26 = 0;
  }

  const slips = Array.from(empMap.values()).map((s) => ({
    ...s,
    box14: round2(s.box14),
    box16: round2(s.box16),
    box16A: round2(s.box16A),
    box18: round2(s.box18),
    box22: round2(s.box22),
    box24: round2(s.box24),
    box26: round2(s.box26),
    box55: round2(s.box55),
    box56: round2(s.box56),
    employerCpp: round2(s.employerCpp),
    employerCpp2: round2(s.employerCpp2),
    employerEi: round2(s.employerEi),
  }));

  const totals = {
    employees: slips.length,
    box14: round2(slips.reduce((s, sl) => s + sl.box14, 0)),
    box16: round2(slips.reduce((s, sl) => s + sl.box16, 0)),
    box16A: round2(slips.reduce((s, sl) => s + sl.box16A, 0)),
    box18: round2(slips.reduce((s, sl) => s + sl.box18, 0)),
    box22: round2(slips.reduce((s, sl) => s + sl.box22, 0)),
    box24: round2(slips.reduce((s, sl) => s + sl.box24, 0)),
    box26: round2(slips.reduce((s, sl) => s + sl.box26, 0)),
  };

  const payments = await prisma.remittancePayment.findMany({
    where: { companyId, year },
    orderBy: { paidAt: "asc" },
  });
  const summary = t4SummaryLines(
    slips.map((sl) => finalizeSlip({ ...emptySlipAmounts(), ...sl })),
    payments.reduce((sum, p) => sum + p.amount, 0),
  );

  return {
    year,
    companyName: company?.name ?? "Nexvar Pay",
    businessNumber: company?.businessNumber ?? null,
    slips,
    totals,
    summary,
    remittancePayments: payments.map((p) => ({
      id: p.id, amount: p.amount,
      paidAt: p.paidAt.toISOString().slice(0, 10), reference: p.reference,
    })),
  };
}

/** Tax years that have T4 data (pay runs or opening balances), newest first. */
export async function getT4Years(): Promise<number[]> {
  const { companyId } = await requireCompany();
  const [runs, openings] = await Promise.all([
    prisma.payRun.findMany({
      where: { companyId, status: "FINALIZED" },
      select: { payDate: true },
    }),
    prisma.openingBalance.findMany({
      where: { employee: { companyId } },
      select: { year: true },
    }),
  ]);
  const years = new Set<number>([new Date().getFullYear()]);
  for (const r of runs) years.add(Number(r.payDate.slice(0, 4)));
  for (const o of openings) years.add(o.year);
  return Array.from(years).filter((y) => Number.isInteger(y)).sort((a, b) => b - a);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ─── CRA T4 XML export (schema xmlschm1-27-1) ─────────────────────────────
// Wires the tested serializer in lib/filings/t4-xml.ts to the report data
// above (finalized runs + prior-year opening balances). The repo carried
// the client component (components/t4-xml-export.tsx) without this action,
// which broke the production type check on Dec 15, 2026.


export type ExportT4XmlResult =
  | { ok: true; filename: string; content: string; warning?: string }
  | { ok: false; error: string };

export async function exportT4Xml(
  year: number,
  contactInput: { contactName: string; areaCode: string; phone: string; email: string; repId?: string },
): Promise<ExportT4XmlResult> {
  try {
    const email = contactInput.email?.trim() ?? "";
    if (!email) {
      return { ok: false, error: "Transmitter contact email is required — CRA's T619 requires it." };
    }
    // Accept a full 10-digit phone pasted into the phone field and split it.
    let areaCode = (contactInput.areaCode ?? "").replace(/\D/g, "");
    let phone = (contactInput.phone ?? "").replace(/\D/g, "");
    if (phone.length === 10 && areaCode.length === 0) {
      areaCode = phone.slice(0, 3);
      phone = phone.slice(3);
    }
    if (areaCode.length !== 3 || phone.length !== 7) {
      return { ok: false, error: "Enter a 3-digit area code and 7-digit phone for the transmitter contact." };
    }
    const contact: T4XmlContact = {
      name: contactInput.contactName?.trim() || "Payroll",
      areaCode,
      phone: `${phone.slice(0, 3)}-${phone.slice(3)}`,
      email,
    };
    // Represent a Client uploads: CRA matches the T619 RepID against the
    // sign-in RepID and rejects the file on mismatch (seen live Dec 18,
    // 2026). Optional here — MyBA/WAC filers leave it blank.
    const repId = (contactInput.repId ?? "").trim().toUpperCase();
    if (repId && !/^[A-Z0-9]{7}$/.test(repId)) {
      return { ok: false, error: "RepID must be 7 letters/digits — copy it exactly from Represent a Client." };
    }

    const { companyId } = await requireCompany();
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true, businessNumber: true },
    });
    const bn = (company?.businessNumber ?? "").replace(/[\s-]/g, "").toUpperCase();
    if (!/^\d{9}RP\d{4}$/.test(bn)) {
      return {
        ok: false,
        error:
          "Set the company's CRA payroll account number (9-digit BN + RP + 4 digits, e.g. 123456789RP0001) in company settings before exporting T4 XML — CRA requires the RP account on every slip and the summary.",
      };
    }

    const report = await getT4Report(year);
    if (report.slips.length === 0) {
      return { ok: false, error: `No T4 data for ${year} — finalize pay runs or enter prior-year opening balances first.` };
    }

    const employees = await prisma.employee.findMany({
      where: { id: { in: report.slips.map((s) => s.employeeId) }, companyId },
      select: {
        id: true, firstName: true, lastName: true, sinEncrypted: true,
        addressLine1: true, addressLine2: true, city: true, province: true, postalCode: true,
      },
    });
    const byId = new Map(employees.map((e) => [e.id, e]));

    const invalidSin = report.slips.filter((s) => !s.sinValid);
    if (invalidSin.length > 0) {
      return {
        ok: false,
        error: `T4 XML export blocked: SIN on file fails check-digit validation for ${invalidSin.map((s) => s.employeeName.trim()).join(", ")}. Correct the SIN in the employee record, then export again.`,
      };
    }

    const slips = report.slips.map((s) => {
      const e = byId.get(s.employeeId);
      return computeT4Slip({
        surname: e?.lastName ?? s.employeeName,
        givenName: e?.firstName ?? "",
        // Decrypted inside the filing path only; never returned to client
        // except inside the XML file the filer downloads for CRA.
        sin: e?.sinEncrypted ? decrypt(e.sinEncrypted) : null,
        addressLine1: e?.addressLine1 ?? undefined,
        addressLine2: e?.addressLine2 ?? undefined,
        city: e?.city ?? undefined,
        provinceOfResidence: e?.province ?? undefined,
        postalCode: e?.postalCode ?? undefined,
        provinceOfEmployment: s.province, dentalBenefitsCode: s.box45, employmentCode: s.box29,
        cppExempt: s.box28.includes("CPP"),
        eiExempt: s.box28.includes("EI"),
        employmentIncome: s.box14,
        cpp: s.box16,
        cpp2: s.box16A,
        ei: s.box18,
        incomeTaxDeducted: s.box22,
        eiInsurableEarnings: s.box24,
        cppPensionableEarnings: s.box26,
        qpipPremiums: s.box55 || undefined,
        qpipInsurableEarnings: s.box56 || undefined,
        employerCpp: s.employerCpp,
        employerCpp2: s.employerCpp2,
        employerEi: s.employerEi,
      });
    });

    const content = buildT4Xml({
      transmitter: {
        // T619 always carries the employer bn15 in
        // <TransmitterAccountNumber> (CRA XSD requires it — a RepID-only
        // T619 was rejected unreadable Dec 18, 2026, submission 32196042);
        // a Represent a Client filer's RepID rides additionally in
        // <TransmitterRepID>.
        accountNumber15: bn,
        ...(repId ? { repId } : {}),
        language: "E",
        name1: company?.name ?? report.companyName,
        countryCode: "CAN",
        contact,
      },
      employer: { bn15: bn, name1: company?.name ?? report.companyName, contact },
      taxYear: year,
      slips,
      summary: computeT4Summary(slips),
    });

    return { ok: true, filename: `t4-${year}.xml`, content, warning: t4XmlFilingWindowWarning() ?? undefined };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "T4 XML export failed." };
  }
}
