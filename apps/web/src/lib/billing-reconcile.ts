/**
 * Billing self-correction — reconcile a Company's recorded billing
 * state against Stripe's truth.
 *
 * Why: the webhook is the primary recorder, but if an event never
 * lands (endpoint/secret misconfiguration, Stripe outage) a paying
 * company stays "on trial" forever — exactly what happened to
 * Spartans Design Inc on Dec 14, 2026 (Growth paid, UI still trial).
 * When a trial-looking company opens Billing (or returns from
 * checkout), we ask Stripe directly: subscriptions stamped with this
 * companyId in metadata (our checkout route stamps every one), or the
 * recorded subscription id. A live subscription found there is
 * recorded exactly as the webhook would have recorded it.
 *
 * Safety: only subscriptions whose metadata companyId matches THIS
 * company (and whose app discriminator is ours/unset) are applied —
 * the shared Stripe account also holds LedgerPro subscriptions, which
 * must never flip a Pay company. Failure-isolated: any Stripe/DB
 * error logs and returns false; the page renders as before.
 */
import type Stripe from "stripe";
import { checkoutCompletionCompanyUpdate, stripeId } from "./billing";
import { PAID_SUBSCRIPTION_STATUSES } from "./trial";
import { COMBO_APP_METADATA } from "./combo";

export interface ReconcileCompany {
  id: string;
  trialEndsAt: Date | null;
  subscriptionStatus: string | null;
  stripeSubscriptionId: string | null;
}

/** Only trial-looking / unrecorded companies need the Stripe check. */
export function needsBillingReconcile(company: {
  trialEndsAt: Date | null;
  subscriptionStatus: string | null;
}): boolean {
  if (
    company.subscriptionStatus &&
    PAID_SUBSCRIPTION_STATUSES.includes(company.subscriptionStatus)
  ) {
    return false; // already recorded paid
  }
  return company.trialEndsAt != null || company.subscriptionStatus == null;
}

/**
 * Pick this company's live subscription from candidates: metadata
 * companyId must match, app discriminator must be ours or unset
 * (shared account guard), status must carry paid access. Newest wins.
 */
export function pickCompanySubscription(
  subscriptions: readonly Stripe.Subscription[],
  companyId: string,
): Stripe.Subscription | null {
  const matches = subscriptions.filter((sub) => {
    if (sub.metadata?.companyId !== companyId) return false;
    const app = sub.metadata?.app;
    if (app && app !== COMBO_APP_METADATA && app !== "nexvar-pay") return false;
    return PAID_SUBSCRIPTION_STATUSES.includes(sub.status);
  });
  matches.sort((a, b) => b.created - a.created);
  return matches[0] ?? null;
}

export interface ReconcileDeps {
  searchSubscriptions: (companyId: string) => Promise<Stripe.Subscription[]>;
  retrieveSubscription: (id: string) => Promise<Stripe.Subscription | null>;
  updateCompany: (
    companyId: string,
    data: NonNullable<ReturnType<typeof checkoutCompletionCompanyUpdate>>,
  ) => Promise<void>;
}

const defaultDeps: ReconcileDeps = {
  async searchSubscriptions(companyId) {
    // companyId is our own cuid — no quotes to escape, but strip any
    // to keep the search query well-formed regardless.
    const safe = companyId.replace(/['\\]/g, "");
    const { stripe } = await import("./stripe");
    const result = await stripe.subscriptions.search({
      query: `metadata['companyId']:'${safe}'`,
      limit: 20,
    });
    return result.data;
  },
  async retrieveSubscription(id) {
    try {
      const { stripe } = await import("./stripe");
      return await stripe.subscriptions.retrieve(id);
    } catch {
      return null;
    }
  },
  async updateCompany(companyId, data) {
    const { prisma } = await import("./prisma");
    await prisma.company.updateMany({ where: { id: companyId }, data });
  },
};

/**
 * Reconcile one company. Returns true when a live Stripe subscription
 * was recorded (trial cleared). Never throws.
 */
export async function reconcileCompanyBilling(
  company: ReconcileCompany,
  deps: ReconcileDeps = defaultDeps,
): Promise<boolean> {
  if (!needsBillingReconcile(company)) return false;
  try {
    let candidates = await deps.searchSubscriptions(company.id);
    // Search indexing can lag a fresh checkout; the recorded id (when
    // present) is a direct lookup that never lags.
    if (company.stripeSubscriptionId) {
      const recorded = await deps.retrieveSubscription(
        company.stripeSubscriptionId,
      );
      if (recorded && !candidates.some((s) => s.id === recorded.id)) {
        candidates = [...candidates, recorded];
      }
    }
    const subscription = pickCompanySubscription(candidates, company.id);
    if (!subscription) return false;

    const update = checkoutCompletionCompanyUpdate({
      planId: subscription.metadata?.planId,
      customerId: stripeId(subscription.customer),
      subscriptionId: subscription.id,
      subscriptionStatus: subscription.status,
    });
    if (!update) return false;

    await deps.updateCompany(company.id, update);
    console.log(
      `✅ Billing reconciled from Stripe: company=${company.id} plan=${update.plan} sub=${subscription.id} status=${subscription.status} (trial cleared)`,
    );
    return true;
  } catch (error) {
    console.warn(`Billing reconcile failed for company ${company.id}:`, error);
    return false;
  }
}
