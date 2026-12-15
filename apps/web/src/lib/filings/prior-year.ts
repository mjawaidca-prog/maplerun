/**
 * Prior-year opening balances + T4 Summary / PD7A year math (Dec 15, 2026).
 *
 * Pure functions: no prisma, no session. Opening balances are amounts paid
 * to an employee in a tax year before Nexvar Pay (migration / prior system /
 * retroactive characterization). T4 slips = finalized pay-run items +
 * opening balance for the same year. T4 Summary:
 *   line 80 — total deductions (employee + employer CPP/CPP2/EI + tax)
 *   line 82 — total remitted (recorded RemittancePayment rows for the year)
 *   line 84 — overpayment (line 82 - line 80 when positive); otherwise the
 *             difference is the balance due.
 */

export type OpeningBalanceInput = {
  employeeId: string;
  grossPay: number;
  cpp: number;
  cpp2: number;
  ei: number;
  incomeTax: number;
  pensionableEarnings: number;
  insurableEarnings: number;
  employerCpp: number;
  employerCpp2: number;
  employerEi: number;
  cppExempt: boolean;
  eiExempt: boolean;
};

export type SlipAmounts = {
  box14: number;
  box16: number;
  box16A: number;
  box18: number;
  box22: number;
  box24: number;
  box26: number;
  /** Box 28 exempt codes: "CPP" | "EI" | "CPP/EI" | "" */
  box28: string;
  employerCpp: number;
  employerCpp2: number;
  employerEi: number;
};

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function emptySlipAmounts(): SlipAmounts {
  return {
    box14: 0, box16: 0, box16A: 0, box18: 0, box22: 0, box24: 0, box26: 0,
    box28: "", employerCpp: 0, employerCpp2: 0, employerEi: 0,
  };
}

/** Box 28 from exempt flags. EI-exempt => Box 24 is 0; CPP-exempt => Box 26 is 0. */
export function box28For(cppExempt: boolean, eiExempt: boolean): string {
  if (cppExempt && eiExempt) return "CPP/EI";
  if (cppExempt) return "CPP";
  if (eiExempt) return "EI";
  return "";
}

/** Add one opening balance into a slip accumulator. */
export function addOpeningBalance(slip: SlipAmounts, ob: OpeningBalanceInput): SlipAmounts {
  slip.box14 += ob.grossPay;
  slip.box16 += ob.cpp;
  slip.box16A += ob.cpp2;
  slip.box18 += ob.ei;
  slip.box22 += ob.incomeTax;
  slip.box24 += ob.eiExempt ? 0 : ob.insurableEarnings;
  slip.box26 += ob.cppExempt ? 0 : ob.pensionableEarnings;
  slip.employerCpp += ob.employerCpp;
  slip.employerCpp2 += ob.employerCpp2;
  slip.employerEi += ob.employerEi;
  const code = box28For(ob.cppExempt, ob.eiExempt);
  if (code) slip.box28 = code;
  return slip;
}

export function finalizeSlip(slip: SlipAmounts): SlipAmounts {
  return {
    ...slip,
    box14: round2(slip.box14), box16: round2(slip.box16), box16A: round2(slip.box16A),
    box18: round2(slip.box18), box22: round2(slip.box22), box24: round2(slip.box24),
    box26: round2(slip.box26), employerCpp: round2(slip.employerCpp),
    employerCpp2: round2(slip.employerCpp2), employerEi: round2(slip.employerEi),
  };
}

export type T4SummaryLines = {
  totalSlips: number;
  /** Line 80: total deductions reported (employee + employer + tax). */
  line80: number;
  /** Line 82: total remitted (recorded payments for the year). */
  line82: number;
  /** Line 84: overpayment, when line 82 exceeds line 80. */
  line84Overpayment: number;
  /** Balance due, when line 80 exceeds line 82. */
  balanceDue: number;
};

export function t4SummaryLines(slips: SlipAmounts[], remittedTotal: number): T4SummaryLines {
  const line80 = round2(slips.reduce(
    (s, sl) => s + sl.box16 + sl.box16A + sl.box18 + sl.box22
      + sl.employerCpp + sl.employerCpp2 + sl.employerEi, 0));
  const line82 = round2(remittedTotal);
  const diff = round2(line82 - line80);
  return {
    totalSlips: slips.length,
    line80,
    line82,
    line84Overpayment: diff > 0 ? diff : 0,
    balanceDue: diff < 0 ? -diff : 0,
  };
}

/** PD7A year view: owing (line-80 basis) vs recorded payments. */
export function pd7aYearTotals(slips: SlipAmounts[], payments: { amount: number }[]) {
  const summary = t4SummaryLines(slips, payments.reduce((s, p) => s + p.amount, 0));
  return {
    totalOwing: summary.line80,
    totalPaid: summary.line82,
    overpayment: summary.line84Overpayment,
    balanceDue: summary.balanceDue,
  };
}

/** Validate an opening-balance form payload. Returns error or null. */
export function validateOpeningBalance(v: {
  year: number;
  amounts: Record<string, number>;
}): string | null {
  if (!Number.isInteger(v.year) || v.year < 2000 || v.year > 2100) return "Enter a valid tax year.";
  for (const [k, n] of Object.entries(v.amounts)) {
    if (!Number.isFinite(n) || n < 0) return `${k} must be zero or more.`;
  }
  return null;
}
