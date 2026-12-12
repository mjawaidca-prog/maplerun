/**
 * New employee page — server component wrapper.
 *
 * Free partner Accountant comp cap: when a comped company is already
 * at its active-employee cap, show the reason (and the way out)
 * instead of a form whose submit would be refused server-side —
 * production server-action error messages are redacted, so the
 * explanation has to live on the page. createEmployee re-checks the
 * same rule (lib/plan-access.ts) as the enforcement backstop.
 */

import Link from "next/link";
import { requireCompany } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { EmployeeForm } from "@/components/employee-form";
import { compEmployeeCapBlock, isCompedAccountant } from "@/lib/plan-access";

export default async function NewEmployeePage() {
  const { companyId } = await requireCompany();

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      plan: true,
      trialEndsAt: true,
      maxFreePayRuns: true,
      subscriptionStatus: true,
    },
  });

  if (company && isCompedAccountant(company)) {
    const activeCount = await prisma.employee.count({
      where: { companyId, active: true },
    });
    const block = compEmployeeCapBlock(company, activeCount);
    if (block) {
      return (
        <div className="space-y-6 max-w-2xl">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Add employee</h1>
          </div>
          <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive">
            {block}
          </div>
          <Link
            href="/company?tab=billing"
            className="inline-flex items-center justify-center rounded-lg bg-[#B3261E] px-4 py-2.5 text-sm font-semibold text-white no-underline hover:bg-[#8F1D17]"
          >
            Go to Settings → Billing
          </Link>
        </div>
      );
    }
  }

  const payGroups = await prisma.payGroup.findMany({
    where: { companyId },
    orderBy: { name: "asc" },
  });

  return <EmployeeForm payGroups={payGroups} />;
}
