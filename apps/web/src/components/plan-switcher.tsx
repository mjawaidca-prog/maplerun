"use client";

import Link from "next/link";
import { PLAN_META, type Plan } from "@/lib/plan";

/**
 * Current-plan display for the Company profile tab.
 *
 * Deliberately NOT a switcher any more (Dec 12, 2026 blocker fix):
 * plan changes go through Settings → Billing, where upgrades are paid
 * via Stripe and downgrades/cancellation update the subscription.
 * The server enforces the same rule in /api/company/plan, so this is
 * presentation honesty, not the security boundary.
 */
export function PlanSwitcher({
  currentPlan,
}: {
  currentPlan: Plan;
  companyId?: string;
}) {
  const meta = PLAN_META[currentPlan];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <span className="w-3 h-3 rounded-full" style={{ background: meta.dot }} />
        <span className="text-lg font-bold capitalize">{currentPlan}</span>
        <span className="text-sm text-[#78716C]">{meta.price}/mo base + per-employee, before tax</span>
      </div>
      <p className="text-[12px] text-[#78716C]">
        To upgrade, downgrade, or cancel, use{" "}
        <Link href="/company?tab=billing" className="font-semibold text-[#B3261E] underline">
          Settings → Billing
        </Link>
        .
      </p>
    </div>
  );
}
