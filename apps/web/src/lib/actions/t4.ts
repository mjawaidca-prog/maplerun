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
import { requireCompany } from "@/lib/session";
import {
  addOpeningBalance, box28For, emptySlipAmounts, finalizeSlip,
  t4SummaryLines, type T4SummaryLines,
} from "@/lib/filings/prior-year";

export type T4Slip = {
  employeeId: string;
  employeeName: string;
  sinMasked: string;
  province: string;
  box14: number; // Employment income
  box16: number; // Employee CPP
  box16A: number; // Employee CPP2
  box18: number; // Employee EI
  box22: number; // Income tax deducted
  box24: number; // EI insurable earnings
  box26: number; // CPP pensionable earnings
  box28: string; // Exempt codes: CPP | EI | CPP/EI | ""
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

export async function getT4Report(year: number): Promise<T4Report> {
  const { companyId } = await requireCompany();

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true },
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
          employee: { select: { id: true, firstName: true, lastName: true, province: true } },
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
          employeeName: `${item.employee.firstName} ${item.employee.lastName}`,
          sinMasked: "•••-•••-•••",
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
    include: { employee: { select: { id: true, firstName: true, lastName: true, province: true } } },
  });
  for (const ob of openingBalances) {
    let slip = empMap.get(ob.employeeId);
    if (!slip) {
      slip = {
        employeeId: ob.employeeId,
        employeeName: `${ob.employee.firstName} ${ob.employee.lastName}`,
        sinMasked: "•••-•••-•••",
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
