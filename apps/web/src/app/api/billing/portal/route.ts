/**
 * POST /api/billing/portal — open the Stripe Customer Portal.
 *
 * This is the in-app cancellation path ("cancel anytime"): the owner
 * lands in Stripe's hosted portal to cancel the subscription, update
 * the payment method, and download invoices. Cancellation flows back
 * through the existing customer.subscription.deleted webhook, which
 * records the canceled status and blocks further pay runs until the
 * company resubscribes — no new state handling needed here.
 *
 * Dashboard prerequisite (Muhammad, one-time): create a Pay-specific
 * portal configuration (Settings → Billing → Customer portal) with
 * cancellation, payment method updates, and invoice history enabled,
 * and put its bpc_ ID in STRIPE_PORTAL_CONFIGURATION_ID in Pay's
 * Vercel project (LedgerPro has its own configuration + env var;
 * unset = account default, as before). Do NOT enable plan
 * switching in the portal yet: a portal-side plan change would not
 * update the recorded Company.plan (the webhook syncs status, and
 * plan changes are recorded from checkout/upgrade metadata), so the
 * app and Stripe would disagree about the plan. Plan changes stay in
 * Settings → Billing until the webhook learns to derive the plan
 * from the subscription's prices.
 */

import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";
import { requireCompany, requireRole } from "@/lib/session";
import {
  portalConfigurationParams,
  STRIPE_PORTAL_CONFIGURATION_ENV,
} from "@/lib/billing";

export async function POST(request: Request) {
  const user = await requireCompany();
  requireRole(user, "OWNER"); // billing is owner-only
  const { companyId } = user;

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { stripeCustomerId: true },
  });
  if (!company?.stripeCustomerId) {
    return NextResponse.json(
      {
        error:
          "No Stripe billing account yet — subscribe to a plan first, then you can manage or cancel it here.",
      },
      { status: 400 },
    );
  }

  const origin =
    request.headers.get("origin") ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000";

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: company.stripeCustomerId,
      return_url: `${origin}/company?tab=billing`,
      // Pay-specific portal configuration (plan-switching OFF).
      // Throws on a malformed env value instead of silently opening
      // the account-default portal — see lib/billing.ts.
      ...portalConfigurationParams(
        process.env[STRIPE_PORTAL_CONFIGURATION_ENV],
      ),
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Stripe billing portal error:", error);
    return NextResponse.json(
      { error: "Failed to open the billing portal" },
      { status: 500 },
    );
  }
}
