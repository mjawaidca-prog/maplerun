import { describe, expect, it } from "vitest";
import {
  addOpeningBalance, box28For, emptySlipAmounts, finalizeSlip,
  pd7aYearTotals, t4SummaryLines, validateOpeningBalance,
} from "@/lib/filings/prior-year";

// Spartans Design Inc. 2025 (verified figures; fake SINs only — none here).
const khurram = {
  employeeId: "emp-k", grossPay: 40000, cpp: 2171.75, cpp2: 0, ei: 0,
  incomeTax: 4173.52, pensionableEarnings: 40000, insurableEarnings: 0,
  employerCpp: 2171.75, employerCpp2: 0, employerEi: 0,
  cppExempt: false, eiExempt: true,
};
const sobia = {
  employeeId: "emp-s", grossPay: 30000, cpp: 1576.75, cpp2: 0, ei: 0,
  incomeTax: 2057.39, pensionableEarnings: 30000, insurableEarnings: 0,
  employerCpp: 1576.75, employerCpp2: 0, employerEi: 0,
  cppExempt: false, eiExempt: true,
};

describe("prior-year opening balances -> T4", () => {
  it("builds Spartans 2025 slips with Box 24 = 0 and Box 28 EI", () => {
    const k = finalizeSlip(addOpeningBalance(emptySlipAmounts(), khurram));
    const s = finalizeSlip(addOpeningBalance(emptySlipAmounts(), sobia));
    expect(k).toMatchObject({ box14: 40000, box16: 2171.75, box18: 0, box22: 4173.52, box24: 0, box26: 40000, box28: "EI" });
    expect(s).toMatchObject({ box14: 30000, box16: 1576.75, box22: 2057.39, box24: 0, box26: 30000, box28: "EI" });
  });

  it("T4 summary lines 80/82/84 match Spartans overpayment", () => {
    const slips = [khurram, sobia].map((ob) => finalizeSlip(addOpeningBalance(emptySlipAmounts(), ob)));
    const summary = t4SummaryLines(slips, 22289.36);
    expect(summary.totalSlips).toBe(2);
    expect(summary.line80).toBe(13727.91);
    expect(summary.line82).toBe(22289.36);
    expect(summary.line84Overpayment).toBe(8561.45);
    expect(summary.balanceDue).toBe(0);
  });

  it("balance due when remitted is short; PD7A year totals agree", () => {
    const slips = [finalizeSlip(addOpeningBalance(emptySlipAmounts(), khurram))];
    const summary = t4SummaryLines(slips, 5000);
    expect(summary.line80).toBe(8517.02);
    expect(summary.balanceDue).toBe(3517.02);
    expect(pd7aYearTotals(slips, [{ amount: 3000 }, { amount: 2000 }]))
      .toEqual({ totalOwing: 8517.02, totalPaid: 5000, overpayment: 0, balanceDue: 3517.02 });
  });

  it("box28 codes and validation", () => {
    expect(box28For(true, true)).toBe("CPP/EI");
    expect(box28For(true, false)).toBe("CPP");
    expect(box28For(false, false)).toBe("");
    expect(validateOpeningBalance({ year: 2025, amounts: { grossPay: 1 } })).toBeNull();
    expect(validateOpeningBalance({ year: 99, amounts: {} })).toMatch(/year/);
    expect(validateOpeningBalance({ year: 2025, amounts: { cpp: -1 } })).toMatch(/zero or more/);
  });
});
