import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  evaluateDirectPlanChange,
  isCompCode,
  isPartnerTrialCode,
  isCompedAccountant,
  compEmployeeCapBlock,
  onboardingGrant,
  parseCompCodes,
  COMP_CODES_ENV,
  COMP_EMPLOYEE_CAP,
} from "../src/lib/plan-access";

// The legacy hard-coded onboarding string, assembled from char codes
// so the literal itself never re-enters the repo. It must grant
// nothing, anywhere, ever again.
const LEGACY_STRING = String.fromCharCode(77, 65, 80, 76, 69, 50, 48, 50, 54);

const VALID_CODE = "partner-firm-comp-code-2026-xyz"; // >= 16 chars
const OTHER_CODE = "another-partner-code-abcdef-123";

describe("evaluateDirectPlanChange", () => {
  it("refuses an owner self-upgrade with no payment (trial company)", () => {
    const d = evaluateDirectPlanChange({
      currentPlan: "growth",
      requestedPlan: "accountant",
      subscriptionStatus: null,
    });
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.kind).toBe("upgrade_requires_payment");
  });

  it("refuses self-upgrade even with an active subscription (must pay the difference via billing)", () => {
    const d = evaluateDirectPlanChange({
      currentPlan: "solo",
      requestedPlan: "growth",
      subscriptionStatus: "active",
    });
    expect(d.allowed).toBe(false);
  });

  it("refuses upgrade from a cancelled subscription", () => {
    const d = evaluateDirectPlanChange({
      currentPlan: "solo",
      requestedPlan: "accountant",
      subscriptionStatus: "canceled",
    });
    expect(d.allowed).toBe(false);
  });

  it("allows a downgrade when there is no live subscription", () => {
    expect(
      evaluateDirectPlanChange({
        currentPlan: "accountant",
        requestedPlan: "growth",
        subscriptionStatus: null,
      }),
    ).toEqual({ allowed: true, kind: "downgrade" });
    expect(
      evaluateDirectPlanChange({
        currentPlan: "growth",
        requestedPlan: "solo",
        subscriptionStatus: "canceled",
      }).allowed,
    ).toBe(true);
  });

  it("sends subscribed downgrades to the billing flow so Stripe reprices too", () => {
    const d = evaluateDirectPlanChange({
      currentPlan: "accountant",
      requestedPlan: "solo",
      subscriptionStatus: "active",
    });
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.kind).toBe("use_billing_flow");
  });

  it("allows same-plan no-op and refuses unknown plans", () => {
    expect(
      evaluateDirectPlanChange({
        currentPlan: "growth",
        requestedPlan: "growth",
        subscriptionStatus: "active",
      }),
    ).toEqual({ allowed: true, kind: "noop" });
    expect(
      evaluateDirectPlanChange({
        currentPlan: "growth",
        requestedPlan: "platinum",
        subscriptionStatus: null,
      }).allowed,
    ).toBe(false);
  });
});

describe("comp codes (env-held)", () => {
  it("accepts a configured code, case/space-insensitively", () => {
    expect(isCompCode(VALID_CODE, VALID_CODE)).toBe(true);
    expect(isCompCode(`  ${VALID_CODE.toUpperCase()} `, VALID_CODE)).toBe(true);
    expect(isCompCode(OTHER_CODE, `${VALID_CODE}, ${OTHER_CODE}`)).toBe(true);
  });

  it("rejects wrong, missing, and unconfigured codes", () => {
    expect(isCompCode("wrong-code-that-is-long-enough", VALID_CODE)).toBe(false);
    expect(isCompCode(VALID_CODE, undefined)).toBe(false);
    expect(isCompCode(VALID_CODE, "")).toBe(false);
    expect(isCompCode(undefined, VALID_CODE)).toBe(false);
    expect(isCompCode("", VALID_CODE)).toBe(false);
  });

  it("ignores short codes even if present in the env (weak placeholder grants nothing)", () => {
    expect(parseCompCodes("short,also-short")).toEqual([]);
    expect(isCompCode("short", "short")).toBe(false);
  });

  it("the legacy hard-coded string grants nothing", () => {
    // Not as a comp code, even if someone put it in the env…
    expect(isCompCode(LEGACY_STRING, LEGACY_STRING)).toBe(false);
    // …and not via onboarding without a real code.
    expect(onboardingGrant(LEGACY_STRING, VALID_CODE).comp).toBe(false);
    expect(onboardingGrant(undefined, undefined)).toEqual({
      comp: false,
      partnerTrial: false,
      plan: "growth",
      trialDays: 14,
      maxFreePayRuns: 2,
    });
  });

  it("a valid env comp code grants Accountant with no trial clock", () => {
    expect(onboardingGrant(VALID_CODE, VALID_CODE)).toEqual({
      comp: true,
      partnerTrial: false,
      plan: "accountant",
      trialDays: null,
      maxFreePayRuns: 999,
    });
  });
});

describe("partner-introduced trial codes (30 days, same 2-run cap)", () => {
  const TRIAL_CODE = "partner-trial-code-2026-abcdef";

  it("a partner trial code extends the clock to 30 days, cap unchanged", () => {
    expect(isPartnerTrialCode(TRIAL_CODE, TRIAL_CODE)).toBe(true);
    expect(onboardingGrant(TRIAL_CODE, VALID_CODE, TRIAL_CODE)).toEqual({
      comp: false,
      partnerTrial: true,
      plan: "growth",
      trialDays: 30,
      maxFreePayRuns: 2,
    });
  });

  it("trial code grants no comp, comp code grants no trial extension", () => {
    // Trial code presented where only comp env is set: nothing.
    expect(onboardingGrant(TRIAL_CODE, VALID_CODE).partnerTrial).toBe(false);
    expect(onboardingGrant(TRIAL_CODE, VALID_CODE).trialDays).toBe(14);
    // Comp code still wins outright when both lists are configured.
    const g = onboardingGrant(VALID_CODE, VALID_CODE, TRIAL_CODE);
    expect(g.comp).toBe(true);
    expect(g.partnerTrial).toBe(false);
  });

  it("wrong/short/unconfigured trial codes fall back to the standard trial", () => {
    expect(isPartnerTrialCode("wrong-code-that-is-long-enough", TRIAL_CODE)).toBe(false);
    expect(isPartnerTrialCode(TRIAL_CODE, undefined)).toBe(false);
    expect(isPartnerTrialCode("short", "short")).toBe(false);
    expect(onboardingGrant(LEGACY_STRING, VALID_CODE, TRIAL_CODE)).toEqual({
      comp: false,
      partnerTrial: false,
      plan: "growth",
      trialDays: 14,
      maxFreePayRuns: 2,
    });
  });
});

describe("free Accountant comp employee cap", () => {
  const comped = {
    plan: "accountant",
    trialEndsAt: null,
    maxFreePayRuns: 999,
    subscriptionStatus: null,
  };

  it("identifies the comp signature and only that signature", () => {
    expect(COMP_EMPLOYEE_CAP).toBe(10);
    expect(isCompedAccountant(comped)).toBe(true);
    // Paying Accountant: uncapped.
    expect(isCompedAccountant({ ...comped, subscriptionStatus: "active" })).toBe(false);
    expect(isCompedAccountant({ ...comped, subscriptionStatus: "past_due" })).toBe(false);
    // Trial / other tiers / capped pay runs: not comped.
    expect(isCompedAccountant({ ...comped, trialEndsAt: new Date() })).toBe(false);
    expect(isCompedAccountant({ ...comped, plan: "growth" })).toBe(false);
    expect(isCompedAccountant({ ...comped, maxFreePayRuns: 2 })).toBe(false);
  });

  it("blocks at/over 10 active employees with a clear message, allows below", () => {
    expect(compEmployeeCapBlock(comped, 9)).toBeNull();
    const block = compEmployeeCapBlock(comped, 10);
    expect(block).toMatch(/10 active employees/);
    expect(block).toMatch(/paid Accountant plan/);
    expect(compEmployeeCapBlock(comped, 25)).not.toBeNull();
    // Paying Accountant with many employees: never blocked.
    expect(
      compEmployeeCapBlock({ ...comped, subscriptionStatus: "active" }, 100),
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Route level: POST /api/company/plan with mocked session + prisma.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  userId: "user_1" as string | null,
  membership: { id: "m1" } as { id: string } | null,
  company: { plan: "growth", subscriptionStatus: null as string | null },
  update: vi.fn(async () => ({})),
}));

vi.mock("@/lib/session", () => ({
  getAuthUserId: async () => mocks.userId,
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    membership: { findFirst: async () => mocks.membership },
    company: {
      findUnique: async () => mocks.company,
      update: mocks.update,
    },
  },
}));

import { POST } from "../src/app/api/company/plan/route";

function planRequest(body: unknown): Request {
  return new Request("http://localhost/api/company/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/company/plan", () => {
  beforeEach(() => {
    mocks.userId = "user_1";
    mocks.membership = { id: "m1" };
    mocks.company = { plan: "growth", subscriptionStatus: null };
    mocks.update.mockClear();
    delete process.env[COMP_CODES_ENV];
  });
  afterEach(() => {
    delete process.env[COMP_CODES_ENV];
  });

  it("owner cannot self-upgrade to Accountant without payment", async () => {
    const res = await POST(planRequest({ companyId: "c1", plan: "accountant" }));
    expect(res.status).toBe(402);
    const data = await res.json();
    expect(data.code).toBe("upgrade_requires_payment");
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("owner downgrade without a subscription still works", async () => {
    const res = await POST(planRequest({ companyId: "c1", plan: "solo" }));
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { plan: "solo" },
    });
  });

  it("subscribed company cannot DB-only downgrade", async () => {
    mocks.company = { plan: "accountant", subscriptionStatus: "active" };
    const res = await POST(planRequest({ companyId: "c1", plan: "solo" }));
    expect(res.status).toBe(409);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("env comp code grants Accountant to an existing company", async () => {
    process.env[COMP_CODES_ENV] = VALID_CODE;
    const res = await POST(
      planRequest({ companyId: "c1", plan: "accountant", compCode: VALID_CODE }),
    );
    expect(res.status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { plan: "accountant", trialEndsAt: null, maxFreePayRuns: 999 },
    });
  });

  it("wrong comp code and the legacy string grant nothing", async () => {
    process.env[COMP_CODES_ENV] = VALID_CODE;
    for (const compCode of ["wrong-code-that-is-long-enough", LEGACY_STRING]) {
      const res = await POST(
        planRequest({ companyId: "c1", plan: "accountant", compCode }),
      );
      expect(res.status).toBe(403);
    }
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("non-owner and signed-out callers are refused", async () => {
    mocks.membership = null;
    expect(
      (await POST(planRequest({ companyId: "c1", plan: "solo" }))).status,
    ).toBe(403);
    mocks.userId = null;
    expect(
      (await POST(planRequest({ companyId: "c1", plan: "solo" }))).status,
    ).toBe(401);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
