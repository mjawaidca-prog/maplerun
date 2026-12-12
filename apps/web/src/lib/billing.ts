/**
 * Pure billing helpers shared by /api/billing/checkout and
 * /api/billing/webhook — kept side-effect free so the money-moving
 * decisions (what a checkout charges, what a completed checkout records
 * on the Company) are unit-testable without Stripe or the database.
 */

import type Stripe from "stripe";
import { getPlan, type PlanDefinition } from "./stripe";

// ---------------------------------------------------------------------------
// GST/HST (Stripe Tax) — OFF unless Muhammad enables it
//
// Prices are quoted "before tax", so tax must be ADDED at checkout
// (tax_behavior "exclusive"), never carved out of the price. The
// recommended mechanism is Stripe Tax (automatic_tax) rather than
// hand-maintained per-province tax rates: Stripe applies the correct
// GST/HST/QST/PST treatment from the customer's address and our tax
// registrations, and keeps rates current. Manual tax_rates would mean
// us determining each customer's province, creating/maintaining a rate
// object per jurisdiction, and owning every rate change.
//
// Everything tax-related is gated on STRIPE_TAX_ENABLED=true so
// deploying this code changes NOTHING live until Muhammad has (a)
// enabled Stripe Tax + added registrations in the Dashboard and (b)
// set the env var. Commission base note: partner/agent commission is
// on collected revenue BEFORE tax — tax collected is a remittance
// liability, not revenue, and must be excluded from commission math.
//
// Stripe product tax code txcd_10103001 = "Software as a Service
// (SaaS) - Business Use" (hosted software sold to businesses).
// ---------------------------------------------------------------------------

/** Env var that turns Stripe Tax on. Anything but "true" = off. */
export const STRIPE_TAX_ENV = "STRIPE_TAX_ENABLED";

/** Stripe Tax product tax code for Nexvar Pay (SaaS, business use). */
export const SAAS_TAX_CODE = "txcd_10103001";

export function stripeTaxEnabled(
  envValue: string | null | undefined,
): boolean {
  return envValue?.trim().toLowerCase() === "true";
}

/**
 * The Checkout Session fields that enable Stripe Tax, or an empty
 * object when tax is off (session params then byte-identical to the
 * pre-tax behaviour). tax_id_collection lets business customers enter
 * their GST/HST (and QST) number so Stripe Tax can apply the right
 * treatment and print it on the invoice.
 */
export function checkoutTaxParams(enabled: boolean): {
  automatic_tax?: { enabled: true };
  tax_id_collection?: { enabled: true };
} {
  if (!enabled) return {};
  return {
    automatic_tax: { enabled: true },
    tax_id_collection: { enabled: true },
  };
}

/**
 * Normalise a Stripe reference that may arrive as a bare id string, an
 * expanded object, or nothing.
 */
/**
 * Env var holding this product's Stripe Customer Portal configuration
 * ID (bpc_...). Nexvar Pay and LedgerPro share one Stripe account but
 * need OPPOSITE portal behaviour: Pay plan-switching must be OFF (a
 * portal-side switch would desync Company.plan and per-employee
 * pricing), LedgerPro's may be ON (its webhook syncs it). Each
 * product's Vercel project sets this var to its own configuration;
 * same var name in both projects is fine — they are separate.
 */
export const STRIPE_PORTAL_CONFIGURATION_ENV =
  "STRIPE_PORTAL_CONFIGURATION_ID";

/**
 * The `configuration` field for billingPortal.sessions.create, or an
 * empty object when the env var is unset/blank (session params then
 * byte-identical to before: Stripe uses the account-default portal
 * configuration). A set-but-malformed value THROWS rather than
 * silently falling back to the default: if the var is set, a specific
 * portal was intended, and quietly opening the default (which might
 * allow plan-switching) is worse than a loud configuration error.
 */
export function portalConfigurationParams(
  envValue: string | null | undefined,
): { configuration?: string } {
  const id = envValue?.trim();
  if (!id) return {};
  if (!/^bpc_[A-Za-z0-9]+$/.test(id)) {
    throw new Error(
      `${STRIPE_PORTAL_CONFIGURATION_ENV} is set but is not a Stripe portal configuration ID (expected bpc_...). Fix or unset it in Vercel env.`,
    );
  }
  return { configuration: id };
}

export function stripeId(
  value: string | { id: string } | null | undefined,
): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Line items for a subscription Checkout session: the plan's base price
 * (quantity 1) plus the plan's per-employee price × the company's actual
 * active employee count. The per-employee item is omitted entirely at
 * zero employees, so a company with no staff yet is charged base only.
 *
 * Prices are built inline with price_data — the same pattern the
 * checkout route has always used for the base price (the PLANS
 * stripePriceId values exist in config but the live checkout path has
 * never referenced pre-created Stripe price IDs).
 *
 * Annual billing is 10× the monthly price billed yearly (2 months
 * free), applied to BOTH line items so the per-employee part stays in
 * proportion with the base.
 *
 * `employeeCount` MUST come from the server-side database count — the
 * checkout route computes it itself and never trusts the client's body.
 */
export function buildCheckoutLineItems(
  plan: PlanDefinition,
  employeeCount: number,
  annual: boolean,
  options?: { taxEnabled?: boolean },
): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const interval = annual ? ("year" as const) : ("month" as const);
  const multiplier = annual ? 10 : 1;
  const label = annual ? `${plan.name} (Annual)` : plan.name;
  // With Stripe Tax on, prices are tax-EXCLUSIVE (tax added on top —
  // the advertised prices are "before tax") and carry the SaaS tax
  // code. With tax off, neither field is sent: exactly as before.
  const taxFields = options?.taxEnabled
    ? { tax_behavior: "exclusive" as const }
    : {};
  const productTaxFields = options?.taxEnabled
    ? { tax_code: SAAS_TAX_CODE }
    : {};

  const items: Stripe.Checkout.SessionCreateParams.LineItem[] = [
    {
      price_data: {
        currency: "cad",
        product_data: { name: `Nexvar Pay ${label}`, ...productTaxFields },
        unit_amount: plan.basePriceCents * multiplier,
        recurring: { interval },
        ...taxFields,
      },
      quantity: 1,
    },
  ];

  if (employeeCount > 0) {
    items.push({
      price_data: {
        currency: "cad",
        product_data: {
          name: `Nexvar Pay ${label} — Employees`,
          ...productTaxFields,
        },
        unit_amount: plan.employeePriceCents * multiplier,
        recurring: { interval },
        ...taxFields,
      },
      quantity: employeeCount,
    });
  }

  return items;
}

/**
 * The Company update a completed checkout must persist (Piece A of the
 * billing fix — before this, the webhook persisted nothing, so a paying
 * company stayed "on trial" forever):
 *
 *  - plan becomes the purchased plan (from the session metadata the
 *    checkout route itself set — server-side, not client input);
 *  - the Stripe customer + subscription ids are recorded so later
 *    subscription.updated / .deleted events can be matched back even if
 *    their metadata is ever missing;
 *  - subscriptionStatus records the subscription's live status;
 *  - trialEndsAt is CLEARED — the company has paid, and lib/trial now
 *    trusts subscriptionStatus from here on.
 *
 * Returns null when the metadata names no known plan (nothing safe to
 * record — the webhook logs and skips rather than writing a bogus plan).
 */
export function checkoutCompletionCompanyUpdate(input: {
  planId: string | null | undefined;
  customerId: string | null;
  subscriptionId: string | null;
  subscriptionStatus: string;
}): {
  plan: string;
  combo: boolean;
  comboPartner: boolean;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  subscriptionStatus: string;
  trialEndsAt: null;
} | null {
  if (!input.planId) return null;
  // Combo (lib/combo.ts): entitlement flag + plan="growth", never a
  // tier. A standalone purchase clears any combo flags — the company
  // bought its way out of the bundle, and LedgerPro drops via its own
  // webhook handling of the same subscription.
  const combo = input.planId === "combo" || input.planId === "combo_partner";
  if (!combo && !getPlan(input.planId)) return null;
  return {
    plan: combo ? "growth" : input.planId,
    combo,
    comboPartner: input.planId === "combo_partner",
    stripeCustomerId: input.customerId,
    stripeSubscriptionId: input.subscriptionId,
    subscriptionStatus: input.subscriptionStatus,
    trialEndsAt: null,
  };
}

// ---------------------------------------------------------------------------
// In-place plan upgrade (/api/billing/upgrade)
//
// Unlike checkout, an upgrade MUTATES the company's one existing Stripe
// subscription: its items are swapped for the new plan's catalog prices
// with proration, so the customer pays only the difference for the rest
// of the current paid period and the full new price from the next
// renewal. The helpers below are the pure pieces of that flow — the
// Stripe-touching parts live in lib/stripe-catalog.ts and the route.
// ---------------------------------------------------------------------------

/** The two recurring intervals a subscription can bill on. */
export type BillingInterval = "month" | "year";

/** Annual billing is 10× the monthly amounts (2 months free). */
export function intervalMultiplier(interval: BillingInterval): number {
  return interval === "year" ? 10 : 1;
}

/**
 * Stable lookup_key for a plan price in the Stripe catalog, e.g.
 * `nexvarpay_growth_base_month` or `nexvarpay_solo_employees_year`.
 * lookup_keys are unique per account, so find-or-create by key is
 * idempotent, and `transfer_lookup_key` lets a later price supersede an
 * earlier one under the same key without breaking the lookup.
 */
export function planPriceLookupKey(
  planId: string,
  kind: "base" | "employees",
  interval: BillingInterval,
): string {
  return `nexvarpay_${planId}_${kind}_${interval}`;
}

/** Unit amount (cents CAD) for a plan price at the given interval. */
export function planPriceUnitAmount(
  plan: PlanDefinition,
  kind: "base" | "employees",
  interval: BillingInterval,
): number {
  const monthly =
    kind === "base" ? plan.basePriceCents : plan.employeePriceCents;
  return monthly * intervalMultiplier(interval);
}

/** Full amount the plan bills per period at the given interval. */
export function planPeriodTotal(
  plan: PlanDefinition,
  employeeCount: number,
  interval: BillingInterval,
): number {
  return (
    planPriceUnitAmount(plan, "base", interval) +
    planPriceUnitAmount(plan, "employees", interval) * employeeCount
  );
}

/** The billing interval of a subscription, read off its first item. */
export function subscriptionInterval(
  subscription: Stripe.Subscription,
): BillingInterval {
  return subscription.items.data[0]?.price.recurring?.interval === "year"
    ? "year"
    : "month";
}

/**
 * The `items` payload for an in-place subscription update that replaces
 * EVERY current item with the new plan's prices: each existing item is
 * marked `deleted`, then the new base item (quantity 1) and — only when
 * the company has active employees — the new per-employee item are
 * appended. Deleting by id (rather than relying on Stripe's positional
 * matching) is what guarantees exactly one subscription with exactly
 * the new plan's items afterwards, however many items the old
 * subscription carried.
 */
export function buildSubscriptionItemReplacement(input: {
  currentItems: readonly { id: string }[];
  basePriceId: string;
  employeePriceId: string | null;
  employeeCount: number;
}): Stripe.SubscriptionUpdateParams.Item[] {
  const items: Stripe.SubscriptionUpdateParams.Item[] = input.currentItems.map(
    (item) => ({ id: item.id, deleted: true }),
  );
  items.push({ price: input.basePriceId, quantity: 1 });
  if (input.employeePriceId && input.employeeCount > 0) {
    items.push({
      price: input.employeePriceId,
      quantity: input.employeeCount,
    });
  }
  return items;
}

/**
 * The Company update a completed in-place upgrade must persist — the
 * upgrade counterpart of checkoutCompletionCompanyUpdate. The
 * subscription itself does not change identity, so the recorded
 * subscription id is carried through unchanged; plan becomes the new
 * plan, status is the subscription's status after the update, and the
 * trial is cleared (an upgraded company is a paying company).
 *
 * Returns null when the metadata names no known plan (nothing safe to
 * record — the route logs and skips rather than writing a bogus plan).
 */
export function upgradeCompanyUpdate(input: {
  planId: string | null | undefined;
  subscriptionId: string;
  subscriptionStatus: string;
}): {
  plan: string;
  combo: boolean;
  comboPartner: boolean;
  stripeSubscriptionId: string;
  subscriptionStatus: string;
  trialEndsAt: null;
} | null {
  if (!input.planId) return null;
  // Combo switches record plan="growth" + flags; switching FROM combo
  // to a standalone plan (including standalone Growth) clears them.
  const combo = input.planId === "combo" || input.planId === "combo_partner";
  if (!combo && !getPlan(input.planId)) return null;
  return {
    plan: combo ? "growth" : input.planId,
    combo,
    comboPartner: input.planId === "combo_partner",
    stripeSubscriptionId: input.subscriptionId,
    subscriptionStatus: input.subscriptionStatus,
    trialEndsAt: null,
  };
}

/**
 * The Company update a subscription.updated event must persist.
 * Status/ids always sync (existing behaviour). Combo flags sync from
 * the subscription metadata our own checkout/upgrade routes stamp:
 * app="nexvar-combo" + a combo planId sets them (plan="growth"); a
 * known standalone planId clears them (combo → standalone switch made
 * anywhere our metadata travelled with it). Metadata naming neither
 * (legacy subscriptions, dashboard edits) leaves plan and flags
 * untouched — plan sync rules do not change for existing customers.
 */
export function subscriptionUpdatedCompanyUpdate(input: {
  metadata: Record<string, string> | null | undefined;
  customerId: string | null;
  subscriptionId: string;
  subscriptionStatus: string;
}): {
  stripeCustomerId: string | null;
  stripeSubscriptionId: string;
  subscriptionStatus: string;
  plan?: string;
  combo?: boolean;
  comboPartner?: boolean;
} {
  const base = {
    stripeCustomerId: input.customerId,
    stripeSubscriptionId: input.subscriptionId,
    subscriptionStatus: input.subscriptionStatus,
  };
  const planId = input.metadata?.planId;
  if (
    input.metadata?.app === "nexvar-combo" &&
    (planId === "combo" || planId === "combo_partner")
  ) {
    return {
      ...base,
      plan: "growth",
      combo: true,
      comboPartner: planId === "combo_partner",
    };
  }
  if (planId && getPlan(planId)) {
    return { ...base, combo: false, comboPartner: false };
  }
  return base;
}

/**
 * The Company update a subscription.deleted event must persist:
 * record the cancellation (existing behaviour — trialEndsAt is NOT
 * restored, ids are NOT cleared) and clear the combo flags: cancel
 * once stops both products, and LedgerPro drops to its free plan via
 * its own webhook. Plan stays whatever it was ("growth" for combo).
 */
export function subscriptionDeletedCompanyUpdate(input: {
  customerId: string | null;
  subscriptionId: string;
  subscriptionStatus: string;
}): {
  stripeCustomerId: string | null;
  stripeSubscriptionId: string;
  subscriptionStatus: string;
  combo: false;
  comboPartner: false;
} {
  return {
    stripeCustomerId: input.customerId,
    stripeSubscriptionId: input.subscriptionId,
    subscriptionStatus: input.subscriptionStatus,
    combo: false,
    comboPartner: false,
  };
}

// ---------------------------------------------------------------------------
// Webhook company resolution (shared Stripe account)
//
// Nexvar Pay and LedgerPro share one Stripe account, so BOTH webhook
// endpoints receive EVERY subscription event. Combo subscriptions carry
// an app="nexvar-combo" discriminator and LedgerPro's newer standalone
// subscriptions may carry their own — but LedgerPro standalone events
// with NO app discriminator also land here, and their metadata
// companyId names a row in the LedgerPro database, not this one.
// Feeding that id to prisma.company.update throws P2025 (record not
// found), the webhook answers 500, and Stripe retries the foreign
// event for days.
//
// The fix: a metadata companyId is only a CANDIDATE. It must be
// verified to exist in the Pay database before any update; an unknown
// company means "not our event" — log and ignore (the webhook still
// answers 200, so Stripe stops retrying). Legacy unstamped Pay
// subscriptions are unaffected: their companyId exists here and
// resolves exactly as before.
// ---------------------------------------------------------------------------

export type WebhookCompanyResolution =
  | { action: "apply"; companyId: string; via: "metadata" | "subscription" }
  | {
      action: "ignore";
      reason: "missing_company_id" | "unknown_company";
      companyId: string | null;
    };

/**
 * Resolve which Pay company a webhook event may update, verifying
 * existence through the injected lookups (Prisma in the route, fakes
 * in tests — this module stays side-effect free).
 *
 * Order: the metadata companyId first (verified by id); then, for
 * subscription events, the recorded stripeSubscriptionId as fallback
 * (metadata edited in the Dashboard, or a metadata id that names no
 * Pay row while the subscription itself is recorded here — Stripe
 * subscription ids are unique account-wide, so a recorded match is
 * unambiguously ours). No verified company => "ignore", never throw.
 */
export async function resolveWebhookCompany(input: {
  metadataCompanyId: string | null | undefined;
  stripeSubscriptionId?: string | null | undefined;
  findCompanyById: (companyId: string) => Promise<{ id: string } | null>;
  findCompanyBySubscriptionId?: (
    stripeSubscriptionId: string,
  ) => Promise<{ id: string } | null>;
}): Promise<WebhookCompanyResolution> {
  const candidate = input.metadataCompanyId?.trim() || null;

  if (candidate) {
    const company = await input.findCompanyById(candidate);
    if (company) {
      return { action: "apply", companyId: company.id, via: "metadata" };
    }
  }

  const subscriptionId = input.stripeSubscriptionId?.trim() || null;
  if (subscriptionId && input.findCompanyBySubscriptionId) {
    const company = await input.findCompanyBySubscriptionId(subscriptionId);
    if (company) {
      return { action: "apply", companyId: company.id, via: "subscription" };
    }
  }

  return candidate
    ? { action: "ignore", reason: "unknown_company", companyId: candidate }
    : { action: "ignore", reason: "missing_company_id", companyId: null };
}
