/**
 * POST /api/company/plan — direct (no-payment) plan changes.
 *
 * Body: { companyId: string, plan: string, compCode?: string }
 *
 * This route can only ever LOWER a company's plan (or no-op). Raising
 * a tier requires payment through Stripe (checkout / in-place upgrade,
 * recorded by the billing webhook) or a comp code Muhammad issued
 * (lib/plan-access.ts). Before the Dec 12, 2026 blocker fix this route
 * applied any plan an owner asked for, including a free upgrade to
 * Accountant — that hole is closed server-side here, not just in UI.
 */

import { NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  COMP_CODES_ENV,
  COMP_GRANT,
  evaluateDirectPlanChange,
  isCompCode,
  planTier,
} from "@/lib/plan-access";

export async function POST(request: Request) {
  const userId = await getAuthUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { companyId?: string; plan?: string; compCode?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const { companyId, plan, compCode } = body;
  if (!companyId || !plan) {
    return NextResponse.json(
      { error: "companyId and plan required" },
      { status: 400 },
    );
  }
  if (planTier(plan) < 0) {
    return NextResponse.json({ error: "Invalid plan" }, { status: 400 });
  }

  // Verify user is OWNER of this company
  const membership = await prisma.membership.findFirst({
    where: { userId: userId, companyId, role: "OWNER" },
  });
  if (!membership) {
    return NextResponse.json(
      { error: "Only the company owner can change the plan" },
      { status: 403 },
    );
  }

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { plan: true, subscriptionStatus: true },
  });
  if (!company) {
    return NextResponse.json({ error: "Company not found" }, { status: 404 });
  }

  // Comp redemption: a code Muhammad issued grants the free Accountant
  // plan (the partner-firm comp). The code itself is never logged.
  if (compCode) {
    if (plan !== COMP_GRANT.plan || !isCompCode(compCode, process.env[COMP_CODES_ENV])) {
      console.warn(`Comp code redemption refused for company ${companyId}`);
      return NextResponse.json(
        { error: "That comp code was not recognized." },
        { status: 403 },
      );
    }
    await prisma.company.update({
      where: { id: companyId },
      data: { ...COMP_GRANT },
    });
    console.log(`🎁 Comp Accountant plan granted to company ${companyId}`);
    return NextResponse.json({ success: true, plan: COMP_GRANT.plan, comp: true });
  }

  const decision = evaluateDirectPlanChange({
    currentPlan: company.plan,
    requestedPlan: plan,
    subscriptionStatus: company.subscriptionStatus,
  });
  if (!decision.allowed) {
    const status = decision.kind === "upgrade_requires_payment" ? 402 : 409;
    return NextResponse.json(
      { error: decision.message, code: decision.kind },
      { status },
    );
  }
  if (decision.kind === "noop") {
    return NextResponse.json({ success: true, plan });
  }

  await prisma.company.update({
    where: { id: companyId },
    data: { plan },
  });

  return NextResponse.json({ success: true, plan });
}
