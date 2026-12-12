import { describe, it, expect, vi } from "vitest";

// src/lib/stripe.ts constructs the Stripe client at import time and the
// SDK refuses an empty key — give it a dummy for tests. No network.
vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY ?? "sk_test_dummy";
});

import {
  buildComboCheckoutLineItems,
  comboCheckoutMetadata,
  comboEmployeeQuantity,
  comboPeriodTotalCents,
  comboPurchaseGate,
  comboServerEnabled,
  comboTrueUpDecision,
  effectivePlanId,
  effectivePlanName,
  findComboEmployeeItem,
  getComboPlan,
  isComboPlanId,
} from "../src/lib/combo";
import {
  checkoutCompletionCompanyUpdate,
  planPriceLookupKey,
  planPriceUnitAmount,
  resolveWebhookCompany,
  subscriptionDeletedCompanyUpdate,
  subscriptionUpdatedCompanyUpdate,
  upgradeCompanyUpdate,
  SAAS_TAX_CODE,
} from "../src/lib/billing";
import { getPlan } from "../src/lib/stripe";
import { isComboPartnerCode } from "../src/lib/plan-access";
import {
  buildProvisionPayload,
  ledgerProBaseUrl,
  requestLedgerProProvision,
} from "../src/lib/combo-provisioning";
import {
  parsePlanIntent,
  postOnboardingPath,
  readPlanIntent,
} from "../src/lib/plan-intent";

function lineTotal(
  items: ReturnType<typeof buildComboCheckoutLineItems>,
): number {
  return items.reduce(
    (sum, i) => sum + (i.price_data?.unit_amount ?? 0) * (i.quantity ?? 0),
    0,
  );
}

describe("combo definitions", () => {
  it("combo is not a standalone tier (getPlan stays null)", () => {
    expect(getPlan("combo")).toBeNull();
    expect(getPlan("combo_partner")).toBeNull();
    expect(isComboPlanId("combo")).toBe(true);
    expect(isComboPlanId("growth")).toBe(false);
    expect(getComboPlan("combo")?.basePriceCents).toBe(4100);
    expect(getComboPlan("combo_partner")?.basePriceCents).toBe(3100);
  });

  it("catalog lookup keys match the spec", () => {
    expect(planPriceLookupKey("combo", "base", "month")).toBe(
      "nexvarpay_combo_base_month",
    );
    expect(planPriceLookupKey("combo", "employees", "year")).toBe(
      "nexvarpay_combo_employees_year",
    );
    expect(planPriceLookupKey("combo_partner", "base", "year")).toBe(
      "nexvarpay_combo_partner_base_year",
    );
    expect(planPriceLookupKey("combo_partner", "employees", "month")).toBe(
      "nexvarpay_combo_partner_employees_month",
    );
    const combo = getComboPlan("combo")!;
    expect(planPriceUnitAmount(combo, "base", "year")).toBe(41000);
    expect(planPriceUnitAmount(combo, "employees", "year")).toBe(2000);
  });

  it("effective plan derives from flags, not the plan column", () => {
    expect(effectivePlanId({ plan: "growth", combo: true })).toBe("combo");
    expect(
      effectivePlanId({ plan: "growth", combo: true, comboPartner: true }),
    ).toBe("combo_partner");
    expect(effectivePlanId({ plan: "growth", combo: false })).toBe("growth");
    expect(effectivePlanName({ plan: "growth", combo: true })).toContain(
      "Combo",
    );
  });
});

describe("combo checkout line items", () => {
  it("0/1/2 employees all pay the advertised $45 (quantity floored at 2)", () => {
    for (const count of [0, 1, 2]) {
      const items = buildComboCheckoutLineItems("combo", count, false);
      expect(items).toHaveLength(2);
      expect(items[0].price_data?.unit_amount).toBe(4100);
      expect(items[0].quantity).toBe(1);
      expect(items[1].price_data?.unit_amount).toBe(200);
      expect(items[1].quantity).toBe(2);
      expect(lineTotal(items)).toBe(4500);
    }
  });

  it("5 employees pay $45 + $2×3 = $51", () => {
    const items = buildComboCheckoutLineItems("combo", 5, false);
    expect(items[1].quantity).toBe(5);
    expect(lineTotal(items)).toBe(5100);
    expect(comboPeriodTotalCents("combo", 5, false)).toBe(5100);
  });

  it("partner combo is $35 at 2 employees, $41 at 5", () => {
    expect(lineTotal(buildComboCheckoutLineItems("combo_partner", 2, false))).toBe(3500);
    expect(lineTotal(buildComboCheckoutLineItems("combo_partner", 0, false))).toBe(3500);
    expect(lineTotal(buildComboCheckoutLineItems("combo_partner", 5, false))).toBe(4100);
  });

  it("annual is 10× monthly on both lines ($450 / $350 at 2)", () => {
    const items = buildComboCheckoutLineItems("combo", 2, true);
    expect(items[0].price_data?.unit_amount).toBe(41000);
    expect(items[0].price_data?.recurring?.interval).toBe("year");
    expect(items[1].price_data?.unit_amount).toBe(2000);
    expect(lineTotal(items)).toBe(45000);
    expect(
      lineTotal(buildComboCheckoutLineItems("combo_partner", 2, true)),
    ).toBe(35000);
    expect(comboPeriodTotalCents("combo", 5, true)).toBe(51000);
  });

  it("stamps product metadata so true-up can find the employee item", () => {
    const items = buildComboCheckoutLineItems("combo", 3, false);
    expect(items[0].price_data?.product_data?.metadata).toEqual({
      app: "nexvar-combo",
      planId: "combo",
      kind: "base",
    });
    expect(items[1].price_data?.product_data?.metadata?.kind).toBe(
      "employees",
    );
  });

  it("tax fields only when Stripe Tax is enabled (exclusive + SaaS code)", () => {
    for (const item of buildComboCheckoutLineItems("combo", 2, false)) {
      expect(item.price_data?.tax_behavior).toBeUndefined();
      expect(item.price_data?.product_data?.tax_code).toBeUndefined();
    }
    for (const item of buildComboCheckoutLineItems("combo", 2, false, {
      taxEnabled: true,
    })) {
      expect(item.price_data?.tax_behavior).toBe("exclusive");
      expect(item.price_data?.product_data?.tax_code).toBe(SAAS_TAX_CODE);
    }
  });

  it("metadata carries the nexvar-combo discriminator", () => {
    expect(
      comboCheckoutMetadata({
        planId: "combo_partner",
        companyId: "co_1",
        annual: true,
        employeeCount: 4,
        ownerEmail: "owner@example.com",
      }),
    ).toEqual({
      app: "nexvar-combo",
      planId: "combo_partner",
      companyId: "co_1",
      annual: "true",
      employeeCount: "4",
      ownerEmail: "owner@example.com",
    });
  });
});

describe("combo partner codes", () => {
  const env = "Partner-Firm-Code-123456, another-long-code-7890";

  it("accepts a configured code case-insensitively", () => {
    expect(isComboPartnerCode("partner-firm-code-123456", env)).toBe(true);
    expect(isComboPartnerCode(" ANOTHER-LONG-CODE-7890 ", env)).toBe(true);
  });

  it("rejects wrong, short, missing codes and unset env", () => {
    expect(isComboPartnerCode("partner-firm-code-999999", env)).toBe(false);
    expect(isComboPartnerCode("short", "short")).toBe(false);
    expect(isComboPartnerCode("", env)).toBe(false);
    expect(isComboPartnerCode(null, env)).toBe(false);
    expect(isComboPartnerCode("partner-firm-code-123456", undefined)).toBe(false);
    expect(isComboPartnerCode("partner-firm-code-123456", "")).toBe(false);
  });
});

describe("webhook / upgrade company updates", () => {
  it("combo checkout completion records growth + flags, clears trial", () => {
    expect(
      checkoutCompletionCompanyUpdate({
        planId: "combo",
        customerId: "cus_1",
        subscriptionId: "sub_1",
        subscriptionStatus: "active",
      }),
    ).toEqual({
      plan: "growth",
      combo: true,
      comboPartner: false,
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      subscriptionStatus: "active",
      trialEndsAt: null,
    });
    expect(
      checkoutCompletionCompanyUpdate({
        planId: "combo_partner",
        customerId: null,
        subscriptionId: null,
        subscriptionStatus: "active",
      })?.comboPartner,
    ).toBe(true);
  });

  it("standalone checkout clears combo flags; unknown plan refused", () => {
    const update = checkoutCompletionCompanyUpdate({
      planId: "solo",
      customerId: "cus_1",
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
    });
    expect(update?.combo).toBe(false);
    expect(update?.plan).toBe("solo");
    expect(
      checkoutCompletionCompanyUpdate({
        planId: "platinum",
        customerId: null,
        subscriptionId: null,
        subscriptionStatus: "active",
      }),
    ).toBeNull();
  });

  it("upgrade into combo sets flags; combo → standalone Growth clears them", () => {
    expect(
      upgradeCompanyUpdate({
        planId: "combo_partner",
        subscriptionId: "sub_1",
        subscriptionStatus: "active",
      }),
    ).toMatchObject({ plan: "growth", combo: true, comboPartner: true });
    expect(
      upgradeCompanyUpdate({
        planId: "growth",
        subscriptionId: "sub_1",
        subscriptionStatus: "active",
      }),
    ).toMatchObject({ plan: "growth", combo: false, comboPartner: false });
  });

  it("subscription.updated syncs flags from metadata, else leaves plan alone", () => {
    expect(
      subscriptionUpdatedCompanyUpdate({
        metadata: { app: "nexvar-combo", planId: "combo" },
        customerId: "cus_1",
        subscriptionId: "sub_1",
        subscriptionStatus: "past_due",
      }),
    ).toMatchObject({
      plan: "growth",
      combo: true,
      comboPartner: false,
      subscriptionStatus: "past_due",
    });
    // Switched to standalone: flags clear, plan column untouched here
    // (the upgrade route records it; existing plan-sync rules stand).
    const standalone = subscriptionUpdatedCompanyUpdate({
      metadata: { app: "nexvar-pay", planId: "accountant" },
      customerId: "cus_1",
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
    });
    expect(standalone).toMatchObject({ combo: false, comboPartner: false });
    expect(standalone.plan).toBeUndefined();
    // Legacy metadata: status/ids only.
    const legacy = subscriptionUpdatedCompanyUpdate({
      metadata: {},
      customerId: "cus_1",
      subscriptionId: "sub_1",
      subscriptionStatus: "active",
    });
    expect(legacy.combo).toBeUndefined();
    expect(legacy.plan).toBeUndefined();
  });

  it("subscription.deleted clears combo flags and records canceled", () => {
    expect(
      subscriptionDeletedCompanyUpdate({
        customerId: "cus_1",
        subscriptionId: "sub_1",
        subscriptionStatus: "canceled",
      }),
    ).toEqual({
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      subscriptionStatus: "canceled",
      combo: false,
      comboPartner: false,
    });
  });
});

describe("employee true-up helper", () => {
  const catalogItems = [
    { id: "si_base", quantity: 1, price: { lookup_key: "nexvarpay_combo_base_month" } },
    { id: "si_emp", quantity: 2, price: { lookup_key: "nexvarpay_combo_employees_month" } },
  ];
  const checkoutItems = [
    {
      id: "si_base",
      quantity: 1,
      price: { product: { metadata: { app: "nexvar-combo", kind: "base" } } },
    },
    {
      id: "si_emp",
      quantity: 5,
      price: {
        product: { metadata: { app: "nexvar-combo", kind: "employees" } },
      },
    },
  ];

  it("quantity floors at 2", () => {
    expect(comboEmployeeQuantity(0)).toBe(2);
    expect(comboEmployeeQuantity(1)).toBe(2);
    expect(comboEmployeeQuantity(2)).toBe(2);
    expect(comboEmployeeQuantity(7)).toBe(7);
  });

  it("finds the employee item by lookup_key or product metadata", () => {
    expect(findComboEmployeeItem(catalogItems)?.id).toBe("si_emp");
    expect(findComboEmployeeItem(checkoutItems)?.id).toBe("si_emp");
    expect(findComboEmployeeItem([{ id: "si_x", quantity: 1 }])).toBeNull();
  });

  it("updates when headcount moves, skips otherwise", () => {
    expect(
      comboTrueUpDecision({
        combo: true,
        stripeSubscriptionId: "sub_1",
        activeCount: 4,
        items: catalogItems,
      }),
    ).toEqual({ action: "update", itemId: "si_emp", quantity: 4 });
    // Deactivate down to 1: quantity floors at 2, already correct.
    expect(
      comboTrueUpDecision({
        combo: true,
        stripeSubscriptionId: "sub_1",
        activeCount: 1,
        items: catalogItems,
      }),
    ).toMatchObject({ action: "skip", reason: "already_correct", quantity: 2 });
    expect(
      comboTrueUpDecision({
        combo: false,
        stripeSubscriptionId: "sub_1",
        activeCount: 9,
        items: catalogItems,
      }),
    ).toMatchObject({ action: "skip", reason: "not_combo" });
    expect(
      comboTrueUpDecision({
        combo: true,
        stripeSubscriptionId: null,
        activeCount: 9,
        items: catalogItems,
      }),
    ).toMatchObject({ action: "skip", reason: "no_subscription" });
    expect(
      comboTrueUpDecision({
        combo: true,
        stripeSubscriptionId: "sub_1",
        activeCount: 9,
        items: [],
      }),
    ).toMatchObject({ action: "skip", reason: "item_not_found" });
  });
});

describe("provisioning client", () => {
  const payload = buildProvisionPayload({
    stripeSubscriptionId: "sub_1",
    stripeCustomerId: "cus_1",
    ownerEmail: "owner@example.com",
    ownerName: "Owner",
    companyName: "Acme Ltd.",
    businessNumber: "123456789RC0001",
    planId: "combo",
    status: "active",
  });

  it("base URL defaults and strips trailing slash", () => {
    expect(ledgerProBaseUrl(undefined)).toBe(
      "https://ledgerpro.nexvarlab.com",
    );
    expect(ledgerProBaseUrl("https://example.com/")).toBe(
      "https://example.com",
    );
  });

  it("posts payload with secret header and returns the key once", async () => {
    const calls: { url: string; init: { headers: Record<string, string>; body: string } }[] = [];
    const result = await requestLedgerProProvision(payload, {
      secret: "test-secret-value",
      baseUrl: "https://ledgerpro.example.com",
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ledgerproCompanyId: "lp_co_1",
            apiKey: "lp_live_test",
            created: { user: true, company: true },
            emailSent: true,
          }),
        };
      },
    });
    expect(result).toEqual({
      ok: true,
      alreadyProvisioned: false,
      apiKey: "lp_live_test",
      ledgerproCompanyId: "lp_co_1",
    });
    expect(calls[0].url).toBe(
      "https://ledgerpro.example.com/api/combo/provision",
    );
    expect(calls[0].init.headers["x-combo-secret"]).toBe("test-secret-value");
    expect(JSON.parse(calls[0].init.body)).toEqual(payload);
  });

  it("already-provisioned response carries no key and is ok", async () => {
    const result = await requestLedgerProProvision(payload, {
      secret: "s",
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          ledgerproCompanyId: "lp_co_1",
          alreadyProvisioned: true,
        }),
      }),
    });
    expect(result).toMatchObject({ ok: true, alreadyProvisioned: true, apiKey: null });
  });

  it("409 conflict and network failure are results, never throws", async () => {
    const conflict = await requestLedgerProProvision(payload, {
      secret: "s",
      fetchImpl: async () => ({
        ok: false,
        status: 409,
        json: async () => ({ error: "existing_subscription" }),
      }),
    });
    expect(conflict).toEqual({
      ok: false,
      reason: "http_error",
      status: 409,
      error: "existing_subscription",
    });
    const network = await requestLedgerProProvision(payload, {
      secret: "s",
      fetchImpl: async () => {
        throw new Error("ECONNRESET");
      },
    });
    expect(network).toMatchObject({ ok: false, reason: "network_error" });
  });

  it("missing secret is not_configured and makes no call", async () => {
    let called = false;
    const result = await requestLedgerProProvision(payload, {
      secret: null,
      fetchImpl: async () => {
        called = true;
        return { ok: true, status: 200, json: async () => ({}) };
      },
    });
    expect(result).toEqual({ ok: false, reason: "not_configured" });
    expect(called).toBe(false);
  });
});

describe("signup plan intent", () => {
  it("only combo is recognised; cookie round-trips; landing path", () => {
    expect(parsePlanIntent("combo")).toBe("combo");
    expect(parsePlanIntent("growth")).toBeNull();
    expect(parsePlanIntent(undefined)).toBeNull();
    expect(readPlanIntent("a=1; nexvar_plan_intent=combo; b=2")).toBe("combo");
    expect(readPlanIntent("a=1")).toBeNull();
    expect(postOnboardingPath("combo")).toBe(
      "/company?tab=billing&plan=combo",
    );
    expect(postOnboardingPath(null)).toBe("/app");
  });
});

describe("server-side combo purchase gate (flag-OFF cannot buy combo)", () => {
  it("rejects combo and combo_partner 403 combo_not_available when flag OFF", () => {
    for (const env of [
      {},
      { COMBO_ENABLED: undefined, NEXT_PUBLIC_COMBO_ENABLED: undefined },
      { COMBO_ENABLED: "false", NEXT_PUBLIC_COMBO_ENABLED: "false" },
      { COMBO_ENABLED: "", NEXT_PUBLIC_COMBO_ENABLED: "" },
      // Only the exact string "true" opens the gate (matches UI checks).
      { COMBO_ENABLED: "TRUE" },
      { NEXT_PUBLIC_COMBO_ENABLED: "1" },
      { COMBO_ENABLED: " true " },
    ]) {
      for (const planId of ["combo", "combo_partner"]) {
        expect(comboPurchaseGate(planId, env)).toEqual({
          allowed: false,
          status: 403,
          error: "combo_not_available",
        });
      }
      expect(comboServerEnabled(env)).toBe(false);
    }
  });

  it("either flag exactly 'true' opens the gate", () => {
    for (const env of [
      { COMBO_ENABLED: "true" },
      { NEXT_PUBLIC_COMBO_ENABLED: "true" },
      { COMBO_ENABLED: "true", NEXT_PUBLIC_COMBO_ENABLED: "true" },
      // Server flag on while public flag off: backend open, cards hidden.
      { COMBO_ENABLED: "true", NEXT_PUBLIC_COMBO_ENABLED: "false" },
    ]) {
      expect(comboServerEnabled(env)).toBe(true);
      expect(comboPurchaseGate("combo", env)).toEqual({ allowed: true });
      expect(comboPurchaseGate("combo_partner", env)).toEqual({
        allowed: true,
      });
    }
  });

  it("standalone plans are never gated (combo → standalone stays allowed flag-OFF)", () => {
    for (const planId of ["solo", "growth", "accountant"]) {
      expect(comboPurchaseGate(planId, {})).toEqual({ allowed: true });
    }
    // Unknown ids pass the gate; callers reject them separately (400).
    expect(comboPurchaseGate("platinum", {})).toEqual({ allowed: true });
    expect(comboPurchaseGate(null, {})).toEqual({ allowed: true });
    expect(comboPurchaseGate(undefined, {})).toEqual({ allowed: true });
  });
});

describe("webhook unknown-company ignore (shared Stripe account)", () => {
  const payCompanies = new Set(["pay_co_1", "pay_co_2"]);
  const findCompanyById = async (id: string) =>
    payCompanies.has(id) ? { id } : null;
  const bySubscription = new Map([["sub_pay_1", "pay_co_2"]]);
  const findCompanyBySubscriptionId = async (subId: string) => {
    const id = bySubscription.get(subId);
    return id ? { id } : null;
  };

  it("known Pay company applies via metadata (legacy unstamped sub included)", async () => {
    // No app discriminator is consulted here: a legacy unstamped Pay
    // subscription and a combo subscription both name a company that
    // exists in the Pay DB, so both resolve exactly as before.
    await expect(
      resolveWebhookCompany({
        metadataCompanyId: "pay_co_1",
        stripeSubscriptionId: "sub_legacy",
        findCompanyById,
        findCompanyBySubscriptionId,
      }),
    ).resolves.toEqual({
      action: "apply",
      companyId: "pay_co_1",
      via: "metadata",
    });
  });

  it("unknown company (LedgerPro standalone id) is ignored, never throws", async () => {
    // checkout.session.completed shape: metadata only, no fallback.
    await expect(
      resolveWebhookCompany({
        metadataCompanyId: "ledgerpro_co_9",
        findCompanyById,
      }),
    ).resolves.toEqual({
      action: "ignore",
      reason: "unknown_company",
      companyId: "ledgerpro_co_9",
    });
    // subscription.updated/.deleted shape: fallback also misses.
    await expect(
      resolveWebhookCompany({
        metadataCompanyId: "ledgerpro_co_9",
        stripeSubscriptionId: "sub_ledgerpro_9",
        findCompanyById,
        findCompanyBySubscriptionId,
      }),
    ).resolves.toEqual({
      action: "ignore",
      reason: "unknown_company",
      companyId: "ledgerpro_co_9",
    });
  });

  it("recorded subscription id rescues missing/foreign metadata", async () => {
    await expect(
      resolveWebhookCompany({
        metadataCompanyId: null,
        stripeSubscriptionId: "sub_pay_1",
        findCompanyById,
        findCompanyBySubscriptionId,
      }),
    ).resolves.toEqual({
      action: "apply",
      companyId: "pay_co_2",
      via: "subscription",
    });
    await expect(
      resolveWebhookCompany({
        metadataCompanyId: "ledgerpro_co_9",
        stripeSubscriptionId: "sub_pay_1",
        findCompanyById,
        findCompanyBySubscriptionId,
      }),
    ).resolves.toEqual({
      action: "apply",
      companyId: "pay_co_2",
      via: "subscription",
    });
  });

  it("missing/blank companyId with no fallback match is ignored without lookup", async () => {
    let lookups = 0;
    const countingLookup = async (id: string) => {
      lookups += 1;
      return findCompanyById(id);
    };
    for (const metadataCompanyId of [null, undefined, "", "   "]) {
      await expect(
        resolveWebhookCompany({
          metadataCompanyId,
          findCompanyById: countingLookup,
        }),
      ).resolves.toEqual({
        action: "ignore",
        reason: "missing_company_id",
        companyId: null,
      });
    }
    expect(lookups).toBe(0);
  });
});
