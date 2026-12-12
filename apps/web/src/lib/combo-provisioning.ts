/**
 * LedgerPro provisioning client for combo purchases.
 *
 * When a combo checkout completes (or an existing subscription
 * switches to combo), Pay calls LedgerPro's POST /api/combo/provision
 * with the shared service secret. LedgerPro creates/finds the user +
 * company, sets its plan_combo subscription, mints a payroll-sync API
 * key and returns it ONCE; Pay stores it as the company's
 * LedgerProConnection (encrypted, syncEnabled=true, default mapping)
 * so payroll sync works without a manual key paste.
 *
 * Failure isolation is the contract: provisioning failure must never
 * break Pay checkout completion or the webhook response. Every path
 * here returns a result object instead of throwing; failures are
 * logged with the company/subscription ids so they can be retried
 * (the LedgerPro endpoint is idempotent by stripeSubscriptionId, and
 * a retry that finds it already provisioned returns no key — the
 * stored connection from the first success stands).
 */

import { DEFAULT_MAPPING } from "./ledgerpro-journal";

// Prisma/encryption are imported lazily in provisionComboForCompany:
// lib/prisma throws at module load without DATABASE_URL, and the pure
// client helpers above must stay importable in tests.
import type { ComboPlanId } from "./combo";

export const COMBO_PROVISIONING_SECRET_ENV = "COMBO_PROVISIONING_SECRET";
export const LEDGERPRO_BASE_URL_ENV = "LEDGERPRO_BASE_URL";
export const DEFAULT_LEDGERPRO_BASE_URL = "https://ledgerpro.nexvarlab.com";

/** LedgerPro base URL from env, trailing slash stripped. */
export function ledgerProBaseUrl(
  envValue: string | null | undefined,
): string {
  const trimmed = envValue?.trim().replace(/\/+$/, "");
  return trimmed || DEFAULT_LEDGERPRO_BASE_URL;
}

export interface ComboProvisionPayload {
  stripeSubscriptionId: string;
  stripeCustomerId: string | null;
  ownerEmail: string;
  ownerName: string | null;
  companyName: string;
  businessNumber: string | null;
  planId: ComboPlanId;
  status: string;
}

/** Pure payload builder — the exact body LedgerPro's endpoint expects. */
export function buildProvisionPayload(input: ComboProvisionPayload): ComboProvisionPayload {
  return {
    stripeSubscriptionId: input.stripeSubscriptionId,
    stripeCustomerId: input.stripeCustomerId,
    ownerEmail: input.ownerEmail,
    ownerName: input.ownerName,
    companyName: input.companyName,
    businessNumber: input.businessNumber,
    planId: input.planId,
    status: input.status,
  };
}

export type ProvisionResult =
  | { ok: true; alreadyProvisioned: boolean; apiKey: string | null; ledgerproCompanyId: string | null }
  | { ok: false; reason: "not_configured" | "http_error" | "network_error" | "bad_response"; status?: number; error?: string };

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * POST the provisioning payload. Never throws. `fetchImpl`/`env` are
 * injectable for tests; production callers omit them.
 */
export async function requestLedgerProProvision(
  payload: ComboProvisionPayload,
  deps?: {
    fetchImpl?: FetchLike;
    secret?: string | null;
    baseUrl?: string | null;
  },
): Promise<ProvisionResult> {
  const secret =
    deps?.secret ?? process.env[COMBO_PROVISIONING_SECRET_ENV] ?? null;
  if (!secret?.trim()) {
    // Feature off until Muhammad pastes the shared secret in both apps.
    return { ok: false, reason: "not_configured" };
  }
  const baseUrl = ledgerProBaseUrl(
    deps?.baseUrl ?? process.env[LEDGERPRO_BASE_URL_ENV],
  );
  const fetchImpl: FetchLike =
    deps?.fetchImpl ?? ((url, init) => fetch(url, init));

  let response: { ok: boolean; status: number; json: () => Promise<unknown> };
  try {
    response = await fetchImpl(`${baseUrl}/api/combo/provision`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-combo-secret": secret,
      },
      body: JSON.stringify(buildProvisionPayload(payload)),
    });
  } catch (error) {
    return {
      ok: false,
      reason: "network_error",
      error: error instanceof Error ? error.message : String(error),
    };
  }

  let data: Record<string, unknown> = {};
  try {
    const parsed = await response.json();
    if (parsed && typeof parsed === "object") {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    // Non-JSON body — handled by the status checks below.
  }

  if (!response.ok) {
    // Includes 409 {error:"existing_subscription"} — the LedgerPro
    // company already has a different live subscription; Pay records
    // and surfaces it, never overwrites.
    return {
      ok: false,
      reason: "http_error",
      status: response.status,
      error: typeof data.error === "string" ? data.error : undefined,
    };
  }

  const apiKey = typeof data.apiKey === "string" ? data.apiKey : null;
  const alreadyProvisioned = data.alreadyProvisioned === true;
  if (!apiKey && !alreadyProvisioned) {
    return { ok: false, reason: "bad_response", status: response.status };
  }
  return {
    ok: true,
    alreadyProvisioned,
    apiKey,
    ledgerproCompanyId:
      typeof data.ledgerproCompanyId === "string"
        ? data.ledgerproCompanyId
        : null,
  };
}

/**
 * Provision LedgerPro for a combo company and store the returned key
 * as its LedgerProConnection. Loads the company + owner from the DB,
 * so callers (webhook, upgrade) only pass ids. Never throws; returns
 * the result for logging/response surfacing. On failure no partial
 * state is written (the connection upsert is the only write, and it
 * happens only with a key in hand).
 */
export async function provisionComboForCompany(input: {
  companyId: string;
  planId: ComboPlanId;
  stripeSubscriptionId: string;
  stripeCustomerId: string | null;
  status: string;
}): Promise<ProvisionResult> {
  try {
    const [{ prisma }, { encrypt }] = await Promise.all([
      import("./prisma"),
      import("./encryption"),
    ]);
    const company = await prisma.company.findUnique({
      where: { id: input.companyId },
      select: {
        name: true,
        businessNumber: true,
        memberships: {
          where: { role: "OWNER" },
          select: { user: { select: { email: true, name: true } } },
          take: 1,
        },
      },
    });
    const owner = company?.memberships[0]?.user;
    if (!company || !owner?.email) {
      console.error(
        `Combo provisioning skipped: company=${input.companyId} has no owner email on file.`,
      );
      return { ok: false, reason: "bad_response", error: "no_owner" };
    }

    const result = await requestLedgerProProvision({
      stripeSubscriptionId: input.stripeSubscriptionId,
      stripeCustomerId: input.stripeCustomerId,
      ownerEmail: owner.email,
      ownerName: owner.name ?? null,
      companyName: company.name,
      businessNumber: company.businessNumber ?? null,
      planId: input.planId,
      status: input.status,
    });

    if (!result.ok) {
      console.error(
        `Combo provisioning FAILED company=${input.companyId} sub=${input.stripeSubscriptionId} reason=${result.reason}` +
          `${result.status ? ` status=${result.status}` : ""}` +
          `${result.error ? ` error=${result.error}` : ""} — retryable; Pay subscription is unaffected.`,
      );
      return result;
    }

    if (result.apiKey) {
      const baseUrl = ledgerProBaseUrl(process.env[LEDGERPRO_BASE_URL_ENV]);
      await prisma.ledgerProConnection.upsert({
        where: { companyId: input.companyId },
        create: {
          companyId: input.companyId,
          baseUrl,
          apiKeyEncrypted: encrypt(result.apiKey),
          mappingMode: "MODE1",
          mapping: { ...DEFAULT_MAPPING },
          syncEnabled: true,
        },
        // Re-provision with a fresh key: rotate key + enable sync, but
        // preserve any mapping the owner customised in Integrations.
        update: {
          baseUrl,
          apiKeyEncrypted: encrypt(result.apiKey),
          syncEnabled: true,
        },
      });
    }
    // alreadyProvisioned with no key: the connection stored by the
    // first successful provision stands; nothing to write.

    console.log(
      `✅ LedgerPro combo provisioned company=${input.companyId} sub=${input.stripeSubscriptionId} already=${result.alreadyProvisioned}`,
    );
    return result;
  } catch (error) {
    console.error(
      `Combo provisioning error company=${input.companyId} sub=${input.stripeSubscriptionId}:`,
      error,
    );
    return {
      ok: false,
      reason: "network_error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
