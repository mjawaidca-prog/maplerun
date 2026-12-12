/**
 * Plan-change authorization — who may move a company between plans, and
 * how a free ("comp") Accountant plan is granted.
 *
 * The rule (Dec 12, 2026 blocker fix): a company owner can NEVER raise
 * their own plan tier by asking the app. Upgrades happen only when
 * money moves — Stripe Checkout (recorded by the billing webhook) or
 * the in-place subscription upgrade (/api/billing/upgrade) — or when
 * Muhammad grants a comp through the env-configured code mechanism
 * below. Downgrades are safe and stay self-serve, with one guard: a
 * company with a live Stripe subscription must downgrade through the
 * billing flow so the Stripe price changes too; a database-only
 * downgrade would leave them paying the higher price for fewer
 * features (and desync the recorded plan from the subscription).
 *
 * Comp mechanism — env-held code list, chosen over a database grant
 * table / admin flag because it needs no schema migration, the codes
 * never live in the repo, and Muhammad can rotate or revoke a code by
 * editing one Vercel env var and redeploying. One code per partner
 * firm; once the firm has onboarded, removing its code from the env
 * makes the code single-use. Trade-off, accepted for now: a code is a
 * bearer secret (whoever presents it at onboarding, or redeems it on
 * a company they own, gets the comp), and there is no per-company
 * expiry/audit record in the database. When partner count grows,
 * replace this with a DB grant table (company, granted-by, expiry).
 *
 * Env: NEXVAR_PAY_COMP_CODES — comma-separated codes, each at least
 * MIN_COMP_CODE_LENGTH characters (shorter entries are ignored, so a
 * weak placeholder can never grant anything). Use long random codes
 * (24+ chars). Codes are compared case-insensitively after trimming,
 * via SHA-256 digests with a constant-time compare.
 *
 * Partner-introduced trial codes (Dec 12, 2026 policy): a SECOND,
 * separate env list, NEXVAR_PAY_PARTNER_TRIAL_CODES, extends a new
 * company's trial clock from 14 to 30 days so a partner-introduced
 * client can see a full pay cycle. It grants nothing else: same
 * Growth trial plan, same 2-finalized-pay-run cap. The two lists
 * must never share a code — a comp code is checked first and would
 * grant the free Accountant plan instead of a longer trial. Issue
 * one trial code per partner firm (the firm gives it to introduced
 * clients at sign-up); rotate/remove it in the env to revoke.
 *
 * Free Accountant comp scope (Dec 12, 2026 policy): one firm
 * company, capped at COMP_EMPLOYEE_CAP active employees. Paying
 * Accountant companies are uncapped. There is no comp marker column
 * (no migration), so a comped company is identified by the exact
 * signature COMP_GRANT writes — Accountant plan, no trial clock,
 * maxFreePayRuns lifted, and no paid subscription. A legacy promo
 * Accountant company carrying that same signature is capped too;
 * Muhammad can exempt one by lowering its maxFreePayRuns (the trial
 * gate keys off trialEndsAt, which stays null, so access is
 * unchanged) or by moving it to a paid plan.
 */

import { createHash, timingSafeEqual } from "node:crypto";
import { PAID_SUBSCRIPTION_STATUSES } from "./trial";

/** Plan tiers in ascending order; index = tier rank. */
export const PLAN_TIERS: readonly string[] = ["solo", "growth", "accountant"];

/** Tier rank of a plan id, or -1 when unknown. */
export function planTier(plan: string | null | undefined): number {
  return plan ? PLAN_TIERS.indexOf(plan) : -1;
}

export type DirectPlanChangeDecision =
  | { allowed: true; kind: "noop" | "downgrade" }
  | {
      allowed: false;
      kind: "invalid_plan" | "upgrade_requires_payment" | "use_billing_flow";
      message: string;
    };

/**
 * Decide whether POST /api/company/plan may apply a plan change
 * directly (no payment, no comp code). Only no-ops and downgrades by
 * companies without a live subscription pass; everything else is
 * refused with the route the owner should use instead.
 */
export function evaluateDirectPlanChange(input: {
  currentPlan: string;
  requestedPlan: string;
  subscriptionStatus: string | null | undefined;
}): DirectPlanChangeDecision {
  const current = planTier(input.currentPlan);
  const requested = planTier(input.requestedPlan);
  if (current < 0 || requested < 0) {
    return {
      allowed: false,
      kind: "invalid_plan",
      message: "Invalid plan.",
    };
  }
  if (requested === current) return { allowed: true, kind: "noop" };
  if (requested > current) {
    return {
      allowed: false,
      kind: "upgrade_requires_payment",
      message:
        "Plan upgrades require payment. Upgrade in Settings → Billing to complete checkout.",
    };
  }
  // Downgrade. With a live subscription the price must change in
  // Stripe as well — that is the billing flow's job (prorated, with
  // the difference credited), never a database-only edit.
  if (
    input.subscriptionStatus != null &&
    PAID_SUBSCRIPTION_STATUSES.includes(input.subscriptionStatus)
  ) {
    return {
      allowed: false,
      kind: "use_billing_flow",
      message:
        "You have an active subscription — change plans in Settings → Billing so your billing updates too.",
    };
  }
  return { allowed: true, kind: "downgrade" };
}

// ---------------------------------------------------------------------------
// Comp codes (env-held)
// ---------------------------------------------------------------------------

/** Env var holding the comma-separated comp code list. */
export const COMP_CODES_ENV = "NEXVAR_PAY_COMP_CODES";

/** Env var holding partner-introduced trial-extension codes. */
export const PARTNER_TRIAL_CODES_ENV = "NEXVAR_PAY_PARTNER_TRIAL_CODES";

/** Standard trial length for self-serve sign-ups. */
export const DEFAULT_TRIAL_DAYS = 14;

/** Trial length for partner-introduced clients (pay-run cap unchanged). */
export const PARTNER_TRIAL_DAYS = 30;

/** Finalized pay runs a trial company may run, partner or not. */
export const TRIAL_MAX_FREE_PAY_RUNS = 2;

/** Codes shorter than this are ignored even if present in the env. */
export const MIN_COMP_CODE_LENGTH = 16;

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Parse the env value into the list of usable (long enough) codes. */
export function parseCompCodes(envValue: string | null | undefined): string[] {
  if (!envValue) return [];
  return envValue
    .split(",")
    .map(normalizeCode)
    .filter((code) => code.length >= MIN_COMP_CODE_LENGTH);
}

function digest(code: string): Buffer {
  return createHash("sha256").update(code, "utf8").digest();
}

/**
 * True when `candidate` matches a code in the given env list. The env
 * value is a parameter (not read here) so the decision is
 * unit-testable and callers control where config comes from.
 */
function matchesCodeList(
  candidate: string | null | undefined,
  envValue: string | null | undefined,
): boolean {
  if (!candidate) return false;
  const normalized = normalizeCode(candidate);
  if (normalized.length < MIN_COMP_CODE_LENGTH) return false;
  const candidateDigest = digest(normalized);
  // Compare against every configured code without early exit, so
  // timing does not reveal which position matched.
  let matched = false;
  for (const code of parseCompCodes(envValue)) {
    if (timingSafeEqual(candidateDigest, digest(code))) matched = true;
  }
  return matched;
}

/** True when `candidate` matches a configured comp code. */
export function isCompCode(
  candidate: string | null | undefined,
  envValue: string | null | undefined,
): boolean {
  return matchesCodeList(candidate, envValue);
}

/** Env var holding combo partner-firm codes ($35/mo combo price). */
export const COMBO_PARTNER_CODES_ENV = "NEXVAR_COMBO_PARTNER_CODES";

/**
 * True when `candidate` matches a combo partner code. Same mechanics
 * as comp codes (comma list, min 16 chars, SHA-256 constant-time,
 * case-insensitive) but a SEPARATE list: a combo partner code only
 * unlocks the $35 combo price at checkout/upgrade — it grants no
 * free plan and no trial extension, and must never reuse a comp or
 * partner-trial code.
 */
export function isComboPartnerCode(
  candidate: string | null | undefined,
  envValue: string | null | undefined,
): boolean {
  return matchesCodeList(candidate, envValue);
}

/** True when `candidate` matches a partner-introduced trial code. */
export function isPartnerTrialCode(
  candidate: string | null | undefined,
  envValue: string | null | undefined,
): boolean {
  return matchesCodeList(candidate, envValue);
}

/** The company fields a comp grant sets: Accountant, no trial clock. */
export const COMP_GRANT = {
  plan: "accountant",
  trialEndsAt: null,
  maxFreePayRuns: 999,
} as const;

/**
 * What a newly onboarded company starts on. A valid comp code grants
 * the Accountant comp (checked first — the two code lists must never
 * share a code); a valid partner trial code starts the normal Growth
 * trial with a 30-day clock and the same 2-pay-run cap; anything
 * else — including a company name or slug that merely contains some
 * string — starts the standard 14-day Growth trial. There is
 * deliberately no code baked into the source.
 */
export function onboardingGrant(
  compCode: string | null | undefined,
  envValue: string | null | undefined,
  partnerTrialEnvValue?: string | null | undefined,
): {
  comp: boolean;
  partnerTrial: boolean;
  plan: string;
  trialDays: number | null;
  maxFreePayRuns: number;
} {
  if (isCompCode(compCode, envValue)) {
    return {
      comp: true,
      partnerTrial: false,
      plan: COMP_GRANT.plan,
      trialDays: null,
      maxFreePayRuns: COMP_GRANT.maxFreePayRuns,
    };
  }
  if (isPartnerTrialCode(compCode, partnerTrialEnvValue)) {
    return {
      comp: false,
      partnerTrial: true,
      plan: "growth",
      trialDays: PARTNER_TRIAL_DAYS,
      maxFreePayRuns: TRIAL_MAX_FREE_PAY_RUNS,
    };
  }
  return {
    comp: false,
    partnerTrial: false,
    plan: "growth",
    trialDays: DEFAULT_TRIAL_DAYS,
    maxFreePayRuns: TRIAL_MAX_FREE_PAY_RUNS,
  };
}

// ---------------------------------------------------------------------------
// Free Accountant comp employee cap
// ---------------------------------------------------------------------------

/** Active employees a comped (free partner) Accountant company may have. */
export const COMP_EMPLOYEE_CAP = 10;

export interface CompSignatureCompany {
  plan: string;
  trialEndsAt: Date | null;
  maxFreePayRuns: number;
  subscriptionStatus?: string | null;
}

/**
 * True when the company carries the comp signature COMP_GRANT writes
 * and is not paying: Accountant plan, no trial clock, pay-run cap
 * lifted, no paid subscription. Paying Accountant companies (paid
 * subscription status) are never comped and never capped.
 */
export function isCompedAccountant(company: CompSignatureCompany): boolean {
  return (
    company.plan === COMP_GRANT.plan &&
    company.trialEndsAt == null &&
    company.maxFreePayRuns >= COMP_GRANT.maxFreePayRuns &&
    !(
      company.subscriptionStatus != null &&
      PAID_SUBSCRIPTION_STATUSES.includes(company.subscriptionStatus)
    )
  );
}

/**
 * Message blocking an employee add/reactivation, or null when it may
 * proceed. Only comped Accountant companies at/over the cap block;
 * every other company (trial, paying, any tier) is uncapped here.
 */
export function compEmployeeCapBlock(
  company: CompSignatureCompany,
  activeEmployeeCount: number,
): string | null {
  if (!isCompedAccountant(company)) return null;
  if (activeEmployeeCount < COMP_EMPLOYEE_CAP) return null;
  return (
    `Your free partner Accountant plan covers up to ${COMP_EMPLOYEE_CAP} active employees, ` +
    `and this company already has ${activeEmployeeCount}. ` +
    `To add more, subscribe to a paid Accountant plan in Settings → Billing, ` +
    `or mark an existing employee inactive first.`
  );
}
