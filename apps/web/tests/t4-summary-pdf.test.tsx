import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { T4SummaryPdf, buildT4SummaryPdfData } from "@/lib/pdf/t4-summary";
import { computeT4Slip, computeT4Summary } from "@/lib/filings/t4-boxes";
import { emptySlipAmounts, t4SummaryLines } from "@/lib/filings/prior-year";
import { formatT4Deadline } from "@/lib/filings/t4-deadline";

/**
 * Fictional company/employees only. The PDF data must agree with the
 * on-screen totals card (report.totals + report.summary) and with the
 * T4 XML summary (computeT4Summary over the same slips), line 80 must
 * be 16+16A+27+27A+18+19+22, only one of 84/86 is filled, no SIN is
 * carried into the report, and the deadline is year-correct.
 */
const fictionalSlips = [
  { box14: 40000, box16: 2171.75, box16A: 0, box18: 0, box22: 4206.3, employerCpp: 2171.75, employerCpp2: 0, employerEi: 0 },
  { box14: 30000, box16: 1576.75, box16A: 12.5, box18: 100.25, box22: 2057.4, employerCpp: 1576.75, employerCpp2: 12.5, employerEi: 140.35 },
];

function fictionalReport(remitted: number) {
  const totals = {
    box14: 70000, box16: 3748.5, box16A: 12.5, box18: 100.25, box22: 6263.7,
  };
  const summary = t4SummaryLines(
    fictionalSlips.map((s) => ({ ...emptySlipAmounts(), ...s, box24: 0, box26: 0 })),
    remitted,
  );
  return {
    year: 2025, companyName: "Fictional Widgets Inc.", businessNumber: "123456789RP0001",
    totals, summary, slips: fictionalSlips,
  };
}

describe("standard T4 Summary PDF", () => {
  it("totals agree with card + XML summary; line 80 arithmetic; overpayment branch", async () => {
    const report = fictionalReport(22289.36);
    const data = buildT4SummaryPdfData(report, "Fictional Contact");
    const xml = computeT4Summary(fictionalSlips.map((s, i) => computeT4Slip({
      surname: `Fictional${i}`, givenName: "Ava", sin: null, provinceOfEmployment: "AB",
      employmentIncome: s.box14, cpp: s.box16, cpp2: s.box16A, ei: s.box18,
      incomeTaxDeducted: s.box22, employerCpp: s.employerCpp,
      employerCpp2: s.employerCpp2, employerEi: s.employerEi,
    })));
    expect(data.totalSlips).toBe(xml.slipCount);
    expect(data.box14).toBe(report.totals.box14);
    expect(data.box14).toBe(xml.totalEmploymentIncome);
    expect(data.box16).toBe(xml.totalEmployeeCpp);
    expect(data.box16A).toBe(xml.totalEmployeeCpp2);
    expect(data.box18).toBe(xml.totalEmployeeEi);
    expect(data.box22).toBe(xml.totalIncomeTaxDeducted);
    expect(data.box27).toBe(xml.totalEmployerCpp);
    expect(data.box27A).toBe(xml.totalEmployerCpp2);
    expect(data.box19).toBe(xml.totalEmployerEi);
    expect(data.box20).toBeUndefined();
    expect(data.box52).toBeUndefined();
    const line80 = Math.round((data.box16 + data.box16A + data.box27 + data.box27A
      + data.box18 + data.box19 + data.box22) * 100) / 100;
    expect(data.line80).toBe(line80);
    expect(data.line82).toBe(22289.36);
    expect(data.line84).toBe(Math.round((data.line82 - data.line80) * 100) / 100);
    expect(data.line84).toBeGreaterThan(0);
    expect(data.line86).toBe(0);
    expect(data.employerAccount).toBe("123456789RP0001");
    expect(data.employerAccount).toHaveLength(15);
    // No SIN anywhere in the data handed to the PDF (74/75 blank).
    expect(JSON.stringify(data)).not.toMatch(/\b\d{3}[ -]?\d{3}[ -]?\d{3}\b(?!RP)/);
    expect(JSON.stringify(data).toLowerCase()).not.toContain("sin");
    const buf = await renderToBuffer(
      <T4SummaryPdf data={{ ...data, employerAddress: ["1 Example Street", "Calgary AB T0T 0T0"], contactPhone: "4035550100" }} />,
    );
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    expect(buf.length).toBeGreaterThan(5000);
  }, 20000);

  it("balance-due branch fills 86 only", async () => {
    const data = buildT4SummaryPdfData(fictionalReport(200), "Fictional Contact");
    expect(data.line86).toBe(Math.round((data.line80 - 200) * 100) / 100);
    expect(data.line86).toBeGreaterThan(0);
    expect(data.line84).toBe(0);
    const buf = await renderToBuffer(<T4SummaryPdf data={data} />);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  }, 20000);

  it("deadline is year-correct: 2025 return due Mar 2, 2026, not Feb 28", () => {
    expect(formatT4Deadline(2025)).toBe("Mar 2, 2026");
    expect(buildT4SummaryPdfData(fictionalReport(0)).deadline).toBe("Mar 2, 2026");
  });
});
