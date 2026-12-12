/**
 * GET /api/company/export?type=employees|pay-history — CSV download
 * of the company's own data ("export your data anytime").
 *
 * Owner-only: pay history is sensitive even without identifiers.
 * SINs, bank details, and dates of birth are never selected, so they
 * cannot appear in the file (lib/data-export.ts). Available on every
 * plan and after cancellation — data portability is not a paid
 * feature, and a cancelled customer is exactly who needs it.
 */

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompany, requireRole } from "@/lib/session";
import { employeesCsv, payHistoryCsv } from "@/lib/data-export";

/** Safety cap so one request cannot stream an unbounded history. */
const MAX_ROWS = 50_000;

function csvResponse(filename: string, body: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: Request) {
  const user = await requireCompany();
  requireRole(user, "OWNER");
  const { companyId } = user;

  const type = new URL(request.url).searchParams.get("type");
  const stamp = new Date().toISOString().slice(0, 10);

  if (type === "employees") {
    const employees = await prisma.employee.findMany({
      where: { companyId },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      take: MAX_ROWS,
      // Explicit safe-field select: sinEncrypted / bankEncrypted /
      // dateOfBirth / clerkUserId are never read for export.
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        province: true,
        postalCode: true,
        payType: true,
        payRate: true,
        startDate: true,
        terminationDate: true,
        jobTitle: true,
        department: true,
        provinceOfEmployment: true,
        active: true,
      },
    });
    return csvResponse(
      `nexvar-pay-employees-${stamp}.csv`,
      employeesCsv(employees),
    );
  }

  if (type === "pay-history") {
    const items = await prisma.payRunItem.findMany({
      where: { payRun: { companyId } },
      orderBy: [{ payRun: { payDate: "asc" } }, { employee: { lastName: "asc" } }],
      take: MAX_ROWS,
      select: {
        gross: true,
        cpp: true,
        cpp2: true,
        ei: true,
        federalTax: true,
        provincialTax: true,
        totalDeductions: true,
        netPay: true,
        employerCpp: true,
        employerCpp2: true,
        employerEi: true,
        employerTotal: true,
        hours: true,
        vacationPay: true,
        bonus: true,
        payRun: {
          select: {
            payDate: true,
            periodStart: true,
            actualPayDate: true,
            status: true,
          },
        },
        employee: { select: { firstName: true, lastName: true } },
      },
    });
    const rows = items.map((item) => ({
      payDate: item.payRun.payDate,
      periodStart: item.payRun.periodStart,
      actualPayDate: item.payRun.actualPayDate,
      status: item.payRun.status,
      employeeFirstName: item.employee.firstName,
      employeeLastName: item.employee.lastName,
      gross: item.gross,
      cpp: item.cpp,
      cpp2: item.cpp2,
      ei: item.ei,
      federalTax: item.federalTax,
      provincialTax: item.provincialTax,
      totalDeductions: item.totalDeductions,
      netPay: item.netPay,
      employerCpp: item.employerCpp,
      employerCpp2: item.employerCpp2,
      employerEi: item.employerEi,
      employerTotal: item.employerTotal,
      hours: item.hours,
      vacationPay: item.vacationPay,
      bonus: item.bonus,
    }));
    return csvResponse(
      `nexvar-pay-pay-history-${stamp}.csv`,
      payHistoryCsv(rows),
    );
  }

  return NextResponse.json(
    { error: "type must be employees or pay-history" },
    { status: 400 },
  );
}
