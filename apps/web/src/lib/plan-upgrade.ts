/**
 * In-place plan change core, shared by POST /api/billing/upgrade and
 * by POST /api/billing/checkout when the company already has a live
 * subscription (checkout must never create a second subscription —
 * it routes through here instead).
 *
 * The company's one Stripe subscription is mutated in place: every
 * current item is replaced with the new plan's catalog prices
 * (lib/stripe-catalog.ts) at the subscription's EXISTING interval,
 * with create_prorations, and the difference is invoiced + paid
 * immediately (a net credit stays on the customer balance).
 *
 * Combo (lib/combo.ts) rides the same path: planId "combo" /
 * "combo_partner" swaps in the combo catalog prices (lookup keys
 * nexvarpay_combo[_partner]_base|employees_month|year) with the
 * per-employee quantity floored at 2, records plan="growth" + combo
 * flags, stamps app="nexvar-combo" metadata, and provisions LedgerPro
 * (failure-isolated). Switching combo → standalone clears the flags;
 * LedgerPro drops via its own webhook. combo_partner requires a valid
 * partner code (NEXVAR_COMBO_PARTNER_CODES) — checked here so both
 * entry points enforce it identically.
 *
 * Server-side combo gate: switching INTO combo is rejected 403
 * combo_not_available unless COMBO_ENABLED="true" or
 * NEXT_PUBLIC_COMBO_ENABLED="true" (lib/combo.ts comboPurchaseGate),
 * checked here so /api/billing/upgrade and checkout's
 * already-subscribed path enforce it identically. Switching combo →
 * standalone is a standalone planId and stays allowed flag-OFF;
 * existing combo subscribers' webhook/true-up/cancel paths never
 * pass through here and are not gated.
 */

import { stripe, getPlan } from "./stripe";
import {
  buildSubscriptionItemReplacement,
  planPeriodTotal,
  stripeId,
  stripeTaxEnabled,
  subscriptionInterval,
  upgradeCompanyUpdate,
  STRIPE_TAX_ENV,
} from "./billing";
import {
  COMBO_APP_METADATA,
  comboEmployeeQuantity,
  comboPurchaseGate,
  effectivePlanId,
  getComboPlan,
  isComboPlanId,
} from "./combo";
import { ensurePlanPrices } from "./stripe-catalog";
import {
  COMBO_PARTNER_CODES_ENV,
  isComboPartnerCode,
} from "./plan-access";
import { provisionComboForCompany } from "./combo-provisioning";
import { prisma } from "./prisma";

/** Recorded subscription statuses an in-place upgrade may start from. */
export const UPGRADABLE_STATUSES: readonly string[] = [
  "active",
  "trialing",
  "past_due",
];

export type PlanUpgradeResult =
  | {
      ok: true;
      plan: string;
      amountChargedCents: number;
      currency: "cad";
      interval: "month" | "year";
      nextRenewalAmountCents: number;
      comboProvisioning?: "ok" | "already" | "failed";
    }
  | { ok: false; status: number; error: string };

export async function performPlanUpgrade(input: {
  companyId: string;
  planId: string;
  partnerCode?: string | null;
}): Promise<PlanUpgradeResult> {
  const { companyId, planId } = input;
  const comboPlan = getComboPlan(planId);
  const plan = comboPlan ?? getPlan(planId);
  if (!plan) {
    return { ok: false, status: 400, error: `Unknown plan: ${planId}` };
  }
  // Server-side combo gate: flag-OFF, no switch into combo (the UI
  // hiding the card is not a gate). Standalone targets — including
  // combo → standalone — always pass.
  const gate = comboPurchaseGate(planId, process.env);
  if (!gate.allowed) {
    return { ok: false, status: gate.status, error: gate.error };
  }
  if (
    planId === "combo_partner" &&
    !isComboPartnerCode(
      input.partnerCode,
      process.env[COMBO_PARTNER_CODES_ENV],
    )
  ) {
    return {
      ok: false,
      status: 403,
      error: "A valid partner firm code is required for partner combo pricing.",
    };
  }

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      plan: true,
      combo: true,
      comboPartner: true,
      stripeCustomerId: true,
      stripeSubscriptionId: true,
      subscriptionStatus: true,
    },
  });

  // In-place upgrade needs a live subscription to mutate. Companies
  // without one (never subscribed, or lapsed/canceled) subscribe
  // through the normal checkout flow instead.
  if (
    !company?.stripeSubscriptionId ||
    !company.subscriptionStatus ||
    !UPGRADABLE_STATUSES.includes(company.subscriptionStatus)
  ) {
    return {
      ok: false,
      status: 400,
      error: "No active subscription to upgrade — subscribe through checkout first.",
    };
  }
  // Effective plan, not the raw column: a combo company's plan reads
  // "growth", so combo→standalone Growth is a real switch (clears the
  // flags) while combo→combo is the no-op.
  if (effectivePlanId(company) === planId) {
    return {
      ok: false,
      status: 400,
      error: `Already on the ${plan.name} plan.`,
    };
  }
  const subscriptionId = company.stripeSubscriptionId;

  // Server-side source of truth for the per-employee quantity — the
  // same `active: true` count the checkout route uses. Combo floors
  // the quantity at the 2 included employees.
  const employeeCount = await prisma.employee.count({
    where: { companyId, active: true },
  });
  const employeeQuantity = comboPlan
    ? comboEmployeeQuantity(employeeCount)
    : employeeCount;

  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    // The subscription itself is the source of truth for the customer
    // (the recorded stripeCustomerId can lag behind reality).
    const customerId =
      stripeId(subscription.customer) ?? company.stripeCustomerId;
    if (!customerId) {
      return {
        ok: false,
        status: 400,
        error: "Subscription has no Stripe customer to bill.",
      };
    }

    // Keep the subscription's current interval; the new plan's prices
    // follow the same annual = 10× monthly rule as checkout.
    const interval = subscriptionInterval(subscription);
    const { basePriceId, employeePriceId } = await ensurePlanPrices(
      plan,
      interval,
      employeeQuantity,
    );

    const updatedSubscription = await stripe.subscriptions.update(
      subscriptionId,
      {
        items: buildSubscriptionItemReplacement({
          currentItems: subscription.items.data,
          basePriceId,
          employeePriceId,
          employeeCount: employeeQuantity,
        }),
        // GST/HST via Stripe Tax when enabled (lib/billing.ts): the
        // subscription — and therefore the proration invoice below and
        // every renewal — calculates tax on top of the before-tax
        // prices. Inert while STRIPE_TAX_ENABLED is unset.
        ...(stripeTaxEnabled(process.env[STRIPE_TAX_ENV])
          ? { automatic_tax: { enabled: true } }
          : {}),
        proration_behavior: "create_prorations",
        // A payment problem must surface as an incomplete update rather
        // than silently half-applying the plan change.
        payment_behavior: "pending_if_incomplete",
        metadata: comboPlan
          ? {
              app: COMBO_APP_METADATA,
              companyId,
              planId,
              annual: interval === "year" ? "true" : "false",
              employeeCount: String(employeeCount),
            }
          : {
              // Explicitly overwrite a previous combo discriminator:
              // Stripe metadata updates merge by key, so leaving app
              // unset would keep app="nexvar-combo" on a standalone
              // subscription and LedgerPro would never drop.
              app: "nexvar-pay",
              companyId,
              planId,
              annual: interval === "year" ? "true" : "false",
            },
      },
    );

    // Collect the difference NOW: invoice the pending proration items
    // against the subscription, finalize, and pay with the card on
    // file. auto_advance stays off so nothing here double-charges —
    // this invoice is the one explicit collection step.
    const draft = await stripe.invoices.create({
      customer: customerId,
      subscription: subscriptionId,
      auto_advance: false,
      metadata: { companyId, planId, reason: "plan-upgrade" },
    });
    const finalized = await stripe.invoices.finalizeInvoice(draft.id!);

    let amountChargedCents = 0;
    if (finalized.amount_due > 0) {
      const paid = await stripe.invoices.pay(finalized.id!);
      if (paid.status !== "paid") {
        // NOTE: the subscription in Stripe has already been updated —
        // its customer.subscription.updated webhook will record the new
        // status, but the recorded PLAN is deliberately not updated
        // here; reconciling Stripe's plan against the unpaid proration
        // invoice (retry the charge, or revert the items) is an ops
        // follow-up if this error is ever seen in production.
        return {
          ok: false,
          status: 402,
          error:
            "Your card could not be charged for the plan difference. The upgrade was not completed — please update your payment method and try again.",
        };
      }
      amountChargedCents = paid.amount_paid;
    }
    // amount_due <= 0: net credit (e.g. a downgrade). Nothing to
    // collect — finalizing the invoice applies the credit to the
    // customer's balance, where it offsets future invoices.

    const update = upgradeCompanyUpdate({
      planId,
      subscriptionId,
      subscriptionStatus: updatedSubscription.status,
    });
    if (!update) {
      console.warn(
        `Upgrade for company ${companyId} named unknown plan "${planId}"; not recording.`,
      );
      return { ok: false, status: 500, error: "Upgrade could not be recorded." };
    }
    await prisma.company.update({
      where: { id: companyId },
      data: update,
    });

    // Switching INTO combo provisions LedgerPro now (the checkout
    // webhook path does the same). Failure-isolated: the paid switch
    // stands, provisioning is logged + retryable, and the result is
    // surfaced to the caller.
    let comboProvisioning: "ok" | "already" | "failed" | undefined;
    if (isComboPlanId(planId)) {
      const provisioned = await provisionComboForCompany({
        companyId,
        planId,
        stripeSubscriptionId: subscriptionId,
        stripeCustomerId: customerId,
        status: updatedSubscription.status,
      });
      comboProvisioning = provisioned.ok
        ? provisioned.alreadyProvisioned
          ? "already"
          : "ok"
        : "failed";
    }

    console.log(
      `🔀 Subscription upgraded in place: company=${companyId} plan=${planId} sub=${subscriptionId} charged=${amountChargedCents}`,
    );

    return {
      ok: true,
      plan: planId,
      amountChargedCents,
      currency: "cad",
      interval,
      nextRenewalAmountCents: planPeriodTotal(plan, employeeQuantity, interval),
      ...(comboProvisioning ? { comboProvisioning } : {}),
    };
  } catch (error) {
    // A Stripe card error during the immediate collection lands here
    // (invoices.pay throws on a hard decline) — same contract as the
    // non-"paid" branch above: no DB plan change, specific error.
    if (
      error instanceof stripe.errors.StripeCardError ||
      (typeof error === "object" &&
        error !== null &&
        (error as { type?: string }).type === "StripeCardError")
    ) {
      console.error("Upgrade charge declined:", error);
      return {
        ok: false,
        status: 402,
        error:
          "Your card was declined for the plan difference. The upgrade was not completed — please update your payment method and try again.",
      };
    }
    console.error("Stripe upgrade error:", error);
    return { ok: false, status: 500, error: "Failed to upgrade plan" };
  }
}
