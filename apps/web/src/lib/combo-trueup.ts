/**
 * Combo employee true-up: keep the per-employee subscription item at
 * quantity max(activeEmployees, 2) as headcount changes.
 *
 * Combo-only and failure-isolated by contract: this runs after an
 * employee add/deactivate/reactivate/delete has already succeeded,
 * and must never block or roll back that action. Every failure is
 * logged and swallowed; the next employee change (or a manual
 * reconciliation) re-runs the same idempotent quantity set.
 *
 * Proration: create_prorations, so a mid-period headcount change is
 * priced for the remainder of the period on the next invoice — the
 * same behaviour as an in-place plan upgrade.
 */

import { comboTrueUpDecision } from "./combo";

// Prisma/Stripe are imported lazily inside the function: this module
// is pulled into the employee server-actions graph, and importing
// lib/prisma or lib/stripe at module load throws when DATABASE_URL /
// STRIPE_SECRET_KEY are unset (tests, build-time collection).

/**
 * Sync the combo per-employee quantity for a company. Never throws.
 * Non-combo companies return immediately after one indexed read, so
 * existing customers pay no Stripe call for this.
 */
export async function syncComboEmployeeQuantity(
  companyId: string,
): Promise<void> {
  try {
    const [{ prisma }, { stripe }] = await Promise.all([
      import("./prisma"),
      import("./stripe"),
    ]);
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { combo: true, stripeSubscriptionId: true },
    });
    if (!company?.combo || !company.stripeSubscriptionId) return;

    const activeCount = await prisma.employee.count({
      where: { companyId, active: true },
    });

    // Expand the price's product so checkout-created items (inline
    // price_data, no lookup_key) are identifiable by the product
    // metadata stamped in buildComboCheckoutLineItems.
    const subscription = await stripe.subscriptions.retrieve(
      company.stripeSubscriptionId,
      { expand: ["items.data.price.product"] },
    );

    const decision = comboTrueUpDecision({
      combo: company.combo,
      stripeSubscriptionId: company.stripeSubscriptionId,
      activeCount,
      items: subscription.items.data.map((item) => ({
        id: item.id,
        quantity: item.quantity,
        price: {
          lookup_key: item.price.lookup_key,
          product:
            typeof item.price.product === "object" &&
            item.price.product !== null &&
            "metadata" in item.price.product
              ? { metadata: item.price.product.metadata }
              : null,
        },
      })),
    });

    if (decision.action === "skip") {
      if (decision.reason === "item_not_found") {
        console.warn(
          `Combo true-up: no per-employee item found company=${companyId} sub=${company.stripeSubscriptionId}; quantity not synced.`,
        );
      }
      return;
    }

    await stripe.subscriptions.update(company.stripeSubscriptionId, {
      items: [{ id: decision.itemId, quantity: decision.quantity }],
      proration_behavior: "create_prorations",
    });
    console.log(
      `🔢 Combo employee quantity synced company=${companyId} qty=${decision.quantity} (active=${activeCount})`,
    );
  } catch (error) {
    // Failure-isolated: the employee action already succeeded.
    console.error(
      `Combo true-up failed company=${companyId} (employee action unaffected):`,
      error,
    );
  }
}
