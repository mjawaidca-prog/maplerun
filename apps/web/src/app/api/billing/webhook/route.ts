/**
 * POST /api/billing/webhook — Stripe webhook receiver.
 *
 * Handles:
 *  - checkout.session.completed → record the purchase on the Company
 *    (plan, Stripe customer + subscription ids, subscription status)
 *    and clear the free trial — a paying company must stop looking
 *    "on trial" to the banner and the pay-run gate (lib/trial).
 *  - customer.subscription.updated → record the subscription's new
 *    status (and ids) so plan changes / dunning states stay current.
 *  - combo checkout (metadata app="nexvar-combo") → plan="growth" +
 *    combo flags, then provision LedgerPro (failure-isolated);
 *    subscription.deleted clears the combo flags.
 *  - customer.subscription.deleted → record status "canceled"; the
 *    pay-run gate treats a recorded canceled/unpaid subscription as
 *    blocked, so a cancelled company does not keep paid access.
 *
 * Shared Stripe account: LedgerPro standalone events land here too,
 * and the unstamped ones carry a companyId from the LedgerPro
 * database. Every handler verifies the company exists in the Pay
 * database before updating (lib/billing resolveWebhookCompany); an
 * unknown company is logged and ignored with a 200 — never a P2025
 * 500 that Stripe would retry for days. Legacy unstamped Pay
 * subscriptions resolve as before (their company exists here).
 *
 * Setup: `stripe listen --forward-to localhost:3000/api/billing/webhook`
 * Then copy the signing secret to STRIPE_WEBHOOK_SECRET in .env.
 */

import { NextResponse } from "next/server";
import { stripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";
import {
  checkoutCompletionCompanyUpdate,
  resolveWebhookCompany,
  stripeId,
  subscriptionDeletedCompanyUpdate,
  subscriptionUpdatedCompanyUpdate,
} from "@/lib/billing";
import { COMBO_APP_METADATA, isComboPlanId } from "@/lib/combo";
import { provisionComboForCompany } from "@/lib/combo-provisioning";
import type Stripe from "stripe";

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "";

export async function POST(request: Request) {
  const body = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, WEBHOOK_SECRET);
  } catch {
    return new NextResponse("Invalid signature", { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        await handleCheckoutCompleted(session);
        break;
      }
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionUpdated(subscription);
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        await handleSubscriptionDeleted(subscription);
        break;
      }
      default:
        // Unhandled event — no-op
        break;
    }
  } catch (error) {
    console.error("Webhook handler error:", error);
    return new NextResponse("Handler error", { status: 500 });
  }

  return new NextResponse(null, { status: 200 });
}

async function handleCheckoutCompleted(session: Stripe.Checkout.Session) {
  // companyId + planId come from the metadata /api/billing/checkout set
  // server-side when it created the session — never from client input.
  const { companyId, planId } = session.metadata ?? {};
  // Shared Stripe account: LedgerPro's own checkouts also land here.
  // A session stamped with another app's discriminator is not ours to
  // record (its companyId belongs to the other database). Combo
  // sessions carry app="nexvar-combo"; legacy Pay sessions carry no
  // app at all and keep the original behaviour.
  const app = session.metadata?.app;
  if (app && app !== COMBO_APP_METADATA) {
    console.log(`Webhook ignoring checkout for app=${app} session=${session.id}`);
    return;
  }
  // An unstamped session may be a LedgerPro standalone checkout whose
  // companyId names a row in the other database. Verify the company
  // exists HERE before recording anything; unknown => log + ignore
  // (200), never a P2025 500 / Stripe retry loop. Legacy Pay sessions
  // name a real Pay company and pass unchanged.
  const resolution = await resolveWebhookCompany({
    metadataCompanyId: companyId,
    findCompanyById: (id) =>
      prisma.company.findUnique({ where: { id }, select: { id: true } }),
  });
  if (resolution.action === "ignore") {
    console.log(
      `Webhook ignoring checkout session=${session.id} reason=${resolution.reason} company=${resolution.companyId ?? "(none)"} (not a Nexvar Pay company)`,
    );
    return;
  }
  const knownCompanyId = resolution.companyId;

  const subscriptionId = stripeId(session.subscription);
  const customerId = stripeId(session.customer);

  // The session doesn't carry the subscription's status; fetch it so
  // the recorded status is Stripe's truth. A completed checkout implies
  // a live subscription, so if the fetch fails we record "active"
  // rather than dropping the whole provisioning on the floor.
  let subscriptionStatus = "active";
  if (subscriptionId) {
    try {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      subscriptionStatus = subscription.status;
    } catch (error) {
      console.warn(
        `Could not retrieve subscription ${subscriptionId} for status; recording "active":`,
        error,
      );
    }
  }

  const update = checkoutCompletionCompanyUpdate({
    planId,
    customerId,
    subscriptionId,
    subscriptionStatus,
  });
  if (!update) {
    console.warn(
      `Webhook checkout for company ${knownCompanyId} named unknown plan "${planId}"; not recording.`,
    );
    return;
  }

  if (
    !(await updateKnownCompany(
      knownCompanyId,
      update,
      `checkout session=${session.id}`,
    ))
  ) {
    return;
  }

  console.log(
    `✅ Subscription recorded: company=${knownCompanyId} plan=${update.plan} sub=${subscriptionId} status=${subscriptionStatus} (trial cleared)`,
  );

  // Combo: provision LedgerPro (user/company/subscription + payroll
  // sync key stored as LedgerProConnection). Failure-isolated by
  // contract — provisionComboForCompany never throws, and a failure
  // is logged for retry without failing this webhook (a 500 would
  // make Stripe retry the whole event; provisioning is idempotent,
  // but the Pay-side recording above is already complete).
  if (isComboPlanId(planId) && subscriptionId) {
    await provisionComboForCompany({
      companyId: knownCompanyId,
      planId,
      stripeSubscriptionId: subscriptionId,
      stripeCustomerId: customerId,
      status: subscriptionStatus,
    });
  }
}

type CompanyUpdateData = Parameters<
  typeof prisma.company.updateMany
>[0]["data"];

/**
 * Update a company already verified to exist, via updateMany so a row
 * deleted between the existence check and the write yields count 0
 * (log + ignore) instead of a P2025 throw / 500 / Stripe retry loop.
 * Returns false when nothing was updated — the caller must not run
 * follow-on work (e.g. combo provisioning) for a vanished company.
 */
async function updateKnownCompany(
  companyId: string,
  data: CompanyUpdateData,
  context: string,
): Promise<boolean> {
  const { count } = await prisma.company.updateMany({
    where: { id: companyId },
    data,
  });
  if (count === 0) {
    console.log(
      `Webhook ignoring ${context} company=${companyId} (company no longer exists in Nexvar Pay)`,
    );
    return false;
  }
  return true;
}

/**
 * Find the company a subscription event belongs to: the subscription
 * metadata our checkout route stamps on every subscription is primary;
 * the recorded stripeSubscriptionId is the fallback (e.g. a subscription
 * whose metadata was edited in the Stripe Dashboard). Either way the
 * company must EXIST in the Pay database — an unstamped LedgerPro
 * standalone subscription names a company from the other database,
 * resolves to nothing here, and is logged + ignored (200), never a
 * P2025 500. Legacy unstamped Pay subscriptions name a real Pay
 * company and resolve exactly as before.
 */
async function resolveCompanyId(
  subscription: Stripe.Subscription,
  eventType: string,
): Promise<string | null> {
  // Shared Stripe account guard: a subscription stamped for another
  // app (e.g. LedgerPro standalone) is not ours — its metadata
  // companyId names a row in the other database. Combo and legacy
  // Pay subscriptions (app="nexvar-combo" / "nexvar-pay" / unset)
  // resolve as before, subject to the existence check below.
  const app = subscription.metadata?.app;
  if (app && app !== COMBO_APP_METADATA && app !== "nexvar-pay") {
    console.log(
      `Webhook ignoring ${eventType} for app=${app} sub=${subscription.id}`,
    );
    return null;
  }
  const resolution = await resolveWebhookCompany({
    metadataCompanyId: subscription.metadata?.companyId,
    stripeSubscriptionId: subscription.id,
    findCompanyById: (id) =>
      prisma.company.findUnique({ where: { id }, select: { id: true } }),
    findCompanyBySubscriptionId: (stripeSubscriptionId) =>
      prisma.company.findFirst({
        where: { stripeSubscriptionId },
        select: { id: true },
      }),
  });
  if (resolution.action === "ignore") {
    console.log(
      `Webhook ignoring ${eventType} sub=${subscription.id} reason=${resolution.reason} company=${resolution.companyId ?? "(none)"} (not a Nexvar Pay company)`,
    );
    return null;
  }
  return resolution.companyId;
}

async function handleSubscriptionUpdated(subscription: Stripe.Subscription) {
  const companyId = await resolveCompanyId(
    subscription,
    "customer.subscription.updated",
  );
  if (!companyId) return;

  // Keep the recorded billing state current: status drives the pay-run
  // gate (past_due still counts as paid while Stripe retries; unpaid /
  // canceled block), and the ids keep the deleted-event fallback cheap.
  if (
    !(await updateKnownCompany(
      companyId,
      subscriptionUpdatedCompanyUpdate({
        metadata: subscription.metadata,
        customerId: stripeId(subscription.customer),
        subscriptionId: subscription.id,
        subscriptionStatus: subscription.status,
      }),
      `customer.subscription.updated sub=${subscription.id}`,
    ))
  ) {
    return;
  }

  console.log(
    `📋 Subscription updated: company=${companyId} status=${subscription.status}`,
  );

  if (subscription.status === "past_due" || subscription.status === "unpaid") {
    console.warn(`⚠ Subscription ${subscription.status} for company ${companyId}`);
  }
}

async function handleSubscriptionDeleted(subscription: Stripe.Subscription) {
  const companyId = await resolveCompanyId(
    subscription,
    "customer.subscription.deleted",
  );
  if (!companyId) return;

  // Record the cancellation — deliberately NOT restoring trialEndsAt
  // (that would hand back free pay runs) and NOT clearing the ids:
  // subscriptionStatus stays non-null, so lib/trial reads the recorded
  // status and blocks finalizing until the company subscribes again.
  if (
    !(await updateKnownCompany(
      companyId,
      // "canceled" status + combo flags cleared (cancel once stops both
      // products; LedgerPro drops via its own webhook).
      subscriptionDeletedCompanyUpdate({
        customerId: stripeId(subscription.customer),
        subscriptionId: subscription.id,
        subscriptionStatus: subscription.status,
      }),
      `customer.subscription.deleted sub=${subscription.id}`,
    ))
  ) {
    return;
  }

  console.log(`❌ Subscription cancelled: company=${companyId}`);
}
