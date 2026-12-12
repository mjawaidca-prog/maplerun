import { describe, it, expect } from "vitest";
import {
  csvCell,
  employeesCsv,
  payHistoryCsv,
  type ExportEmployee,
} from "../src/lib/data-export";

const employee: ExportEmployee = {
  id: "emp_1",
  firstName: "Ada",
  lastName: 'O"Brien, Jr.',
  email: "ada@example.com",
  phone: null,
  addressLine1: "1 Main St",
  addressLine2: null,
  city: "Calgary",
  province: "AB",
  postalCode: "T2P 1J9",
  payType: "salary",
  payRate: 2500,
  startDate: new Date("2026-01-05T00:00:00Z"),
  terminationDate: null,
  jobTitle: "Bookkeeper",
  department: null,
  provinceOfEmployment: "AB",
  active: true,
};

describe("csvCell", () => {
  it("quotes commas/quotes/newlines and doubles inner quotes", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(null)).toBe("");
  });

  it("neutralizes spreadsheet formula injection", () => {
    expect(csvCell("=SUM(A1:A9)")).toBe("'=SUM(A1:A9)");
    expect(csvCell("+1234")).toBe("'+1234");
    expect(csvCell("@handle")).toBe("'@handle");
    expect(csvCell("-5")).toBe("'-5");
  });
});

describe("employeesCsv", () => {
  it("exports directory fields and never SIN/bank/DOB columns", () => {
    const csv = employeesCsv([employee]);
    const [header, row] = csv.trimEnd().split("\r\n");
    expect(header).toContain("first_name");
    expect(header.toLowerCase()).not.toMatch(/sin|bank|birth|clerk/);
    expect(row).toContain("Ada");
    expect(row).toContain('"O""Brien, Jr."');
    expect(row).toContain("2500.00");
    expect(row).toContain("2026-01-05");
    expect(row.endsWith(",yes")).toBe(true);
  });

  it("header-only file for a company with no employees", () => {
    const csv = employeesCsv([]);
    expect(csv.trimEnd().split("\r\n")).toHaveLength(1);
  });
});

describe("payHistoryCsv", () => {
  it("exports per-employee pay amounts with run dates/status", () => {
    const csv = payHistoryCsv([
      {
        payDate: "2026-01-15",
        periodStart: "2026-01-01",
        actualPayDate: "2026-01-16",
        status: "FINALIZED",
        employeeFirstName: "Ada",
        employeeLastName: "Lovelace",
        gross: 2500,
        cpp: 140.5,
        cpp2: 0,
        ei: 40.75,
        federalTax: 300,
        provincialTax: 120,
        totalDeductions: 601.25,
        netPay: 1898.75,
        employerCpp: 140.5,
        employerCpp2: 0,
        employerEi: 57.05,
        employerTotal: 197.55,
        hours: 80,
        vacationPay: 100,
        bonus: 0,
      },
    ]);
    const [header, row] = csv.trimEnd().split("\r\n");
    expect(header).toContain("gross");
    expect(header.toLowerCase()).not.toMatch(/sin|bank/);
    expect(row).toContain("2026-01-15");
    expect(row).toContain("2500.00");
    expect(row).toContain("1898.75");
  });
});
