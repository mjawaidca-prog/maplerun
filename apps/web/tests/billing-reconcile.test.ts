import { describe, it, expect, vi } from "vitest";

vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY ?? "sk_test_dummy";
});

import {
  needsBillingReconcile,
  pickCompanySubscription,
  reconcileCompanyBilling,
  type ReconcileDeps,
} from "../src/lib/billing-reconcile";
import type Stripe from "stripe";

function sub(partial: Partial<Stripe.Subscription>): Stripe.Subscription {
  return {
    id: "sub_test",
    status: "active",
    created: 1000,
    customer: "cus_test",
    metadata: { companyId: "co_1", planId: "growth" },
    ...partial,
  } as Stripe.Subscription;
}

const trialCompany = {
  id: "co_1",
  trialEndsAt: new Date("2026-12-28"),
  subscriptionStatus: null,
  stripeSubscriptionId: null,
};

describe("needsBillingReconcile", () => {
  it("trial company needs reconcile", () => {
    expect(needsBillingReconcile(trialCompany)).toBe(true);
  });
  it("recorded paid company does not", () => {
    expect(
      needsBillingReconcile({ trialEndsAt: null, subscriptionStatus: "active" }),
    ).toBe(false);
  });
});

describe("pickCompanySubscription", () => {
  it("picks matching live subscription", () => {
    expect(pickCompanySubscription([sub({})], "co_1")?.id).toBe("sub_test");
  });
  it("ignores other company, other app, canceled", () => {
    expect(
      pickCompanySubscription(
        [sub({ metadata: { companyId: "co_2", planId: "growth" } })],
        "co_1",
      ),
    ).toBeNull();
    expect(
      pickCompanySubscription(
        [sub({ metadata: { companyId: "co_1", planId: "growth", app: "ledgerpro" } })],
        "co_1",
      ),
    ).toBeNull();
    expect(
      pickCompanySubscription([sub({ status: "canceled" })], "co_1"),
    ).toBeNull();
  });
});

describe("reconcileCompanyBilling", () => {
  it("records paid Growth and clears trial (Spartans case)", async () => {
    const updates: unknown[] = [];
    const deps: ReconcileDeps = {
      searchSubscriptions: async () => [sub({})],
      retrieveSubscription: async () => null,
      updateCompany: async (_id, data) => {
        updates.push(data);
      },
    };
    expect(await reconcileCompanyBilling(trialCompany, deps)).toBe(true);
    expect(updates).toEqual([
      expect.objectContaining({
        plan: "growth",
        stripeSubscriptionId: "sub_test",
        stripeCustomerId: "cus_test",
        subscriptionStatus: "active",
        trialEndsAt: null,
      }),
    ]);
  });

  it("no live subscription: no write, false", async () => {
    const deps: ReconcileDeps = {
      searchSubscriptions: async () => [],
      retrieveSubscription: async () => null,
      updateCompany: async () => {
        throw new Error("must not write");
      },
    };
    expect(await reconcileCompanyBilling(trialCompany, deps)).toBe(false);
  });

  it("Stripe failure is isolated: false, no throw", async () => {
    const deps: ReconcileDeps = {
      searchSubscriptions: async () => {
        throw new Error("stripe down");
      },
      retrieveSubscription: async () => null,
      updateCompany: async () => {},
    };
    expect(await reconcileCompanyBilling(trialCompany, deps)).toBe(false);
  });
});
