/**
 * POST /api/billing/checkout — create a Stripe Checkout session.
 * Body: { planId: string, annual?: boolean, partnerCode?: string }
 *
 * Monthly billing or annual (2 months free = 10x monthly price billed yearly).
 *
 * The charge is the plan's base price PLUS its per-employee price × the
 * company's actual ACTIVE employee count, counted here in the database.
 * An `employeeCount` in the request body is accepted for backward
 * compatibility with older clients but is NEVER trusted or used — the
 * server-side count is the only one that reaches Stripe.
 *
 * Combo: planId "combo" ($45/mo) / "combo_partner" ($35/mo, requires a
 * valid partnerCode against NEXVAR_COMBO_PARTNER_CODES, else 403).
 * Server-gated: combo planIds are rejected 403 combo_not_available
 * unless COMBO_ENABLED="true" or NEXT_PUBLIC_COMBO_ENABLED="true"
 * (lib/combo.ts comboPurchaseGate) — hiding the UI cards is not the
 * gate. Standalone plans are never gated.
 * Per-employee quantity is floored at the 2 included employees
 * (lib/combo.ts). Session + subscription metadata carry
 * app="nexvar-combo" so both apps' webhooks can discriminate on the
 * shared Stripe account; the webhook provisions LedgerPro on completion.
 *
 * A company with a LIVE subscription never gets a second one: the
 * request routes through the in-place upgrade path
 * (lib/plan-upgrade.ts) and returns its result instead of a checkout
 * URL. (The billing UI already chooses upgrade for such companies;
 * this is the server-side guarantee behind it.)
 */

import { NextResponse } from "next/server";
import { stripe, getPlan } from "@/lib/stripe";
import {
  buildCheckoutLineItems,
  checkoutTaxParams,
  stripeTaxEnabled,
  STRIPE_TAX_ENV,
} from "@/lib/billing";
import {
  buildComboCheckoutLineItems,
  comboCheckoutMetadata,
  comboPurchaseGate,
  isComboPlanId,
} from "@/lib/combo";
import {
  COMBO_PARTNER_CODES_ENV,
  isComboPartnerCode,
} from "@/lib/plan-access";
import { performPlanUpgrade, UPGRADABLE_STATUSES } from "@/lib/plan-upgrade";
import { prisma } from "@/lib/prisma";
import { requireCompany, requireRole } from "@/lib/session";

export async function POST(request: Request) {
  const user = await requireCompany();
  requireRole(user, "OWNER"); // billing is owner-only
  const { companyId } = user;

  let body: { planId: string; annual?: boolean; partnerCode?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { planId, annual, partnerCode } = body;
  const combo = isComboPlanId(planId);
  const plan = combo ? null : getPlan(planId);
  if (!combo && !plan) {
    return NextResponse.json(
      { error: `Unknown plan: ${planId}` },
      { status: 400 },
    );
  }
  // Server-side combo gate (before partner-code validation and before
  // the existing-subscription upgrade path): flag-OFF, a direct POST
  // cannot buy combo while provisioning is unconfigured.
  const gate = comboPurchaseGate(planId, process.env);
  if (!gate.allowed) {
    return NextResponse.json(
      { error: gate.error },
      { status: gate.status },
    );
  }
  if (
    planId === "combo_partner" &&
    !isComboPartnerCode(partnerCode, process.env[COMBO_PARTNER_CODES_ENV])
  ) {
    return NextResponse.json(
      {
        error:
          "A valid partner firm code is required for partner combo pricing.",
      },
      { status: 403 },
    );
  }

  // Existing live subscription → in-place switch, never a second sub.
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { stripeSubscriptionId: true, subscriptionStatus: true },
  });
  if (
    company?.stripeSubscriptionId &&
    company.subscriptionStatus &&
    UPGRADABLE_STATUSES.includes(company.subscriptionStatus)
  ) {
    const result = await performPlanUpgrade({
      companyId,
      planId,
      partnerCode: partnerCode ?? null,
    });
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }
    return NextResponse.json({ ...result, upgraded: true });
  }

  // Server-side source of truth for the per-employee line item — the
  // same `active: true` count the dashboard uses.
  const employeeCount = await prisma.employee.count({
    where: { companyId, active: true },
  });

  const origin = request.headers.get("origin") ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  // GST/HST via Stripe Tax — inert until Muhammad enables Stripe Tax
  // in the Dashboard AND sets STRIPE_TAX_ENABLED=true (lib/billing.ts).
  // billing_address_collection "required" already collects the address
  // Stripe Tax needs to determine the customer's province.
  const taxEnabled = stripeTaxEnabled(process.env[STRIPE_TAX_ENV]);

  const metadata = isComboPlanId(planId)
    ? comboCheckoutMetadata({
        planId,
        companyId,
        annual: !!annual,
        employeeCount,
        ownerEmail: user.email,
      })
    : {
        companyId,
        planId,
        annual: annual ? "true" : "false",
        employeeCount: employeeCount.toString(),
      };

  try {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      billing_address_collection: "required",
      ...checkoutTaxParams(taxEnabled),
      line_items: isComboPlanId(planId)
        ? buildComboCheckoutLineItems(planId, employeeCount, !!annual, {
            taxEnabled,
          })
        : buildCheckoutLineItems(plan!, employeeCount, !!annual, {
            taxEnabled,
          }),
      metadata,
      subscription_data: {
        metadata: isComboPlanId(planId)
          ? metadata
          : {
              companyId,
              planId,
              annual: annual ? "true" : "false",
            },
      },
      success_url: `${origin}/app?checkout=success&plan=${planId}`,
      cancel_url: `${origin}/app?checkout=cancelled`,
      allow_promotion_codes: true,
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Stripe checkout error:", error);
    return NextResponse.json(
      { error: "Failed to create checkout session" },
      { status: 500 },
    );
  }
}
