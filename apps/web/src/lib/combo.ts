/**
 * LedgerPro + Nexvar Pay combo — pure definitions and helpers.
 *
 * Combo is an entitlement FLAG on top of plan="growth", not a fourth
 * tier (Company.combo / Company.comboPartner): every existing Growth
 * gate keeps working unchanged, and a combo company that cancels or
 * switches to a standalone plan is just a Growth company again.
 *
 * Pricing arithmetic identity (spec Dec 12, 2026): combo = base +
 * $2/employee from employee #1, with the per-employee quantity floored
 * at 2 so 0–2 employees all pay the advertised headline price:
 *   public:  $41/mo base + $2/emp  (2 emp = $45; n emp = $45+$2(n-2))
 *   partner: $31/mo base + $2/emp  (2 emp = $35)
 *   annual:  10× monthly ($410/$310 base + $20/emp/yr = $450/$350 at 2)
 * Copy always says "$45/month, includes 2 employees, +$2/employee/
 * month after that, CAD before tax"; invoice lines show base +
 * per-employee, which is accepted.
 *
 * This module is side-effect free (no Prisma, no Stripe client) so the
 * money-moving decisions are unit-testable. Server-side orchestration
 * lives in lib/combo-provisioning.ts and lib/combo-trueup.ts.
 */

import type Stripe from "stripe";
import type { PlanDefinition } from "./stripe";

// Must match SAAS_TAX_CODE in lib/billing.ts. Duplicated (not
// imported) because billing.ts imports the Stripe client, which
// throws at module load without a key — and this module is pulled
// into the employee-actions graph via the true-up. A test asserts
// the two constants agree.
const SAAS_TAX_CODE = "txcd_10103001";

/** Stripe metadata discriminator for combo subscriptions/sessions. */
export const COMBO_APP_METADATA = "nexvar-combo";

/** Public feature flag for combo pricing/billing cards (default OFF). */
export const COMBO_ENABLED_ENV = "NEXT_PUBLIC_COMBO_ENABLED";

/**
 * Server-only feature flag for combo purchases (default OFF).
 *
 * Env contract (both default OFF; only the exact string "true" counts,
 * matching the UI checks):
 *  - NEXT_PUBLIC_COMBO_ENABLED="true" shows the combo cards AND opens
 *    the server gate below — one flag flip launches combo end to end.
 *  - COMBO_ENABLED="true" (server-only) opens the server gate without
 *    showing the cards, e.g. for a partner/manual launch before the
 *    public pricing banner goes up.
 * Setting neither keeps combo unpurchasable even by a direct API POST.
 */
export const COMBO_SERVER_ENABLED_ENV = "COMBO_ENABLED";

export function comboEnabled(
  envValue: string | null | undefined,
): boolean {
  return envValue?.trim().toLowerCase() === "true";
}

export type ComboPlanId = "combo" | "combo_partner";

export interface ComboPlanDefinition extends PlanDefinition {
  id: ComboPlanId;
  partner: boolean;
}

/**
 * Combo price definitions in the same shape as the standalone PLANS
 * (lib/stripe.ts) so catalog/lookup-key/period-total helpers work
 * unchanged: lookup keys become nexvarpay_combo_base_month,
 * nexvarpay_combo_employees_year, nexvarpay_combo_partner_base_month,
 * etc. Deliberately NOT added to PLANS — getPlan("combo") stays null,
 * so no standalone surface (plan switcher, direct plan change) can
 * ever treat combo as a tier.
 */
export const COMBO_PLANS: Record<ComboPlanId, ComboPlanDefinition> = {
  combo: {
    id: "combo",
    name: "Books + Payroll Combo",
    basePriceCents: 4_100, // $41.00 CAD + $2/emp, floored at 2 emp = $45
    employeePriceCents: 200, // $2.00 CAD
    stripePriceId: "price_COMBO_CATALOG", // catalog find-or-create, never inline id
    partner: false,
    features: [
      "LedgerPro books + Nexvar Pay Growth payroll",
      "Bank import & bank feeds + automatic payroll sync included",
      "Includes 2 employees, +$2/employee/month after that",
    ],
  },
  combo_partner: {
    id: "combo_partner",
    name: "Books + Payroll Combo (Partner)",
    basePriceCents: 3_100, // $31.00 CAD + $2/emp, floored at 2 emp = $35
    employeePriceCents: 200, // $2.00 CAD
    stripePriceId: "price_COMBO_PARTNER_CATALOG",
    partner: true,
    features: [
      "LedgerPro books + Nexvar Pay Growth payroll",
      "Bank import & bank feeds + automatic payroll sync included",
      "Includes 2 employees, +$2/employee/month after that",
    ],
  },
};

export function isComboPlanId(
  planId: string | null | undefined,
): planId is ComboPlanId {
  return planId === "combo" || planId === "combo_partner";
}

export function getComboPlan(
  planId: string | null | undefined,
): ComboPlanDefinition | null {
  return isComboPlanId(planId) ? COMBO_PLANS[planId] : null;
}

// ---------------------------------------------------------------------------
// Server-side purchase gate
//
// NEXT_PUBLIC_COMBO_ENABLED alone only hides the UI cards — without a
// server check, any authenticated owner could POST planId "combo" /
// "combo_partner" straight to checkout/upgrade while the flag is OFF
// and pay for a bundle whose provisioning is not configured yet. The
// checkout route and the shared plan-upgrade core both enforce this
// gate, so no entry point can sell combo flag-OFF.
//
// Scope is deliberately narrow: only NEW purchases and switches INTO
// combo are gated. Existing combo subscribers are never gated — the
// webhook, employee true-up, cancellation, and switching combo →
// standalone (a standalone planId, always allowed here) keep working
// with the flag OFF, so turning the flag off can never strand or
// trap a paying combo customer.
// ---------------------------------------------------------------------------

/** Error code returned (HTTP 403) when combo is purchased flag-OFF. */
export const COMBO_NOT_AVAILABLE_ERROR = "combo_not_available";

/** The env slice the server gate reads (pass process.env). */
export interface ComboFlagEnv {
  COMBO_ENABLED?: string | null | undefined;
  NEXT_PUBLIC_COMBO_ENABLED?: string | null | undefined;
  // Index signature so process.env (ProcessEnv) is assignable.
  [key: string]: string | null | undefined;
}

/**
 * Is combo purchasable server-side? True only when COMBO_ENABLED or
 * NEXT_PUBLIC_COMBO_ENABLED is exactly "true" (see env contract at
 * COMBO_SERVER_ENABLED_ENV).
 */
export function comboServerEnabled(env: ComboFlagEnv): boolean {
  return (
    env.COMBO_ENABLED === "true" ||
    env.NEXT_PUBLIC_COMBO_ENABLED === "true"
  );
}

export type ComboPurchaseGate =
  | { allowed: true }
  | { allowed: false; status: 403; error: typeof COMBO_NOT_AVAILABLE_ERROR };

/**
 * Gate a purchase/switch request by planId: combo planIds require the
 * server flag; every other planId (standalone plans — including a
 * combo subscriber switching OUT to standalone — and unknown ids,
 * which the callers reject separately as 400) is always allowed.
 */
export function comboPurchaseGate(
  planId: string | null | undefined,
  env: ComboFlagEnv,
): ComboPurchaseGate {
  if (!isComboPlanId(planId) || comboServerEnabled(env)) {
    return { allowed: true };
  }
  return { allowed: false, status: 403, error: COMBO_NOT_AVAILABLE_ERROR };
}

/** Employees included in the headline combo price. */
export const COMBO_INCLUDED_EMPLOYEES = 2;

/**
 * Per-employee line quantity for a combo subscription: the actual
 * active count, floored at the 2 included employees so a 0/1-employee
 * company pays the advertised $45 (not $41/$43). The employee true-up
 * maintains exactly this quantity as headcount changes.
 */
export function comboEmployeeQuantity(activeCount: number): number {
  const count = Number.isFinite(activeCount)
    ? Math.max(0, Math.floor(activeCount))
    : 0;
  return Math.max(count, COMBO_INCLUDED_EMPLOYEES);
}

/** Headline combo total (cents) per period at a headcount. */
export function comboPeriodTotalCents(
  planId: ComboPlanId,
  activeCount: number,
  annual: boolean,
): number {
  const plan = COMBO_PLANS[planId];
  const multiplier = annual ? 10 : 1;
  return (
    (plan.basePriceCents +
      plan.employeePriceCents * comboEmployeeQuantity(activeCount)) *
    multiplier
  );
}

/**
 * Checkout line items for a combo subscription: base (qty 1) +
 * per-employee (qty = max(active, 2) — always present, unlike
 * standalone plans where the employee item is omitted at zero).
 * Inline price_data like standalone checkout; product metadata stamps
 * {app, planId, kind} so the employee true-up can find the
 * per-employee item on a checkout-created subscription (which has no
 * catalog lookup_key). Tax fields mirror buildCheckoutLineItems:
 * exclusive + SaaS tax code only when Stripe Tax is enabled.
 */
export function buildComboCheckoutLineItems(
  planId: ComboPlanId,
  activeCount: number,
  annual: boolean,
  options?: { taxEnabled?: boolean },
): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const plan = COMBO_PLANS[planId];
  const interval = annual ? ("year" as const) : ("month" as const);
  const multiplier = annual ? 10 : 1;
  const label = annual ? `${plan.name} (Annual)` : plan.name;
  const taxFields = options?.taxEnabled
    ? { tax_behavior: "exclusive" as const }
    : {};
  const productTaxFields = options?.taxEnabled
    ? { tax_code: SAAS_TAX_CODE }
    : {};

  return [
    {
      price_data: {
        currency: "cad",
        product_data: {
          name: `LedgerPro + Nexvar Pay ${label}`,
          metadata: { app: COMBO_APP_METADATA, planId, kind: "base" },
          ...productTaxFields,
        },
        unit_amount: plan.basePriceCents * multiplier,
        recurring: { interval },
        ...taxFields,
      },
      quantity: 1,
    },
    {
      price_data: {
        currency: "cad",
        product_data: {
          name: `LedgerPro + Nexvar Pay ${label} — Employees`,
          metadata: { app: COMBO_APP_METADATA, planId, kind: "employees" },
          ...productTaxFields,
        },
        unit_amount: plan.employeePriceCents * multiplier,
        recurring: { interval },
        ...taxFields,
      },
      quantity: comboEmployeeQuantity(activeCount),
    },
  ];
}

/**
 * Metadata stamped on BOTH the checkout session and the subscription
 * it creates. `app: "nexvar-combo"` is the discriminator both apps'
 * webhooks use on the shared Stripe account. Values are strings, as
 * Stripe metadata requires.
 */
export function comboCheckoutMetadata(input: {
  planId: ComboPlanId;
  companyId: string;
  annual: boolean;
  employeeCount: number;
  ownerEmail: string;
}): Record<string, string> {
  return {
    app: COMBO_APP_METADATA,
    planId: input.planId,
    companyId: input.companyId,
    annual: input.annual ? "true" : "false",
    employeeCount: String(input.employeeCount),
    ownerEmail: input.ownerEmail,
  };
}

/**
 * The effective plan id a company is on, for "already on this plan"
 * checks: a combo company's plan column reads "growth", so the flags
 * decide. Returns "combo" | "combo_partner" | the standalone plan id.
 */
export function effectivePlanId(company: {
  plan: string;
  combo?: boolean | null;
  comboPartner?: boolean | null;
}): string {
  if (company.combo) return company.comboPartner ? "combo_partner" : "combo";
  return company.plan;
}

/** Display name for the effective plan (billing tab current-plan). */
export function effectivePlanName(company: {
  plan: string;
  combo?: boolean | null;
  comboPartner?: boolean | null;
}): string {
  const id = effectivePlanId(company);
  if (id === "combo") return "Books + Payroll Combo";
  if (id === "combo_partner") return "Books + Payroll Combo (Partner)";
  return id.charAt(0).toUpperCase() + id.slice(1);
}

// ---------------------------------------------------------------------------
// Employee true-up item identification
// ---------------------------------------------------------------------------

/** The slice of a subscription item the true-up finder needs. */
export interface TrueUpItem {
  id: string;
  quantity?: number | null;
  price?: {
    lookup_key?: string | null;
    product?:
      | string
      | { metadata?: Record<string, string> | null; name?: string | null }
      | null;
  } | null;
}

/**
 * Find the combo per-employee item on a subscription. Two creation
 * paths must both match:
 *  - upgrade-created items carry catalog prices with lookup_key
 *    nexvarpay_combo[_partner]_employees_month|year;
 *  - checkout-created items carry inline prices whose product metadata
 *    is {app:"nexvar-combo", kind:"employees"} (stamped above; the
 *    subscription must be retrieved with items.data.price.product
 *    expanded for this to be visible).
 * Returns null when no item matches — the true-up then logs and skips
 * rather than guessing at an item to re-quantity.
 */
export function findComboEmployeeItem(
  items: readonly TrueUpItem[],
): TrueUpItem | null {
  for (const item of items) {
    const lookupKey = item.price?.lookup_key ?? "";
    if (/^nexvarpay_combo(_partner)?_employees_(month|year)$/.test(lookupKey)) {
      return item;
    }
    const product = item.price?.product;
    if (product && typeof product === "object") {
      const meta = product.metadata ?? {};
      if (meta.app === COMBO_APP_METADATA && meta.kind === "employees") {
        return item;
      }
    }
  }
  return null;
}

/**
 * Pure true-up decision: should the per-employee quantity change, and
 * to what? Combo-only — a non-combo company, a company with no
 * subscription, or a subscription whose employee item cannot be
 * identified all yield no action (with the reason, for logging).
 */
export type ComboTrueUpDecision =
  | { action: "update"; itemId: string; quantity: number }
  | {
      action: "skip";
      reason:
        | "not_combo"
        | "no_subscription"
        | "item_not_found"
        | "already_correct";
      quantity: number;
    };

export function comboTrueUpDecision(input: {
  combo: boolean;
  stripeSubscriptionId: string | null | undefined;
  activeCount: number;
  items: readonly TrueUpItem[];
}): ComboTrueUpDecision {
  const quantity = comboEmployeeQuantity(input.activeCount);
  if (!input.combo) return { action: "skip", reason: "not_combo", quantity };
  if (!input.stripeSubscriptionId) {
    return { action: "skip", reason: "no_subscription", quantity };
  }
  const item = findComboEmployeeItem(input.items);
  if (!item) return { action: "skip", reason: "item_not_found", quantity };
  if (item.quantity === quantity) {
    return { action: "skip", reason: "already_correct", quantity };
  }
  return { action: "update", itemId: item.id, quantity };
}
