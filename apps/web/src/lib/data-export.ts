/**
 * CSV builders for the company data export (GET /api/company/export).
 *
 * Scope, deliberately: employee directory fields and pay history —
 * the data a departing customer needs to re-enter payroll elsewhere.
 * Sensitive identifiers are EXCLUDED, not masked: no SIN (encrypted
 * at rest, never selected), no bank details, no date of birth, no
 * portal/Clerk ids. The route's Prisma selects enforce the same
 * boundary; these builders only ever receive the safe shapes below.
 *
 * Pure and side-effect free so the escaping rules are unit-testable.
 */

export interface ExportEmployee {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  payType: string | null;
  payRate: number | null;
  startDate: Date | null;
  terminationDate: Date | null;
  jobTitle: string | null;
  department: string | null;
  provinceOfEmployment: string | null;
  active: boolean;
}

export interface ExportPayHistoryRow {
  payDate: string;
  periodStart: string | null;
  actualPayDate: string | null;
  status: string;
  employeeFirstName: string;
  employeeLastName: string;
  gross: number;
  cpp: number;
  cpp2: number;
  ei: number;
  federalTax: number;
  provincialTax: number;
  totalDeductions: number;
  netPay: number;
  employerCpp: number;
  employerCpp2: number;
  employerEi: number;
  employerTotal: number;
  hours: number;
  vacationPay: number;
  bonus: number;
}

/**
 * One CSV cell: RFC 4180 quoting, plus a spreadsheet formula-injection
 * guard — a cell starting with =, +, -, @ (or tab/CR) is prefixed
 * with an apostrophe so Excel/Sheets never execute exported text
 * (e.g. an employee name) as a formula.
 */
export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value == null) return "";
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRow(values: readonly (string | number | boolean | null | undefined)[]): string {
  return values.map(csvCell).join(",");
}

function isoDate(value: Date | null): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

function money(value: number): string {
  return value.toFixed(2);
}

export function employeesCsv(employees: readonly ExportEmployee[]): string {
  const header = [
    "employee_id", "first_name", "last_name", "email", "phone",
    "address_line_1", "address_line_2", "city", "province", "postal_code",
    "pay_type", "pay_rate", "start_date", "termination_date",
    "job_title", "department", "province_of_employment", "active",
  ];
  const rows = employees.map((e) =>
    csvRow([
      e.id, e.firstName, e.lastName, e.email, e.phone,
      e.addressLine1, e.addressLine2, e.city, e.province, e.postalCode,
      e.payType, e.payRate == null ? "" : money(e.payRate),
      isoDate(e.startDate), isoDate(e.terminationDate),
      e.jobTitle, e.department, e.provinceOfEmployment,
      e.active ? "yes" : "no",
    ]),
  );
  return [csvRow(header), ...rows].join("\r\n") + "\r\n";
}

export function payHistoryCsv(rows: readonly ExportPayHistoryRow[]): string {
  const header = [
    "pay_date", "period_start", "actual_pay_date", "run_status",
    "employee_first_name", "employee_last_name",
    "gross", "cpp", "cpp2", "ei", "federal_tax", "provincial_tax",
    "total_deductions", "net_pay",
    "employer_cpp", "employer_cpp2", "employer_ei", "employer_total",
    "hours", "vacation_pay", "bonus",
  ];
  const body = rows.map((r) =>
    csvRow([
      r.payDate, r.periodStart, r.actualPayDate, r.status,
      r.employeeFirstName, r.employeeLastName,
      money(r.gross), money(r.cpp), money(r.cpp2), money(r.ei),
      money(r.federalTax), money(r.provincialTax),
      money(r.totalDeductions), money(r.netPay),
      money(r.employerCpp), money(r.employerCpp2), money(r.employerEi),
      money(r.employerTotal), r.hours, money(r.vacationPay), money(r.bonus),
    ]),
  );
  return [csvRow(header), ...body].join("\r\n") + "\r\n";
}
