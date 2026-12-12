/**
 * POST /api/billing/upgrade — change the plan of an EXISTING subscription.
 * Body: { planId: string, partnerCode?: string }
 *
 * Thin wrapper over lib/plan-upgrade.ts (shared with checkout's
 * already-subscribed path): the company's one subscription is mutated
 * in place — items replaced with the new plan's catalog prices at the
 * existing interval, prorated, difference invoiced + paid immediately.
 * planId may be a standalone plan or "combo" / "combo_partner"
 * (partner requires a valid partnerCode); switching combo →
 * standalone clears the combo flags. Switching INTO combo is
 * server-gated in lib/plan-upgrade.ts: 403 combo_not_available
 * unless COMBO_ENABLED="true" or NEXT_PUBLIC_COMBO_ENABLED="true";
 * combo → standalone remains allowed flag-OFF.
 */

import { NextResponse } from "next/server";
import { performPlanUpgrade } from "@/lib/plan-upgrade";
import { requireCompany, requireRole } from "@/lib/session";

export async function POST(request: Request) {
  const user = await requireCompany();
  requireRole(user, "OWNER"); // billing is owner-only
  const { companyId } = user;

  let body: { planId: string; partnerCode?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const result = await performPlanUpgrade({
    companyId,
    planId: body.planId,
    partnerCode: body.partnerCode ?? null,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
  }
  return NextResponse.json(result);
}
